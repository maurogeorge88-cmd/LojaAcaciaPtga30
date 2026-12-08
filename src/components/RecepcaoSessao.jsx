import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { supabase } from '../supabaseClient';
import { calcularElegiveis } from '../utils/elegiveisSessao';
import ConviteGlemt from './ConviteGlemt';
import ConviteAutoridades from './ConviteAutoridades';
import ConviteVisitantes from './ConviteVisitantes';
import ConviteSessao from './ConviteSessao';

// ════════════════════════════════════════════════════════════════════════
// RECEPÇÃO DA SESSÃO — tela para o TABLET (8,5" / 10,2" / 12,5")
// Tela principal = quadro com os números da sessão + QR de presença (à direita).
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
const hora = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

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

export default function RecepcaoSessao({ sessaoId, onVoltar, janelaInicial = null }) {
  const [tamanho, setTamanho] = useState(() => { try { return localStorage.getItem('recepcao_tamanho') || 'auto'; } catch { return 'auto'; } });
  const [sessao, setSessao] = useState(null);
  const [elegiveis, setElegiveis] = useState([]);
  const [presentes, setPresentes] = useState(new Set());      // membro_id com presença confirmada
  const [qrPend, setQrPend] = useState([]);                   // presencas_qr (histórico do QR)
  const [bloqueios, setBloqueios] = useState([]);               // tentativas bloqueadas (grau)
  const [visitas, setVisitas] = useState([]);                 // visitas_pendentes
  const [totVisitantes, setTotVisitantes] = useState(0);
  const [linkVis, setLinkVis] = useState(null);
  const [linkPres, setLinkPres] = useState(null);
  const [linkIrm, setLinkIrm] = useState(null);                // link de presença dos irmãos (sem login)
  const [lojas, setLojas] = useState([]);
  const [podeGerir, setPodeGerir] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [conviteGlemt, setConviteGlemt] = useState(false);
  const [conviteVis, setConviteVis] = useState(false);
  const [conviteAut, setConviteAut] = useState(false);
  const [conviteSessao, setConviteSessao] = useState(false);   // convite da sessão para os irmãos (imagem + texto)
  const [modalAut, setModalAut] = useState(false);               // convite das demais autoridades (link único)
  const [janela, setJanela] = useState(janelaInicial);                 // 'qr' | 'visitantes' | 'distancia'
  const [qrImg, setQrImg] = useState({ pres: '', vis: '', irm: '' });
  const [abaVis, setAbaVis] = useState('pendente');
  const [abaDist, setAbaDist] = useState('confirmado');
  const [vinculo, setVinculo] = useState({});
  const [autor, setAutor] = useState({});
  const [ocupado, setOcupado] = useState(null);
  const [msg, setMsg] = useState('');
  const alvo = useRef(null);

  const T = TAMANHOS[tamanho] || TAMANHOS.auto;
  const trocarTamanho = (k) => { setTamanho(k); try { localStorage.setItem('recepcao_tamanho', k); } catch { /* sem storage */ } };
  const aviso = (t) => { setMsg(t); setTimeout(() => setMsg(''), 3500); };

  const urlPres = linkPres?.ativo && linkPres?.token ? `${window.location.origin}/?presenca=${linkPres.token}` : '';
  const urlIrm = linkIrm?.ativo && linkIrm?.token ? `${window.location.origin}/?irmaos=${linkIrm.token}` : '';
  const urlVis = linkVis?.ativo && linkVis?.token ? `${window.location.origin}/?visita=${linkVis.token}` : '';

  // ── carga que muda durante a sessão ──
  const carregarDinamico = async () => {
    const [reg, qp, vp, vs, lv, lp, bq, li] = await Promise.all([
      supabase.from('registros_presenca').select('membro_id, presente').eq('sessao_id', sessaoId),
      supabase.from('presencas_qr').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: true }),
      supabase.from('visitas_pendentes').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: true }),
      supabase.from('visitantes_sessao').select('id', { count: 'exact', head: true }).eq('sessao_id', sessaoId),
      supabase.from('sessao_link_visitas').select('*').eq('sessao_id', sessaoId).maybeSingle(),
      supabase.from('sessao_presenca_qr').select('*').eq('sessao_id', sessaoId).maybeSingle(),
      supabase.from('presencas_qr_bloqueios').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: false }),
      supabase.from('sessao_link_presenca_irm').select('*').eq('sessao_id', sessaoId).maybeSingle(),
    ]);
    setLinkIrm(li?.data || null);
    setBloqueios(bq.data || []);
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
        .select('*, graus_sessao:grau_sessao_id (id, nome, grau_minimo_requerido), classificacoes_sessao:classificacao_id (nome)').eq('id', sessaoId).maybeSingle();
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
    Promise.all([gerar(urlPres), gerar(urlVis), gerar(urlIrm)]).then(([pres, vis, irm]) => setQrImg({ pres, vis, irm }));
  }, [urlPres, urlVis, urlIrm]);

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
  const distPend = qrPend.filter(x => x.status === 'pendente');          // (só registros antigos, de antes do ajuste)
  const viaQr = qrPend.filter(x => x.status === 'confirmado');
  const ultimos = [
    ...qrPend.filter(x => x.status !== 'excluido').map(x => ({ ...x, tipo: x.status })),
    ...bloqueios.map(x => ({ ...x, tipo: 'bloqueado' })),
  ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 7);
  const visPend = visitas.filter(x => x.status === 'pendente');

  // ── ações ──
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
  // Link de presença dos irmãos: usa a mesma lista de elegíveis (e o grau) que a tela já calcula
  const listaIrmaos = () => elegiveis
    .filter(e => e.grau_atual && e.grau_atual !== 'Não Iniciado')
    .map(e => ({ id: String(e.membro_id), grau: String(e.grau_atual).startsWith('Mestre') ? 'Mestre' : e.grau_atual }));
  const gerarLinkIrmaos = () => {
    if (linkIrm?.ativo && !window.confirm('Gerar um NOVO link? O link/QR atual deixa de funcionar.')) return;
    rpc('presenca_link_irm_gerar', { p_sessao_id: String(sessaoId), p_lista: listaIrmaos(), p_novo: true });
  };
  const atualizarListaIrmaos = () => rpc('presenca_link_irm_gerar', { p_sessao_id: String(sessaoId), p_lista: listaIrmaos(), p_novo: false }, '🔄 Lista do link atualizada');
  const desativarLinkIrmaos = () => { if (window.confirm('Desativar o link de presença dos irmãos?')) rpc('presenca_link_irm_desativar', { p_sessao_id: String(sessaoId) }); };
  const gerarLinkVisitas = () => {
    if (linkVis?.ativo && !window.confirm('Gerar um NOVO link? O link/QR atual deixa de funcionar.')) return;
    rpc('visita_link_gerar', { p_sessao_id: String(sessaoId) });
  };
  const desativarLinkVisitas = () => { if (window.confirm('Desativar o link de visitantes?')) rpc('visita_link_desativar', { p_sessao_id: String(sessaoId) }); };

  const confirmarDist = async (x) => { setOcupado(x.id); await rpc('presenca_qr_confirmar', { p_id: x.id }, `✅ ${nomeDe(x.membro_id)} confirmado`); setOcupado(null); };
  const excluirDist = async (x) => { if (!window.confirm(`Remover o registro de "${nomeDe(x.membro_id)}"? A presença dele nesta sessão também será retirada.`)) return; setOcupado(x.id); await rpc('presenca_qr_excluir', { p_id: x.id }); setOcupado(null); };
  const confirmarTodosDist = async () => {
    if (!distPend.length || !window.confirm(`Confirmar as ${distPend.length} presenças à distância?`)) return;
    rpc('presenca_qr_confirmar_todos', { p_sessao_id: String(sessaoId) }, `✅ ${distPend.length} presenças confirmadas`);
  };

  // Cadastra, em Lojas Maçônicas, a Loja digitada pelo visitante e já deixa vinculada
  const cadastrarLojaDe = async (v) => {
    setOcupado(v.id);
    try {
      // o link público acrescenta a Potência escolhida ao nome: "Nome da Loja (GOB)"
      const mp = String(v.nome_loja || '').trim().match(/^(.*?)\s*\((GLEMT|GOEMT|GOB)\)\s*$/i);
      const potencia = mp ? mp[2].toUpperCase() : 'GLEMT';
      const nomeBruto = (mp ? mp[1] : String(v.nome_loja || '')).trim();
      const m = nomeBruto.match(/^(ARLS|A\.?R\.?L\.?S\.?)\s+(.+)$/i);
      const prefixo = 'ARLS';
      const nome = (m ? m[2] : nomeBruto).trim();
      const oriente = String(v.oriente || '').trim();
      const { data, error } = await supabase.from('lojas_visitantes')
        .insert([{ prefixo, nome, oriente, potencia, eh_potencia: false, ativa: true }]).select();
      if (error) {
        const dup = error.code === '23505' || /duplicate|unique/i.test(error.message || '');
        if (!dup) throw error;
        aviso('Esta Loja já está cadastrada — escolha-a na lista para vincular.');
      } else if (data?.[0]) {
        setLojas(l => [...l, data[0]].sort((a, b) => String(a.nome).localeCompare(String(b.nome))));
        setVinculo(x => ({ ...x, [v.id]: String(data[0].id) }));
        aviso('🏛️ Loja cadastrada e vinculada. Confirme o visitante.');
      }
    } catch (e) { aviso('Erro ao cadastrar a Loja: ' + (e.message || e)); }
    setOcupado(null);
  };

  const semGrau = (v) => ({ Aprendiz: 1, Companheiro: 2, Mestre: 3 }[v.grau] || 99) < (sessao?.graus_sessao?.grau_minimo_requerido || 1);
  const confirmarVis = async (v) => {
    setOcupado(v.id);
    const a = autor[v.id] || (v.cargo_autoridade ? { on: true, cargo: v.cargo_autoridade } : {});
    await rpc('visita_confirmar', { p_id: v.id, p_loja_id: vinculo[v.id] ? String(vinculo[v.id]) : null, p_autoridade: !!a.on, p_cargo: a.on ? (a.cargo || '') : null }, `✅ ${v.nome} confirmado`);
    setOcupado(null);
  };
  const desfazerVis = async (v) => {
    if (!window.confirm(`Desfazer a confirmação de "${v.nome}"?\n\nO nome sai da lista de visitantes da sessão e o cadastro volta para Pendentes.`)) return;
    setOcupado(v.id); await rpc('visita_desfazer', { p_id: v.id }, `↩️ Confirmação de ${v.nome} desfeita`); setOcupado(null);
  };
  const excluirVis = async (v) => { if (!window.confirm(`Excluir o cadastro de "${v.nome}"?`)) return; setOcupado(v.id); await rpc('visita_excluir', { p_id: v.id }); setOcupado(null); };
  const confirmarTodosVis = async () => {
    if (!visPend.length || !window.confirm(`Confirmar os ${visPend.length} cadastros pendentes?`)) return;
    rpc('visita_confirmar_todos', { p_sessao_id: String(sessaoId) }, `✅ ${visPend.length} confirmados`);
  };

  // Link único das demais autoridades da GLEMT + mensagem pronta
  const urlAut = urlVis ? `${urlVis}&glemt=autoridades` : '';
  const mensagemAut = () => {
    const d = sessao?.data_sessao ? new Date(String(sessao.data_sessao).substring(0, 10) + 'T00:00:00') : null;
    const dataTxt = d && !isNaN(d) ? d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) : '';
    const horaTxt = sessao?.horario ? String(sessao.horario).substring(0, 5).replace(':', 'h') : '';
    return `Prezadas Autoridades da GLEMT,\n\nTemos a honra de convidá-las para abrilhantar a sessão em nossa Oficina, A∴R∴L∴S∴ Acácia de Paranatinga nº 30${dataTxt ? `, em ${dataTxt}` : ''}${horaTxt ? `, às ${horaTxt}` : ''}!\n\nEscolha o seu cargo e confirme sua visita: ${urlAut}\n\nTríplice e Fraternal Abraço de seus Irmãos!`;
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
          {img && <img src={img} alt={`QR Code — ${titulo}`} style={{ display: 'block', margin: '0 auto', width: 'min(14em, 100%)', background: '#fff', borderRadius: '0.8em', padding: '0.5em' }} />}
          <div style={{ fontSize: '0.8em', wordBreak: 'break-all', margin: '0.7em auto 0.3em', maxWidth: '30em', padding: '0.5em 0.8em', background: 'var(--color-surface-2)', borderRadius: '0.6em', border: '1px solid var(--color-border)' }}>{url}</div>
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

  const quadro = { border: '1px solid var(--color-border)', borderRadius: '0.8em', overflow: 'hidden', marginBottom: '0.9em', background: 'var(--color-surface)' };
  const faixa = (cor) => ({ background: cor, color: '#fff', fontWeight: 800, fontSize: '0.95em', padding: '0.5em 0.9em', textAlign: 'center' });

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
          <button type="button" onClick={() => setJanela('distancia')} style={suave()}>📋 Registros QR{badge(bloqueios.length, '#ef4444')}{badge(distPend.length, '#f59e0b')}</button>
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
        {podeGerir && (
          <button type="button" onClick={() => setConviteSessao(true)} style={suave()} title="Imagem e texto da sessão para enviar aos irmãos">🖼️ Convite da Sessão</button>
        )}
        {podeGerir && (
          <button type="button" onClick={() => setJanela('irmaos')} style={suave()} title="Link de presença dos irmãos (sem login)" aria-label="Link de presença dos irmãos">
            <svg viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" style={{ display: 'block' }}>
              <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" />
              <path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20h1" />
            </svg>
          </button>
        )}
      </div>

      {msg && <div style={{ position: 'sticky', top: 4, zIndex: 20, marginBottom: '0.6em', padding: '0.7em 1em', borderRadius: '0.7em', background: 'var(--color-surface)', border: '1px solid var(--color-accent)', fontWeight: 700 }}>{msg}</div>}

      {/* Quadro da sessão: números à esquerda, QR de presença à direita */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.9em', alignItems: 'stretch' }}>
        <div style={{ flex: '1 1 24em', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.7em' }}>
          {(sessao?.graus_sessao?.nome || sessao?.data_sessao) && (
            <div style={{ background: '#1e3a8a', border: '1px solid #3b82f6', borderRadius: '0.9em', padding: '0.5em 0.9em', textAlign: 'center', fontWeight: 800, fontSize: '1.15em', color: '#fff' }}>
              {sessao?.graus_sessao?.nome || 'Sessão'}{sessao?.data_sessao ? ` • ${fmtData(sessao.data_sessao)}` : ''}
              {sessao?.observacoes && <div style={{ fontSize: '0.65em', fontWeight: 600, opacity: 0.9, marginTop: '0.2em' }}>{sessao.observacoes}</div>}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.6em' }}>
            {cartaoStat('Elegíveis', nElegiveis, '#3b82f6', 'irmãos aptos à sessão')}
            {cartaoStat('Presentes', nPresentes, '#10b981', 'presença confirmada')}
            {cartaoStat('Faltam', nFaltam, '#ef4444', 'ainda sem presença')}
            {cartaoStat('Presença', `${String(pct).replace('.', ',')}%`, '#d4a017', `${nPresentes} de ${nElegiveis}`)}
            {cartaoStat('Pelo QR', viaQr.length, '#06b6d4', bloqueios.length ? `${bloqueios.length} bloqueado(s)` : 'presença registrada')}
            {cartaoStat('Visitantes', totVisitantes, '#8b5cf6', visPend.length ? `+${visPend.length} pendente(s)` : 'confirmados')}
          </div>
          <div style={{ height: '0.8em', borderRadius: 999, background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: 'linear-gradient(90deg,#10b981,#d4a017)', transition: 'width .5s' }} />
          </div>

          <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: '0.9em', padding: '0.7em 0.9em', flex: 1 }}>
            <div style={{ fontSize: '0.75em', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-text-muted)', marginBottom: '0.4em' }}>Registros pelo QR</div>
            {ultimos.length === 0 ? (
              <div style={{ fontSize: '0.9em', color: 'var(--color-text-muted)', padding: '0.5em 0' }}>Nenhum registro ainda.</div>
            ) : ultimos.map(x => (
              <div key={x.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6em', padding: '0.4em 0', borderTop: '1px solid var(--color-border)', fontSize: '0.95em' }}>
                <span style={{ fontWeight: 700, color: x.tipo === 'bloqueado' ? '#ef4444' : 'inherit' }}>{x.tipo === 'bloqueado' ? '🚫' : x.tipo === 'pendente' ? '⏳' : '✅'} {nomeDe(x.membro_id)}{x.tipo === 'bloqueado' ? ' — bloqueado (grau)' : ''}</span>
                {x.via_link && <span style={{ fontSize: '0.75em', fontWeight: 700, color: '#3b82f6', marginLeft: '0.4em' }}>🔗 pelo link</span>}
                <span style={{ color: 'var(--color-text-muted)', fontSize: '0.85em' }}>{hora(x.created_at)}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ flex: '0 1 26em', minWidth: '16em', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderTop: '3px solid #d4a017', borderRadius: '1em', padding: '1em', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.6em' }}>
          <div style={{ fontSize: '1.25em', fontWeight: 900 }}>📲 Registre a sua presença</div>
          {urlPres && qrImg.pres ? (
            <>
              <img src={qrImg.pres} alt="QR Code de presença" style={{ width: 'min(22em, 100%)', background: '#fff', borderRadius: '0.8em', padding: '0.5em' }} />
              <div style={{ fontSize: '0.9em', color: 'var(--color-text-muted)' }}>Aponte a câmera do celular, ou abra o sistema e toque em “Registrar Presença (QR)”. A presença é registrada na hora.</div>
            </>
          ) : (
            <>
              <div style={{ fontSize: '0.92em', color: 'var(--color-text-muted)' }}>
                {podeGerir ? 'O QR de presença ainda não foi gerado para esta sessão.' : 'O QR de presença ainda não está disponível.'}
              </div>
              {podeGerir && <button type="button" onClick={gerarQrPresenca} style={btn('var(--color-accent)')}>➕ Gerar QR de presença</button>}
            </>
          )}
        </div>
      </div>

      {/* ── Janela: QR de presença ── */}
      {janela === 'qr' && (
        <Janela titulo="📲 QR Code de presença da Loja" onFechar={() => setJanela(null)} largura="32em">
          <p style={{ margin: '0 0 0.8em', fontSize: '0.88em', color: 'var(--color-text-muted)', textAlign: 'center' }}>
            O irmão da Loja escaneia (câmera do celular ou “Registrar Presença (QR)” dentro do sistema) e a presença é registrada na hora. Vale até o fim do dia da sessão. Irmãos de outras Lojas usam o link de Visitantes.
          </p>
          {painelLink('QR de presença', urlPres, qrImg.pres, `qr-presenca-${String(sessao?.data_sessao || '').substring(0, 10)}.png`, gerarQrPresenca, desativarQrPresenca, linkPres?.expira_em, linkPres)}
        </Janela>
      )}

      {janela === 'irmaos' && (
        <Janela titulo="🔗 Link de presença dos irmãos" onFechar={() => setJanela(null)} largura="32em">
          <p style={{ margin: '0 0 0.8em', fontSize: '0.88em', color: 'var(--color-text-muted)', textAlign: 'center' }}>
            Envie no grupo do grau da sessão. O irmão escolhe o nome (só aparece quem ainda não registrou), informa o CIM e o ano de nascimento e a presença entra na hora. A lista segue o grau da sessão. Vale até o fim do dia.
          </p>
          {painelLink('link de presença dos irmãos', urlIrm, qrImg.irm, `qr-presenca-irmaos-${String(sessao?.data_sessao || '').substring(0, 10)}.png`, gerarLinkIrmaos, desativarLinkIrmaos, linkIrm?.expira_em, linkIrm)}
          {urlIrm && (
            <div style={{ textAlign: 'center', marginTop: '0.7em' }}>
              <button type="button" onClick={atualizarListaIrmaos} style={suave()}>🔄 Atualizar lista (mantém o link)</button>
              <div style={{ fontSize: '0.74em', color: 'var(--color-text-muted)', marginTop: '0.3em' }}>Use se algum irmão foi cadastrado ou regularizado depois de gerar o link.</div>
            </div>
          )}
        </Janela>
      )}

      {/* ── Janela: registros pelo QR ── */}
      {janela === 'distancia' && (
        <Janela titulo="📋 Registros pelo QR de presença" onFechar={() => setJanela(null)}>
          <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap', marginBottom: '0.7em' }}>
            {[['confirmado', `Registrados (${viaQr.length})`], ['bloqueado', `Bloqueados (${bloqueios.length})`], ...(distPend.length ? [['pendente', `Aguardando (${distPend.length})`]] : [])].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setAbaDist(k)}
                style={{ padding: '0.55em 1em', borderRadius: '0.7em', border: '1px solid var(--color-border)', fontWeight: 800, fontSize: '0.92em', cursor: 'pointer', background: abaDist === k ? (k === 'confirmado' ? '#10b981' : k === 'bloqueado' ? '#ef4444' : '#f59e0b') : 'var(--color-surface-2)', color: abaDist === k ? '#fff' : 'var(--color-text)' }}>{l}</button>
            ))}
            {abaDist === 'pendente' && distPend.length > 0 && <button type="button" onClick={confirmarTodosDist} style={btn('#10b981', { marginLeft: 'auto' })}>✅ Confirmar todos</button>}
          </div>
          {(abaDist === 'bloqueado' ? bloqueios : qrPend.filter(x => x.status === abaDist)).length === 0 && (
            <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.2em 0' }}>
              {abaDist === 'bloqueado' ? 'Nenhuma tentativa bloqueada.' : abaDist === 'confirmado' ? 'Nenhuma presença registrada pelo QR ainda.' : 'Nada aguardando.'}
            </p>
          )}
          {abaDist === 'bloqueado' && bloqueios.map(x => (
            <div key={x.id} style={{ padding: '0.6em 0', borderTop: '1px solid var(--color-border)' }}>
              <div style={{ fontWeight: 800, color: '#ef4444' }}>🚫 {nomeDe(x.membro_id)} <span style={{ fontWeight: 500, fontSize: '0.8em', color: 'var(--color-text-muted)' }}>às {hora(x.created_at)}</span></div>
              <div style={{ fontSize: '0.82em', color: 'var(--color-text-muted)' }}>{x.motivo}</div>
            </div>
          ))}
          {abaDist !== 'bloqueado' && qrPend.filter(x => x.status === abaDist).map(x => (
            <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6em', padding: '0.6em 0', borderTop: '1px solid var(--color-border)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800 }}>{nomeDe(x.membro_id)}</div>
                <div style={{ fontSize: '0.75em', color: 'var(--color-text-muted)' }}>registrou às {hora(x.created_at)}</div>
              </div>
              {abaDist === 'pendente' && <button type="button" disabled={ocupado === x.id} onClick={() => confirmarDist(x)} style={btn('#10b981', { padding: '0.5em 0.9em' })}>✅ Confirmar</button>}
              <button type="button" disabled={ocupado === x.id} onClick={() => excluirDist(x)} title="Remover (tira também a presença)" style={btn('#ef4444', { padding: '0.5em 0.8em' })}>{abaDist === 'pendente' ? '❌' : 'Remover'}</button>
            </div>
          ))}
        </Janela>
      )}

      {conviteSessao && <ConviteSessao sessao={sessao} url={urlIrm} onGerarLink={gerarLinkIrmaos} onFechar={() => setConviteSessao(false)} />}
      {conviteVis && <ConviteVisitantes sessao={sessao} url={urlVis} onFechar={() => setConviteVis(false)} />}
      {conviteAut && <ConviteAutoridades sessao={sessao} url={urlAut} onFechar={() => setConviteAut(false)} />}
      {conviteGlemt && <ConviteGlemt sessao={sessao} url={urlVis} onFechar={() => setConviteGlemt(false)} />}

      {/* ── Janela: visitantes ── */}
      {janela === 'visitantes' && (
        <Janela titulo="🧑‍🤝‍🧑 Visitantes de outras Lojas" onFechar={() => setJanela(null)} largura="52em">
          {/* ── Quadro 1: Lojas Maçônicas (link para visitantes de outras Lojas) ── */}
          <div style={quadro}>
            <div style={faixa('#1e3a8a')}>🏛️ Visitantes de Lojas Maçônicas</div>
            <div style={{ padding: '0.8em', display: 'flex', flexWrap: 'wrap', gap: '0.9em', alignItems: 'center' }}>
              {urlVis ? (<>
                {qrImg.vis && <img src={qrImg.vis} alt="QR Code — link de visitantes" style={{ width: '9em', height: '9em', background: '#fff', borderRadius: '0.6em', padding: '0.35em', flexShrink: 0 }} />}
                <div style={{ flex: '1 1 16em', minWidth: 0 }}>
                  <div style={{ fontSize: '0.78em', wordBreak: 'break-all', padding: '0.45em 0.7em', background: 'var(--color-surface-2)', borderRadius: '0.6em', border: '1px solid var(--color-border)' }}>{urlVis}</div>
                  {linkVis?.expira_em && <div style={{ fontSize: '0.74em', color: 'var(--color-text-muted)', margin: '0.3em 0 0.6em' }}>Válido até {new Date(linkVis.expira_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>}
                  <div style={{ display: 'flex', gap: '0.4em', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => setConviteVis(true)} style={btn('#c9a84c', { color: '#0f1e3d', padding: '0.5em 0.9em', minHeight: '2.4em', fontSize: '0.9em' })}>🖼️ Imagem do convite</button>
                    <button type="button" onClick={() => compartilhar(urlVis, 'link de visitantes')} style={btn('var(--color-accent)', { padding: '0.5em 0.9em', minHeight: '2.4em', fontSize: '0.9em' })}>📤 Compartilhar</button>
                    <button type="button" onClick={() => copiar(urlVis)} style={suave()}>📋 Copiar link</button>
                    {qrImg.vis && <button type="button" onClick={() => baixarQr(qrImg.vis, `qr-visitantes-${String(sessao?.data_sessao || '').substring(0, 10)}.png`)} style={suave()}>🖼️ Salvar imagem</button>}
                    <button type="button" onClick={gerarLinkVisitas} style={suave()}>🔄 Gerar novo</button>
                    <button type="button" onClick={desativarLinkVisitas} style={suave({ color: '#ef4444', borderColor: 'rgba(239,68,68,0.5)' })}>⛔ Desativar</button>
                  </div>
                </div>
              </>) : (
                <div style={{ width: '100%', textAlign: 'center' }}>
                  <p style={{ margin: '0 0 0.7em', color: 'var(--color-text-muted)', fontSize: '0.92em' }}>{linkVis && !linkVis.ativo ? 'Desativado.' : 'Ainda não foi gerado para esta sessão.'}</p>
                  <button type="button" onClick={gerarLinkVisitas} style={btn('var(--color-accent)')}>➕ Gerar link de visitantes</button>
                </div>
              )}
            </div>
          </div>

          {/* ── Quadro 2: GLEMT (autoridades) ── */}
          <div style={quadro}>
            <div style={faixa('#8a6d1a')}>🎖️ GLEMT — Autoridades da Grande Loja</div>
            <div style={{ padding: '0.8em', display: 'flex', flexWrap: 'wrap', gap: '0.6em', justifyContent: 'center' }}>
              <button type="button" disabled={!urlVis} onClick={() => setConviteGlemt(true)} style={btn('#c9a84c', { color: '#0f1e3d', opacity: urlVis ? 1 : 0.5 })}>🎖️ Convite Individual GLEMT</button>
              <button type="button" disabled={!urlVis} onClick={() => setModalAut(true)} style={btn('#c9a84c', { color: '#0f1e3d', opacity: urlVis ? 1 : 0.5 })}>👥 Convite Demais Autoridades GLEMT</button>
              <div style={{ width: '100%', textAlign: 'center', fontSize: '0.78em', color: 'var(--color-text-muted)' }}>
                {urlVis ? 'Individual: Grão-Mestre e Grão-Mestre Adjunto (imagem + link). Demais autoridades: link único, cada uma escolhe o seu cargo.' : 'Gere antes o link no quadro acima: os convites da GLEMT usam o mesmo código.'}
              </div>
            </div>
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
              const a = autor[v.id] || (v.cargo_autoridade ? { on: true, cargo: v.cargo_autoridade } : {});
              return (
                <div key={v.id} style={{ background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', borderLeft: `4px solid ${v.status === 'pendente' ? '#f59e0b' : '#10b981'}`, borderRadius: '0.8em', padding: '0.7em 0.8em', display: 'flex', flexDirection: 'column', gap: '0.4em' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5em', alignItems: 'baseline' }}>
                    <div style={{ fontWeight: 800, lineHeight: 1.2 }}>{v.nome}</div>
                    <div style={{ fontSize: '0.72em', color: 'var(--color-text-muted)' }}>{hora(v.created_at)}</div>
                  </div>
                  <div style={{ fontSize: '0.85em', color: 'var(--color-text-muted)' }}>
                    {v.nome_loja} • {v.oriente}
                    {(v.cim || v.grau) && <div style={{ marginTop: '0.2em', color: 'var(--color-text)', fontWeight: 700 }}>CIM {v.cim || '—'} • {v.grau || 'grau não informado'}{semGrau(v) && <span style={{ marginLeft: '0.4em', color: '#ef4444', fontWeight: 800 }}>🚫 inelegível para esta sessão</span>}</div>}
                    {v.cargo_autoridade && <div style={{ marginTop: '0.2em', color: '#d4a017', fontWeight: 800 }}>🎖️ {v.cargo_autoridade}</div>}
                    {!v.loja_id && v.status === 'pendente' && <span style={{ marginLeft: '0.4em', fontSize: '0.8em', color: '#f59e0b', fontWeight: 800 }}>Loja não cadastrada</span>}
                  </div>
                  {v.status === 'pendente' && (<>
                    {!v.loja_id && (
                      <select value={vinculo[v.id] || ''} onChange={e => setVinculo({ ...vinculo, [v.id]: e.target.value })} style={campo}>
                        <option value="">Vincular a uma Loja cadastrada (opcional)</option>
                        {lojas.map(l => <option key={l.id} value={l.id}>{`${l.prefixo || 'ARLS'} ${l.nome} – ${l.oriente}`}</option>)}
                      </select>
                    )}
                    {!v.loja_id && !vinculo[v.id] && (
                      <button type="button" disabled={ocupado === v.id} onClick={() => cadastrarLojaDe(v)} style={btn('#d4a017', { padding: '0.5em 0.9em' })}>➕ Cadastrar esta Loja</button>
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
                  {v.status === 'confirmado' && (
                    <button type="button" disabled={ocupado === v.id} onClick={() => desfazerVis(v)} style={btn('transparent', { color: '#f59e0b', border: '1px solid #f59e0b', minHeight: '2.2em', padding: '0.4em 0.9em', fontSize: '0.85em' })}>↩️ Desfazer confirmação</button>
                  )}
                </div>
              );
            })}
          </div>
        </Janela>
      )}

      {modalAut && (
        <Janela titulo="👥 Convite — Demais Autoridades da GLEMT" onFechar={() => setModalAut(false)} largura="32em">
          <p style={{ margin: '0 0 0.8em', fontSize: '0.88em', color: 'var(--color-text-muted)', textAlign: 'center' }}>
            Um link único para todas as autoridades, exceto o Grão-Mestre e o Adjunto. Cada uma escolhe o próprio cargo e o cargo escolhido some da lista. Novos cargos se cadastram em Lojas Maçônicas, no painel da GLEMT.
          </p>
          <div style={{ fontSize: '0.8em', wordBreak: 'break-all', padding: '0.5em 0.8em', background: 'var(--color-surface-2)', borderRadius: '0.6em', border: '1px solid var(--color-border)', textAlign: 'center' }}>{urlAut}</div>
          <div style={{ display: 'flex', gap: '0.5em', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.8em' }}>
            <button type="button" onClick={() => compartilhar(urlAut, 'Autoridades da GLEMT')} style={btn('var(--color-accent)')}>📤 Compartilhar</button>
            <button type="button" onClick={() => copiar(urlAut)} style={suave()}>📋 Copiar link</button>
            <button type="button" onClick={() => copiar(mensagemAut())} style={suave()}>💬 Copiar mensagem</button>
            <button type="button" onClick={() => setConviteAut(true)} style={btn('#c9a84c', { color: '#0f1e3d' })}>🖼️ Imagem do convite</button>
          </div>
        </Janela>
      )}
    </div>
  );
}
