import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { supabase } from '../supabaseClient';
import { calcularElegiveis } from '../utils/elegiveisSessao';

// ════════════════════════════════════════════════════════════════════════
// RECEPÇÃO DA SESSÃO — tela para o TABLET (8,5" / 10,2" / 12,5")
// Tela principal = os irmãos tocam no próprio nome e registram a presença.
// Janelas (modais): QR de presença, Visitantes (link + confirmação) e
// Presenças à distância (QR) para confirmar depois.
// Tudo em "em" → o botão de tamanho escala textos, botões e área de toque.
// ════════════════════════════════════════════════════════════════════════

const TAMANHOS = {
  '8.5':  { rotulo: '8,5"',  fs: 15, min: 14 },
  '10.2': { rotulo: '10,2"', fs: 17, min: 15 },
  '12.5': { rotulo: '12,5"', fs: 20, min: 16 },
  auto:   { rotulo: 'Auto',  fs: 16, min: 15 },
};
const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hora = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const iniciais = (n) => String(n || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();

function Janela({ titulo, onFechar, largura = '44em', children }) {
  return (
    <div onClick={onFechar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0.8em' }}>
      <div onClick={e => e.stopPropagation()}
        style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderTop: '3px solid #d4a017', borderRadius: '1em', width: '100%', maxWidth: largura, maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6em', padding: '0.8em 1em', borderBottom: '1px solid var(--color-border)' }}>
          <div style={{ flex: 1, fontSize: '1.1em', fontWeight: 800 }}>{titulo}</div>
          <button type="button" onClick={onFechar} aria-label="Fechar"
            style={{ width: '2.4em', height: '2.4em', borderRadius: '0.6em', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)', fontSize: '1em', fontWeight: 800, cursor: 'pointer' }}>✕</button>
        </div>
        <div style={{ padding: '1em', overflowY: 'auto' }}>{children}</div>
      </div>
    </div>
  );
}

export default function RecepcaoSessao({ sessaoId, onVoltar }) {
  const [tamanho, setTamanho] = useState(() => { try { return localStorage.getItem('recepcao_tamanho') || 'auto'; } catch { return 'auto'; } });
  const [sessao, setSessao] = useState(null);
  const [elegiveis, setElegiveis] = useState([]);
  const [presentes, setPresentes] = useState(new Set());      // membro_id com presença confirmada
  const [qrPend, setQrPend] = useState([]);                   // presencas_qr (todas)
  const [visitas, setVisitas] = useState([]);                 // visitas_pendentes
  const [totVisitantes, setTotVisitantes] = useState(0);
  const [linkVis, setLinkVis] = useState(null);
  const [linkPres, setLinkPres] = useState(null);
  const [lojas, setLojas] = useState([]);
  const [podeGerir, setPodeGerir] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [filtro, setFiltro] = useState('faltam');
  const [busca, setBusca] = useState('');
  const [janela, setJanela] = useState(null);                 // 'qr' | 'visitantes' | 'distancia'
  const [alvoPresenca, setAlvoPresenca] = useState(null);     // irmão tocado no tablet
  const [qrImg, setQrImg] = useState({ pres: '', vis: '' });
  const [abaVis, setAbaVis] = useState('pendente');
  const [abaDist, setAbaDist] = useState('pendente');
  const [vinculo, setVinculo] = useState({});
  const [autor, setAutor] = useState({});
  const [ocupado, setOcupado] = useState(null);
  const [msg, setMsg] = useState('');
  const alvo = useRef(null);

  const T = TAMANHOS[tamanho] || TAMANHOS.auto;
  const trocarTamanho = (k) => { setTamanho(k); try { localStorage.setItem('recepcao_tamanho', k); } catch { /* sem storage */ } };
  const aviso = (t) => { setMsg(t); setTimeout(() => setMsg(''), 3500); };

  const urlPres = linkPres?.ativo && linkPres?.token ? `${window.location.origin}/?presenca=${linkPres.token}` : '';
  const urlVis = linkVis?.ativo && linkVis?.token ? `${window.location.origin}/?visita=${linkVis.token}` : '';

  // ── carga que muda durante a sessão ──
  const carregarDinamico = async () => {
    const [reg, qp, vp, vs, lv, lp] = await Promise.all([
      supabase.from('registros_presenca').select('membro_id, presente').eq('sessao_id', sessaoId),
      supabase.from('presencas_qr').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: true }),
      supabase.from('visitas_pendentes').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: true }),
      supabase.from('visitantes_sessao').select('id', { count: 'exact', head: true }).eq('sessao_id', sessaoId),
      supabase.from('sessao_link_visitas').select('*').eq('sessao_id', sessaoId).maybeSingle(),
      supabase.from('sessao_presenca_qr').select('*').eq('sessao_id', sessaoId).maybeSingle(),
    ]);
    setPresentes(new Set((reg.data || []).filter(r => r.presente).map(r => String(r.membro_id))));
    setQrPend(qp.data || []);
    setVisitas(vp.data || []);
    setTotVisitantes(vs.count || 0);
    setLinkVis(lv.data || null);
    setLinkPres(lp.data || null);
  };

  // ── carga única: sessão + irmãos elegíveis ──
  useEffect(() => {
    (async () => {
      const { data: s } = await supabase.from('sessoes_presenca')
        .select('*, graus_sessao:grau_sessao_id (id, nome, grau_minimo_requerido)').eq('id', sessaoId).maybeSingle();
      setSessao(s);
      if (s) {
        const [{ data: hist }, { data: irm }] = await Promise.all([
          supabase.from('historico_situacoes').select('*').in('status', ['ativa', 'vencida']),
          supabase.from('irmaos')
            .select('id, nome, cim, foto_url, situacao, data_nascimento, data_iniciacao, data_elevacao, data_exaltacao, mestre_instalado, data_instalacao, data_licenca, data_desligamento, data_falecimento, data_ingresso_loja')
            .eq('status', 'ativo').order('nome'),
        ]);
        setElegiveis(calcularElegiveis(s, irm || [], hist || []));
      }
      const { data: ls } = await supabase.from('lojas_visitantes').select('*').eq('ativa', true).order('nome');
      setLojas((ls || []).filter(l => !l.eh_potencia));
      const { data: pg } = await supabase.rpc('recepcao_pode_gerir');
      setPodeGerir(!!pg);
      await carregarDinamico();
      setCarregando(false);
    })();
    const t = setInterval(() => { if (!document.hidden) carregarDinamico(); }, 6000);
    return () => clearInterval(t);
  }, [sessaoId]);

  // QR Codes (imagens) das duas ligações
  useEffect(() => {
    const gerar = (u) => (u ? QRCode.toDataURL(u, { width: 640, margin: 1, errorCorrectionLevel: 'M' }).catch(() => '') : Promise.resolve(''));
    Promise.all([gerar(urlPres), gerar(urlVis)]).then(([pres, vis]) => setQrImg({ pres, vis }));
  }, [urlPres, urlVis]);

  // ── números ──
  const mapaQr = useMemo(() => {
    const m = {};
    qrPend.filter(x => x.status === 'pendente').forEach(x => { m[String(x.membro_id)] = x; });
    return m;
  }, [qrPend]);
  const nomeDe = (membroId) => elegiveis.find(e => String(e.membro_id) === String(membroId))?.nome_completo || 'Irmão';

  const nElegiveis = elegiveis.length;
  const nPresentes = elegiveis.filter(e => presentes.has(String(e.membro_id))).length;
  const nFaltam = Math.max(0, nElegiveis - nPresentes);
  const pct = nElegiveis ? Math.round((nPresentes / nElegiveis) * 1000) / 10 : 0;
  const distPend = qrPend.filter(x => x.status === 'pendente');
  const visPend = visitas.filter(x => x.status === 'pendente');

  const lista = useMemo(() => {
    const q = semAcento(busca).trim();
    return elegiveis.filter(e => {
      const ok = presentes.has(String(e.membro_id));
      if (filtro === 'faltam' && ok) return false;
      if (filtro === 'presentes' && !ok) return false;
      return !q || semAcento(`${e.nome_completo} ${e.cim || ''}`).includes(q);
    });
  }, [elegiveis, presentes, filtro, busca]);

  // ── ações ──
  const registrarPresenca = async (e) => {
    setOcupado('p' + e.membro_id);
    const pend = mapaQr[String(e.membro_id)];
    let erro;
    if (pend) ({ error: erro } = await supabase.rpc('presenca_qr_confirmar', { p_id: pend.id }));
    else ({ error: erro } = await supabase.from('registros_presenca')
      .upsert([{ sessao_id: sessaoId, membro_id: e.membro_id, presente: true, justificativa: null }], { onConflict: 'sessao_id,membro_id' }));
    setOcupado(null);
    if (erro) { aviso('❌ ' + erro.message); return; }
    setAlvoPresenca(null);
    aviso(`✅ Presença registrada: ${e.nome_completo}`);
    carregarDinamico();
  };
  const removerPresenca = async (e) => {
    if (!window.confirm(`Remover a presença de "${e.nome_completo}"?`)) return;
    setOcupado('p' + e.membro_id);
    const { error } = await supabase.from('registros_presenca')
      .upsert([{ sessao_id: sessaoId, membro_id: e.membro_id, presente: false, justificativa: null }], { onConflict: 'sessao_id,membro_id' });
    setOcupado(null);
    if (error) { aviso('❌ ' + error.message); return; }
    setAlvoPresenca(null);
    carregarDinamico();
  };

  const rpc = async (nome, args, ok) => {
    const { error } = await supabase.rpc(nome, args);
    if (error) { aviso('❌ ' + error.message); return false; }
    if (ok) aviso(ok);
    carregarDinamico();
    return true;
  };
  const gerarQrPresenca = () => {
    if (linkPres?.ativo && !window.confirm('Gerar um NOVO QR? O QR/link atual deixa de funcionar.')) return;
    rpc('presenca_qr_gerar', { p_sessao_id: String(sessaoId) });
  };
  const desativarQrPresenca = () => { if (window.confirm('Desativar o QR de presença?')) rpc('presenca_qr_desativar', { p_sessao_id: String(sessaoId) }); };
  const gerarLinkVisitas = () => {
    if (linkVis?.ativo && !window.confirm('Gerar um NOVO link? O link/QR atual deixa de funcionar.')) return;
    rpc('visita_link_gerar', { p_sessao_id: String(sessaoId) });
  };
  const desativarLinkVisitas = () => { if (window.confirm('Desativar o link de visitantes?')) rpc('visita_link_desativar', { p_sessao_id: String(sessaoId) }); };

  const confirmarDist = async (x) => { setOcupado(x.id); await rpc('presenca_qr_confirmar', { p_id: x.id }, `✅ ${nomeDe(x.membro_id)} confirmado`); setOcupado(null); };
  const excluirDist = async (x) => { if (!window.confirm(`Excluir o registro à distância de "${nomeDe(x.membro_id)}"?`)) return; setOcupado(x.id); await rpc('presenca_qr_excluir', { p_id: x.id }); setOcupado(null); };
  const confirmarTodosDist = async () => {
    if (!distPend.length || !window.confirm(`Confirmar as ${distPend.length} presenças à distância?`)) return;
    rpc('presenca_qr_confirmar_todos', { p_sessao_id: String(sessaoId) }, `✅ ${distPend.length} presenças confirmadas`);
  };

  const confirmarVis = async (v) => {
    setOcupado(v.id);
    const a = autor[v.id] || {};
    await rpc('visita_confirmar', { p_id: v.id, p_loja_id: vinculo[v.id] ? String(vinculo[v.id]) : null, p_autoridade: !!a.on, p_cargo: a.on ? (a.cargo || '') : null }, `✅ ${v.nome} confirmado`);
    setOcupado(null);
  };
  const excluirVis = async (v) => { if (!window.confirm(`Excluir o cadastro de "${v.nome}"?`)) return; setOcupado(v.id); await rpc('visita_excluir', { p_id: v.id }); setOcupado(null); };
  const confirmarTodosVis = async () => {
    if (!visPend.length || !window.confirm(`Confirmar os ${visPend.length} cadastros pendentes?`)) return;
    rpc('visita_confirmar_todos', { p_sessao_id: String(sessaoId) }, `✅ ${visPend.length} confirmados`);
  };

  const copiar = async (u) => { try { await navigator.clipboard.writeText(u); aviso('🔗 Link copiado!'); } catch { window.prompt('Copie o link:', u); } };
  const compartilhar = async (u, titulo) => {
    if (navigator.share) { try { await navigator.share({ title: titulo, text: titulo, url: u }); return; } catch { /* cancelou */ } }
    copiar(u);
  };
  const baixarQr = (img, nome) => { const a = document.createElement('a'); a.href = img; a.download = nome; a.click(); };
  const telaCheia = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await (alvo.current || document.documentElement).requestFullscreen(); } catch { /* sem suporte */ }
  };

  // ── estilos ──
  const btn = (cor, extra = {}) => ({ padding: '0.7em 1.1em', borderRadius: '0.7em', border: 'none', background: cor, color: '#fff', fontWeight: 800, fontSize: '1em', cursor: 'pointer', minHeight: '2.8em', ...extra });
  const suave = (extra = {}) => ({ padding: '0.55em 0.9em', borderRadius: '0.7em', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)', fontWeight: 700, fontSize: '0.9em', cursor: 'pointer', minHeight: '2.6em', ...extra });
  const campo = { padding: '0.6em 0.8em', borderRadius: '0.6em', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)', fontSize: '0.95em', outline: 'none', boxSizing: 'border-box' };
  const badge = (n, cor = '#ef4444') => n > 0 && <span style={{ marginLeft: '0.45em', background: cor, color: '#fff', borderRadius: 999, padding: '0.05em 0.55em', fontSize: '0.8em', fontWeight: 800 }}>{n}</span>;

  const painelLink = (titulo, url, img, nomeArq, onGerar, onDesativar, expira, link) => (
    <div style={{ textAlign: 'center' }}>
      {!url ? (
        <>
          <p style={{ margin: '0 0 0.8em', color: 'var(--color-text-muted)', fontSize: '0.92em' }}>{link && !link.ativo ? 'Desativado.' : 'Ainda não foi gerado para esta sessão.'}</p>
          <button type="button" onClick={onGerar} style={btn('var(--color-accent)')}>➕ Gerar {titulo}</button>
        </>
      ) : (
        <>
          {img && <img src={img} alt={`QR Code — ${titulo}`} style={{ width: 'min(20em, 100%)', background: '#fff', borderRadius: '0.8em', padding: '0.5em' }} />}
          <div style={{ fontSize: '0.8em', wordBreak: 'break-all', margin: '0.7em 0 0.3em', padding: '0.6em 0.8em', background: 'var(--color-surface-2)', borderRadius: '0.6em', border: '1px solid var(--color-border)' }}>{url}</div>
          {expira && <div style={{ fontSize: '0.75em', color: 'var(--color-text-muted)' }}>Válido até {new Date(expira).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>}
          <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.8em' }}>
            <button type="button" onClick={() => compartilhar(url, titulo)} style={btn('var(--color-accent)')}>📤 Compartilhar</button>
            <button type="button" onClick={() => copiar(url)} style={suave()}>📋 Copiar link</button>
            {img && <button type="button" onClick={() => baixarQr(img, nomeArq)} style={suave()}>🖼️ Salvar imagem</button>}
          </div>
          <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.5em' }}>
            <button type="button" onClick={onGerar} style={suave()}>🔄 Gerar novo</button>
            <button type="button" onClick={onDesativar} style={suave({ color: '#ef4444', borderColor: 'rgba(239,68,68,0.5)' })}>⛔ Desativar</button>
          </div>
        </>
      )}
    </div>
  );

  const cartaoStat = (rotulo, valor, cor, sub) => (
    <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderTop: `3px solid ${cor}`, borderRadius: '0.9em', padding: '0.6em 0.8em', minWidth: 0 }}>
      <div style={{ fontSize: '0.7em', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-text-muted)' }}>{rotulo}</div>
      <div style={{ fontSize: '1.9em', fontWeight: 900, lineHeight: 1.1, color: cor }}>{valor}</div>
      {sub && <div style={{ fontSize: '0.72em', color: 'var(--color-text-muted)' }}>{sub}</div>}
    </div>
  );

  return (
    <div ref={alvo} style={{ fontSize: `${T.fs}px`, color: 'var(--color-text)', background: 'var(--color-bg)', minHeight: '100%', padding: '0.5em' }}>
      {/* Barra superior */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5em', alignItems: 'center', marginBottom: '0.7em' }}>
        <button type="button" onClick={onVoltar} style={suave()}>← Voltar</button>
        <div style={{ flex: 1, minWidth: '11em' }}>
          <div style={{ fontSize: '1.2em', fontWeight: 800 }}>📲 Recepção da Sessão</div>
          <div style={{ fontSize: '0.85em', color: 'var(--color-text-muted)' }}>
            {sessao?.data_sessao ? `Sessão de ${fmtData(sessao.data_sessao)}` : ''}{sessao?.graus_sessao?.nome ? ` • ${sessao.graus_sessao.nome}` : ''}
          </div>
        </div>
        {podeGerir && (<>
          <button type="button" onClick={() => setJanela('qr')} style={suave()}>📲 QR de presença</button>
          <button type="button" onClick={() => setJanela('distancia')} style={suave()}>🌐 À distância{badge(distPend.length, '#f59e0b')}</button>
          <button type="button" onClick={() => setJanela('visitantes')} style={suave()}>🧑‍🤝‍🧑 Visitantes{badge(visPend.length, '#f59e0b')}</button>
        </>)}
        <div style={{ display: 'flex', gap: '0.25em', alignItems: 'center', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: '0.8em', padding: '0.2em' }} title="Tamanho da tela do tablet">
          {Object.entries(TAMANHOS).map(([k, t]) => (
            <button key={k} type="button" onClick={() => trocarTamanho(k)}
              style={{ padding: '0.4em 0.7em', borderRadius: '0.6em', border: 'none', fontWeight: 800, fontSize: '0.82em', cursor: 'pointer', minHeight: '2.3em',
                background: tamanho === k ? 'var(--color-accent)' : 'transparent', color: tamanho === k ? '#fff' : 'var(--color-text)' }}>{t.rotulo}</button>
          ))}
        </div>
        <button type="button" onClick={telaCheia} style={suave()}>⛶</button>
      </div>

      {msg && <div style={{ position: 'sticky', top: 4, zIndex: 20, marginBottom: '0.6em', padding: '0.7em 1em', borderRadius: '0.7em', background: 'var(--color-surface)', border: '1px solid var(--color-accent)', fontWeight: 700 }}>{msg}</div>}

      {/* Painel de números */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(8.5em, 1fr))', gap: '0.55em', marginBottom: '0.6em' }}>
        {cartaoStat('Elegíveis', nElegiveis, '#3b82f6', 'irmãos aptos à sessão')}
        {cartaoStat('Presentes', nPresentes, '#10b981', 'presença confirmada')}
        {cartaoStat('Faltam', nFaltam, '#ef4444', 'ainda sem presença')}
        {cartaoStat('Presença', `${String(pct).replace('.', ',')}%`, '#d4a017', `${nPresentes} de ${nElegiveis}`)}
        {cartaoStat('À distância', distPend.length, '#f59e0b', 'aguardando confirmação')}
        {cartaoStat('Visitantes', totVisitantes, '#8b5cf6', visPend.length ? `+${visPend.length} pendente(s)` : 'confirmados')}
      </div>
      <div style={{ height: '0.7em', borderRadius: 999, background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', overflow: 'hidden', marginBottom: '0.8em' }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: 'linear-gradient(90deg,#10b981,#d4a017)', transition: 'width .5s' }} />
      </div>

      {/* Busca e filtros */}
      <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.7em' }}>
        {[['faltam', `Faltam (${nFaltam})`], ['presentes', `Presentes (${nPresentes})`], ['todos', `Todos (${nElegiveis})`]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setFiltro(k)}
            style={{ padding: '0.6em 1em', borderRadius: '0.8em', border: '1px solid var(--color-border)', fontWeight: 800, fontSize: '0.95em', cursor: 'pointer', minHeight: '2.7em',
              background: filtro === k ? (k === 'presentes' ? '#10b981' : k === 'faltam' ? '#f59e0b' : 'var(--color-accent)') : 'var(--color-surface)', color: filtro === k ? '#fff' : 'var(--color-text)' }}>{l}</button>
        ))}
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="🔍 Digite o seu nome…" style={{ ...campo, flex: 1, minWidth: '11em', fontSize: '1.05em', minHeight: '2.7em' }} />
      </div>

      {!podeGerir && !carregando && (
        <p style={{ fontSize: '0.85em', color: 'var(--color-text-muted)', margin: '0 0 0.7em' }}>Este acesso não registra presenças. Entre com o Chanceler, o Venerável Mestre ou o administrador.</p>
      )}

      {/* Irmãos */}
      {carregando ? (
        <div style={{ padding: '2em', textAlign: 'center', color: 'var(--color-text-muted)' }}>Carregando irmãos…</div>
      ) : lista.length === 0 ? (
        <div style={{ padding: '2em 1em', textAlign: 'center', color: 'var(--color-text-muted)', background: 'var(--color-surface)', border: '1px dashed var(--color-border)', borderRadius: '0.9em' }}>
          {filtro === 'faltam' && !busca ? '🎉 Todos os irmãos elegíveis já registraram presença.' : 'Nenhum irmão encontrado.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${T.min}em, 1fr))`, gap: '0.55em' }}>
          {lista.map(e => {
            const ok = presentes.has(String(e.membro_id));
            const dist = !ok && mapaQr[String(e.membro_id)];
            const cor = ok ? '#10b981' : dist ? '#f59e0b' : 'var(--color-border)';
            return (
              <button key={e.membro_id} type="button" disabled={!podeGerir} onClick={() => setAlvoPresenca(e)}
                style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: '0.7em', padding: '0.6em 0.7em', borderRadius: '0.9em', cursor: podeGerir ? 'pointer' : 'default', minHeight: '4.2em',
                  background: ok ? 'rgba(16,185,129,0.12)' : 'var(--color-surface)', border: `1px solid ${cor}`, borderLeft: `4px solid ${cor}`, color: 'var(--color-text)' }}>
                {e.foto_url
                  ? <img src={e.foto_url} alt="" style={{ width: '2.8em', height: '2.8em', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                  : <div style={{ width: '2.8em', height: '2.8em', borderRadius: '50%', background: 'var(--color-surface-3, var(--color-surface-2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, flexShrink: 0 }}>{iniciais(e.nome_completo)}</div>}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '1em', fontWeight: 800, lineHeight: 1.2, wordBreak: 'break-word' }}>{e.nome_completo}</div>
                  <div style={{ fontSize: '0.74em', color: 'var(--color-text-muted)' }}>{e.grau_atual}{e.cim ? ` • CIM ${e.cim}` : ''}</div>
                </div>
                {ok && <span style={{ fontSize: '1.4em' }}>✅</span>}
                {dist && <span style={{ fontSize: '0.72em', fontWeight: 800, color: '#f59e0b', textAlign: 'right' }}>⏳ à<br />distância</span>}
              </button>
            );
          })}
        </div>
      )}

      {/* ── Janela: confirmar a presença do irmão tocado ── */}
      {alvoPresenca && (() => {
        const e = alvoPresenca;
        const ok = presentes.has(String(e.membro_id));
        const dist = mapaQr[String(e.membro_id)];
        return (
          <Janela titulo={ok ? 'Presença já registrada' : 'Registrar presença'} onFechar={() => setAlvoPresenca(null)} largura="30em">
            <div style={{ textAlign: 'center' }}>
              {e.foto_url
                ? <img src={e.foto_url} alt="" style={{ width: '6em', height: '6em', borderRadius: '50%', objectFit: 'cover' }} />
                : <div style={{ width: '6em', height: '6em', margin: '0 auto', borderRadius: '50%', background: 'var(--color-surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2em', fontWeight: 800 }}>{iniciais(e.nome_completo)}</div>}
              <div style={{ fontSize: '1.35em', fontWeight: 900, margin: '0.5em 0 0.1em' }}>{e.nome_completo}</div>
              <div style={{ color: 'var(--color-text-muted)', fontSize: '0.9em' }}>{e.grau_atual}</div>
              {ok ? (
                <>
                  <p style={{ margin: '1em 0', color: '#10b981', fontWeight: 800 }}>✅ A presença deste irmão já está registrada.</p>
                  <div style={{ display: 'flex', gap: '0.5em' }}>
                    <button type="button" onClick={() => setAlvoPresenca(null)} style={btn('var(--color-accent)', { flex: 1 })}>OK</button>
                    <button type="button" onClick={() => removerPresenca(e)} style={suave({ color: '#ef4444', borderColor: 'rgba(239,68,68,0.5)' })}>Remover</button>
                  </div>
                </>
              ) : (
                <>
                  <p style={{ margin: '1em 0', fontWeight: 700 }}>{dist ? 'Registrou à distância. Confirmar a presença agora?' : 'Este é o seu nome? Confirmar a sua presença?'}</p>
                  <div style={{ display: 'flex', gap: '0.5em' }}>
                    <button type="button" disabled={ocupado === 'p' + e.membro_id} onClick={() => registrarPresenca(e)} style={btn('#10b981', { flex: 2, fontSize: '1.15em', minHeight: '3.2em' })}>✅ Confirmar presença</button>
                    <button type="button" onClick={() => setAlvoPresenca(null)} style={suave({ flex: 1 })}>Cancelar</button>
                  </div>
                </>
              )}
            </div>
          </Janela>
        );
      })()}

      {/* ── Janela: QR de presença ── */}
      {janela === 'qr' && (
        <Janela titulo="📲 QR Code de presença da Loja" onFechar={() => setJanela(null)} largura="32em">
          <p style={{ margin: '0 0 0.8em', fontSize: '0.88em', color: 'var(--color-text-muted)', textAlign: 'center' }}>
            O irmão escaneia com a câmera do celular, entra com o login do sistema e a presença fica registrada à distância, aguardando a confirmação da recepção. Pode ser copiado e enviado.
          </p>
          {painelLink('QR de presença', urlPres, qrImg.pres, `qr-presenca-${String(sessao?.data_sessao || '').substring(0, 10)}.png`, gerarQrPresenca, desativarQrPresenca, linkPres?.expira_em, linkPres)}
        </Janela>
      )}

      {/* ── Janela: presenças à distância ── */}
      {janela === 'distancia' && (
        <Janela titulo="🌐 Presenças à distância (QR)" onFechar={() => setJanela(null)}>
          <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap', marginBottom: '0.7em' }}>
            {[['pendente', `Aguardando (${distPend.length})`], ['confirmado', `Confirmados (${qrPend.filter(x => x.status === 'confirmado').length})`]].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setAbaDist(k)}
                style={{ padding: '0.55em 1em', borderRadius: '0.7em', border: '1px solid var(--color-border)', fontWeight: 800, fontSize: '0.92em', cursor: 'pointer', background: abaDist === k ? (k === 'pendente' ? '#f59e0b' : '#10b981') : 'var(--color-surface-2)', color: abaDist === k ? '#fff' : 'var(--color-text)' }}>{l}</button>
            ))}
            {abaDist === 'pendente' && distPend.length > 0 && <button type="button" onClick={confirmarTodosDist} style={btn('#10b981', { marginLeft: 'auto' })}>✅ Confirmar todos</button>}
          </div>
          {qrPend.filter(x => x.status === abaDist).length === 0 && (
            <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.2em 0' }}>{abaDist === 'pendente' ? 'Nenhuma presença aguardando confirmação.' : 'Nenhuma confirmada por QR ainda.'}</p>
          )}
          {qrPend.filter(x => x.status === abaDist).map(x => (
            <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6em', padding: '0.6em 0', borderTop: '1px solid var(--color-border)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800 }}>{nomeDe(x.membro_id)}</div>
                <div style={{ fontSize: '0.75em', color: 'var(--color-text-muted)' }}>registrou às {hora(x.created_at)}</div>
              </div>
              {abaDist === 'pendente' && (<>
                <button type="button" disabled={ocupado === x.id} onClick={() => confirmarDist(x)} style={btn('#10b981', { padding: '0.5em 0.9em' })}>✅ Confirmar</button>
                <button type="button" disabled={ocupado === x.id} onClick={() => excluirDist(x)} style={btn('#ef4444', { padding: '0.5em 0.8em' })}>❌</button>
              </>)}
            </div>
          ))}
        </Janela>
      )}

      {/* ── Janela: visitantes ── */}
      {janela === 'visitantes' && (
        <Janela titulo="🧑‍🤝‍🧑 Visitantes de outras Lojas" onFechar={() => setJanela(null)} largura="52em">
          <div style={{ border: '1px solid var(--color-border)', borderRadius: '0.8em', padding: '0.8em', marginBottom: '0.9em' }}>
            <div style={{ fontWeight: 800, marginBottom: '0.5em', textAlign: 'center' }}>🔗 Link/QR para os visitantes se cadastrarem</div>
            {painelLink('link de visitantes', urlVis, qrImg.vis, `qr-visitantes-${String(sessao?.data_sessao || '').substring(0, 10)}.png`, gerarLinkVisitas, desativarLinkVisitas, linkVis?.expira_em, linkVis)}
          </div>
          <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap', marginBottom: '0.7em' }}>
            {[['pendente', `Pendentes (${visPend.length})`], ['confirmado', `Confirmados (${visitas.filter(x => x.status === 'confirmado').length})`]].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setAbaVis(k)}
                style={{ padding: '0.55em 1em', borderRadius: '0.7em', border: '1px solid var(--color-border)', fontWeight: 800, fontSize: '0.92em', cursor: 'pointer', background: abaVis === k ? (k === 'pendente' ? '#f59e0b' : '#10b981') : 'var(--color-surface-2)', color: abaVis === k ? '#fff' : 'var(--color-text)' }}>{l}</button>
            ))}
            {abaVis === 'pendente' && visPend.length > 0 && <button type="button" onClick={confirmarTodosVis} style={btn('#10b981', { marginLeft: 'auto' })}>✅ Confirmar todos</button>}
          </div>
          {visitas.filter(x => x.status === abaVis).length === 0 && (
            <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '1em 0' }}>{abaVis === 'pendente' ? 'Nenhum cadastro aguardando confirmação.' : 'Nenhum visitante confirmado por aqui ainda.'}</p>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(17em, 1fr))', gap: '0.6em' }}>
            {visitas.filter(x => x.status === abaVis).map(v => {
              const a = autor[v.id] || {};
              return (
                <div key={v.id} style={{ background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', borderLeft: `4px solid ${v.status === 'pendente' ? '#f59e0b' : '#10b981'}`, borderRadius: '0.8em', padding: '0.7em 0.8em', display: 'flex', flexDirection: 'column', gap: '0.4em' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5em', alignItems: 'baseline' }}>
                    <div style={{ fontWeight: 800, lineHeight: 1.2 }}>{v.nome}</div>
                    <div style={{ fontSize: '0.72em', color: 'var(--color-text-muted)' }}>{hora(v.created_at)}</div>
                  </div>
                  <div style={{ fontSize: '0.85em', color: 'var(--color-text-muted)' }}>
                    {v.nome_loja} • {v.oriente}
                    {!v.loja_id && v.status === 'pendente' && <span style={{ marginLeft: '0.4em', fontSize: '0.8em', color: '#f59e0b', fontWeight: 800 }}>Loja não cadastrada</span>}
                  </div>
                  {v.status === 'pendente' && (<>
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
                    <div style={{ display: 'flex', gap: '0.5em' }}>
                      <button type="button" disabled={ocupado === v.id} onClick={() => confirmarVis(v)} style={btn('#10b981', { flex: 2 })}>✅ Confirmar</button>
                      <button type="button" disabled={ocupado === v.id} onClick={() => excluirVis(v)} style={btn('#ef4444', { flex: 1 })}>❌</button>
                    </div>
                  </>)}
                </div>
              );
            })}
          </div>
        </Janela>
      )}
    </div>
  );
}
