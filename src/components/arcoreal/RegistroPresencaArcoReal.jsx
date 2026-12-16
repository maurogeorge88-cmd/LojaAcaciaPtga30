import { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';
import { buscarPeriodosSituacao } from '../../utils/arcoRealMembros';
import { membrosDaSessao } from '../../utils/elegibilidadeArcoReal';
import { nomeCurto } from '../../utils/calcularAptidaoVoto';

// Elegibilidade POR DATA DA SESSÃO (utils/elegibilidadeArcoReal): só a partir da exaltação,
// sem desligado/excluído/irregular/suspenso/falecido na data; licença e prerrogativa (70 anos) aparecem marcadas.
// Tela no mesmo padrão do RegistroPresenca da Loja: PC (tabela) e celular (prop mobile: lista limpa + visitantes em cartões).

export default function RegistroPresencaArcoReal({ sessaoId, onVoltar, showSuccess, showError, mobile = false }) {
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [sessao, setSessao] = useState(null);
  const [membrosElegiveis, setMembrosElegiveis] = useState([]);
  const [presencas, setPresencas] = useState({});
  const [justificativas, setJustificativas] = useState({});
  const [mensagem, setMensagem] = useState({ tipo: '', texto: '' });
  const [busca, setBusca] = useState('');

  const [visitantes, setVisitantes] = useState([]);
  const [visitanteForm, setVisitanteForm] = useState({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '' });
  const [visitanteEditandoId, setVisitanteEditandoId] = useState(null);
  // Celular: filtro da lista, janela de motivo, janelas de visitante e confirmação do "Todos"
  const [filtroM, setFiltroM] = useState('todos');
  const [motivoDe, setMotivoDe] = useState(null);
  const [visitanteSheet, setVisitanteSheet] = useState(false);
  const [visitanteAcoes, setVisitanteAcoes] = useState(null);
  const [confirmarExcluirVis, setConfirmarExcluirVis] = useState(false);
  const [confirmarTodos, setConfirmarTodos] = useState(false);

  useEffect(() => { if (sessaoId) carregarDados(); }, [sessaoId]);

  // silencioso: recarrega sem trocar a tela pelo "Carregando..." (após salvar/visitante)
  const carregarDados = async (silencioso = false) => {
    if (!silencioso) setLoading(true);
    try {
      const { data: sessaoData, error: sessaoError } = await supabase
        .from('arco_real_sessoes')
        .select('*')
        .eq('id', sessaoId)
        .single();
      if (sessaoError) throw sessaoError;
      setSessao(sessaoData);

      const { data: membrosData, error: membrosError } = await supabase
        .from('arco_real_membros')
        .select('id, nome, cargo, situacao, foto_url, ativo, data_exaltacao, data_nascimento, homenagem')
        .eq('ativo', true)
        .order('nome');
      if (membrosError) throw membrosError;

      const periodos = await buscarPeriodosSituacao();
      const elegiveis = membrosDaSessao(membrosData || [], periodos, sessaoData.data_sessao);
      setMembrosElegiveis(elegiveis);

      const { data: presencasExistentes, error: presencasError } = await supabase
        .from('arco_real_registros_presenca')
        .select('*')
        .eq('sessao_id', sessaoId);
      if (presencasError) throw presencasError;

      const presencasObj = {};
      const justificativasObj = {};
      (presencasExistentes || []).forEach(p => {
        presencasObj[p.membro_id] = p.presente;
        if (p.justificativa) justificativasObj[p.membro_id] = p.justificativa;
      });
      setPresencas(presencasObj);
      setJustificativas(justificativasObj);

      const { data: visitantesData, error: visitantesError } = await supabase
        .from('arco_real_visitantes_sessao')
        .select('*')
        .eq('sessao_id', sessaoId)
        .order('created_at', { ascending: false });
      if (visitantesError) throw visitantesError;
      setVisitantes(visitantesData || []);
    } catch (err) {
      console.error('Erro ao carregar dados da sessão:', err);
      setMensagem({ tipo: 'erro', texto: 'Erro ao carregar dados da sessão.' });
    } finally {
      setLoading(false);
    }
  };

  const handlePresencaChange = (membroId, presente) => {
    setPresencas(prev => ({ ...prev, [membroId]: presente }));
    if (presente && justificativas[membroId]) {
      const novas = { ...justificativas };
      delete novas[membroId];
      setJustificativas(novas);
    }
  };

  const handleJustificativaChange = (membroId, texto) => {
    setJustificativas(prev => ({ ...prev, [membroId]: texto }));
  };

  const marcarTodosPresentes = () => {
    const todas = {};
    membrosElegiveis.forEach(m => { todas[m.id] = true; });
    setPresencas(todas);
    setJustificativas({});
  };

  const desmarcarTodos = () => {
    setPresencas({});
    setJustificativas({});
  };

  const handleSalvar = async () => {
    setSalvando(true);
    setMensagem({ tipo: '', texto: '' });
    try {
      const registros = membrosElegiveis.map(m => ({
        sessao_id: sessaoId,
        membro_id: m.id,
        presente: presencas[m.id] || false,
        justificativa: (!presencas[m.id] && justificativas[m.id]) ? justificativas[m.id] : null,
      }));

      const { error } = await supabase
        .from('arco_real_registros_presenca')
        .upsert(registros, { onConflict: 'sessao_id,membro_id', ignoreDuplicates: false });
      if (error) throw error;

      setMensagem({ tipo: 'sucesso', texto: 'Presenças salvas com sucesso!' });
      showSuccess?.('Presenças salvas com sucesso!');
      setTimeout(() => carregarDados(true), 1200);
    } catch (err) {
      console.error('Erro ao salvar presenças:', err);
      setMensagem({ tipo: 'erro', texto: err.message || 'Erro ao salvar presenças.' });
      showError?.('Erro ao salvar presenças.');
    } finally {
      setSalvando(false);
    }
  };

  const adicionarVisitante = async () => {
    if (!visitanteForm.nome_visitante || !visitanteForm.nome_loja || !visitanteForm.cidade) {
      setMensagem({ tipo: 'erro', texto: 'Preencha nome, Loja/Capítulo e cidade do visitante.' });
      return false;
    }

    const payloadVisitante = {
      nome_visitante: visitanteForm.nome_visitante,
      nome_loja: visitanteForm.nome_loja,
      cidade: visitanteForm.cidade,
      eh_autoridade: visitanteForm.eh_autoridade,
      cargo_autoridade: visitanteForm.eh_autoridade ? (visitanteForm.cargo_autoridade || '').trim() : null,
    };

    if (visitanteEditandoId) {
      const { data, error } = await supabase
        .from('arco_real_visitantes_sessao')
        .update(payloadVisitante)
        .eq('id', visitanteEditandoId)
        .select();

      if (error) {
        console.error('Erro ao atualizar visitante:', error);
        setMensagem({ tipo: 'erro', texto: `❌ Erro ao atualizar visitante: ${error.message || error.details || 'erro desconhecido'}` });
        return false;
      }
      if (!data || data.length === 0) {
        setMensagem({ tipo: 'erro', texto: '❌ A edição não foi salva: nenhuma linha foi alterada no banco (provável falta de permissão/RLS na tabela arco_real_visitantes_sessao para UPDATE). Fale com o administrador do sistema.' });
        return false;
      }

      carregarDados(true);
      setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '' });
      setVisitanteEditandoId(null);
      setMensagem({ tipo: 'sucesso', texto: '✅ Visitante atualizado com sucesso!' });
      return true;
    }

    const { error } = await supabase
      .from('arco_real_visitantes_sessao')
      .insert([{ sessao_id: sessaoId, ...payloadVisitante }]);

    if (error) {
      console.error('Erro ao adicionar visitante:', error);
      setMensagem({ tipo: 'erro', texto: `❌ Erro ao adicionar visitante: ${error.message || error.details || 'erro desconhecido'}` });
      return false;
    }

    carregarDados(true);
    setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '' });
    setMensagem({ tipo: '', texto: '' });
    return true;
  };

  const editarVisitante = (v) => {
    setVisitanteForm({
      nome_visitante: v.nome_visitante,
      nome_loja: v.nome_loja,
      cidade: v.cidade,
      eh_autoridade: v.eh_autoridade || false,
      cargo_autoridade: v.cargo_autoridade || '',
    });
    setVisitanteEditandoId(v.id);
  };

  const cancelarEdicaoVisitante = () => {
    setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '' });
    setVisitanteEditandoId(null);
  };

  const excluirVisitante = async (id) => {
    const { data, error } = await supabase
      .from('arco_real_visitantes_sessao')
      .delete()
      .eq('id', id)
      .select();

    if (error) {
      console.error('Erro ao excluir visitante:', error);
      setMensagem({ tipo: 'erro', texto: `❌ Erro ao excluir visitante: ${error.message || error.details || 'erro desconhecido'}` });
      return;
    }
    if (!data || data.length === 0) {
      setMensagem({ tipo: 'erro', texto: '❌ A exclusão não foi aplicada: nenhuma linha foi removida (provável falta de permissão/RLS).' });
      return;
    }

    carregarDados(true);
    if (visitanteEditandoId === id) {
      setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '' });
      setVisitanteEditandoId(null);
    }
  };

  const membrosFiltrados = membrosElegiveis.filter(m =>
    m.nome?.toLowerCase().includes(busca.toLowerCase())
  );

  // Estatísticas
  const totalMembros = membrosElegiveis.length;
  const totalPresentes = membrosElegiveis.filter(m => presencas[m.id] === true).length;
  const totalAusentes = totalMembros - totalPresentes;

  const AZUL = '#2d6a9f';
  const OURO = '#c9a84c';
  const corMsg = (tipo) => (tipo === 'sucesso' ? '#10b981' : '#ef4444');

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 mx-auto" style={{ borderColor: AZUL }}></div>
          <p style={{ marginTop: '1rem', color: 'var(--color-text-muted)' }}>Carregando dados da sessão...</p>
        </div>
      </div>
    );
  }

  if (!sessao) {
    return (
      <div style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 'var(--radius-lg)', padding: '1.5rem', textAlign: 'center', margin: mobile ? '0.5rem 0' : '1.5rem' }}>
        <p style={{ color: '#ef4444' }}>Sessão não encontrada.</p>
        <button onClick={onVoltar} style={{ marginTop: '1rem', padding: '0.5rem 1rem', background: AZUL, color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', cursor: 'pointer', fontWeight: '600' }}>
          Voltar
        </button>
      </div>
    );
  }

  // ═══════════════ Versão celular (mesma Opção A da Loja: lista limpa + visitantes em cartões) ═══════════════
  if (mobile) {
    const MOTIVOS = [['🤒', 'Saúde'], ['✈️', 'Viagem'], ['💼', 'Trabalho'], ['👪', 'Família']];
    const iniciais = (n) => { const p = String(n || '').trim().split(/\s+/); return ((p[0] || '')[0] || '') + (p.length > 1 ? p[p.length - 1][0] : ''); };
    const temMotivo = (id) => String(justificativas[id] || '').trim() !== '';
    const semMotivo = membrosElegiveis.filter(m => !presencas[m.id] && !temMotivo(m.id)).length;
    const listaM = membrosFiltrados.filter(m => {
      const p = !!presencas[m.id];
      if (filtroM === 'presentes') return p;
      if (filtroM === 'ausentes') return !p;
      if (filtroM === 'semmotivo') return !p && !temMotivo(m.id);
      return true;
    });
    const pct = totalMembros ? Math.round((totalPresentes / totalMembros) * 100) : 0;
    const dataS = new Date(sessao.data_sessao + 'T00:00:00');
    const diaSem = dataS.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const dataCurta = `${diaSem.charAt(0).toUpperCase()}${diaSem.slice(1)} ${dataS.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
    const membroMotivo = motivoDe != null ? membrosElegiveis.find(m => String(m.id) === String(motivoDe)) : null;

    // Campos de 16px: o iPhone não dá zoom ao tocar
    const campo = { width: '100%', height: '3rem', padding: '0 0.9rem', borderRadius: 12, background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border-light)', fontSize: 16, outline: 'none', boxSizing: 'border-box' };
    const overlay = { position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'flex-end' };
    const sheet = { width: '100%', maxHeight: '88vh', overflowY: 'auto', background: 'var(--color-surface)', borderRadius: '22px 22px 0 0', padding: '0.6rem 1.1rem', paddingBottom: 'calc(1.2rem + env(safe-area-inset-bottom, 0px))', boxShadow: '0 -6px 24px rgba(0,0,0,0.4)', boxSizing: 'border-box' };
    const alca = <div style={{ width: 40, height: 5, borderRadius: 3, background: 'var(--color-surface-3)', margin: '0 auto 0.9rem' }} />;
    const btnOuro = { flex: 1, height: '3.1rem', borderRadius: 12, border: 'none', background: OURO, color: '#1e293b', fontWeight: 800, fontSize: 16, cursor: 'pointer' };
    const btnLinha = { flex: 1, height: '3.1rem', borderRadius: 12, background: 'transparent', border: '1px solid var(--color-border-light)', color: 'var(--color-text)', fontWeight: 600, fontSize: 16, cursor: 'pointer' };

    // Com cargo: anel dourado; sem cargo: azul do Arco Real
    const avatar = (m, ativo) => {
      const c = m.cargo ? OURO : AZUL;
      return m.foto_url
        ? <img src={m.foto_url} alt="" style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: `2px solid ${c}`, opacity: ativo ? 1 : 0.6 }} />
        : <div style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 15, color: c, background: `${c}${ativo ? '33' : '1f'}`, border: `2px solid ${c}${ativo ? '' : '66'}` }}>{iniciais(m.nome).toUpperCase()}</div>;
    };

    const clicarTodos = () => {
      if (!confirmarTodos) { setConfirmarTodos(true); setTimeout(() => setConfirmarTodos(false), 3000); return; }
      setConfirmarTodos(false);
      marcarTodosPresentes();
    };

    const abrirNovoVisitante = () => { cancelarEdicaoVisitante(); setMensagem({ tipo: '', texto: '' }); setVisitanteSheet(true); };
    const fecharVisitanteSheet = () => { cancelarEdicaoVisitante(); setVisitanteSheet(false); };
    const gravarVisitante = async () => { const ok = await adicionarVisitante(); if (ok) setVisitanteSheet(false); };

    return (
      <div style={{ padding: '0.5rem 0.75rem calc(6.5rem + env(safe-area-inset-bottom, 0px))', background: 'var(--color-bg)', overflowX: 'hidden', width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' }}>
        <button type="button" onClick={onVoltar} style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', fontSize: 15, fontWeight: 600, padding: '0.3rem 0.1rem 0.6rem', cursor: 'pointer' }}>‹ Voltar às sessões</button>

        {/* Cartão-resumo */}
        <div style={{ background: 'linear-gradient(135deg, #1e3a5f, #152a45)', border: `1px solid ${OURO}55`, borderTop: `3px solid ${OURO}`, borderRadius: 16, padding: '0.9rem 1rem', marginBottom: '0.75rem', color: '#fff' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, letterSpacing: '0.08em', color: OURO, fontWeight: 700, textTransform: 'uppercase' }}>Sessão {sessao.classificacao || ''}</div>
              <div style={{ fontSize: 19, fontWeight: 800, marginTop: 2 }}>Arco Real · {dataCurta}</div>
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1 }}>{totalPresentes}<span style={{ fontSize: 15, color: '#cbd5e1' }}>/{totalMembros}</span></div>
              <div style={{ fontSize: 12, color: '#cbd5e1' }}>presentes</div>
            </div>
          </div>
          <div style={{ height: 8, background: 'rgba(255,255,255,0.15)', borderRadius: 4, margin: '0.75rem 0 0.55rem', overflow: 'hidden' }}>
            <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #10b981, #34d399)', transition: 'width 0.2s' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#e2e8f0' }}>
            <span>🟢 {totalPresentes} presentes</span><span>🔴 {totalAusentes} ausentes</span><span>👥 {visitantes.length} visitantes</span>
          </div>
        </div>

        {mensagem.texto && !visitanteSheet && (
          <div style={{ marginBottom: '0.75rem', padding: '0.7rem 0.9rem', borderRadius: 12, fontSize: 14, fontWeight: 600, background: `${corMsg(mensagem.tipo)}26`, color: corMsg(mensagem.tipo), border: `1px solid ${corMsg(mensagem.tipo)}4d` }}>
            {mensagem.texto}
          </div>
        )}

        {/* Busca + filtros (4 por linha) */}
        <input type="search" placeholder="🔍 Buscar companheiro" value={busca} onChange={(e) => setBusca(e.target.value)}
          style={{ ...campo, background: 'var(--color-surface)', border: '1px solid var(--color-border)', marginBottom: '0.6rem' }} />
        <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: '0.75rem' }}>
          {[['todos', 'Todos', totalMembros], ['presentes', 'Presentes', totalPresentes], ['ausentes', 'Ausentes', totalAusentes], ['semmotivo', 'Sem motivo', semMotivo]].map(([k, rot, n]) => {
            const on = filtroM === k;
            return (
              <button key={k} type="button" onClick={() => setFiltroM(k)}
                style={{ padding: '0.4rem 0.1rem', borderRadius: 14, fontSize: 13, fontWeight: 700, lineHeight: 1.25, cursor: 'pointer', background: on ? OURO : 'var(--color-surface)', color: on ? '#1e293b' : 'var(--color-text)', border: `1px solid ${on ? OURO : 'var(--color-border)'}` }}>
                {rot}<br /><span style={{ opacity: 0.7, fontSize: 12 }}>{n}</span>
              </button>
            );
          })}
        </div>

        {/* Lista de companheiros: a linha inteira alterna presente/ausente */}
        <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 14, overflow: 'hidden' }}>
          {listaM.map((m) => {
            const pres = !!presencas[m.id];
            const extra = [m.cargo || 'Companheiro', m.situacao === 'licenciado' && 'Licenciado', m.prerrogativa && 'Prerrogativa'].filter(Boolean).join(' · ');
            return (
              <div key={m.id} role="button" onClick={() => handlePresencaChange(m.id, !pres)}
                style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0.9rem', minHeight: 64, borderBottom: '1px solid var(--color-border)', cursor: 'pointer', WebkitTapHighlightColor: 'transparent', background: pres ? 'rgba(16,185,129,0.06)' : 'transparent' }}>
                {avatar(m, pres)}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--color-text)', opacity: pres ? 1 : 0.85, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nomeCurto(m.nome)}</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-muted)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {extra}
                    {!pres && (temMotivo(m.id)
                      ? <span style={{ color: '#f59e0b' }}> · ✎ {justificativas[m.id]}</span>
                      : <span style={{ color: '#ef4444' }}> · sem motivo</span>)}
                  </div>
                </div>
                {!pres && (
                  <button type="button" aria-label="Motivo da ausência" onClick={(e) => { e.stopPropagation(); setMotivoDe(m.id); }}
                    style={{ width: 40, height: 40, flexShrink: 0, background: 'none', border: 'none', color: 'var(--color-text-muted)', fontSize: 19, cursor: 'pointer' }}>✎</button>
                )}
                <div style={{ width: 34, height: 34, flexShrink: 0, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 18, color: '#fff', background: pres ? '#10b981' : 'transparent', border: pres ? 'none' : '2px solid var(--color-surface-3)' }}>{pres ? '✓' : ''}</div>
              </div>
            );
          })}
          {listaM.length === 0 && (
            <div style={{ textAlign: 'center', padding: '1.5rem 1rem', color: 'var(--color-text-muted)', fontSize: 15 }}>
              {busca ? 'Nenhum companheiro encontrado com esse nome.' : membrosElegiveis.length ? 'Ninguém neste filtro.' : 'Nenhum companheiro elegível para esta sessão.'}
            </div>
          )}
        </div>

        {/* Visitantes em cartões (formulário só abre no botão) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '1.2rem 0.1rem 0.7rem' }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)' }}>👥 Visitantes <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>{visitantes.length}</span></div>
          <button type="button" onClick={abrirNovoVisitante} style={{ height: 42, padding: '0 1rem', borderRadius: 12, background: OURO, color: '#1e293b', border: 'none', fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>＋ Visitante</button>
        </div>
        {visitantes.length === 0 && <p style={{ fontSize: 14, textAlign: 'center', padding: '0.5rem', color: 'var(--color-text-muted)' }}>Nenhum visitante registrado</p>}
        {visitantes.map((v) => (
          <div key={v.id} role="button" onClick={() => { setConfirmarExcluirVis(false); setVisitanteAcoes(v); }}
            style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'var(--color-surface)', border: `1px solid ${v.eh_autoridade ? OURO : 'var(--color-border)'}`, borderRadius: 14, padding: '0.75rem 0.9rem', marginBottom: '0.5rem', cursor: 'pointer' }}>
            <div style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0, background: v.eh_autoridade ? `${OURO}33` : 'var(--color-surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>{v.eh_autoridade ? '🎖️' : '🤝'}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-text)', wordBreak: 'break-word' }}>{v.nome_visitante}</div>
              <div style={{ fontSize: 13, color: v.eh_autoridade ? OURO : 'var(--color-text-muted)', wordBreak: 'break-word' }}>{v.eh_autoridade && v.cargo_autoridade ? `${v.cargo_autoridade} · ` : ''}{v.nome_loja}</div>
              {v.cidade && <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>{v.cidade}</div>}
            </div>
            <span style={{ color: 'var(--color-text-muted)', fontSize: 22 }}>›</span>
          </div>
        ))}

        {/* Barra fixa de baixo, com espaço para a barra do iPhone */}
        <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 40, display: 'flex', gap: '0.6rem', padding: '0.7rem 0.9rem', paddingBottom: 'calc(0.7rem + env(safe-area-inset-bottom, 0px))', background: 'var(--color-surface)', borderTop: '1px solid var(--color-border)' }}>
          <button type="button" onClick={clicarTodos} style={{ ...btnLinha, ...(confirmarTodos ? { borderColor: '#10b981', color: '#10b981', fontWeight: 700 } : {}) }}>
            {confirmarTodos ? 'Confirmar?' : '✓ Todos'}
          </button>
          <button type="button" onClick={handleSalvar} disabled={salvando} style={{ ...btnOuro, flex: 2, opacity: salvando ? 0.6 : 1, cursor: salvando ? 'not-allowed' : 'pointer' }}>
            {salvando ? 'Salvando...' : 'Salvar presenças'}
          </button>
        </div>

        {/* Janela: motivo da ausência */}
        {membroMotivo && (
          <div style={overlay} onClick={() => setMotivoDe(null)}>
            <div style={sheet} onClick={(e) => e.stopPropagation()}>
              {alca}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                {avatar(membroMotivo, true)}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)' }}>{nomeCurto(membroMotivo.nome)}</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>{membroMotivo.cargo || 'Companheiro'} · ausente nesta sessão</div>
                </div>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Motivo da ausência</div>
              <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 7, marginBottom: '0.75rem' }}>
                {MOTIVOS.map(([ic, mt]) => {
                  const on = String(justificativas[membroMotivo.id] || '').trim().toLowerCase() === mt.toLowerCase();
                  return (
                    <button key={mt} type="button" onClick={() => handleJustificativaChange(membroMotivo.id, mt)}
                      style={{ padding: '0.55rem 0.1rem', borderRadius: 12, fontSize: 13, fontWeight: 700, lineHeight: 1.35, cursor: 'pointer', color: 'var(--color-text)', background: on ? `${OURO}33` : 'var(--color-surface-2)', border: `1px solid ${on ? OURO : 'var(--color-surface-2)'}` }}>
                      {ic}<br />{mt}
                    </button>
                  );
                })}
              </div>
              <input type="text" placeholder="Ou escreva o motivo..." value={justificativas[membroMotivo.id] || ''}
                onChange={(e) => handleJustificativaChange(membroMotivo.id, e.target.value)} style={{ ...campo, marginBottom: '1rem' }} />
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <button type="button" onClick={() => { handlePresencaChange(membroMotivo.id, true); setMotivoDe(null); }}
                  style={{ ...btnLinha, border: '1px solid #10b981', color: '#10b981', fontWeight: 700, fontSize: 15 }}>✓ Veio, marcar presente</button>
                <button type="button" onClick={() => setMotivoDe(null)} style={btnOuro}>Pronto</button>
              </div>
            </div>
          </div>
        )}

        {/* Janela: ações de um visitante */}
        {visitanteAcoes && (
          <div style={overlay} onClick={() => setVisitanteAcoes(null)}>
            <div style={sheet} onClick={(e) => e.stopPropagation()}>
              {alca}
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)' }}>{visitanteAcoes.nome_visitante}</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: '1rem' }}>{visitanteAcoes.nome_loja}{visitanteAcoes.cidade ? ` · ${visitanteAcoes.cidade}` : ''}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <button type="button" onClick={() => { editarVisitante(visitanteAcoes); setVisitanteAcoes(null); setMensagem({ tipo: '', texto: '' }); setVisitanteSheet(true); }} style={btnLinha}>✏️ Editar</button>
                <button type="button" onClick={async () => {
                    if (!confirmarExcluirVis) { setConfirmarExcluirVis(true); return; }
                    await excluirVisitante(visitanteAcoes.id); setConfirmarExcluirVis(false); setVisitanteAcoes(null);
                  }}
                  style={{ ...btnLinha, border: '1px solid #ef4444', color: '#ef4444', fontWeight: 700, ...(confirmarExcluirVis ? { background: '#ef4444', color: '#fff' } : {}) }}>
                  {confirmarExcluirVis ? 'Toque de novo para excluir' : '🗑️ Excluir'}
                </button>
                <button type="button" onClick={() => setVisitanteAcoes(null)} style={{ ...btnLinha, border: 'none', color: 'var(--color-text-muted)' }}>Fechar</button>
              </div>
            </div>
          </div>
        )}

        {/* Janela: novo visitante / editar visitante */}
        {visitanteSheet && (
          <div style={overlay} onClick={fecharVisitanteSheet}>
            <div style={sheet} onClick={(e) => e.stopPropagation()}>
              {alca}
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)', marginBottom: '0.8rem' }}>{visitanteEditandoId ? 'Editar visitante' : 'Novo visitante'}</div>
              {mensagem.tipo === 'erro' && mensagem.texto && (
                <div style={{ marginBottom: '0.7rem', padding: '0.6rem 0.8rem', borderRadius: 10, fontSize: 14, background: 'rgba(239,68,68,0.15)', color: '#ef4444' }}>{mensagem.texto}</div>
              )}
              <div style={{ display: 'grid', gap: '0.6rem', marginBottom: '0.8rem' }}>
                <input type="text" placeholder="Nome do visitante" value={visitanteForm.nome_visitante}
                  onChange={(e) => setVisitanteForm({ ...visitanteForm, nome_visitante: e.target.value })} style={campo} />
                <input type="text" placeholder="Loja / Capítulo" value={visitanteForm.nome_loja}
                  onChange={(e) => setVisitanteForm({ ...visitanteForm, nome_loja: e.target.value })} style={campo} />
                <input type="text" placeholder="Cidade" value={visitanteForm.cidade}
                  onChange={(e) => setVisitanteForm({ ...visitanteForm, cidade: e.target.value })} style={campo} />
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: 15, color: 'var(--color-text)', padding: '0.3rem 0', cursor: 'pointer' }}>
                  <input type="checkbox" checked={visitanteForm.eh_autoridade}
                    onChange={(e) => setVisitanteForm({ ...visitanteForm, eh_autoridade: e.target.checked, cargo_autoridade: e.target.checked ? visitanteForm.cargo_autoridade : '' })}
                    style={{ width: 22, height: 22, accentColor: OURO, flexShrink: 0 }} />
                  🎖️ Autoridade (Grande Capítulo, Supremo...)
                </label>
                {visitanteForm.eh_autoridade && (
                  <input type="text" placeholder="Cargo (ex: Grande Primeiro Principal)" value={visitanteForm.cargo_autoridade}
                    onChange={(e) => setVisitanteForm({ ...visitanteForm, cargo_autoridade: e.target.value })} style={{ ...campo, border: `1px solid ${OURO}` }} />
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <button type="button" onClick={fecharVisitanteSheet} style={btnLinha}>Cancelar</button>
                <button type="button" onClick={gravarVisitante} style={{ ...btnOuro, flex: 2 }}>{visitanteEditandoId ? 'Salvar' : 'Adicionar'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ═══════════════ Versão PC (mesma estrutura da Loja) ═══════════════
  const campoPC = { background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '0.5rem 0.75rem', outline: 'none', width: '100%' };
  const selo = (cor) => ({ display: 'inline-block', marginTop: '0.25rem', marginRight: '0.3rem', padding: '0.1rem 0.5rem', fontSize: '0.7rem', fontWeight: '700', borderRadius: '999px', background: `${cor}26`, color: cor, border: `1px solid ${cor}4d` });
  const quadro = (cor) => ({ background: `${cor}1a`, border: `1px solid ${cor}4d`, borderLeft: `4px solid ${cor}`, borderRadius: 'var(--radius-lg)', padding: '1rem', textAlign: 'center' });

  return (
    <div style={{ maxWidth: '72rem', margin: '0 auto', padding: '1.5rem', background: 'var(--color-bg)', minHeight: '100vh', overflowX: 'hidden' }}>
      {/* Cabeçalho */}
      <div className="rounded-lg p-6 mb-6" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-2xl font-bold" style={{ color: 'var(--color-text)' }}>
              Registro de Presença
            </h2>
            <p style={{ color: 'var(--color-text-muted)', marginTop: '0.25rem' }}>
              Arco Real{sessao.classificacao ? ` - ${sessao.classificacao}` : ''}
            </p>
            <p style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
              Data: {new Date(sessao.data_sessao + 'T00:00:00').toLocaleDateString('pt-BR')}
            </p>
          </div>
          <button onClick={onVoltar} style={{ padding: '0.5rem 1rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', cursor: 'pointer', fontWeight: '600' }}>
            ← Voltar
          </button>
        </div>

        {/* Estatísticas */}
        <div className="grid grid-cols-3 gap-4 mt-4">
          <div style={quadro(AZUL)}>
            <p style={{ fontSize: '0.82rem', fontWeight: '600', color: AZUL, marginBottom: '0.25rem' }}>Total de Companheiros</p>
            <p style={{ fontSize: '1.875rem', fontWeight: '800', color: 'var(--color-text)' }}>{totalMembros}</p>
          </div>
          <div style={quadro('#10b981')}>
            <p style={{ fontSize: '0.82rem', fontWeight: '600', color: '#10b981', marginBottom: '0.25rem' }}>Presentes</p>
            <p style={{ fontSize: '1.875rem', fontWeight: '800', color: '#10b981' }}>{totalPresentes}</p>
          </div>
          <div style={quadro('#ef4444')}>
            <p style={{ fontSize: '0.82rem', fontWeight: '600', color: '#ef4444', marginBottom: '0.25rem' }}>Ausentes</p>
            <p style={{ fontSize: '1.875rem', fontWeight: '800', color: '#ef4444' }}>{totalAusentes}</p>
          </div>
        </div>
      </div>

      {/* Mensagens */}
      {mensagem.texto && (
        <div style={{ marginBottom: '1rem', padding: '1rem', borderRadius: 'var(--radius-lg)', background: `${corMsg(mensagem.tipo)}26`, color: corMsg(mensagem.tipo), border: `1px solid ${corMsg(mensagem.tipo)}4d` }}>
          {mensagem.texto}
        </div>
      )}

      {/* Ferramentas */}
      <div className="rounded-lg p-4 mb-6" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
        <div className="flex gap-4 items-center">
          <input
            type="text"
            placeholder="🔍 Buscar companheiro..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            style={{ flex: 1, minWidth: 0, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '0.5rem 1rem', outline: 'none' }}
          />
          <button onClick={marcarTodosPresentes} style={{ padding: '0.5rem 0.6rem', background: '#10b981', color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', cursor: 'pointer', fontWeight: '700' }}>
            ✓ Marcar Todos Presentes
          </button>
          <button onClick={desmarcarTodos} style={{ padding: '0.5rem 0.6rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', cursor: 'pointer', fontWeight: '600' }}>
            ✗ Desmarcar Todos
          </button>
        </div>
      </div>

      {/* Lista de Companheiros */}
      <div className="rounded-lg overflow-hidden" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y">
            <thead style={{ background: 'var(--color-surface-2)' }}>
              <tr>
                <th style={{ color: 'var(--color-text-muted)', background: 'var(--color-surface-2)' }}>Companheiro</th>
                <th style={{ color: 'var(--color-text-muted)', background: 'var(--color-surface-2)' }}>Cargo</th>
                <th style={{ color: 'var(--color-text-muted)', background: 'var(--color-surface-2)' }}>Presença</th>
                <th style={{ color: 'var(--color-text-muted)', background: 'var(--color-surface-2)' }}>Justificativa (se ausente)</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {membrosFiltrados.map((m) => (
                <tr key={m.id} style={{ borderBottom: '1px solid var(--color-border)', transition: 'background 0.1s' }}>
                  <td style={{ color: 'var(--color-text)' }}>
                    <div className="flex items-center gap-2">
                      {m.foto_url && (
                        <img src={m.foto_url} alt={m.nome} className="h-10 w-10 rounded-full object-cover" />
                      )}
                      <div>
                        <div style={{ fontSize: '0.875rem', fontWeight: '600', color: 'var(--color-text)' }}>{m.nome}</div>
                        {m.situacao === 'licenciado' && <span style={selo('#f59e0b')}>Licenciado</span>}
                        {m.prerrogativa && <span style={selo('#8b5cf6')}>Com Prerrogativa</span>}
                      </div>
                    </div>
                  </td>
                  <td style={{ color: 'var(--color-text)' }}>
                    {m.cargo ? (
                      <span style={{ padding: '0.15rem 0.55rem', fontSize: '0.7rem', fontWeight: '700', borderRadius: '999px', background: `${OURO}26`, color: OURO, border: `1px solid ${OURO}4d` }}>
                        {m.cargo}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--color-text-muted)' }}>—</span>
                    )}
                  </td>
                  <td style={{ color: 'var(--color-text)' }}>
                    <label className="inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={presencas[m.id] || false}
                        onChange={(e) => handlePresencaChange(m.id, e.target.checked)}
                        style={{ width: '1.25rem', height: '1.25rem', accentColor: '#10b981', cursor: 'pointer' }}
                      />
                      <span style={{ marginLeft: '0.5rem', fontSize: '0.875rem', fontWeight: '600', color: 'var(--color-text)' }}>
                        {presencas[m.id] ? 'Presente' : 'Ausente'}
                      </span>
                    </label>
                  </td>
                  <td style={{ color: 'var(--color-text)' }}>
                    {!presencas[m.id] && (
                      <input
                        type="text"
                        placeholder="Motivo da ausência..."
                        value={justificativas[m.id] || ''}
                        onChange={(e) => handleJustificativaChange(m.id, e.target.value)}
                        style={{ width: '100%', padding: '0.35rem 0.6rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: '0.875rem', outline: 'none' }}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {membrosFiltrados.length === 0 && (
          <div className="text-center py-8">
            <span style={{ color: 'var(--color-text-muted)' }}>
              {busca ? 'Nenhum companheiro encontrado com esse nome.' : 'Nenhum companheiro elegível para esta sessão.'}
            </span>
          </div>
        )}
      </div>

      {/* Seção de Visitantes */}
      <div className="rounded-lg p-6 mt-6" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
        <h3 className="text-lg font-bold mb-4" style={{ color: 'var(--color-text)' }}>👥 Visitantes</h3>

        {/* Formulário */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
          <input type="text" placeholder="Nome do Visitante" value={visitanteForm.nome_visitante}
            onChange={(e) => setVisitanteForm({ ...visitanteForm, nome_visitante: e.target.value })} style={campoPC} />
          <input type="text" placeholder="Loja / Capítulo" value={visitanteForm.nome_loja}
            onChange={(e) => setVisitanteForm({ ...visitanteForm, nome_loja: e.target.value })} style={campoPC} />
          <input type="text" placeholder="Cidade" value={visitanteForm.cidade}
            onChange={(e) => setVisitanteForm({ ...visitanteForm, cidade: e.target.value })} style={campoPC} />
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={adicionarVisitante}
              style={{ flex: 1, padding: '0.5rem 1rem', background: visitanteEditandoId ? '#10b981' : AZUL, color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', cursor: 'pointer', fontWeight: '600' }}>
              {visitanteEditandoId ? '💾 Salvar' : '➕ Adicionar'}
            </button>
            {visitanteEditandoId && (
              <button onClick={cancelarEdicaoVisitante}
                style={{ padding: '0.5rem 1rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', cursor: 'pointer', fontWeight: '600' }}>
                ✖️ Cancelar
              </button>
            )}
          </div>
        </div>

        {/* Autoridade */}
        <div className="mb-4" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--color-text)' }}>
            <input
              type="checkbox"
              checked={visitanteForm.eh_autoridade}
              onChange={(e) => setVisitanteForm({ ...visitanteForm, eh_autoridade: e.target.checked, cargo_autoridade: e.target.checked ? visitanteForm.cargo_autoridade : '' })}
              style={{ width: '16px', height: '16px', cursor: 'pointer' }}
            />
            🎖️ É autoridade (Grande Capítulo, Supremo, etc.)
          </label>
          {visitanteForm.eh_autoridade && (
            <input type="text" placeholder="Cargo (ex: Grande Primeiro Principal)" value={visitanteForm.cargo_autoridade}
              onChange={(e) => setVisitanteForm({ ...visitanteForm, cargo_autoridade: e.target.value })}
              style={{ ...campoPC, border: `1px solid ${OURO}`, maxWidth: '420px' }} />
          )}
        </div>

        {/* Tabela */}
        {visitantes.length > 0 ? (
          <table className="w-full text-sm">
            <thead style={{ background: 'var(--color-surface-2)' }}>
              <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                <th style={{ color: 'var(--color-text-muted)', background: 'var(--color-surface-2)' }}>Nome</th>
                <th style={{ color: 'var(--color-text-muted)', background: 'var(--color-surface-2)' }}>Loja/Capítulo</th>
                <th style={{ color: 'var(--color-text-muted)', background: 'var(--color-surface-2)' }}>Cidade</th>
                <th style={{ color: 'var(--color-text-muted)', background: 'var(--color-surface-2)' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {visitantes.map((v) => (
                <tr key={v.id} style={{ borderBottom: '1px solid var(--color-border)', transition: 'background 0.1s', background: visitanteEditandoId === v.id ? 'var(--color-accent-bg)' : 'transparent' }}>
                  <td style={{ color: 'var(--color-text)' }}>
                    {v.eh_autoridade && (
                      <span title={v.cargo_autoridade || 'Autoridade'} style={{ marginRight: '0.35rem' }}>🎖️</span>
                    )}
                    {v.nome_visitante}
                  </td>
                  <td style={{ color: 'var(--color-text)' }}>{v.nome_loja}</td>
                  <td style={{ color: 'var(--color-text)' }}>{v.cidade}</td>
                  <td style={{ color: 'var(--color-text)' }}>
                    <button onClick={() => editarVisitante(v)} title="Editar visitante"
                      style={{ color: 'var(--color-accent)', background: 'none', border: 'none', cursor: 'pointer', fontSize: '1rem', marginRight: '0.5rem' }}>
                      ✏️
                    </button>
                    <button onClick={() => excluirVisitante(v.id)} title="Excluir visitante"
                      style={{ color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer', fontSize: '1rem' }}>
                      🗑️
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p style={{ fontSize: '0.875rem', textAlign: 'center', padding: '0.75rem', color: 'var(--color-text-muted)' }}>Nenhum visitante registrado</p>
        )}
      </div>

      {/* Botão Salvar */}
      <div className="mt-6 flex justify-end gap-4">
        <button onClick={onVoltar} style={{ padding: '0.75rem 1.5rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', cursor: 'pointer', fontWeight: '600' }}>
          Cancelar
        </button>
        <button
          onClick={handleSalvar}
          disabled={salvando}
          style={{ padding: '0.75rem 1.5rem', background: salvando ? 'var(--color-surface-3)' : AZUL, color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', cursor: salvando ? 'not-allowed' : 'pointer', fontWeight: '700', opacity: salvando ? 0.6 : 1 }}
        >
          {salvando ? 'Salvando...' : 'Salvar Presenças'}
        </button>
      </div>
    </div>
  );
}
