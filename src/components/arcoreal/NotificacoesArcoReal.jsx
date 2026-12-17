// Arco Real — Avisos e Notificações: quais avisos estão ligados, por onde saem
// (push no celular e/ou e-mail) e quem recebe. Mesmo molde da tela Avisos da Loja
// (administracao/NotificacoesAvisos.jsx). Tabelas: arco_real_notificacoes_config e
// arco_real_notificacoes_log (ver arco_real_notificacoes.sql). Aparelhos: push_resumo (o mesmo da Loja).
// Acesso: só Administrador e 1º Principal (regra em utils/avisosArcoReal.js e no SQL).
// Envio na hora (aba "Enviar agora" e botão em cada aviso): Edge Function enviar-avisos-arcoreal.
import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../supabaseClient';
import { CARGOS_ARCO_REAL } from '../../utils/cargosArcoReal';
import { carregarCargosGestaoAtual, ehAdministradorSistema } from '../../utils/avisosArcoReal';

const CARGO_ADMIN = 'Administrador';
const SITUACOES = [['regular', 'Regulares'], ['licenciado', 'Licenciados']];
const CANAIS = [['push', '📱 Push'], ['email', '✉️ E-mail']];
const rotuloDia = (d) => (d === -1 ? 'Vencidas' : d === 0 ? 'No dia' : `${d} dia${d > 1 ? 's' : ''}`);
// Pendências financeiras contam os dias DEPOIS do vencimento
const DIAS_APOS = ['ar_pendencias'];
const rotuloPrazo = (tipo, d) => (DIAS_APOS.includes(tipo) ? `${d} dia${d > 1 ? 's' : ''} após` : rotuloDia(d));
const nomeCurto = (n) => { const p = String(n || '').trim().split(/\s+/); return p.length > 2 && ['de', 'da', 'do', 'dos', 'das'].includes(p[1].toLowerCase()) ? `${p[0]} ${p[1]} ${p[2]}` : p.slice(0, 2).join(' '); };
const fmt = (d) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Cuiaba', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const tabelaAusente = (e) => /does not exist|schema cache|42P01|PGRST205/i.test(`${e?.code || ''} ${e?.message || ''}`);
// Texto da confirmação: mostra quem vai receber (nome por nome, até 20)
const listaNomes = (pessoas) => pessoas.slice(0, 20).map((p) => `• ${nomeCurto(p.nome)}`).join('\n') + (pessoas.length > 20 ? `\n… e mais ${pessoas.length - 20}` : '');
const alt = (lista, v) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);
const FUNCAO_ENVIO = 'enviar-avisos-arcoreal';
const TELAS_ABRIR = [['ar-dashboard', 'Dashboard'], ['ar-cronograma', 'Cronograma'], ['ar-sessoes', 'Sessões'], ['ar-licencas', 'Licenças e Situações'], ['ar-inadimplentes', 'Inadimplentes']];
const funcaoAusente = (e) => e?.context?.status === 404 || /FunctionsFetchError|FunctionsRelayError|Failed to send/i.test(`${e?.name || ''} ${e?.message || ''}`);
const ehElegivel = (m) => m && m.ativo !== false && !m.homenagem && ['regular', 'licenciado'].includes(String(m.situacao || '').toLowerCase());

export default function NotificacoesArcoReal({ showSuccess = () => {}, showError = () => {} }) {
  const [cfgs, setCfgs] = useState([]);
  const [membros, setMembros] = useState([]);
  const [cargosGestao, setCargosGestao] = useState([]); // [{cargo, membro_id}]
  const [admins, setAdmins] = useState([]);
  const [resumo, setResumo] = useState({});
  const [resumoOk, setResumoOk] = useState(true);
  const [logs, setLogs] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [visao, setVisao] = useState('aviso');
  const [aberto, setAberto] = useState(null);
  const [edit, setEdit] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [diaNovo, setDiaNovo] = useState('');
  const [soSemAparelho, setSoSemAparelho] = useState(false);
  // Envio na hora
  const avulsoVazio = { titulo: '', mensagem: '', origem: 'todos', baseTipo: '', sel: [], canais: ['push'], tela: 'ar-dashboard' };
  const [avulso, setAvulso] = useState(avulsoVazio);
  const [enviando, setEnviando] = useState(null); // tipo do aviso sendo disparado, ou 'avulso'
  const [buscaAv, setBuscaAv] = useState('');
  // "Sessão se aproximando" → Enviar agora: escolher a sessão (a próxima já vem marcada)
  const [escolhaSessao, setEscolhaSessao] = useState(null); // { tipo, eventos, eventoId, texto }
  const [estreito, setEstreito] = useState(typeof window !== 'undefined' && window.innerWidth < 768);

  useEffect(() => {
    const f = () => setEstreito(window.innerWidth < 768);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);

  const carregar = useCallback(async () => {
    setCarregando(true); setErro('');
    const [c, m, u, r, l, cg] = await Promise.all([
      supabase.from('arco_real_notificacoes_config').select('*').order('ordem'),
      supabase.from('arco_real_membros').select('id, nome, email, situacao, ativo, homenagem').order('nome'),
      supabase.from('usuarios').select('nome, email, nivel_acesso, cargo, ativo'),
      supabase.rpc('push_resumo'),
      supabase.from('arco_real_notificacoes_log').select('*').neq('canal', 'ref').order('created_at', { ascending: false }).limit(60),
      carregarCargosGestaoAtual(),
    ]);
    if (c.error) {
      setErro(tabelaAusente(c.error)
        ? 'Tabela de avisos do Arco Real não encontrada. Execute arco_real_notificacoes.sql no Supabase.'
        : 'Sem permissão para ver os avisos do Arco Real (somente Administrador e 1º Principal).');
      setCarregando(false); return;
    }
    setCfgs(c.data || []);
    setMembros(m.data || []);
    setAdmins((u.data || []).filter((x) => x.ativo !== false && ehAdministradorSistema(x) && x.email));
    if (r.error) setResumoOk(false);
    else { setResumoOk(true); const mp = {}; (r.data || []).forEach((x) => { mp[String(x.email).toLowerCase()] = x; }); setResumo(mp); }
    setLogs(l.data || []);
    setCargosGestao(cg || []);
    setCarregando(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const membroPorId = useMemo(() => new Map(membros.map((m) => [String(m.id), m])), [membros]);
  const ultimoLog = useMemo(() => { const o = {}; logs.forEach((x) => { if (!o[x.tipo]) o[x.tipo] = x; }); return o; }, [logs]);

  // Pessoas que recebem um aviso, segundo a regra (configuração salva ou rascunho em edição)
  const destinatarios = useCallback((cfg) => {
    const mapa = new Map();
    const add = (pessoa, motivo) => {
      const email = String(pessoa.email || '').toLowerCase();
      const k = pessoa.membro_id ? `m${pessoa.membro_id}` : `u${email}`;
      if (!mapa.has(k)) {
        const at = email ? resumo[email] : null;
        mapa.set(k, { chave: k, membro_id: pessoa.membro_id || null, nome: pessoa.nome || email, email, motivos: [], aparelhos: at?.aparelhos || 0 });
      }
      const p = mapa.get(k); if (!p.motivos.includes(motivo)) p.motivos.push(motivo);
    };
    const addMembro = (id, motivo) => { const m = membroPorId.get(String(id)); if (ehElegivel(m)) add({ membro_id: m.id, nome: m.nome, email: m.email }, motivo); };
    (cfg.cargos || []).forEach((cargo) => {
      if (cargo === CARGO_ADMIN) admins.forEach((a) => {
        const jaMembro = membros.find((m) => m.email && String(m.email).toLowerCase() === String(a.email).toLowerCase());
        if (jaMembro && ehElegivel(jaMembro)) add({ membro_id: jaMembro.id, nome: jaMembro.nome, email: jaMembro.email }, CARGO_ADMIN);
        else add({ nome: a.nome, email: a.email }, CARGO_ADMIN);
      });
      else cargosGestao.filter((r) => r.cargo === cargo).forEach((r) => addMembro(r.membro_id, cargo));
    });
    const sit = (cfg.situacoes || []).map((s) => String(s).toLowerCase());
    if (sit.length) membros.filter((m) => ehElegivel(m) && sit.includes(String(m.situacao).toLowerCase())).forEach((m) => addMembro(m.id, m.situacao === 'licenciado' ? 'Licenciado' : 'Regular'));
    (cfg.incluir_ids || []).forEach((id) => addMembro(id, 'Avulso'));
    const fora = new Set((cfg.excluir_ids || []).map((id) => `m${id}`));
    return [...mapa.values()].filter((p) => !fora.has(p.chave)).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [membros, membroPorId, admins, cargosGestao, resumo]);

  const porPessoa = useMemo(() => {
    const mapa = new Map();
    cfgs.filter((c) => c.ativo).forEach((c) => destinatarios(c).forEach((p) => {
      if (!mapa.has(p.chave)) mapa.set(p.chave, { ...p, avisos: [] });
      mapa.get(p.chave).avisos.push(c.nome);
    }));
    return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }, [cfgs, destinatarios]);

  const totais = useMemo(() => ({
    ligados: cfgs.filter((c) => c.ativo).length,
    pessoas: porPessoa.length,
    comAparelho: porPessoa.filter((p) => p.aparelhos > 0).length,
    semEmail: porPessoa.filter((p) => !p.email).length,
  }), [cfgs, porPessoa]);

  async function gravar(tipo, campos) {
    setSalvando(true);
    const { data, error } = await supabase.from('arco_real_notificacoes_config')
      .update({ ...campos, updated_at: new Date().toISOString() }).eq('tipo', tipo).select();
    setSalvando(false);
    if (error || !data?.length) { showError('Não foi possível salvar. Somente Administrador e 1º Principal podem alterar.'); return false; }
    setCfgs((l) => l.map((c) => (c.tipo === tipo ? { ...c, ...data[0] } : c)));
    return true;
  }
  async function alternar(c) { if (await gravar(c.tipo, { ativo: !c.ativo })) showSuccess(`${c.nome}: ${!c.ativo ? 'ligado' : 'desligado'}`); }
  async function salvarEdicao() {
    if (!edit.canais.length) { showError('Escolha pelo menos um canal (push ou e-mail).'); return; }
    const campos = { cargos: edit.cargos, situacoes: edit.situacoes, incluir_ids: edit.incluir_ids, excluir_ids: edit.excluir_ids, proprio_membro: edit.proprio_membro, canais: edit.canais };
    if (edit.opcoes_dias) campos.dias_antes = [...edit.dias_antes].sort((a, b) => b - a);
    if (await gravar(edit.tipo, campos)) { showSuccess('Destinatários salvos'); setEdit(null); }
  }
  // ── Envio na hora ──
  async function chamarEnvio(corpo) {
    const { data, error } = await supabase.functions.invoke(FUNCAO_ENVIO, { body: corpo });
    if (error) {
      let msg = '';
      try { const j = await error.context?.json?.(); msg = j?.erro || j?.error || ''; } catch (e) { /* ignora */ }
      showError(funcaoAusente(error)
        ? 'A função de envio do Arco Real (enviar-avisos-arcoreal) ainda não está publicada no Supabase.'
        : `Não foi possível enviar: ${msg || error.message || error}`);
      return null;
    }
    if (data && data.ok === false) { showError(data.erro || 'Não foi possível enviar.'); return null; }
    return data || {};
  }
  // A função devolve quantas PESSOAS e quantos APARELHOS receberam (uma pessoa pode ter vários aparelhos)
  const resumoEnvio = (d) => [
    typeof d.pessoas === 'number' ? `${d.pessoas} pessoa(s)` : null,
    typeof d.push === 'number' ? `${d.push} aparelho(s) dessas pessoas` : null,
    typeof d.email === 'number' ? `${d.email} e-mail(s)` : null,
  ].filter(Boolean).join(' e ');
  const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const faltam = (iso) => Math.round((new Date(`${iso}T12:00:00`) - new Date(`${hojeISO()}T12:00:00`)) / 86400000);
  const textoSessao = (e) => {
    if (!e) return '';
    const iso = String(e.data_evento).slice(0, 10);
    const n = faltam(iso);
    const quando = n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `faltam ${n} dias`;
    return `${e.titulo || 'Sessão'}: ${iso.slice(8, 10)}/${iso.slice(5, 7)}${e.hora_inicio ? ` às ${String(e.hora_inicio).slice(0, 5)}` : ''} (${quando}).`;
  };
  async function abrirEscolhaSessao(c) {
    // As sessões do Arco Real ficam na tela Sessões (arco_real_sessoes). O Cronograma entra junto,
    // sem feriado/cancelado e sem repetir uma data que já tem sessão cadastrada.
    const hoje = hojeISO();
    const [rs, rc] = await Promise.all([
      supabase.from('arco_real_sessoes').select('id, data_sessao, classificacao').gte('data_sessao', hoje).order('data_sessao', { ascending: true }).limit(40),
      supabase.from('arco_real_cronograma').select('id, titulo, tipo, data_evento, hora_inicio, status').gte('data_evento', hoje).order('data_evento', { ascending: true }).limit(40),
    ]);
    if (rs.error && rc.error) { showError(`Não foi possível ler as sessões do Arco Real: ${rs.error.message}`); return; }
    const lista = (rs.data || []).map((x) => ({
      id: `s:${x.id}`, data_evento: String(x.data_sessao).slice(0, 10), hora_inicio: null,
      titulo: x.classificacao ? `Sessão ${x.classificacao}` : 'Sessão', origem: 'Sessões',
    }));
    (rc.data || []).filter((e) => e.status !== 'cancelado' && e.tipo !== 'feriado').forEach((e) => {
      const iso = String(e.data_evento).slice(0, 10);
      const mesma = lista.find((x) => x.data_evento === iso && x.id.startsWith('s:'));
      if (mesma) { if (!mesma.hora_inicio && e.hora_inicio) mesma.hora_inicio = e.hora_inicio; return; }
      lista.push({ id: `c:${e.id}`, data_evento: iso, hora_inicio: e.hora_inicio, titulo: e.titulo || 'Evento', origem: 'Cronograma' });
    });
    const data = lista.sort((x, y) => x.data_evento.localeCompare(y.data_evento)).slice(0, 15);
    if (!data.length) { showError('Não há sessões futuras cadastradas no Arco Real (tela Sessões ou Cronograma).'); return; }
    setEscolhaSessao({ tipo: c.tipo, eventos: data, eventoId: data[0].id, texto: textoSessao(data[0]) });
  }
  async function enviarSessaoEscolhida(c) {
    const ev = escolhaSessao.eventos.find((e) => String(e.id) === String(escolhaSessao.eventoId));
    if (!ev) { showError('Escolha a sessão.'); return; }
    const pessoas = destinatarios(c);
    if (!pessoas.length) { showError('Este aviso não tem ninguém para receber.'); return; }
    if (!window.confirm(`Enviar agora o aviso da sessão de ${String(ev.data_evento).slice(8, 10)}/${String(ev.data_evento).slice(5, 7)} para ${pessoas.length} pessoa(s), conforme marcado em "Escolher quem recebe":\n\n${listaNomes(pessoas)}`)) return;
    setEnviando(c.tipo);
    const d = await chamarEnvio({ acao: 'disparar', tipo: c.tipo, manual: true, evento_id: ev.id, mensagem: escolhaSessao.texto.trim() });
    setEnviando(null);
    if (d) { showSuccess(`Aviso da sessão enviado${resumoEnvio(d) ? ` (${resumoEnvio(d)})` : ''}.`); setEscolhaSessao(null); carregar(); }
  }
  async function dispararAgora(c) {
    if (c.tipo === 'ar_sessao_proxima') { if (escolhaSessao?.tipo === c.tipo) setEscolhaSessao(null); else abrirEscolhaSessao(c); return; }
    const pessoas = destinatarios(c);
    if (!pessoas.length) { showError('Este aviso não tem ninguém para receber.'); return; }
    if (!window.confirm(`Enviar agora "${c.nome}" por ${(c.canais || []).map((k) => (k === 'push' ? 'push' : 'e-mail')).join(' e ')} para ${pessoas.length} pessoa(s), conforme marcado em "Escolher quem recebe":\n\n${listaNomes(pessoas)}\n\nSe não houver nada a avisar hoje (ex.: nenhuma licença vencendo), nada é enviado.`)) return;
    setEnviando(c.tipo);
    const d = await chamarEnvio({ acao: 'disparar', tipo: c.tipo, manual: true });
    setEnviando(null);
    if (d) { showSuccess(d.nada ? `${c.nome}: nada a avisar agora.` : `${c.nome} enviado${resumoEnvio(d) ? ` (${resumoEnvio(d)})` : ''}.`); carregar(); }
  }
  async function enviarAvulso(pessoas) {
    if (!avulso.titulo.trim()) { showError('Informe o título do aviso.'); return; }
    if (!avulso.canais.length) { showError('Escolha push e/ou e-mail.'); return; }
    if (!pessoas.length) { showError('Escolha ao menos um destinatário.'); return; }
    if (!window.confirm(`Enviar agora "${avulso.titulo.trim()}" para ${pessoas.length} pessoa(s):\n\n${listaNomes(pessoas)}`)) return;
    setEnviando('avulso');
    const d = await chamarEnvio({
      acao: 'avulso', titulo: avulso.titulo.trim(), mensagem: avulso.mensagem.trim(), canais: avulso.canais,
      url: `/?area=arco_real&tela=${avulso.tela}`,
      destinatarios: pessoas.map((p) => ({ membro_id: p.membro_id, nome: p.nome, email: p.email })),
    });
    setEnviando(null);
    if (d) { showSuccess(`Aviso enviado${resumoEnvio(d) ? ` (${resumoEnvio(d)})` : ''}.`); setAvulso(avulsoVazio); carregar(); }
  }

  const abrirEdicao = (c) => setEdit({
    tipo: c.tipo, opcoes_dias: c.opcoes_dias, permite_proprio: c.permite_proprio,
    cargos: c.cargos || [], situacoes: c.situacoes || [], incluir_ids: (c.incluir_ids || []).map(String), excluir_ids: (c.excluir_ids || []).map(String),
    proprio_membro: !!c.proprio_membro, canais: c.canais || [], dias_antes: c.dias_antes || [],
  });

  // ── estilos (mesmas variáveis de tema das demais telas do Arco Real) ──
  const BRD = 'var(--color-border)';
  const card = { background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 'var(--radius-xl)', padding: '0.9rem 1rem', color: 'var(--color-text)' };
  const chip = (on, cor = '#2d6a9f') => ({ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.3rem 0.7rem', minHeight: estreito ? '2.3rem' : '1.9rem', borderRadius: 999, fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', border: `1px solid ${on ? cor : BRD}`, background: on ? cor : 'transparent', color: on ? '#fff' : 'var(--color-text)' });
  const tag = { fontSize: '0.72rem', padding: '0.12rem 0.5rem', borderRadius: 999, border: `1px solid ${BRD}`, color: 'var(--color-text-muted)' };
  const canalTag = (on, k) => ({ ...tag, fontWeight: 700, color: on ? (k === 'push' ? '#38bdf8' : '#c9a84c') : 'var(--color-text-muted)', borderColor: on ? (k === 'push' ? 'rgba(56,189,248,.5)' : 'rgba(201,168,76,.55)') : BRD, textDecoration: on ? 'none' : 'line-through', opacity: on ? 1 : 0.5 });
  const btn = { minHeight: estreito ? '2.4rem' : '2rem', padding: '0 0.85rem', borderRadius: 'var(--radius-md)', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', border: `1px solid ${BRD}`, background: 'transparent', color: 'var(--color-text)' };
  const lb = { fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-text-muted)', margin: '0 0 0.35rem' };
  const kpi = { ...card, padding: '0.7rem 0.9rem' };
  const campo = { background: 'var(--color-surface-2)', color: 'var(--color-text)', border: `1px solid ${BRD}`, borderRadius: 'var(--radius-md)', padding: '0.4rem 0.6rem', fontSize: '0.8rem', minHeight: '2rem', maxWidth: '100%' };

  const cabecalho = (
    <div className="mb-4">
      <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--color-text)' }}>🔔 Avisos e Notificações</h2>
      <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Escolha quais avisos estão ligados, por onde saem e quem recebe. Horários de Cuiabá.</p>
    </div>
  );
  if (carregando) return <div className="p-6">{cabecalho}<div style={{ color: 'var(--color-text-muted)' }}>Carregando avisos…</div></div>;
  if (erro) return <div className="p-6">{cabecalho}<div style={{ ...card, color: '#d97706' }}>{erro}</div></div>;

  const rotulo = (c) => [
    ...(c.cargos || []),
    ...(c.situacoes || []).map((s) => (s === 'licenciado' ? 'Licenciados' : 'Companheiros regulares')),
    ...((c.incluir_ids || []).length ? [`+${c.incluir_ids.length} avulso(s)`] : []),
    ...((c.excluir_ids || []).length ? [`−${c.excluir_ids.length} retirado(s)`] : []),
    ...(c.permite_proprio && c.proprio_membro ? ['O próprio companheiro'] : []),
  ];
  const membrosElegiveis = membros.filter(ehElegivel);
  const linhaPessoa = (p, extra) => (
    <div key={p.chave} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.8rem', padding: '0.2rem 0', borderBottom: `1px solid ${BRD}` }}>
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nomeCurto(p.nome)} <span style={{ color: 'var(--color-text-muted)' }}>· {p.motivos.join(', ')}</span></span>
      <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
        <span style={{ color: p.aparelhos ? '#16a34a' : p.email ? '#d97706' : '#ef4444' }}>{p.aparelhos ? `📱 ${p.aparelhos}` : p.email ? 'só e-mail' : 'sem e-mail'}</span>
        {extra}
      </span>
    </div>
  );

  return (
    <div className="p-6" style={{ maxWidth: '100%' }}>
      {cabecalho}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.9rem' }}>
        {[['aviso', '🔔 Por aviso'], ['enviar', '📣 Enviar agora'], ['pessoa', '👤 Por pessoa'], ['historico', '📜 Histórico de envios']].map(([k, t]) => (
          <button key={k} type="button" onClick={() => setVisao(k)} style={chip(visao === k)}>{t}</button>
        ))}
        <button type="button" onClick={carregar} style={{ ...btn, marginLeft: 'auto' }}>↻ Atualizar</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: estreito ? '1fr 1fr' : 'repeat(4, 1fr)', gap: '0.6rem', marginBottom: '0.9rem' }}>
        {[[`${totais.ligados} de ${cfgs.length}`, 'avisos ligados', '#c9a84c'], [totais.pessoas, 'pessoas recebem algum aviso', '#c9a84c'], [totais.comAparelho, 'com o celular ativado (push)', '#16a34a'], [totais.semEmail, 'sem e-mail no cadastro', totais.semEmail ? '#d97706' : '#c9a84c']].map(([v, t, cor]) => (
          <div key={t} style={kpi}><div style={{ fontSize: '1.4rem', fontWeight: 800, color: cor }}>{v}</div><div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>{t}</div></div>
        ))}
      </div>

      {!resumoOk && <div style={{ ...card, fontSize: '0.8rem', color: '#d97706', marginBottom: '0.75rem' }}>Não foi possível ler os aparelhos cadastrados (função push_resumo). A contagem de celulares fica zerada.</div>}
      {logs.length === 0 && <div style={{ ...card, fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '0.75rem' }}>ℹ️ Nenhum envio registrado ainda. As regras salvas aqui passam a valer quando a função de envio do Arco Real estiver publicada no Supabase.</div>}

      {visao === 'aviso' && (
        <div style={{ display: 'grid', gridTemplateColumns: estreito ? '1fr' : 'repeat(2, minmax(0, 1fr))', gap: '0.75rem' }}>
          {cfgs.map((c) => {
            const editando = edit?.tipo === c.tipo;
            const pessoas = destinatarios(editando ? edit : c);
            const comAp = pessoas.filter((p) => p.aparelhos > 0).length;
            const lg = ultimoLog[c.tipo];
            const canais = editando ? edit.canais : (c.canais || []);
            return (
              <div key={c.tipo} style={{ ...card, opacity: c.ativo || editando ? 1 : 0.65, gridColumn: editando ? '1 / -1' : 'auto', border: editando ? '2px solid #c9a84c' : card.border }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800 }}>{c.icone} {c.nome}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)' }}>⏰ {c.quando}{c.opcoes_dias && (c.dias_antes || []).length ? ` · ${(c.dias_antes || []).map((d) => rotuloPrazo(c.tipo, d)).join(', ')}` : ''}{c.descricao ? ` · ${c.descricao}` : ''}</div>
                  </div>
                  <button type="button" onClick={() => alternar(c)} disabled={salvando} style={{ ...chip(c.ativo, '#16a34a'), flexShrink: 0 }}>{c.ativo ? 'Ligado' : 'Desligado'}</button>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '0.5rem 0 0.4rem' }}>
                  {CANAIS.map(([k, t]) => <span key={k} style={canalTag(canais.includes(k), k)}>{t}</span>)}
                </div>
                {!editando && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: '0.4rem' }}>
                    {rotulo(c).map((r) => <span key={r} style={tag}>{r}</span>)}
                    {!rotulo(c).length && <span style={{ ...tag, color: '#d97706' }}>Ninguém selecionado</span>}
                  </div>
                )}
                <div style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)' }}>
                  {pessoas.length} pessoa(s) · <span style={{ color: '#16a34a' }}>{comAp} com aparelho</span>
                  {lg ? ` · último envio ${fmt(lg.created_at)}${typeof lg.enviados === 'number' ? ` (${lg.enviados})` : ''}` : ' · sem envios registrados'}
                </div>

                {!editando && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <button type="button" style={btn} onClick={() => setAberto(aberto === c.tipo ? null : c.tipo)}>{aberto === c.tipo ? 'Ocultar quem recebe' : 'Ver quem recebe'}</button>
                    <button type="button" style={{ ...btn, borderColor: '#c9a84c', color: '#c9a84c' }} onClick={() => { setAberto(null); abrirEdicao(c); }}>✎ Escolher quem recebe</button>
                    <button type="button" disabled={!!enviando} title="Envia este aviso agora, sem esperar o horário" style={{ ...btn, borderColor: '#16a34a', color: '#16a34a', opacity: enviando && enviando !== c.tipo ? 0.5 : 1 }} onClick={() => dispararAgora(c)}>{enviando === c.tipo ? 'Enviando…' : escolhaSessao?.tipo === c.tipo ? 'Fechar envio' : '▶ Enviar agora'}</button>
                  </div>
                )}

                {escolhaSessao?.tipo === c.tipo && !editando && (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${BRD}` }}>
                    <p style={lb}>Sobre qual sessão avisar</p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 220, overflowY: 'auto', marginBottom: 10 }}>
                      {escolhaSessao.eventos.map((e, i) => {
                        const iso = String(e.data_evento).slice(0, 10);
                        const n = faltam(iso);
                        const on = String(e.id) === String(escolhaSessao.eventoId);
                        return (
                          <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0.35rem 0.5rem', borderRadius: 'var(--radius-md)', border: `1px solid ${on ? '#16a34a' : BRD}`, cursor: 'pointer', fontSize: '0.82rem' }}>
                            <input type="radio" name={`sessao-${c.tipo}`} checked={on} onChange={() => setEscolhaSessao({ ...escolhaSessao, eventoId: e.id, texto: textoSessao(e) })} />
                            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              <b>{iso.slice(8, 10)}/{iso.slice(5, 7)}/{iso.slice(0, 4)}</b>{e.hora_inicio ? ` ${String(e.hora_inicio).slice(0, 5)}` : ''} · {e.titulo || 'Sessão'}
                              {e.origem === 'Cronograma' && <span style={{ color: 'var(--color-text-muted)', fontSize: '0.72rem' }}> (Cronograma)</span>}
                            </span>
                            <span style={{ flexShrink: 0, fontSize: '0.72rem', color: i === 0 ? '#16a34a' : 'var(--color-text-muted)', fontWeight: i === 0 ? 800 : 600 }}>{i === 0 ? 'PRÓXIMA · ' : ''}{n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`}</span>
                          </label>
                        );
                      })}
                    </div>
                    <p style={lb}>Texto do aviso (pode ajustar)</p>
                    <textarea value={escolhaSessao.texto} maxLength={300} rows={2} onChange={(e) => setEscolhaSessao({ ...escolhaSessao, texto: e.target.value })} style={{ ...campo, width: '100%', resize: 'vertical', marginBottom: 8 }} />
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button type="button" disabled={!!enviando} onClick={() => enviarSessaoEscolhida(c)} style={{ ...btn, background: '#16a34a', borderColor: '#16a34a', color: '#fff' }}>{enviando === c.tipo ? 'Enviando…' : '▶ Enviar aviso desta sessão'}</button>
                      <button type="button" onClick={() => setEscolhaSessao(null)} style={btn}>Cancelar</button>
                      <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Vai para {pessoas.length} pessoa(s) · {(c.canais || []).includes('push') ? 'push' : ''}</span>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: 6 }}>
                      <b>Quem recebe (como está marcado):</b> {pessoas.map((p) => nomeCurto(p.nome)).join(', ') || 'ninguém'}.{' '}
                      <button type="button" onClick={() => { setEscolhaSessao(null); setAberto(null); abrirEdicao(c); }} style={{ background: 'transparent', border: 'none', color: '#c9a84c', cursor: 'pointer', fontWeight: 700, padding: 0, fontSize: '0.75rem' }}>Mudar quem recebe</button>
                    </div>
                  </div>
                )}

                {aberto === c.tipo && !editando && (
                  <div style={{ marginTop: 10, paddingTop: 6, borderTop: `1px solid ${BRD}`, maxHeight: 320, overflowY: 'auto' }}>
                    {pessoas.length === 0 && <div style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>Ninguém recebe este aviso.</div>}
                    {pessoas.map((p) => linhaPessoa(p))}
                    {c.permite_proprio && c.proprio_membro && <div style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)', marginTop: 6 }}>+ o companheiro da licença/situação, quando houver.</div>}
                  </div>
                )}

                {editando && (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${BRD}`, display: 'grid', gridTemplateColumns: estreito ? '1fr' : '1.15fr 1fr 1fr', gap: '1rem' }}>
                    <div>
                      <p style={lb}>Por cargo do Capítulo (gestão atual)</p>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                        {[...CARGOS_ARCO_REAL, CARGO_ADMIN].map((k) => <button key={k} type="button" style={chip(edit.cargos.includes(k))} onClick={() => setEdit({ ...edit, cargos: alt(edit.cargos, k) })}>{k}</button>)}
                      </div>
                      <p style={lb}>Por situação do companheiro</p>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                        {SITUACOES.map(([k, t]) => <button key={k} type="button" style={chip(edit.situacoes.includes(k))} onClick={() => setEdit({ ...edit, situacoes: alt(edit.situacoes, k) })}>{t}</button>)}
                      </div>
                      {edit.permite_proprio && (<>
                        <p style={lb}>Outros</p>
                        <button type="button" style={chip(edit.proprio_membro)} onClick={() => setEdit({ ...edit, proprio_membro: !edit.proprio_membro })}>O próprio companheiro (a licença é dele)</button>
                      </>)}
                    </div>
                    <div>
                      <p style={lb}>Pessoas avulsas (incluir / tirar)</p>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                        {edit.incluir_ids.map((id) => <button key={`i${id}`} type="button" title="Remover" style={chip(true)} onClick={() => setEdit({ ...edit, incluir_ids: edit.incluir_ids.filter((x) => x !== id) })}>+ {nomeCurto(membroPorId.get(id)?.nome || id)} ✕</button>)}
                        {edit.excluir_ids.map((id) => <button key={`e${id}`} type="button" title="Devolver à lista" style={{ ...chip(false), borderColor: '#ef4444', color: '#ef4444' }} onClick={() => setEdit({ ...edit, excluir_ids: edit.excluir_ids.filter((x) => x !== id) })}>− {nomeCurto(membroPorId.get(id)?.nome || id)} ✕</button>)}
                      </div>
                      <select value="" style={{ ...campo, marginBottom: 10 }} onChange={(e) => { const v = e.target.value; if (v) setEdit({ ...edit, incluir_ids: [...new Set([...edit.incluir_ids, v])], excluir_ids: edit.excluir_ids.filter((x) => x !== v) }); }}>
                        <option value="">＋ adicionar companheiro…</option>
                        {membrosElegiveis.filter((m) => !edit.incluir_ids.includes(String(m.id))).map((m) => <option key={m.id} value={String(m.id)}>{m.nome}</option>)}
                      </select>
                      {edit.opcoes_dias && (<>
                        <p style={lb}>Prazo do aviso</p>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                          {[...new Set([...edit.opcoes_dias, ...edit.dias_antes])].sort((a, b) => b - a).map((d) => <button key={d} type="button" style={chip(edit.dias_antes.includes(d))} onClick={() => setEdit({ ...edit, dias_antes: alt(edit.dias_antes, d) })}>{rotuloPrazo(edit.tipo, d)}</button>)}
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
                          <input type="number" min={0} max={365} value={diaNovo} placeholder="outro" onChange={(e) => setDiaNovo(e.target.value)} style={{ ...campo, width: 80 }} />
                          <span style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)' }}>{DIAS_APOS.includes(edit.tipo) ? 'dias após o vencimento' : 'dias antes'}</span>
                          <button type="button" style={btn} onClick={() => {
                            const n = parseInt(diaNovo, 10);
                            if (Number.isNaN(n) || n < 0 || n > 365) { showError('Informe um número de dias entre 0 e 365.'); return; }
                            setEdit({ ...edit, dias_antes: [...new Set([...edit.dias_antes, n])] }); setDiaNovo('');
                          }}>＋ Adicionar</button>
                        </div>
                      </>)}
                      <p style={lb}>Canais</p>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {CANAIS.map(([k, t]) => <button key={k} type="button" style={chip(edit.canais.includes(k))} onClick={() => setEdit({ ...edit, canais: alt(edit.canais, k) })}>{t}</button>)}
                      </div>
                    </div>
                    <div>
                      {edit.situacoes.length > 0 && (edit.incluir_ids.length > 0 || edit.cargos.length > 0) && (
                        <div style={{ fontSize: '0.76rem', color: '#d97706', border: '1px solid rgba(217,119,6,.45)', borderRadius: 'var(--radius-md)', padding: '0.45rem 0.6rem', marginBottom: 8 }}>
                          Com <b>{edit.situacoes.map((k) => (k === 'licenciado' ? 'Licenciados' : 'Regulares')).join(' e ')}</b> marcado, todos esses companheiros recebem, além dos cargos e pessoas escolhidos.
                          <button type="button" onClick={() => setEdit({ ...edit, situacoes: [] })} style={{ ...btn, minHeight: '1.8rem', marginTop: 6, borderColor: '#d97706', color: '#d97706', display: 'block' }}>Mandar só para os cargos e pessoas escolhidos</button>
                        </div>
                      )}
                      <p style={lb}>Com esta escolha: {pessoas.length} pessoa(s)</p>
                      <div style={{ maxHeight: 260, overflowY: 'auto', marginBottom: 10 }}>
                        {pessoas.map((p) => linhaPessoa(p, p.membro_id && !edit.incluir_ids.includes(String(p.membro_id)) ? (
                          <button type="button" title="Tirar desta lista" onClick={() => setEdit({ ...edit, excluir_ids: [...new Set([...edit.excluir_ids, String(p.membro_id)])] })} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontWeight: 800 }}>−</button>
                        ) : null))}
                        {!pessoas.length && <div style={{ fontSize: '0.8rem', color: '#d97706' }}>Ninguém selecionado.</div>}
                        {edit.permite_proprio && edit.proprio_membro && <div style={{ fontSize: '0.76rem', color: 'var(--color-text-muted)', marginTop: 6 }}>+ o companheiro da licença, quando houver.</div>}
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" disabled={salvando} onClick={salvarEdicao} style={{ ...btn, background: '#7c5e1e', borderColor: '#7c5e1e', color: '#fff' }}>{salvando ? 'Salvando…' : 'Salvar'}</button>
                        <button type="button" onClick={() => setEdit(null)} style={btn}>Cancelar</button>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', marginTop: 6 }}>A escolha só vale para o envio depois de clicar em Salvar.</div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {visao === 'enviar' && (() => {
        const base = cfgs.find((c) => c.tipo === avulso.baseTipo);
        const todos = destinatarios({ situacoes: ['regular', 'licenciado'] });
        const candidatos = [...todos, ...destinatarios({ cargos: [CARGO_ADMIN] }).filter((a) => !todos.some((t) => t.chave === a.chave))]
          .sort((a, b) => a.nome.localeCompare(b.nome));
        const pessoas = avulso.origem === 'todos' ? todos
          : avulso.origem === 'aviso' ? (base ? destinatarios(base) : [])
          : candidatos.filter((p) => avulso.sel.includes(p.chave));
        const comAp = pessoas.filter((p) => p.aparelhos > 0).length;
        const comEmail = pessoas.filter((p) => p.email).length;
        const visiveis = candidatos.filter((p) => !buscaAv || p.nome.toLowerCase().includes(buscaAv.toLowerCase()));
        return (
          <div style={{ display: 'grid', gridTemplateColumns: estreito ? '1fr' : '1.2fr 1fr', gap: '0.75rem', alignItems: 'start' }}>
            <div style={card}>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>📣 Enviar um aviso agora</div>
              <p style={lb}>Título</p>
              <input value={avulso.titulo} maxLength={80} onChange={(e) => setAvulso({ ...avulso, titulo: e.target.value })} placeholder="Ex.: Sessão de hoje adiada para 20h30" style={{ ...campo, width: '100%', marginBottom: 10 }} />
              <p style={lb}>Mensagem</p>
              <textarea value={avulso.mensagem} maxLength={600} rows={4} onChange={(e) => setAvulso({ ...avulso, mensagem: e.target.value })} placeholder="Texto que aparece na notificação e no e-mail" style={{ ...campo, width: '100%', marginBottom: 10, resize: 'vertical' }} />
              <p style={lb}>Canais</p>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                {CANAIS.map(([k, t]) => <button key={k} type="button" style={chip(avulso.canais.includes(k))} onClick={() => setAvulso({ ...avulso, canais: alt(avulso.canais, k) })}>{t}</button>)}
              </div>
              <p style={lb}>Ao tocar na notificação, abrir</p>
              <select value={avulso.tela} onChange={(e) => setAvulso({ ...avulso, tela: e.target.value })} style={{ ...campo, marginBottom: 10 }}>
                {TELAS_ABRIR.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
              <p style={lb}>Para quem</p>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                {[['todos', 'Todo o quadro'], ['aviso', 'Mesmos de um aviso'], ['escolher', 'Escolher pessoas']].map(([k, t]) => (
                  <button key={k} type="button" style={chip(avulso.origem === k)} onClick={() => setAvulso({ ...avulso, origem: k })}>{t}</button>
                ))}
              </div>
              {avulso.origem === 'aviso' && (
                <select value={avulso.baseTipo} onChange={(e) => setAvulso({ ...avulso, baseTipo: e.target.value })} style={{ ...campo, marginBottom: 8 }}>
                  <option value="">Escolha o aviso…</option>
                  {cfgs.map((c) => <option key={c.tipo} value={c.tipo}>{c.icone} {c.nome}</option>)}
                </select>
              )}
              <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', margin: '0.4rem 0 0.8rem' }}>
                {pessoas.length} pessoa(s) · <span style={{ color: '#16a34a' }}>{comAp} com celular ativado</span> · {comEmail} com e-mail
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" disabled={!!enviando} onClick={() => enviarAvulso(pessoas)} style={{ ...btn, background: '#7c5e1e', borderColor: '#7c5e1e', color: '#fff' }}>{enviando === 'avulso' ? 'Enviando…' : '📣 Enviar agora'}</button>
                <button type="button" onClick={() => setAvulso(avulsoVazio)} style={btn}>Limpar</button>
              </div>
            </div>
            <div style={card}>
              {avulso.origem === 'escolher' ? (<>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                  <input value={buscaAv} onChange={(e) => setBuscaAv(e.target.value)} placeholder="🔍 Buscar…" style={{ ...campo, flex: 1, minWidth: 140 }} />
                  <button type="button" style={btn} onClick={() => setAvulso({ ...avulso, sel: candidatos.map((p) => p.chave) })}>Todos</button>
                  <button type="button" style={btn} onClick={() => setAvulso({ ...avulso, sel: [] })}>Nenhum</button>
                </div>
                <div style={{ maxHeight: 420, overflowY: 'auto' }}>
                  {visiveis.map((p) => (
                    <label key={p.chave} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0.3rem 0', borderBottom: `1px solid ${BRD}`, fontSize: '0.82rem', cursor: 'pointer' }}>
                      <input type="checkbox" checked={avulso.sel.includes(p.chave)} onChange={() => setAvulso({ ...avulso, sel: alt(avulso.sel, p.chave) })} style={{ width: 18, height: 18 }} />
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nomeCurto(p.nome)}</span>
                      <span style={{ flexShrink: 0, color: p.aparelhos ? '#16a34a' : p.email ? '#d97706' : '#ef4444' }}>{p.aparelhos ? `📱 ${p.aparelhos}` : p.email ? 'só e-mail' : 'sem e-mail'}</span>
                    </label>
                  ))}
                </div>
              </>) : (<>
                <p style={lb}>Quem vai receber</p>
                <div style={{ maxHeight: 420, overflowY: 'auto' }}>
                  {pessoas.map((p) => linhaPessoa(p))}
                  {!pessoas.length && <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>Ninguém selecionado.</div>}
                </div>
              </>)}
            </div>
          </div>
        );
      })()}

      {visao === 'pessoa' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', color: 'var(--color-text)' }}>
            <input type="checkbox" checked={soSemAparelho} onChange={(e) => setSoSemAparelho(e.target.checked)} style={{ width: 18, height: 18 }} /> Mostrar só quem está sem aparelho
          </label>
          {porPessoa.filter((p) => !soSemAparelho || !p.aparelhos).map((p) => (
            <div key={p.chave} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <b style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nome}</b>
                <span style={{ flexShrink: 0, fontSize: '0.78rem', color: p.aparelhos ? '#16a34a' : p.email ? '#d97706' : '#ef4444' }}>{p.aparelhos ? `📱 ${p.aparelhos} aparelho(s)` : p.email ? 'sem aparelho · só e-mail' : 'sem aparelho e sem e-mail'}</span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>{p.avisos.map((a) => <span key={a} style={tag}>{a}</span>)}</div>
            </div>
          ))}
          {!porPessoa.length && <div style={{ color: 'var(--color-text-muted)' }}>Ninguém recebe avisos no momento.</div>}
        </div>
      )}

      {visao === 'historico' && (
        <div style={card}>
          {logs.length === 0 && <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', margin: 0, padding: '1rem' }}>Nenhum envio registrado ainda.</p>}
          {logs.map((x, i) => (
            <div key={x.id || i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', padding: '0.4rem 0', borderBottom: i < logs.length - 1 ? `1px solid ${BRD}` : 'none', fontSize: '0.8rem' }}>
              <span>{x.tipo === 'ar_avulso' ? '📣 Aviso avulso' : (cfgs.find((c) => c.tipo === x.tipo)?.nome || x.tipo)}{x.detalhe ? ` · ${x.detalhe}` : ''}</span>
              <span style={{ color: 'var(--color-text-muted)' }}>{x.canal === 'email' ? '✉️' : '📱'} {typeof x.enviados === 'number' ? `${x.enviados} envio(s)` : ''} · {fmt(x.created_at)}</span>
            </div>
          ))}
        </div>
      )}

      <p style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', marginTop: '1rem' }}>
        Só recebem companheiros ativos, regulares e licenciados (o companheiro de homenagem fica de fora). Push só chega a quem tem login e ativou as notificações no próprio celular; os demais recebem por e-mail, se tiverem e-mail no cadastro. O horário de envio é fixo (agendamento no servidor).
      </p>
    </div>
  );
}

