import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { supabase } from '../supabaseClient';

// ════════════════════════════════════════════════════════════════════════
// RECEPÇÃO DA SESSÃO — tela para tablet (8,5" / 10,2" / 12,5")
// - gera o link/QR Code da sessão para os visitantes se cadastrarem
// - Chanceler, VM ou admin confirmam (vai para os visitantes da sessão) ou excluem
// Tudo em "em" → o botão de tamanho escala textos, botões e a área de toque.
// ════════════════════════════════════════════════════════════════════════

const TAMANHOS = {
  '8.5':  { rotulo: '8,5"',  fs: 15, min: 17 },
  '10.2': { rotulo: '10,2"', fs: 17, min: 19 },
  '12.5': { rotulo: '12,5"', fs: 20, min: 22 },
  auto:   { rotulo: 'Auto',  fs: 16, min: 18 },
};
const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hora = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export default function RecepcaoSessao({ sessaoId, onVoltar }) {
  const [tamanho, setTamanho] = useState(() => { try { return localStorage.getItem('recepcao_tamanho') || 'auto'; } catch { return 'auto'; } });
  const [sessao, setSessao] = useState(null);
  const [link, setLink] = useState(null);
  const [lista, setLista] = useState([]);
  const [lojas, setLojas] = useState([]);
  const [podeGerir, setPodeGerir] = useState(false);
  const [aba, setAba] = useState('pendente');
  const [busca, setBusca] = useState('');
  const [qr, setQr] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(null);
  const [vinculo, setVinculo] = useState({});      // id -> loja_id escolhida
  const [autor, setAutor] = useState({});          // id -> { on, cargo }
  const [mostrarLink, setMostrarLink] = useState(true);
  const alvo = useRef(null);

  const T = TAMANHOS[tamanho] || TAMANHOS.auto;
  const trocarTamanho = (k) => { setTamanho(k); try { localStorage.setItem('recepcao_tamanho', k); } catch { /* sem storage */ } };

  const urlLink = link?.ativo && link?.token ? `${window.location.origin}/?visita=${link.token}` : '';

  const carregar = async () => {
    const [{ data: lk }, { data: pend }] = await Promise.all([
      supabase.from('sessao_link_visitas').select('*').eq('sessao_id', sessaoId).maybeSingle(),
      supabase.from('visitas_pendentes').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: true }),
    ]);
    setLink(lk || null);
    setLista(pend || []);
  };

  useEffect(() => {
    (async () => {
      const { data: s } = await supabase.from('sessoes_presenca').select('id, data_sessao').eq('id', sessaoId).maybeSingle();
      setSessao(s);
      const { data: ls } = await supabase.from('lojas_visitantes').select('*').eq('ativa', true).order('nome');
      setLojas((ls || []).filter(l => !l.eh_potencia));
      const { data: pg } = await supabase.rpc('recepcao_pode_gerir');
      setPodeGerir(!!pg);
      carregar();
    })();
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 6000);
    return () => clearInterval(t);
  }, [sessaoId]);

  useEffect(() => {
    if (!urlLink) { setQr(''); return; }
    QRCode.toDataURL(urlLink, { width: 560, margin: 1, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr(''));
  }, [urlLink]);

  const aviso = (t) => { setMsg(t); setTimeout(() => setMsg(''), 3500); };

  const gerarLink = async () => {
    if (link?.ativo && !window.confirm('Gerar um NOVO link? O link/QR Code atual deixa de funcionar.')) return;
    const { error } = await supabase.rpc('visita_link_gerar', { p_sessao_id: String(sessaoId) });
    if (error) { aviso('❌ ' + error.message); return; }
    carregar();
  };
  const desativarLink = async () => {
    if (!window.confirm('Desativar o link? Novos cadastros deixam de ser aceitos.')) return;
    const { error } = await supabase.rpc('visita_link_desativar', { p_sessao_id: String(sessaoId) });
    if (error) { aviso('❌ ' + error.message); return; }
    carregar();
  };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(urlLink); aviso('🔗 Link copiado!'); }
    catch { window.prompt('Copie o link:', urlLink); }
  };

  const confirmar = async (v) => {
    setOcupado(v.id);
    const a = autor[v.id] || {};
    const { error } = await supabase.rpc('visita_confirmar', {
      p_id: v.id, p_loja_id: vinculo[v.id] ? String(vinculo[v.id]) : null,
      p_autoridade: !!a.on, p_cargo: a.on ? (a.cargo || '') : null,
    });
    setOcupado(null);
    if (error) { aviso('❌ ' + error.message); return; }
    aviso(`✅ ${v.nome} confirmado`);
    carregar();
  };
  const excluir = async (v) => {
    if (!window.confirm(`Excluir o cadastro de "${v.nome}"?`)) return;
    setOcupado(v.id);
    const { error } = await supabase.rpc('visita_excluir', { p_id: v.id });
    setOcupado(null);
    if (error) { aviso('❌ ' + error.message); return; }
    carregar();
  };
  const confirmarTodos = async () => {
    const n = lista.filter(x => x.status === 'pendente').length;
    if (!n || !window.confirm(`Confirmar os ${n} cadastros pendentes?`)) return;
    const { error } = await supabase.rpc('visita_confirmar_todos', { p_sessao_id: String(sessaoId) });
    if (error) { aviso('❌ ' + error.message); return; }
    aviso(`✅ ${n} confirmados`);
    carregar();
  };

  const tela = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await (alvo.current || document.documentElement).requestFullscreen();
    } catch { /* navegador sem tela cheia */ }
  };

  const pend = lista.filter(x => x.status === 'pendente');
  const conf = lista.filter(x => x.status === 'confirmado');
  const q = semAcento(busca).trim();
  const visiveis = useMemo(
    () => (aba === 'pendente' ? pend : conf).filter(x => !q || semAcento(`${x.nome} ${x.nome_loja} ${x.oriente}`).includes(q)),
    [lista, aba, q]
  );

  const btn = (cor, extra = {}) => ({ padding: '0.7em 1.1em', borderRadius: '0.7em', border: 'none', background: cor, color: '#fff', fontWeight: 800, fontSize: '1em', cursor: 'pointer', minHeight: '2.8em', ...extra });
  const suave = { padding: '0.55em 0.9em', borderRadius: '0.7em', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)', fontWeight: 700, fontSize: '0.9em', cursor: 'pointer', minHeight: '2.6em' };
  const campo = { padding: '0.6em 0.8em', borderRadius: '0.6em', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)', fontSize: '0.95em', outline: 'none', boxSizing: 'border-box' };

  return (
    <div ref={alvo} style={{ fontSize: `${T.fs}px`, color: 'var(--color-text)', background: 'var(--color-bg)', minHeight: '100%', padding: '0.5em' }}>
      {/* Barra superior */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6em', alignItems: 'center', marginBottom: '0.8em' }}>
        <button type="button" onClick={onVoltar} style={suave}>← Voltar</button>
        <div style={{ flex: 1, minWidth: '12em' }}>
          <div style={{ fontSize: '1.2em', fontWeight: 800 }}>📲 Recepção da Sessão</div>
          <div style={{ fontSize: '0.85em', color: 'var(--color-text-muted)' }}>{sessao?.data_sessao ? `Sessão de ${fmtData(sessao.data_sessao)}` : ''}</div>
        </div>
        <div style={{ display: 'flex', gap: '0.3em', alignItems: 'center', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: '0.8em', padding: '0.25em' }} title="Tamanho da tela do tablet">
          <span style={{ fontSize: '0.75em', color: 'var(--color-text-muted)', padding: '0 0.4em' }}>Tela</span>
          {Object.entries(TAMANHOS).map(([k, t]) => (
            <button key={k} type="button" onClick={() => trocarTamanho(k)}
              style={{ padding: '0.45em 0.8em', borderRadius: '0.6em', border: 'none', fontWeight: 800, fontSize: '0.85em', cursor: 'pointer', minHeight: '2.4em',
                background: tamanho === k ? 'var(--color-accent)' : 'transparent', color: tamanho === k ? '#fff' : 'var(--color-text)' }}>{t.rotulo}</button>
          ))}
        </div>
        <button type="button" onClick={tela} style={suave}>⛶ Tela cheia</button>
      </div>

      {msg && <div style={{ marginBottom: '0.7em', padding: '0.7em 1em', borderRadius: '0.7em', background: 'var(--color-surface)', border: '1px solid var(--color-accent)', fontWeight: 700 }}>{msg}</div>}

      {/* Link e QR Code */}
      {podeGerir && (
        <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderTop: '3px solid #d4a017', borderRadius: '0.9em', padding: '0.8em 1em', marginBottom: '0.9em' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6em', flexWrap: 'wrap' }}>
            <div style={{ fontWeight: 800, flex: 1 }}>🔗 Link para os visitantes se cadastrarem</div>
            {urlLink && <button type="button" onClick={() => setMostrarLink(v => !v)} style={suave}>{mostrarLink ? 'Ocultar QR' : 'Mostrar QR'}</button>}
          </div>
          {!urlLink ? (
            <div style={{ marginTop: '0.6em' }}>
              <p style={{ margin: '0 0 0.6em', fontSize: '0.9em', color: 'var(--color-text-muted)' }}>
                {link && !link.ativo ? 'O link desta sessão está desativado.' : 'Ainda não há link para esta sessão.'}
              </p>
              <button type="button" onClick={gerarLink} style={btn('var(--color-accent)')}>➕ Gerar link da sessão</button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '1em', flexWrap: 'wrap', marginTop: '0.7em', alignItems: 'center' }}>
              {mostrarLink && qr && <img src={qr} alt="QR Code do link" style={{ width: '11em', height: '11em', background: '#fff', borderRadius: '0.6em', padding: '0.3em' }} />}
              <div style={{ flex: 1, minWidth: '14em' }}>
                <div style={{ fontSize: '0.85em', wordBreak: 'break-all', padding: '0.6em 0.8em', background: 'var(--color-surface-2)', borderRadius: '0.6em', border: '1px solid var(--color-border)' }}>{urlLink}</div>
                {link?.expira_em && <div style={{ fontSize: '0.78em', color: 'var(--color-text-muted)', marginTop: '0.4em' }}>Válido até {new Date(link.expira_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>}
                <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap', marginTop: '0.6em' }}>
                  <button type="button" onClick={copiar} style={btn('var(--color-accent)')}>📋 Copiar link</button>
                  <button type="button" onClick={gerarLink} style={suave}>🔄 Gerar novo</button>
                  <button type="button" onClick={desativarLink} style={{ ...suave, color: '#ef4444', borderColor: 'rgba(239,68,68,0.5)' }}>⛔ Desativar</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Contadores e abas */}
      <div style={{ display: 'flex', gap: '0.6em', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.7em' }}>
        {[['pendente', `⏳ Pendentes (${pend.length})`], ['confirmado', `✅ Confirmados (${conf.length})`]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setAba(k)}
            style={{ padding: '0.65em 1.1em', borderRadius: '0.8em', border: '1px solid var(--color-border)', fontWeight: 800, fontSize: '1em', cursor: 'pointer', minHeight: '2.8em',
              background: aba === k ? (k === 'pendente' ? '#f59e0b' : '#10b981') : 'var(--color-surface)', color: aba === k ? '#fff' : 'var(--color-text)' }}>{l}</button>
        ))}
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="🔍 Buscar nome ou Loja…" style={{ ...campo, flex: 1, minWidth: '11em' }} />
        {podeGerir && aba === 'pendente' && pend.length > 0 && (
          <button type="button" onClick={confirmarTodos} style={btn('#10b981')}>✅ Confirmar todos</button>
        )}
      </div>

      {!podeGerir && (
        <p style={{ fontSize: '0.85em', color: 'var(--color-text-muted)', margin: '0 0 0.7em' }}>Somente o Chanceler, o Venerável Mestre ou o administrador podem confirmar ou excluir.</p>
      )}

      {/* Cartões */}
      {visiveis.length === 0 ? (
        <div style={{ padding: '2em 1em', textAlign: 'center', color: 'var(--color-text-muted)', background: 'var(--color-surface)', border: '1px dashed var(--color-border)', borderRadius: '0.9em' }}>
          {aba === 'pendente' ? 'Nenhum cadastro aguardando confirmação.' : 'Nenhum visitante confirmado por aqui ainda.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${T.min}em, 1fr))`, gap: '0.7em' }}>
          {visiveis.map(v => {
            const a = autor[v.id] || {};
            return (
              <div key={v.id} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderLeft: `4px solid ${v.status === 'pendente' ? '#f59e0b' : '#10b981'}`, borderRadius: '0.9em', padding: '0.8em 0.9em', display: 'flex', flexDirection: 'column', gap: '0.4em' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5em', alignItems: 'baseline' }}>
                  <div style={{ fontSize: '1.15em', fontWeight: 800, lineHeight: 1.2 }}>{v.nome}</div>
                  <div style={{ fontSize: '0.72em', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>{hora(v.created_at)}</div>
                </div>
                <div style={{ fontSize: '0.9em', color: 'var(--color-text-muted)' }}>
                  {v.nome_loja} • {v.oriente}
                  {!v.loja_id && v.status === 'pendente' && <span style={{ marginLeft: '0.5em', fontSize: '0.8em', color: '#f59e0b', fontWeight: 800 }}>Loja não cadastrada</span>}
                </div>

                {podeGerir && v.status === 'pendente' && (<>
                  {!v.loja_id && (
                    <select value={vinculo[v.id] || ''} onChange={e => setVinculo({ ...vinculo, [v.id]: e.target.value })} style={campo}>
                      <option value="">Vincular a uma Loja cadastrada (opcional)</option>
                      {lojas.map(l => <option key={l.id} value={l.id}>{`${l.prefixo || 'ARLS'} ${l.nome} – ${l.oriente}`}</option>)}
                    </select>
                  )}
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5em', fontSize: '0.88em', cursor: 'pointer', minHeight: '2.2em' }}>
                    <input type="checkbox" checked={!!a.on} onChange={e => setAutor({ ...autor, [v.id]: { ...a, on: e.target.checked } })} style={{ width: '1.2em', height: '1.2em' }} />
                    🎖️ Autoridade da Potência
                  </label>
                  {a.on && <input value={a.cargo || ''} onChange={e => setAutor({ ...autor, [v.id]: { ...a, cargo: e.target.value } })} placeholder="Cargo (ex.: Grão-Mestre)" style={{ ...campo, borderColor: '#d4a017' }} />}
                  <div style={{ display: 'flex', gap: '0.5em', marginTop: '0.2em' }}>
                    <button type="button" disabled={ocupado === v.id} onClick={() => confirmar(v)} style={btn('#10b981', { flex: 2, opacity: ocupado === v.id ? 0.6 : 1 })}>✅ Confirmar</button>
                    <button type="button" disabled={ocupado === v.id} onClick={() => excluir(v)} style={btn('#ef4444', { flex: 1, opacity: ocupado === v.id ? 0.6 : 1 })}>❌</button>
                  </div>
                </>)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
