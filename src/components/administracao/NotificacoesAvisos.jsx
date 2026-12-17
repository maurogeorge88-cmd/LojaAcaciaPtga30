// Avisos (notificações push): lista quais estão ativos e quem recebe, e permite escolher os destinatários.
// Usa as tabelas notificacoes_config / push_log e a função push_resumo (ver push_config_avisos.sql).
import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../../supabaseClient'

const CARGOS = [
  ['administrador', 'Administrador'], ['veneravel', 'Venerável'], ['secretario', 'Secretário'],
  ['tesoureiro', 'Tesoureiro'], ['orador', 'Orador'], ['chanceler', 'Chanceler'],
  ['primeiro vigilante', '1º Vigilante'], ['segundo vigilante', '2º Vigilante'],
]
const SITUACOES_PADRAO = ['regular', 'licenciado']
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/_/g, ' ').trim()
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const nomeCargo = (k) => (CARGOS.find(([c]) => c === k) || [k, cap(k)])[1]

// Mesma regra usada pela função enviar-push
const casaCargo = (u, key) => {
  const c = norm(u.cargo)
  if (key === 'administrador') return c === 'administrador' || (u.nivel_acesso === 'admin' && !c.startsWith('veneravel'))
  return c === key || c.startsWith(key + ' ')
}
// Prazos do aviso (dias antes, no dia, dias após) e horário — texto mostrado no card
const rotuloDia = (d) => (d === 0 ? 'no dia' : `${d} dia${d > 1 ? 's' : ''} antes`)
const resumoQuando = (c) => {
  if (!c.horario) return c.quando
  const partes = [c.horario]
  const antes = [...(c.dias_antes || [])].sort((a, b) => b - a)
  if (antes.length) partes.push(antes.map(rotuloDia).join(', '))
  if (c.dias_apos) {
    partes.push(c.tipo === 'pendencias'
      ? `${c.dias_apos} dia${c.dias_apos > 1 ? 's' : ''} após o vencimento`
      : `vencida: ${c.dias_apos} dia${c.dias_apos > 1 ? 's' : ''} depois${c.repetir_apos ? ` e a cada ${c.dias_apos} dias` : ' (uma vez)'}`)
    if (c.tipo === 'pendencias' && c.repetir_apos) partes.push(`repete a cada ${c.dias_apos} dias`)
  }
  return partes.join(' · ')
}
// Cargos que fazem sentido em cada aviso de gestão (sem "Irmãos por situação")
const CARGOS_FIN = ['administrador', 'veneravel', 'tesoureiro', 'orador', 'primeiro vigilante', 'segundo vigilante', 'chanceler']
const CARGOS_POR_TIPO = {
  despesas: CARGOS_FIN,
  pendencias: CARGOS_FIN,
  licencas_vencendo: ['administrador', 'veneravel', 'secretario', 'orador', 'chanceler'],
  visita_pendente: ['administrador', 'veneravel', 'orador', 'chanceler', 'secretario'],
  visita_link: ['administrador', 'veneravel', 'orador', 'chanceler', 'secretario'],
}
// Avisos para todo o quadro: Regulares/Licenciados (+ Administrador)
const QUADRO = ['aniversariantes', 'bodas', 'sessao_hoje']
// Sem nada a escolher (vai só para quem lançou)
const SEM_PAINEL = ['visita_decidida']
const TEXTOS = {
  despesas: { antes: 'Antes do vencimento:', apos: 'Se vencer sem pagar:', repetir: 'repetir até pagar' },
  licencas_vencendo: { antes: 'Antes do fim:', apos: 'Se vencer sem encerrar:', repetir: 'repetir até encerrar' },
  pendencias: { apos: 'Avisar após o vencimento:', repetir: 'repetir enquanto houver pendência' },
}
const fmt = (d) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null)

export default function NotificacoesAvisos({ usuarios = [], showSuccess = () => {}, showError = () => {}, mobile = false }) {
  const [cfgs, setCfgs] = useState([])
  const [irmaos, setIrmaos] = useState([])
  const [resumo, setResumo] = useState({}) // email -> {aparelhos, ultimo}
  const [resumoOk, setResumoOk] = useState(true)
  const [logs, setLogs] = useState({})
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [visao, setVisao] = useState('aviso')
  const [aberto, setAberto] = useState(null)   // tipo com lista "quem recebe" aberta
  const [edit, setEdit] = useState(null)       // { tipo, cargos, situacoes, solicitante }
  const [salvando, setSalvando] = useState(false)
  const [soSemAparelho, setSoSemAparelho] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true); setErro('')
    const [c, i, r] = await Promise.all([
      supabase.from('notificacoes_config').select('*').order('ordem'),
      supabase.from('irmaos').select('id, nome, email, situacao, status'),
      supabase.rpc('push_resumo'),
    ])
    if (c.error) { setErro('Tabela de avisos não encontrada. Execute push_config_avisos.sql no Supabase.'); setCarregando(false); return }
    setCfgs(c.data || [])
    setIrmaos((i.data || []).filter((x) => String(x.status || 'ativo').toLowerCase() === 'ativo'))
    if (r.error) setResumoOk(false)
    else { setResumoOk(true); const m = {}; (r.data || []).forEach((x) => { m[String(x.email).toLowerCase()] = x }); setResumo(m) }
    const l = await supabase.from('push_log').select('tipo, enviados, detalhe, created_at').order('created_at', { ascending: false }).limit(60)
    const lm = {}; (l.data || []).forEach((x) => { if (!lm[x.tipo]) lm[x.tipo] = x }); setLogs(lm)
    setCarregando(false)
  }, [])
  useEffect(() => { carregar() }, [carregar])

  const situacoesDisp = useMemo(() => {
    const s = new Set(SITUACOES_PADRAO)
    irmaos.forEach((i) => { const x = norm(i.situacao); if (x && x !== 'falecido') s.add(x) })
    return [...s]
  }, [irmaos])

  // Pessoas que recebem um aviso, segundo a regra (cfg ou rascunho)
  const destinatarios = useCallback((cfg, solicitanteEmail) => {
    const mapa = new Map()
    const add = (email, nome, motivo) => {
      if (!email) return
      const k = String(email).toLowerCase()
      const at = resumo[k]
      if (!mapa.has(k)) mapa.set(k, { email: k, nome: nome || k, motivos: [], aparelhos: at?.aparelhos || 0, ultimo: at?.ultimo })
      const p = mapa.get(k); if (!p.motivos.includes(motivo)) p.motivos.push(motivo)
    }
    ;(cfg.cargos || []).forEach((k) => usuarios.filter((u) => u.ativo !== false && casaCargo(u, norm(k))).forEach((u) => add(u.email, u.nome, nomeCargo(k))))
    const sit = (cfg.situacoes || []).map(norm)
    if (sit.length) irmaos.filter((i) => sit.includes(norm(i.situacao))).forEach((i) => add(i.email, i.nome, cap(norm(i.situacao))))
    if (cfg.solicitante && solicitanteEmail) add(solicitanteEmail, solicitanteEmail, 'Quem lançou')
    // só irmãos regulares (ativos) e licenciados recebem
    const ok = new Set(irmaos.filter((i) => ['regular', 'licenciado'].includes(norm(i.situacao)) && i.email).map((i) => String(i.email).toLowerCase()))
    return [...mapa.values()].filter((p) => ok.has(p.email)).sort((a, b) => a.nome.localeCompare(b.nome))
  }, [usuarios, irmaos, resumo])

  const porPessoa = useMemo(() => {
    const mapa = new Map()
    cfgs.filter((c) => c.ativo).forEach((c) => destinatarios(c).forEach((p) => {
      if (!mapa.has(p.email)) mapa.set(p.email, { ...p, avisos: [] })
      mapa.get(p.email).avisos.push(c.nome)
    }))
    return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome))
  }, [cfgs, destinatarios])

  const semEmail = useMemo(() => irmaos.filter((i) => !i.email && SITUACOES_PADRAO.includes(norm(i.situacao))), [irmaos])

  async function gravar(tipo, campos) {
    setSalvando(true)
    const { data, error } = await supabase.from('notificacoes_config')
      .update({ ...campos, updated_at: new Date().toISOString() }).eq('tipo', tipo).select()
    setSalvando(false)
    if (error || !data?.length) { showError('Não foi possível salvar. Verifique a permissão de gerenciar usuários.'); return false }
    setCfgs((l) => l.map((c) => (c.tipo === tipo ? { ...c, ...data[0] } : c)))
    return true
  }
  async function alternar(c) { if (await gravar(c.tipo, { ativo: !c.ativo })) showSuccess(`${c.nome}: ${!c.ativo ? 'ativado' : 'desativado'}`) }
  async function salvarEdicao() {
    const campos = { cargos: edit.cargos, situacoes: edit.situacoes, solicitante: edit.solicitante }
    if (edit.horario != null) {
      if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(edit.horario)) { showError('Informe o horário no formato 09:00.'); return }
      campos.horario = edit.horario
      campos.quando = edit.horario
    }
    if (edit.opcoes_dias) campos.dias_antes = [...edit.dias_antes].sort((a, b) => b - a)
    if (edit.dias_apos != null) {
      const n = parseInt(edit.dias_apos, 10)
      if (Number.isNaN(n) || n < 1 || n > 60) { showError('Dias após o vencimento: de 1 a 60.'); return }
      campos.dias_apos = n
      campos.repetir_apos = !!edit.repetir_apos
    }
    if (edit.tipo === 'licencas_vencendo') campos.proprio_irmao = !!edit.proprio_irmao
    if (await gravar(edit.tipo, campos)) { showSuccess('Aviso salvo'); setEdit(null) }
  }
  const alt = (lista, v) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v])

  const BRD = 'var(--color-border, rgba(128,128,128,.35))'
  const card = { border: `1px solid ${BRD}`, borderRadius: 10, padding: mobile ? '0.7rem' : '0.9rem 1rem', background: 'var(--color-bg-card, transparent)' }
  const chip = (on) => ({ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.35rem 0.7rem', minHeight: mobile ? '2.4rem' : '2rem', borderRadius: 999, fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', border: `1px solid ${on ? 'var(--color-accent)' : BRD}`, background: on ? 'var(--color-accent)' : 'transparent', color: on ? '#fff' : 'inherit' })
  const tag = { fontSize: '0.72rem', padding: '0.15rem 0.5rem', borderRadius: 999, border: `1px solid ${BRD}`, opacity: 0.9 }
  const btn = { minHeight: mobile ? '2.5rem' : '2.1rem', padding: '0 0.9rem', borderRadius: 8, fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', border: `1px solid ${BRD}`, background: 'transparent', color: 'inherit' }

  if (carregando) return <div style={{ padding: '1rem', opacity: 0.7 }}>Carregando avisos…</div>
  if (erro) return <div style={{ ...card, color: '#d97706' }}>{erro}</div>

  const rotulo = (c) => [
    ...(c.cargos || []).map(nomeCargo),
    ...(c.situacoes || []).map((s) => `Irmãos ${norm(s)}s`),
    ...(c.solicitante ? ['Só quem lançou'] : []),
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {[['aviso', '🔔 Por aviso'], ['pessoa', '👤 Por pessoa']].map(([k, t]) => (
          <button key={k} type="button" onClick={() => setVisao(k)} style={{ ...chip(visao === k), flex: mobile ? 1 : 'none', justifyContent: 'center' }}>{t}</button>
        ))}
        <button type="button" onClick={carregar} style={{ ...btn, marginLeft: mobile ? 0 : 'auto' }}>↻ Atualizar</button>
      </div>

      {!resumoOk && <div style={{ ...card, fontSize: '0.8rem', color: '#d97706' }}>Não foi possível ler os aparelhos cadastrados (função push_resumo). Execute o SQL de avisos.</div>}

      {visao === 'aviso' && cfgs.map((c) => {
        const pessoas = destinatarios(c)
        const comAp = pessoas.filter((p) => p.aparelhos > 0).length
        const lg = logs[c.tipo]
        const editando = edit?.tipo === c.tipo
        const lista = editando ? destinatarios(edit) : pessoas
        return (
          <div key={c.tipo} style={{ ...card, opacity: c.ativo ? 1 : 0.65 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800 }}>{c.nome}</div>
                <div style={{ fontSize: '0.78rem', opacity: 0.75 }}>⏰ {resumoQuando(c)}{c.descricao ? ` · ${c.descricao}` : ''}</div>
              </div>
              <button type="button" onClick={() => alternar(c)} disabled={salvando} style={{ ...chip(c.ativo), flexShrink: 0 }}>{c.ativo ? 'Ativo' : 'Desligado'}</button>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '0.5rem 0' }}>
              {rotulo(c).map((r) => <span key={r} style={tag}>{r}</span>)}
              {!rotulo(c).length && <span style={{ ...tag, color: '#d97706' }}>Ninguém selecionado</span>}
            </div>
            <div style={{ fontSize: '0.78rem', opacity: 0.8 }}>
              {c.solicitante && !c.cargos?.length && !c.situacoes?.length ? 'Quem lançou a visita' : `${pessoas.length} pessoa(s) · ${comAp} com aparelho`}
              {lg ? ` · último envio ${fmt(lg.created_at)}${typeof lg.enviados === 'number' ? ` (${lg.enviados} aparelho(s))` : ''}` : ' · sem envios registrados'}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              {!(c.solicitante && !c.cargos?.length && !c.situacoes?.length) && (
                <button type="button" style={btn} onClick={() => setAberto(aberto === c.tipo ? null : c.tipo)}>{aberto === c.tipo ? 'Ocultar quem recebe' : 'Ver quem recebe'}</button>
              )}
              {!SEM_PAINEL.includes(c.tipo) && (
                <button type="button" style={{ ...btn, borderColor: 'var(--color-accent)' }} onClick={() => { setAberto(null); setEdit(editando ? null : { tipo: c.tipo, cargos: c.cargos || [], situacoes: c.situacoes || [], solicitante: !!c.solicitante, horario: c.horario ?? null, opcoes_dias: c.opcoes_dias || null, dias_antes: c.dias_antes || [], dias_apos: c.dias_apos ?? null, repetir_apos: !!c.repetir_apos, proprio_irmao: c.proprio_irmao !== false, diaNovo: '', verNomes: false }) }}>
                  {editando ? 'Cancelar' : '✎ Quem recebe e quando'}
                </button>
              )}
            </div>

            {editando && (() => {
              const quadro = QUADRO.includes(c.tipo)
              const cargosTipo = quadro ? ['administrador'] : (CARGOS_POR_TIPO[c.tipo] || CARGOS.map(([k]) => k))
              const sub = { fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', opacity: 0.7, margin: '0 0 6px' }
              const caixa = { ...btn, fontWeight: 700, padding: '0 0.5rem' }
              const txt = TEXTOS[c.tipo] || {}
              return (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${BRD}`, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div>
                    <p style={sub}>1 · Quem recebe</p>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {cargosTipo.map((k) => <button key={k} type="button" style={chip(edit.cargos.includes(k))} onClick={() => setEdit({ ...edit, cargos: alt(edit.cargos, k) })}>{nomeCargo(k)}</button>)}
                      {quadro && SITUACOES_PADRAO.map((s) => <button key={s} type="button" style={chip(edit.situacoes.map(norm).includes(s))} onClick={() => setEdit({ ...edit, situacoes: alt(edit.situacoes.map(norm), s) })}>{s === 'regular' ? 'Regulares' : 'Licenciados'}</button>)}
                    </div>
                    {c.tipo === 'licencas_vencendo' && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', marginTop: 6 }}>
                        <input type="checkbox" checked={edit.proprio_irmao} onChange={(e) => setEdit({ ...edit, proprio_irmao: e.target.checked })} style={{ width: 18, height: 18 }} /> e o próprio irmão
                      </label>
                    )}
                  </div>
                  <div>
                    <p style={sub}>2 · Quando</p>
                    {edit.horario == null && <div style={{ fontSize: '0.8rem', opacity: 0.75 }}>Na hora em que acontece (nada a escolher).</div>}
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: '0.8rem' }}>
                      {edit.horario != null && (<>⏰ <input type="time" value={edit.horario} onChange={(e) => setEdit({ ...edit, horario: e.target.value })} style={caixa} />{!edit.opcoes_dias && edit.dias_apos == null && <span>todo dia</span>}</>)}
                      {edit.opcoes_dias && (<>
                        <span style={{ marginLeft: 6 }}>{txt.antes || 'Antes:'}</span>
                        {[...edit.dias_antes].sort((a, b) => b - a).map((d) => (
                          <button key={d} type="button" title="Tirar" style={chip(true)} onClick={() => setEdit({ ...edit, dias_antes: edit.dias_antes.filter((x) => x !== d) })}>{d === 0 ? 'no dia' : `${d} dia${d > 1 ? 's' : ''}`} ✕</button>
                        ))}
                        <input type="number" min={0} max={90} value={edit.diaNovo} placeholder="+ outro" onChange={(e) => setEdit({ ...edit, diaNovo: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
                          onBlur={() => {
                            if (edit.diaNovo === '') return
                            const n = parseInt(edit.diaNovo, 10)
                            if (Number.isNaN(n) || n < 0 || n > 90) { showError('Informe de 0 a 90 dias (0 = no dia).'); return }
                            setEdit({ ...edit, dias_antes: [...new Set([...edit.dias_antes, n])], diaNovo: '' })
                          }} style={{ ...caixa, width: 86, fontWeight: 600 }} />
                      </>)}
                    </div>
                    {edit.dias_apos != null && (
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: '0.8rem', marginTop: 8 }}>
                        {txt.apos || 'Depois do vencimento:'}
                        <input type="number" min={1} max={60} value={edit.dias_apos} onChange={(e) => setEdit({ ...edit, dias_apos: e.target.value })} style={{ ...caixa, width: 64 }} />
                        dias depois
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 6 }}>
                          <input type="checkbox" checked={edit.repetir_apos} onChange={(e) => setEdit({ ...edit, repetir_apos: e.target.checked })} style={{ width: 18, height: 18 }} />
                          {txt.repetir || 'repetir'} (a cada {edit.dias_apos || 'N'} dias)
                        </label>
                      </div>
                    )}
                  </div>
                  <div style={{ background: 'rgba(128,128,128,.12)', borderRadius: 8, padding: '0.45rem 0.65rem', fontSize: '0.8rem' }}>
                    📋 Vai para <b>{lista.length} {lista.length === 1 ? 'pessoa' : 'pessoas'}</b> ({lista.filter((p) => p.aparelhos > 0).length} com celular){c.tipo === 'licencas_vencendo' && edit.proprio_irmao ? ' + o irmão da licença' : ''}
                    {lista.length > 0 && <> · <button type="button" onClick={() => setEdit({ ...edit, verNomes: !edit.verNomes })} style={{ background: 'none', border: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: 'inherit' }}>{edit.verNomes ? 'ocultar nomes' : 'ver nomes'}</button></>}
                    {edit.verNomes && <div style={{ marginTop: 6, opacity: 0.85 }}>{lista.map((p) => p.nome).join(', ')}</div>}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr 1fr' : 'auto auto', gap: 8, justifyContent: 'start' }}>
                    <button type="button" style={{ ...btn, background: 'var(--color-accent)', color: '#fff', borderColor: 'var(--color-accent)' }} disabled={salvando} onClick={salvarEdicao}>{salvando ? 'Salvando…' : 'Salvar'}</button>
                    <button type="button" style={btn} onClick={() => setEdit(null)}>Cancelar</button>
                  </div>
                </div>
              )
            })()}

            {aberto === c.tipo && !editando && (
              <div style={{ marginTop: 10, borderTop: `1px solid ${BRD}`, paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 320, overflowY: 'auto' }}>
                {pessoas.length === 0 && <div style={{ opacity: 0.7, fontSize: '0.8rem' }}>Ninguém recebe este aviso.</div>}
                {pessoas.map((p) => (
                  <div key={p.email} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.82rem' }}>
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nome} <span style={{ opacity: 0.6 }}>· {p.motivos.join(', ')}</span></span>
                    <span style={{ flexShrink: 0, color: p.aparelhos ? '#16a34a' : '#d97706' }}>{p.aparelhos ? `📱 ${p.aparelhos}` : 'sem aparelho'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}

      {visao === 'pessoa' && (
        <>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem' }}>
            <input type="checkbox" checked={soSemAparelho} onChange={(e) => setSoSemAparelho(e.target.checked)} style={{ width: 18, height: 18 }} /> Mostrar só quem está sem aparelho
          </label>
          {porPessoa.filter((p) => !soSemAparelho || !p.aparelhos).map((p) => (
            <div key={p.email} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <b style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nome}</b>
                <span style={{ flexShrink: 0, fontSize: '0.8rem', color: p.aparelhos ? '#16a34a' : '#d97706' }}>{p.aparelhos ? `📱 ${p.aparelhos} aparelho(s)` : 'sem aparelho'}</span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>{p.avisos.map((a) => <span key={a} style={tag}>{a}</span>)}</div>
            </div>
          ))}
          {!porPessoa.length && <div style={{ opacity: 0.7 }}>Ninguém recebe avisos no momento.</div>}
        </>
      )}

      {semEmail.length > 0 && (
        <div style={{ ...card, fontSize: '0.8rem', color: '#d97706' }}>
          {semEmail.length} irmão(s) regular/licenciado sem e-mail cadastrado (não recebem avisos): {semEmail.slice(0, 8).map((i) => i.nome).join(', ')}{semEmail.length > 8 ? '…' : ''}
        </div>
      )}
      <div style={{ fontSize: '0.72rem', opacity: 0.6 }}>Prazos e horários se ajustam em "Quem recebe e quando" (visitas saem na hora). Só recebe quem ativou as notificações no próprio celular.</div>
    </div>
  )
}
