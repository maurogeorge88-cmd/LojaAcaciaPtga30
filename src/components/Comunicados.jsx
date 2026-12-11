// Central de comunicados avulsos por push (reunião, convocação, aviso).
// Envia na hora ou agenda; lembretes automáticos; histórico do mês com limpeza. Ver comunicados.sql.
import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../supabaseClient'

const TZ = 'America/Cuiaba'
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/_/g, ' ').trim()
const ehDiretoria = (p) => p.origem === 'usuario' && (p.nivel_acesso === 'admin' || /^(veneravel|administrador|secretario|tesoureiro|orador|chanceler|primeiro vigilante|segundo vigilante|1o vigilante|2o vigilante|1 vigilante|2 vigilante)/.test(norm(p.cargo)))
const primeiroNome = (n) => { const x = String(n || '').trim().split(/\s+/); return x.length > 1 ? `${x[0]} ${x[1][0]}.` : x[0] || '' }
const mesDe = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7)
const fmtQuando = (d) => new Date(d).toLocaleString('pt-BR', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/,/g, '')
const fmtCurto = (d) => new Date(d).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')
const iso = (data, hora) => new Date(`${data}T${hora || '00:00'}:00-04:00`).toISOString()
const LEMBRETES = [[1440, '1 dia antes'], [120, '2 h antes'], [30, '30 min antes']]
const GRUPOS = [['administracao', 'Administração'], ['todos', 'Todos os irmãos'], ['escolhidos', 'Escolher']]

export default function Comunicados({ showSuccess = () => {}, showError = () => {}, mobile = false, podeEnviar = false, abaInicial }) {
  const [aba, setAba] = useState(abaInicial || (podeEnviar ? 'novo' : 'recebidos'))
  const [recebidos, setRecebidos] = useState([])
  const [pessoas, setPessoas] = useState([])
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [lista, setLista] = useState([])
  const [envios, setEnvios] = useState([])
  const [mes, setMes] = useState('atual')
  const [aberto, setAberto] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [busca, setBusca] = useState('')

  const vazio = { grupo: 'administracao', sel: null, titulo: '', mensagem: '', rData: '', rHora: '', lembretes: [1440, 120], agendar: false, aData: '', aHora: '' }
  const [f, setF] = useState(vazio)

  const carregar = useCallback(async () => {
    setCarregando(true)
    const { data: au } = await supabase.auth.getUser()
    const meu = String(au?.user?.email || '').toLowerCase()
    // Recebidos: comunicados em que meu e-mail está entre os destinatários (já enviados)
    const r = await supabase.from('comunicados').select('*').contains('destinatarios', [meu]).eq('cancelado', false)
      .lte('enviar_em', new Date().toISOString()).order('criado_em', { ascending: false }).limit(200)
    if (r.error) { setErro('Execute comunicados.sql e comunicados_destinatarios.sql no Supabase para ativar os comunicados.'); setCarregando(false); return }
    setRecebidos(r.data || [])
    if (podeEnviar) {
      const [p, c, e] = await Promise.all([
        supabase.rpc('comunicados_pessoas'),
        supabase.from('comunicados').select('*').order('criado_em', { ascending: false }).limit(300),
        supabase.from('comunicados_envios').select('*').order('enviar_em'),
      ])
      if (p.error || c.error) { setErro('Execute comunicados.sql no Supabase para ativar os comunicados (ou você não tem permissão).'); setCarregando(false); return }
      setPessoas(p.data || []); setLista(c.data || []); setEnvios(e.data || [])
    }
    setErro(''); setCarregando(false)
  }, [])
  useEffect(() => { carregar() }, [carregar])
  // app aberto: atualiza quando chega uma notificação
  useEffect(() => {
    const aoMsg = (ev) => { if (ev?.data?.tipo === 'push') carregar() }
    try { navigator.serviceWorker?.addEventListener('message', aoMsg) } catch (e) { /* ignora */ }
    return () => { try { navigator.serviceWorker?.removeEventListener('message', aoMsg) } catch (e) { /* ignora */ } }
  }, [carregar])

  const porEmail = useMemo(() => Object.fromEntries(pessoas.map((p) => [p.email, p])), [pessoas])
  const diretoria = useMemo(() => pessoas.filter(ehDiretoria), [pessoas])
  const candidatos = f.grupo === 'administracao' ? diretoria : pessoas
  // seleção: null = padrão do grupo
  const selecionados = useMemo(() => {
    if (f.sel) return new Set(f.sel)
    if (f.grupo === 'todos') return new Set(pessoas.map((p) => p.email))
    if (f.grupo === 'administracao') return new Set(diretoria.map((p) => p.email))
    return new Set()
  }, [f.sel, f.grupo, pessoas, diretoria])
  const semAp = [...selecionados].filter((e) => !(porEmail[e]?.aparelhos > 0))
  const marcar = (email) => { const s = new Set(selecionados); s.has(email) ? s.delete(email) : s.add(email); setF({ ...f, sel: [...s] }) }
  const trocarGrupo = (g) => setF({ ...f, grupo: g, sel: g === 'escolhidos' ? [] : null })

  const visiveis = candidatos.filter((p) => !busca || norm(p.nome).includes(norm(busca)))

  async function enviar() {
    if (!f.titulo.trim()) { showError('Informe o assunto'); return }
    if (!selecionados.size) { showError('Escolha ao menos um destinatário'); return }
    if (f.agendar && (!f.aData || !f.aHora)) { showError('Informe a data e a hora do envio'); return }
    if (f.agendar && new Date(iso(f.aData, f.aHora)) <= new Date()) { showError('A data do envio já passou'); return }
    if ((f.rData && !f.rHora) || (!f.rData && f.rHora)) { showError('Informe a data e a hora da reunião'); return }
    setEnviando(true)
    const { error } = await supabase.rpc('comunicado_criar', {
      p_titulo: f.titulo, p_mensagem: f.mensagem || null,
      p_reuniao: f.rData ? iso(f.rData, f.rHora) : null,
      p_grupo: f.grupo, p_destinatarios: [...selecionados],
      p_enviar_em: f.agendar ? iso(f.aData, f.aHora) : null,
      p_lembretes: f.rData ? f.lembretes : [],
    })
    setEnviando(false)
    if (error) { showError(error.message || 'Não foi possível enviar'); return }
    showSuccess(f.agendar ? 'Comunicado agendado' : 'Comunicado enviado')
    setF(vazio); setBusca(''); await carregar(); setAba('enviados'); setMes('atual')
  }

  function duplicar(c) {
    const r = c.reuniao_em ? new Date(c.reuniao_em) : null
    const d = r ? r.toLocaleDateString('en-CA', { timeZone: TZ }) : ''
    const h = r ? r.toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : ''
    setF({ ...vazio, grupo: 'escolhidos', sel: c.destinatarios || [], titulo: c.titulo, mensagem: c.mensagem || '', rData: d, rHora: h, lembretes: c.lembretes || [] })
    setAba('novo')
  }
  async function cancelar(c) {
    const { error } = await supabase.rpc('comunicado_cancelar', { p_id: c.id })
    if (error) showError('Não foi possível cancelar'); else { showSuccess('Comunicado cancelado'); carregar() }
  }
  async function limpar() {
    const { data: n, error } = await supabase.rpc('comunicados_limpar_previa')
    if (error) { showError('Não foi possível verificar'); return }
    if (!n) { showSuccess('Nada para limpar: só há comunicados do mês atual e do anterior'); return }
    if (!window.confirm(`Apagar ${n} comunicado(s) anteriores ao mês passado? Isso não pode ser desfeito.`)) return
    const r = await supabase.rpc('comunicados_limpar')
    if (r.error) showError('Não foi possível limpar'); else { showSuccess(`${r.data} comunicado(s) apagado(s)`); carregar() }
  }

  const agora = new Date()
  const mesAtual = mesDe(agora)
  const mesAnt = (() => { const [y, m] = mesAtual.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}` })()
  const alvo = mes === 'atual' ? mesAtual : mesAnt
  const doMes = lista.filter((c) => mesDe(c.criado_em) === alvo)

  const BRD = 'var(--color-border, rgba(128,128,128,.35))'
  const OURO = 'var(--color-accent, #c9a84c)'
  const campo = { width: '100%', boxSizing: 'border-box', padding: '0.6rem 0.75rem', minHeight: mobile ? '2.7rem' : '2.3rem', borderRadius: 9, border: `1px solid ${BRD}`, background: 'var(--color-surface-2, transparent)', color: 'inherit', fontSize: mobile ? '16px' : '0.9rem' }
  const rot = { display: 'block', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: OURO, margin: '0.8rem 0 0.35rem' }
  const chip = (on, off) => ({ padding: '0.4rem 0.8rem', minHeight: mobile ? '2.4rem' : '2rem', borderRadius: 999, fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', border: `1px solid ${on ? OURO : BRD}`, background: on ? OURO : 'transparent', color: on ? '#fff' : 'inherit', opacity: off ? 0.5 : 1, textDecoration: off ? 'line-through' : 'none' })
  const btn = { minHeight: mobile ? '2.6rem' : '2.2rem', padding: '0 1rem', borderRadius: 9, fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', border: `1px solid ${BRD}`, background: 'transparent', color: 'inherit' }
  const card = { border: `1px solid ${BRD}`, borderRadius: 10, padding: '0.75rem 0.85rem', marginTop: 8 }
  const gridLista = mobile ? undefined : { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))', columnGap: 10, alignItems: 'start' }
  const colPc = mobile ? undefined : { border: `1px solid ${BRD}`, borderRadius: 12, padding: '0.5rem 1rem 1rem' }
  const pill = { fontSize: '0.7rem', padding: '0.12rem 0.55rem', borderRadius: 999, border: `1px solid ${BRD}`, marginRight: 5 }

  if (carregando) return <div style={{ padding: '1rem', opacity: 0.7 }}>Carregando…</div>
  if (erro) return <div style={{ ...card, color: '#d97706' }}>{erro}</div>

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
        {[['recebidos', 'Recebidos'], ...(podeEnviar ? [['novo', 'Novo'], ['enviados', 'Enviados']] : [])].map(([k, t]) => <button key={k} type="button" onClick={() => setAba(k)} style={{ ...chip(aba === k), flex: 1 }}>{t}</button>)}
        {!mobile && aba !== 'novo' && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            <select style={{ ...campo, width: 'auto', minWidth: 150 }} value={mes} onChange={(e) => setMes(e.target.value)}>
              <option value="atual">Mês atual</option>
              <option value="anterior">Mês anterior</option>
            </select>
            <button type="button" style={btn} onClick={carregar}>↻</button>
            {aba === 'enviados' && <button type="button" style={{ ...btn, color: '#ef4444', borderColor: '#ef4444' }} onClick={limpar}>🧹 Limpar antigas</button>}
          </div>
        )}
      </div>

      {aba === 'recebidos' && (
        <div>
          <div style={{ display: mobile ? 'flex' : 'none', gap: 8, alignItems: 'center', marginTop: 6 }}>
            <select style={{ ...campo, width: 'auto', flex: 1 }} value={mes} onChange={(e) => setMes(e.target.value)}>
              <option value="atual">Mês atual</option>
              <option value="anterior">Mês anterior</option>
            </select>
            <button type="button" style={btn} onClick={carregar}>↻</button>
          </div>
          {!recebidos.filter((c) => mesDe(c.criado_em) === alvo).length && <div style={{ ...card, opacity: 0.7, textAlign: 'center' }}>Nenhum comunicado recebido neste mês.</div>}
          <div style={gridLista}>
          {recebidos.filter((c) => mesDe(c.criado_em) === alvo).map((c) => (
            <div key={c.id} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <b style={{ minWidth: 0 }}>{c.titulo}</b>
                <span style={{ opacity: 0.6, fontSize: '0.72rem', flexShrink: 0 }}>{fmtCurto(c.enviar_em)}</span>
              </div>
              {c.reuniao_em && <div style={{ marginTop: 4, fontSize: '0.85rem', color: OURO, fontWeight: 600 }}>📅 {fmtQuando(c.reuniao_em)}</div>}
              {c.mensagem && <div style={{ marginTop: 4, fontSize: '0.88rem', whiteSpace: 'pre-wrap' }}>{c.mensagem}</div>}
            </div>
          ))}
          </div>
        </div>
      )}

      {aba === 'novo' && (
        <div style={mobile ? undefined : { display: 'grid', gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 1fr)', gap: 16, alignItems: 'start', marginTop: 8 }}>
         <div style={colPc}>
          <span style={rot}>Para quem</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {GRUPOS.map(([k, t]) => <button key={k} type="button" onClick={() => trocarGrupo(k)} style={chip(f.grupo === k)}>{t}</button>)}
          </div>
          {f.grupo !== 'todos' && (
            <>
              {(f.grupo === 'escolhidos' || !mobile) && <input style={{ ...campo, marginTop: 8 }} placeholder="Buscar irmão" value={busca} onChange={(e) => setBusca(e.target.value)} />}
              <div style={{ marginTop: 8, border: `1px solid ${BRD}`, borderRadius: 10, padding: 6, maxHeight: mobile ? 260 : 380, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
                <div style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr 1fr' : 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                  {visiveis.map((p) => {
                    const on = selecionados.has(p.email)
                    return (
                      <button key={p.email} type="button" onClick={() => marcar(p.email)} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, textAlign: 'left', minHeight: '2.9rem', padding: '0.35rem 0.5rem', borderRadius: 9, cursor: 'pointer', color: 'inherit', border: `1px solid ${on ? OURO : BRD}`, background: on ? 'rgba(201,162,39,0.14)' : 'transparent' }}>
                        <span style={{ width: 18, height: 18, borderRadius: 5, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, color: '#fff', border: `2px solid ${on ? OURO : BRD}`, background: on ? OURO : 'transparent' }}>{on ? '✓' : ''}</span>
                        <span style={{ minWidth: 0, flex: 1 }}>
                          <span style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{primeiroNome(p.nome)}{p.aparelhos ? '' : ' ⚠'}</span>
                          {p.cargo && <span style={{ display: 'block', fontSize: '0.66rem', opacity: 0.65, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{String(p.cargo).replace(/_/g, ' ')}</span>}
                        </span>
                      </button>
                    )
                  })}
                </div>
                {!visiveis.length && <span style={{ opacity: 0.7, fontSize: '0.8rem' }}>Ninguém encontrado.</span>}
              </div>
            </>
          )}
          <div style={{ fontSize: '0.75rem', opacity: 0.8, margin: '6px 2px 0' }}>
            {selecionados.size} pessoa(s) · {selecionados.size - semAp.length} com aparelho
            {semAp.length > 0 && <span style={{ color: '#d97706' }}> · sem aparelho: {semAp.slice(0, 4).map((e) => primeiroNome(porEmail[e]?.nome || e)).join(', ')}{semAp.length > 4 ? '…' : ''}</span>}
          </div>

         </div>
         <div style={colPc}>
          <span style={rot}>Assunto</span>
          <input style={campo} placeholder="Ex.: Reunião da Administração" value={f.titulo} maxLength={80} onChange={(e) => setF({ ...f, titulo: e.target.value })} />
          <span style={rot}>Mensagem</span>
          <textarea style={{ ...campo, minHeight: '5rem', resize: 'vertical' }} placeholder="Pauta, local, o que levar…" value={f.mensagem} maxLength={250} onChange={(e) => setF({ ...f, mensagem: e.target.value })} />

          <div style={mobile ? undefined : { display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 14 }}>
          <div style={mobile ? undefined : { gridColumn: 1, gridRow: 1 }}>
          <span style={rot}>Reunião (opcional)</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <input type="date" style={campo} value={f.rData} onChange={(e) => setF({ ...f, rData: e.target.value })} />
            <input type="time" style={{ ...campo, maxWidth: '8.5rem' }} value={f.rHora} onChange={(e) => setF({ ...f, rHora: e.target.value })} />
          </div>
          </div>
          <div style={mobile ? undefined : { gridColumn: '1 / span 2', gridRow: 2 }}>
          {f.rData && (
            <>
              <span style={rot}>Lembrete automático</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {LEMBRETES.map(([m, t]) => <button key={m} type="button" style={chip(f.lembretes.includes(m))} onClick={() => setF({ ...f, lembretes: f.lembretes.includes(m) ? f.lembretes.filter((x) => x !== m) : [...f.lembretes, m] })}>{t}</button>)}
              </div>
            </>
          )}

          </div>
          <div style={mobile ? undefined : { gridColumn: 2, gridRow: 1 }}>
          <span style={rot}>Quando enviar</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" style={{ ...chip(!f.agendar), flex: 1 }} onClick={() => setF({ ...f, agendar: false })}>Agora</button>
            <button type="button" style={{ ...chip(f.agendar), flex: 1 }} onClick={() => setF({ ...f, agendar: true })}>Agendar</button>
          </div>
          {f.agendar && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input type="date" style={campo} value={f.aData} onChange={(e) => setF({ ...f, aData: e.target.value })} />
              <input type="time" style={{ ...campo, maxWidth: '8.5rem' }} value={f.aHora} onChange={(e) => setF({ ...f, aHora: e.target.value })} />
            </div>
          )}

          </div>
          </div>

          <button type="button" onClick={enviar} disabled={enviando} style={{ ...btn, width: mobile ? '100%' : 'auto', padding: mobile ? btn.padding : '0 2.2rem', display: 'block', marginLeft: mobile ? undefined : 'auto', marginTop: 16, background: OURO, color: '#fff', borderColor: OURO, minHeight: mobile ? '3rem' : '2.6rem', fontSize: '0.95rem' }}>
            {enviando ? 'Enviando…' : f.agendar ? 'Agendar envio' : 'Enviar agora'}
          </button>
         </div>
        </div>
      )}

      {aba === 'enviados' && (
        <div>
          <div style={{ display: mobile ? 'flex' : 'none', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
            <select style={{ ...campo, width: 'auto', flex: 1 }} value={mes} onChange={(e) => setMes(e.target.value)}>
              <option value="atual">Mês atual</option>
              <option value="anterior">Mês anterior</option>
            </select>
            <button type="button" style={btn} onClick={carregar}>↻</button>
            <button type="button" style={{ ...btn, color: '#ef4444', borderColor: '#ef4444' }} onClick={limpar}>🧹 Limpar antigas</button>
          </div>
          <div style={{ fontSize: '0.7rem', opacity: 0.65, margin: '6px 2px 0' }}>Ficam guardados o mês atual e o anterior; o restante é apagado todo dia 1º.</div>

          {!doMes.length && <div style={{ ...card, opacity: 0.7, textAlign: 'center' }}>Nenhum comunicado neste mês.</div>}
          <div style={gridLista}>
          {doMes.map((c) => {
            const es = envios.filter((e) => e.comunicado_id === c.id)
            const princ = es.find((e) => e.tipo === 'principal')
            const pend = es.filter((e) => e.status === 'pendente')
            const lemb = es.filter((e) => e.tipo === 'lembrete')
            const grupoTxt = { administracao: 'Administração', todos: 'Todos os irmãos', escolhidos: `Escolhidos (${c.destinatarios.length})` }[c.grupo] || `${c.destinatarios.length} pessoa(s)`
            return (
              <div key={c.id} style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <b style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.titulo}</b>
                  <span style={{ opacity: 0.6, fontSize: '0.72rem', flexShrink: 0 }}>{fmtCurto(c.criado_em)}</span>
                </div>
                {(c.reuniao_em || c.mensagem) && <div style={{ opacity: 0.85, fontSize: '0.82rem', marginTop: 3 }}>{[c.reuniao_em && fmtQuando(c.reuniao_em), c.mensagem].filter(Boolean).join(' · ')}</div>}
                <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  <span style={pill}>{grupoTxt}</span>
                  {c.cancelado ? <span style={{ ...pill, color: '#ef4444' }}>Cancelado</span>
                    : princ?.status === 'pendente' ? <span style={{ ...pill, color: '#d97706' }}>Agendado p/ {fmtCurto(princ.enviar_em)}</span>
                    : <span style={{ ...pill, color: '#16a34a' }}>{princ?.enviados != null ? `Enviado · ${princ.enviados} aparelho(s)` : 'Enviado'}</span>}
                </div>
                {lemb.length > 0 && <div style={{ marginTop: 6, fontSize: '0.72rem', color: OURO }}>Lembretes: {lemb.map((l) => `${fmtCurto(l.enviar_em)}${l.status === 'enviado' ? ' ✓' : l.status === 'cancelado' ? ' ✗' : ''}`).join(' · ')}</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <button type="button" style={btn} onClick={() => setAberto(aberto === c.id ? null : c.id)}>{aberto === c.id ? 'Ocultar' : 'Quem recebe'}</button>
                  <button type="button" style={btn} onClick={() => duplicar(c)}>Duplicar</button>
                  {!c.cancelado && pend.length > 0 && <button type="button" style={{ ...btn, color: '#ef4444' }} onClick={() => cancelar(c)}>Cancelar</button>}
                </div>
                {aberto === c.id && (
                  <div style={{ marginTop: 8, fontSize: '0.8rem', opacity: 0.9, lineHeight: 1.6 }}>
                    {c.destinatarios.map((e) => <span key={e} style={{ ...pill, display: 'inline-block', marginBottom: 4 }}>{porEmail[e]?.nome || e}</span>)}
                  </div>
                )}
              </div>
            )
          })}
          </div>
        </div>
      )}
      <div style={{ fontSize: '0.7rem', opacity: 0.6, marginTop: 14 }}>Só recebe quem ativou as notificações no celular (⚠ = sem aparelho).</div>
    </div>
  )
}
