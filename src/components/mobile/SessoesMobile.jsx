// Sessões e presença — versão celular: cadastro de sessões, lista e registro de presença/visitantes.
import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../supabaseClient';
import RegistroPresenca from '../RegistroPresenca';
import ModalComposicaoLoja from '../ModalComposicaoLoja';
import { LinksSessao, ConfirmarPresencas } from './LinksConfirmacaoMobile';

const MESES_LONGO = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const COR_GRAU = { 1: '#eab308', 2: '#10b981', 3: '#3b82f6', 4: '#8b5cf6' };
const pad = (n) => String(n).padStart(2, '0');
const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const relUm = (r) => (Array.isArray(r) ? r[0] : r);

const paginar = async (montar) => {
  let todos = []; let de = 0;
  while (true) {
    const { data, error } = await montar().range(de, de + 999);
    if (error) throw error;
    todos = todos.concat(data || []);
    if (!data || data.length < 1000) break;
    de += 1000;
  }
  return todos;
};

const FORM_VAZIO = { dataSessao: '', grauSessao: '', classificacaoId: '', horario: '20:00', observacoes: '' };

export default function SessoesMobile() {
  const [registroId, setRegistroId] = useState(null);
  const [ano, setAno] = useState(new Date().getFullYear());
  const [anos, setAnos] = useState([]);
  const [sessoes, setSessoes] = useState([]);
  const [pres, setPres] = useState({});
  const [graus, setGraus] = useState([]);
  const [classif, setClassif] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);       // null = fechado
  const [editando, setEditando] = useState(null);
  const [excluindo, setExcluindo] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState({ tipo: '', texto: '' });
  const [existentes, setExistentes] = useState([]);
  const [composicao, setComposicao] = useState(null);
  const [podeGerir, setPodeGerir] = useState(false);   // mesma regra da Recepção no PC
  const [linksId, setLinksId] = useState(null);
  const [confirmarId, setConfirmarId] = useState(null);
  const [pendConf, setPendConf] = useState({});          // sessão → nº de pendências (visitantes + QR)
  const [autoridades, setAutoridades] = useState(0);
  const [visitantesTot, setVisitantesTot] = useState(0);
  const [visitas, setVisitas] = useState([]);       // visitas dos irmãos a outras Lojas (ano)
  const [lojasCad, setLojasCad] = useState([]);
  const [excVisita, setExcVisita] = useState(null);
  const [abertos, setAbertos] = useState({}); // mês → aberto/fechado (padrão: só o mês atual)
  const [grauFiltro, setGrauFiltro] = useState('todas'); // filtro por grau da sessão
  const [acoesDe, setAcoesDe] = useState(null);           // sessão com a janela de ações aberta
  const hoje = hojeLocal();

  const avisar = (tipo, texto) => { setMsg({ tipo, texto }); setTimeout(() => setMsg({ tipo: '', texto: '' }), 3500); };

  useEffect(() => {
    supabase.rpc('recepcao_pode_gerir').then(({ data }) => setPodeGerir(!!data));
    supabase.from('graus_sessao').select('*').order('grau_minimo_requerido').then(({ data }) => setGraus(data || []));
    supabase.from('classificacoes_sessao').select('*').order('nome').then(({ data }) => setClassif(data || []));
  }, []);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const { data: todos } = await supabase.from('sessoes_presenca').select('data_sessao');
      if (todos?.length) {
        const lista = [...new Set(todos.map(s => parseInt(s.data_sessao.slice(0, 4), 10)))].sort((a, b) => b - a);
        if (!lista.includes(new Date().getFullYear())) lista.unshift(new Date().getFullYear());
        setAnos(lista);
      }
      const { data } = await supabase
        .from('sessoes_presenca')
        .select('*, graus_sessao:grau_sessao_id(nome), classificacoes_sessao:classificacao_id(nome)')
        .gte('data_sessao', `${ano}-01-01`).lte('data_sessao', `${ano}-12-31`)
        .order('data_sessao', { ascending: false });
      setSessoes(data || []);
      const ids = (data || []).map(s => s.id);
      // Mesma fonte do PC (vw_resumo_sessoes), para os números baterem
      const mapa = {};
      if (ids.length) {
        const { data: resumoView } = await supabase.from('vw_resumo_sessoes')
          .select('id, total_registros, total_presentes, total_visitantes')
          .gte('data_sessao', `${ano}-01-01`).lte('data_sessao', `${ano}-12-31`);
        (resumoView || []).forEach(r => { mapa[r.id] = { total: r.total_registros || 0, presentes: r.total_presentes || 0, visitantes: r.total_visitantes || 0 }; });
        setVisitantesTot((resumoView || []).reduce((a, r) => a + (r.total_visitantes || 0), 0));
        const { data: aut } = await supabase.from('visitantes_sessao').select('sessao_id').eq('eh_autoridade', true).in('sessao_id', ids);
        setAutoridades((aut || []).length);
      } else { setVisitantesTot(0); setAutoridades(0); }
      setPres(mapa);
      const pc = {};
      if (ids.length) {
        const [vp, qp] = await Promise.all([
          supabase.from('visitas_pendentes').select('sessao_id').in('sessao_id', ids).eq('status', 'pendente'),
          supabase.from('presencas_qr').select('sessao_id').in('sessao_id', ids).eq('status', 'pendente'),
        ]);
        [...(vp.data || []), ...(qp.data || [])].forEach(x => { pc[x.sessao_id] = (pc[x.sessao_id] || 0) + 1; });
      }
      setPendConf(pc);
      const [vis, lj] = await Promise.all([
        supabase.from('visitas_outras_lojas').select('*, irmaos(nome), potencias_masonicas(sigla)')
          .gte('data_visita', `${ano}-01-01`).lte('data_visita', `${ano}-12-31`).order('data_visita', { ascending: false }),
        supabase.from('lojas_visitantes').select('*'),
      ]);
      setVisitas(vis.data || []);
      setLojasCad(lj.data || []);
    } catch (e) {
      avisar('erro', 'Erro ao carregar sessões.');
    } finally { setLoading(false); }
  }, [ano]);

  useEffect(() => { if (!registroId) carregar(); }, [carregar, registroId]);

  // aviso de duplicidade
  useEffect(() => {
    if (!form?.dataSessao) { setExistentes([]); return; }
    let cancel = false;
    supabase.from('sessoes_presenca').select('id, grau_sessao_id').eq('data_sessao', form.dataSessao)
      .then(({ data }) => { if (!cancel) setExistentes(data || []); });
    return () => { cancel = true; };
  }, [form?.dataSessao]);

  const duplicada = !!form && existentes.some(e => e.grau_sessao_id === form.grauSessao && e.id !== editando);

  // Mesmo cálculo do PC: média dos % de cada sessão que tem registro de presença
  const resumo = useMemo(() => {
    const comReg = sessoes.filter(s => pres[s.id]?.total > 0);
    const pcts = comReg.map(s => (pres[s.id].presentes / pres[s.id].total) * 100);
    const passadas = sessoes.filter(s => s.data_sessao <= hoje);
    return {
      total: sessoes.length,
      pct: pcts.length ? Math.round(pcts.reduce((a, x) => a + x, 0) / pcts.length) : null,
      media: comReg.length ? Math.round(comReg.reduce((a, s) => a + pres[s.id].presentes, 0) / comReg.length) : null,
      pendentes: passadas.filter(s => !(pres[s.id]?.total > 0)).length,
    };
  }, [sessoes, pres, hoje]);

  const mesAtual = hoje.slice(0, 7);
  const grupos = useMemo(() => {
    const g = [];
    sessoes.forEach(s => {
      const ch = s.data_sessao.slice(0, 7);
      const u = g[g.length - 1];
      if (u && u.chave === ch) u.itens.push(s); else g.push({ chave: ch, itens: [s] });
    });
    return g;
  }, [sessoes]);
  const estaAberto = (ch) => (abertos[ch] !== undefined ? abertos[ch] : ch === mesAtual);

  const nomeCurto = (n) => {
    if (!n) return '';
    const p = n.trim().split(/\s+/);
    if (p.length <= 2) return n;
    return `${p[0]} ${p[p.length - 1]}`;
  };
  const lojaDe = (v) => lojasCad.find(x => String(x.id) === String(v.loja_id));
  const nomeLojaVisita = (v) => { const l = lojaDe(v); return l ? `${l.eh_potencia ? '' : `${l.prefixo || 'ARLS'} `}${l.nome}` : (v.nome_loja || ''); };
  const orienteVisita = (v) => lojaDe(v)?.oriente || v.oriente || '';
  const visitasPorMes = useMemo(() => {
    const m = {};
    visitas.forEach(v => { const ch = String(v.data_visita).slice(0, 7); (m[ch] = m[ch] || []).push(v); });
    return m;
  }, [visitas]);

  const excluirVisita = async () => {
    const alvo = excVisita; setExcVisita(null);
    const { data, error } = await supabase.from('visitas_outras_lojas').delete().eq('id', alvo.id).select();
    if (error || !data?.length) { avisar('erro', 'Não foi possível excluir a visita (sem permissão).'); return; }
    avisar('sucesso', 'Visita excluída.');
    carregar();
  };

  const abrirComposicao = async (s) => {
    const { data, error } = await supabase.from('vw_resumo_sessoes').select('*').eq('id', s.id).maybeSingle();
    if (error || !data) { avisar('erro', 'Não foi possível carregar a composição.'); return; }
    const { data: aut } = await supabase.from('visitantes_sessao').select('sessao_id').eq('eh_autoridade', true).eq('sessao_id', s.id);
    setComposicao({
      ...data,
      graus_presentes: {
        aprendizes: data.presentes_aprendizes,
        companheiros: data.presentes_companheiros,
        mestres: data.presentes_mestres,
        mestres_instalados: data.presentes_mestres_instalados,
      },
      qtd_autoridades: (aut || []).length,
      teve_visita_autoridade: (aut || []).length > 0,
    });
  };

  const abrirNova = () => {
    setEditando(null);
    setForm({ ...FORM_VAZIO, grauSessao: graus[0]?.id || '' });
  };
  const abrirEditar = (s) => {
    setEditando(s.id);
    setForm({
      dataSessao: s.data_sessao, grauSessao: s.grau_sessao_id, classificacaoId: s.classificacao_id || '',
      horario: s.horario ? String(s.horario).substring(0, 5) : '', observacoes: s.observacoes || '',
    });
  };

  const salvar = async () => {
    if (!form.dataSessao) { avisar('erro', 'Informe a data da sessão.'); return; }
    if (duplicada) { avisar('erro', 'Já existe sessão nesta data e grau.'); return; }
    setSalvando(true);
    try {
      const payload = {
        data_sessao: form.dataSessao, grau_sessao_id: form.grauSessao,
        classificacao_id: form.classificacaoId || null, horario: form.horario || null, observacoes: form.observacoes || null,
      };
      const q = editando
        ? supabase.from('sessoes_presenca').update(payload).eq('id', editando)
        : supabase.from('sessoes_presenca').insert([payload]);
      const { error } = await q;
      if (error) throw error;
      setForm(null); setEditando(null);
      avisar('sucesso', editando ? 'Sessão atualizada!' : 'Sessão cadastrada!');
      carregar();
    } catch (e) { avisar('erro', e.message || 'Erro ao salvar sessão.'); }
    finally { setSalvando(false); }
  };

  const excluir = async () => {
    const alvo = excluindo; setExcluindo(null);
    const { error } = await supabase.from('sessoes_presenca').delete().eq('id', alvo.id);
    if (error) { avisar('erro', 'Erro ao excluir sessão.'); return; }
    avisar('sucesso', 'Sessão excluída.');
    carregar();
  };

  if (registroId) {
    return <RegistroPresenca sessaoId={registroId} onVoltar={() => setRegistroId(null)} mobile />;
  }

  // ── Modelo "linha do tempo" ──
  const OURO = '#c9a84c';
  const grauCurto = (n) => String(n || '').replace(/^sess[aã]o\s+(de\s+)?/i, '');
  const diaSemana = (iso, tipo = 'short') => {
    const t = new Date(`${iso}T00:00:00`).toLocaleDateString('pt-BR', { weekday: tipo }).replace('.', '');
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const gruposFiltrados = grupos
    .map(gr => ({ ...gr, itens: grauFiltro === 'todas' ? gr.itens : gr.itens.filter(s => String(s.grau_sessao_id) === String(grauFiltro)) }))
    .filter(gr => gr.itens.length > 0);
  // Anel com o % de presença: verde a partir de 50%, laranja abaixo; tracejado se agendada ou sem lista
  const anel = (s, tam = 52) => {
    const p = pres[s.id];
    if (s.data_sessao > hoje || !p?.total) {
      const fut = s.data_sessao > hoje;
      return <div style={{ width: tam, height: tam, flexShrink: 0, borderRadius: '50%', border: `3px dashed ${fut ? 'var(--color-surface-3)' : '#f59e0b'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: fut ? 18 : 16, fontWeight: 800, color: '#f59e0b' }}>{fut ? '🗓' : '!'}</div>;
    }
    const pc = Math.round((p.presentes / p.total) * 100);
    const cor = pc >= 50 ? '#10b981' : '#f59e0b';
    return (
      <div style={{ width: tam, height: tam, flexShrink: 0, borderRadius: '50%', background: `conic-gradient(${cor} 0 ${pc}%, var(--color-surface-2) ${pc}% 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: tam - 10, height: tam - 10, borderRadius: '50%', background: 'var(--color-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: tam > 56 ? 15 : 13, fontWeight: 800, color: 'var(--color-text)' }}>{pc}%</div>
      </div>
    );
  };

  const inp = { width: '100%', height: '2.5rem', padding: '0 0.7rem', borderRadius: 8, background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border-light)', fontSize: '0.9rem', boxSizing: 'border-box' };
  const lbl = { fontSize: '0.68rem', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', margin: '0.6rem 0 0.25rem', display: 'block' };

  return (
    <div style={{ paddingBottom: '1rem' }}>
      {msg.texto && (
        <div style={{ padding: '0.55rem 0.8rem', borderRadius: 8, marginBottom: '0.6rem', fontSize: '0.82rem', fontWeight: 600,
          background: msg.tipo === 'sucesso' ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)', color: msg.tipo === 'sucesso' ? '#10b981' : '#ef4444' }}>
          {msg.tipo === 'sucesso' ? '✅' : '❌'} {msg.texto}
        </div>
      )}

      {/* Números do ano: 4 quadros, 2 por linha, sem passar da tela */}
      <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.4rem', marginBottom: '0.7rem' }}>
        {[
          [resumo.total, 'Total de Sessões', '📝', '#3b82f6'],
          [resumo.pct == null ? '—' : `${resumo.pct}%`, '% de Presença', '✅', '#10b981'],
          [visitas.length, 'Visitas Feitas', '🧳', '#ec4899'],
          [visitantesTot, 'Total de Visitas', '👥', OURO],
        ].map(([v, r, ic, c]) => (
          <div key={r} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderTop: `3px solid ${c}`, borderRadius: 12, padding: '7px 9px', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <div style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 9, background: `${c}22`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15 }}>{ic}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.1, color: 'var(--color-text)' }}>{v}</div>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r}</div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.7rem' }}>
        <select value={ano} onChange={e => setAno(parseInt(e.target.value, 10))}
          style={{ ...inp, width: '6rem', flexShrink: 0, height: '2.75rem', borderRadius: 12, fontSize: 16, fontWeight: 700, background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
          {(anos.length ? anos : [ano]).map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <button onClick={abrirNova} style={{ flex: 1, height: '2.75rem', borderRadius: 12, border: 'none', background: OURO, color: '#1e293b', fontWeight: 800, fontSize: 16 }}>＋ Nova sessão</button>
      </div>

      {/* Filtro por grau: 4 por linha, sobra centralizada */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginBottom: '0.8rem' }}>
        {[{ id: 'todas', nome: 'Todas' }, ...graus].map(g => {
          const on = String(grauFiltro) === String(g.id);
          return (
            <button key={g.id} type="button" onClick={() => setGrauFiltro(g.id)}
              style={{ width: 'calc(25% - 4.5px)', padding: '0.5rem 0.1rem', borderRadius: 999, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                background: on ? OURO : 'var(--color-surface)', color: on ? '#1e293b' : 'var(--color-text)', border: `1px solid ${on ? OURO : 'var(--color-border)'}` }}>
              {g.id === 'todas' ? 'Todas' : (grauCurto(g.nome).length > 9 ? `${grauCurto(g.nome).slice(0, 6)}.` : grauCurto(g.nome))}
            </button>
          );
        })}
      </div>

      {loading ? <p style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}>Carregando...</p>
        : gruposFiltrados.length === 0 ? <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', fontSize: 15 }}>Nenhuma sessão em {ano}{grauFiltro !== 'todas' ? ' neste grau' : ''}.</p>
        : gruposFiltrados.map(gr => {
          const aberto = estaAberto(gr.chave);
          const [ay, am] = gr.chave.split('-').map(Number);
          return (
            <div key={gr.chave} style={{ marginBottom: '0.4rem' }}>
              <button onClick={() => setAbertos(o => ({ ...o, [gr.chave]: !aberto }))}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.55rem 0.2rem', background: 'none', border: 'none',
                  color: gr.chave === mesAtual ? OURO : 'var(--color-text-muted)', fontWeight: 800, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <span>{MESES_LONGO[am - 1]} {ay}</span>
                <span>{gr.itens.length} {gr.itens.length === 1 ? 'sessão' : 'sessões'} {aberto ? '▾' : '▸'}</span>
              </button>
              {aberto && (
                <div style={{ position: 'relative', paddingLeft: 16, marginTop: '0.2rem' }}>
                  <div style={{ position: 'absolute', left: 5, top: 6, bottom: 8, width: 2, background: 'var(--color-surface-2)' }} />
                  {gr.itens.map(s => {
                    const cg = COR_GRAU[s.grau_sessao_id] || '#64748b';
                    const p = pres[s.id];
                    const futura = s.data_sessao > hoje;
                    const pend = podeGerir ? (pendConf[s.id] || 0) : 0;
                    const cls = relUm(s.classificacoes_sessao)?.nome;
                    const linha3 = s.observacoes ? `💬 ${s.observacoes}` : futura ? 'Agendada' : p?.total ? `${p.presentes} de ${p.total} irmãos` : '⚠ Lançar presença';
                    return (
                      <div key={s.id} role="button" onClick={() => setAcoesDe(s)}
                        style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 14, padding: '0.65rem 0.75rem', marginBottom: '0.5rem', cursor: 'pointer' }}>
                        <div style={{ position: 'absolute', left: -16, top: '50%', marginTop: -6, width: 12, height: 12, borderRadius: '50%', background: cg, boxShadow: '0 0 0 3px var(--color-bg)' }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            {diaSemana(s.data_sessao)} {s.data_sessao.slice(8, 10)}/{s.data_sessao.slice(5, 7)}
                            {pend > 0 && <span style={{ background: '#ef4444', color: '#fff', fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '0.05rem 0.45rem' }}>{pend} p/ confirmar</span>}
                          </div>
                          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-text)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {grauCurto(relUm(s.graus_sessao)?.nome) || '—'}{cls && <span style={{ color: '#f59e0b', fontWeight: 600, fontSize: 14 }}> · {cls}</span>}
                          </div>
                          <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: !futura && !p?.total && !s.observacoes ? '#f59e0b' : 'var(--color-text-muted)' }}>{linha3}</div>
                        </div>
                        {anel(s)}
                      </div>
                    );
                  })}
                </div>
              )}
              {aberto && (visitasPorMes[gr.chave] || []).length > 0 && grauFiltro === 'todas' && (
                <div style={{ border: '1px dashed #f59e0b', borderRadius: 12, background: 'rgba(245,158,11,0.07)', padding: '0.6rem', margin: '0.2rem 0 0.6rem' }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: '#f59e0b', marginBottom: '0.45rem' }}>📍 Visitas dos Irmãos a Outras Lojas · {visitasPorMes[gr.chave].length}</div>
                  {visitasPorMes[gr.chave].map(v => (
                    <div key={v.id} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, padding: '0.5rem 0.7rem', marginBottom: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, color: 'var(--color-text)' }}>
                          <span style={{ color: 'var(--color-text-muted)' }}>{v.data_visita.slice(8, 10)}/{v.data_visita.slice(5, 7)} · </span>
                          <b>{nomeCurto(v.irmaos?.nome)}</b>
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', wordBreak: 'break-word' }}>
                          {nomeLojaVisita(v)} · {v.potencias_masonicas?.sigla || 'N/A'} · {orienteVisita(v)}
                        </div>
                      </div>
                      {podeGerir && <button onClick={() => setExcVisita(v)} aria-label="Excluir visita" style={{ background: 'transparent', border: 'none', color: '#ef4444', fontSize: '1rem', padding: '0.4rem' }}>🗑️</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

      {/* Janela da sessão: resumo + ações em quadros */}
      {acoesDe && (() => {
        const s = acoesDe;
        const p = pres[s.id];
        const pend = pendConf[s.id] || 0;
        const cls = relUm(s.classificacoes_sessao)?.nome;
        const fechar = () => setAcoesDe(null);
        const quadro = (ic, rot, onClick, opt = {}) => (
          <button key={rot} type="button" onClick={() => { fechar(); onClick(); }}
            style={{ position: 'relative', width: 'calc(33.333% - 6px)', background: 'var(--color-bg)', border: `1px solid ${opt.borda || 'var(--color-surface-2)'}`, borderRadius: 14, padding: '0.75rem 0.2rem', color: opt.cor || 'var(--color-text)', cursor: 'pointer' }}>
            <div style={{ fontSize: 22 }}>{ic}</div>
            <div style={{ fontSize: 13, fontWeight: 700, marginTop: 3 }}>{rot}</div>
            {opt.selo ? <span style={{ position: 'absolute', top: 6, right: 8, background: '#ef4444', color: '#fff', fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '0.05rem 0.4rem' }}>{opt.selo}</span> : null}
          </button>
        );
        return (
          <div onClick={fechar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 60, display: 'flex', alignItems: 'flex-end' }}>
            <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxHeight: '90vh', overflowY: 'auto', background: 'var(--color-surface)', borderRadius: '22px 22px 0 0', padding: '0.6rem 1rem', paddingBottom: 'calc(1.2rem + env(safe-area-inset-bottom, 0px))', boxSizing: 'border-box', boxShadow: '0 -6px 24px rgba(0,0,0,0.4)' }}>
              <div style={{ width: 40, height: 5, borderRadius: 3, background: 'var(--color-surface-3)', margin: '0 auto 0.9rem' }} />
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)' }}>{relUm(s.graus_sessao)?.nome || 'Sessão'} · {s.data_sessao.slice(8, 10)}/{s.data_sessao.slice(5, 7)}</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: '0.9rem' }}>
                {[cls, diaSemana(s.data_sessao, 'long'), s.horario ? String(s.horario).slice(0, 5) : null].filter(Boolean).join(' · ')}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', background: 'var(--color-bg)', borderRadius: 14, padding: '0.75rem', marginBottom: '0.8rem' }}>
                {anel(s, 62)}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--color-text)' }}>
                    {s.data_sessao > hoje ? 'Sessão agendada' : p?.total ? `${p.presentes} de ${p.total} presentes` : 'Presença ainda não lançada'}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
                    {[p?.total ? `${p.total - p.presentes} ausentes` : null, `${p?.visitantes || 0} visitantes`].filter(Boolean).join(' · ')}
                  </div>
                  {s.observacoes && <div style={{ fontSize: 13, color: 'var(--color-text-muted)', wordBreak: 'break-word' }}>💬 {s.observacoes}</div>}
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                {quadro('📝', 'Presença', () => setRegistroId(s.id), { cor: 'var(--color-accent-light, #60a5fa)', borda: 'rgba(59,130,246,0.55)' })}
                {podeGerir && quadro('🔗', 'Links', () => setLinksId(s.id))}
                {podeGerir && quadro('✅', 'Confirmar', () => setConfirmarId(s.id), { selo: pend })}
                {quadro('👥', 'Composição', () => abrirComposicao(s))}
                {quadro('✏️', 'Editar', () => abrirEditar(s))}
                {quadro('🗑️', 'Excluir', () => setExcluindo(s), { cor: '#ef4444', borda: 'rgba(239,68,68,0.4)' })}
              </div>
            </div>
          </div>
        );
      })()}
      {/* Formulário (folha) */}
      {form && (
        <div onClick={() => setForm(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 60, display: 'flex', alignItems: 'flex-end' }}>
          <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxHeight: '92vh', overflowY: 'auto', background: 'var(--color-surface)', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: '1rem', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--color-text)' }}>{editando ? '✏️ Editar sessão' : '➕ Nova sessão'}</h3>
              <button onClick={() => setForm(null)} style={{ background: 'none', border: 'none', fontSize: '1.4rem', color: 'var(--color-text-muted)' }}>×</button>
            </div>
            <label style={lbl}>Data</label>
            <input type="date" value={form.dataSessao} onChange={e => setForm(f => ({ ...f, dataSessao: e.target.value }))} style={inp} />
            <label style={lbl}>Grau da sessão</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {graus.map(g => {
                const sel = form.grauSessao === g.id; const c = COR_GRAU[g.id] || '#64748b';
                return <button key={g.id} type="button" onClick={() => setForm(f => ({ ...f, grauSessao: g.id }))}
                  style={{ padding: '0.45rem 0.8rem', borderRadius: 999, fontSize: '0.8rem', fontWeight: 700, border: `1px solid ${c}`, background: sel ? c : 'transparent', color: sel ? '#fff' : c }}>{g.nome}</button>;
              })}
            </div>
            {duplicada && <p style={{ color: '#ef4444', fontSize: '0.75rem', margin: '0.4rem 0 0' }}>⚠ Já existe sessão neste grau nesta data.</p>}
            <label style={lbl}>Classificação</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {[{ id: '', nome: 'Nenhuma' }, ...classif].map(c => {
                const sel = String(form.classificacaoId) === String(c.id);
                return <button key={c.id === '' ? 'n' : c.id} type="button" onClick={() => setForm(f => ({ ...f, classificacaoId: c.id }))}
                  style={{ padding: '0.45rem 0.8rem', borderRadius: 999, fontSize: '0.8rem', fontWeight: 600, border: '1px solid var(--color-border-light)', background: sel ? 'var(--color-accent)' : 'transparent', color: sel ? '#fff' : 'var(--color-text)' }}>{c.nome}</button>;
              })}
            </div>
            <label style={lbl}>Horário</label>
            <input type="time" value={form.horario} onChange={e => setForm(f => ({ ...f, horario: e.target.value }))} style={inp} />
            <label style={lbl}>Observações</label>
            <textarea rows={2} value={form.observacoes} onChange={e => setForm(f => ({ ...f, observacoes: e.target.value }))} style={{ ...inp, height: 'auto', padding: '0.5rem 0.7rem' }} />
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
              <button onClick={() => setForm(null)} style={{ flex: 1, height: '2.6rem', borderRadius: 8, background: 'transparent', border: '1px solid var(--color-border-light)', color: 'var(--color-text-muted)', fontWeight: 600 }}>Cancelar</button>
              <button onClick={salvar} disabled={salvando} style={{ flex: 2, height: '2.6rem', borderRadius: 8, border: 'none', background: 'var(--color-accent)', color: '#fff', fontWeight: 700, opacity: salvando ? 0.6 : 1 }}>{salvando ? 'Salvando...' : 'Salvar'}</button>
            </div>
          </div>
        </div>
      )}

      {composicao && <ModalComposicaoLoja sessao={composicao} onFechar={() => setComposicao(null)} />}

      {excluindo && (
        <div onClick={() => setExcluindo(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--color-surface)', borderRadius: 12, borderTop: '3px solid #ef4444', width: '100%', maxWidth: 380, padding: '1.1rem' }}>
            <h3 style={{ margin: 0, color: 'var(--color-text)', fontSize: '1rem' }}>🗑️ Excluir sessão?</h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
              {excluindo.data_sessao.split('-').reverse().join('/')} — as presenças lançadas nela também serão apagadas.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button onClick={() => setExcluindo(null)} style={{ flex: 1, height: '2.5rem', borderRadius: 8, background: 'transparent', border: '1px solid var(--color-border-light)', color: 'var(--color-text-muted)' }}>Cancelar</button>
              <button onClick={excluir} style={{ flex: 1, height: '2.5rem', borderRadius: 8, border: 'none', background: '#ef4444', color: '#fff', fontWeight: 700 }}>Excluir</button>
            </div>
          </div>
        </div>
      )}
      {excVisita && (
        <div onClick={() => setExcVisita(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--color-surface)', borderRadius: 12, borderTop: '3px solid #ef4444', width: '100%', maxWidth: 380, padding: '1.1rem' }}>
            <h3 style={{ margin: 0, color: 'var(--color-text)', fontSize: '1rem' }}>🗑️ Excluir visita?</h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
              {nomeCurto(excVisita.irmaos?.nome)} — {nomeLojaVisita(excVisita)} em {excVisita.data_visita.split('-').reverse().join('/')}.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button onClick={() => setExcVisita(null)} style={{ flex: 1, height: '2.5rem', borderRadius: 8, background: 'transparent', border: '1px solid var(--color-border-light)', color: 'var(--color-text-muted)' }}>Cancelar</button>
              <button onClick={excluirVisita} style={{ flex: 1, height: '2.5rem', borderRadius: 8, border: 'none', background: '#ef4444', color: '#fff', fontWeight: 700 }}>Excluir</button>
            </div>
          </div>
        </div>
      )}
      {linksId && <LinksSessao sessaoId={linksId} onFechar={() => setLinksId(null)} />}
      {confirmarId && <ConfirmarPresencas sessaoId={confirmarId} onFechar={() => setConfirmarId(null)} onMudou={carregar} />}
    </div>
  );
}
