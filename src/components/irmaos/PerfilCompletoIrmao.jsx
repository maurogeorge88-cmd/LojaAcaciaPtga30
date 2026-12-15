import React, { useState, useEffect } from 'react';
import { calcularPresencaIrmao } from '../../utils/calcularPresencaIrmao';
import { supabase } from '../../supabaseClient';
import { gerarRelatorioIndividualPDF } from '../../utils/gerarRelatorioIndividualPDF';
import { formatarCPF, formatarTelefone } from '../../utils/formatters';
import { mascararCPF, mascararRG } from '../../utils/mascararDocumento';
import { rotuloEstadoCivilCompleto } from '../../utils/constants';
import QuadrosComendas from './QuadrosComendas';

const PerfilCompletoIrmao = ({ irmaoId, userData, irmaoLogadoId, onClose, mobile = false, podeVerDocumentos = false }) => {
  const [irmao, setIrmao]                           = useState(null);
  const [anoPresenca, setAnoPresenca]               = useState(new Date().getFullYear().toString());
  const [anosDisponiveis, setAnosDisponiveis]       = useState([]);
  const [anosFinanceiroDisponiveis, setAnosFinanceiroDisponiveis] = useState([]);
  const [anoFinanceiro, setAnoFinanceiro]           = useState('todos');
  const [mesFinanceiro, setMesFinanceiro]           = useState('todos');
  const [dadosPresenca, setDadosPresenca]           = useState(null);
  const [dadosFinanceiro, setDadosFinanceiro]       = useState(null);
  const [grausFilosoficos, setGrausFilosoficos]     = useState([]);
  const [grausCadastrados, setGrausCadastrados]     = useState([]);
  const [historicoCargos, setHistoricoCargos]       = useState([]);
  const [comissoesAtivas, setComissoesAtivas]       = useState([]);
  const [comissoesInativas, setComissoesInativas]   = useState([]);
  const [eventosParticipados, setEventosParticipados] = useState([]);
  const [familia, setFamilia]                       = useState({ conjuge: null, pai: null, mae: null, filhos: [] });
  const [loading, setLoading]                       = useState(true);
  const [gerandoRelatorio, setGerandoRelatorio]   = useState(false);

  const podeVerOutros =
    userData?.nivel_acesso === 'admin' ||
    userData?.cargo?.toLowerCase() === 'veneravel' ||
    userData?.cargo?.toLowerCase() === 'tesoureiro' ||
    userData?.cargo?.toLowerCase() === 'chanceler';

  // Qualquer irmão vê o perfil dos outros (vida maçônica, dados pessoais e família).
  // Presença e situação financeira: só no próprio perfil; no PC também para
  // Admin, Venerável, Tesoureiro e Chanceler. No celular, só no próprio.
  const ehProprio = irmaoLogadoId != null && String(irmaoId) === String(irmaoLogadoId);
  const carregaSensiveis = ehProprio || (!mobile && podeVerOutros);
  // CPF e RG completos só no próprio perfil ou para quem edita o cadastro de irmãos
  const docCompleto = ehProprio || podeVerDocumentos;

  useEffect(() => {
    carregarDados();
  }, [irmaoId, anoPresenca, mesFinanceiro, anoFinanceiro]);

  useEffect(() => {
    const aoTeclar = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onClose]);

  const carregarDados = async () => {
    try {
      setLoading(true);
      const { data: irmaoData, error } = await supabase.from('irmaos').select('*').eq('id', irmaoId).single();
      if (error) throw error;
      setIrmao(irmaoData);

      if (carregaSensiveis) {
      const { data: anosData } = await supabase.from('registros_presenca')
        .select('sessoes_presenca!inner(data_sessao)').eq('membro_id', irmaoId);
      const anos = [...new Set(anosData?.map(r => new Date(r.sessoes_presenca.data_sessao).getFullYear()))].sort((a,b)=>b-a);
      setAnosDisponiveis(anos);

      // Anos financeiros — apenas os anos com lançamento(s) realmente cadastrado(s) para este irmão
      const { data: anosFinData } = await supabase.from('lancamentos_loja')
        .select('data_vencimento').eq('origem_irmao_id', irmaoId).eq('origem_tipo', 'Irmao');
      const anosFin = [...new Set((anosFinData||[]).map(l => l.data_vencimento?.substring(0,4)).filter(Boolean))].sort((a,b)=>b-a);
      setAnosFinanceiroDisponiveis(anosFin);

      await carregarPresenca(irmaoData);
      await carregarFinanceiro();
      }
      await carregarGrausFilosoficos();
      await carregarFamilia();
      await carregarHistoricoCargos();
      await carregarComissoes();
      await carregarEventos();
    } catch (err) {
      console.error(err);
      alert('Erro ao carregar perfil');
    } finally {
      setLoading(false);
    }
  };

  const carregarPresenca = async (irmaoData) => {
    try {
      // Mesmo cálculo do Dashboard de Presença e de "Minhas Presenças"
      const inicio = anoPresenca === 'todos' ? '1900-01-01' : `${anoPresenca}-01-01`;
      const fim    = anoPresenca === 'todos' ? undefined : `${anoPresenca}-12-31`;
      const r = await calcularPresencaIrmao({ irmao: { ...irmaoData, id: irmaoId }, inicio, fim });
      const ultimas = r.validas.slice(0, 10).map(s => {
        const reg = r.registros[s.id];
        return { data: s.data_sessao, status: reg.presente ? 'P' : reg.justificativa ? 'J' : 'F' };
      });
      setDadosPresenca({ totalSessoes: r.stats.total, presencas: r.stats.presencas, ausenciasJustificadas: r.stats.justificadas, ausenciasInjustificadas: r.stats.ausencias, taxa: r.stats.taxa, ultimasSessoes: ultimas });
    } catch(e) { console.error(e); }
  };

  const carregarFinanceiro = async () => {
    try {
      let q = supabase.from('lancamentos_loja').select('*, categorias_financeiras(nome,tipo)').eq('origem_irmao_id',irmaoId).eq('origem_tipo','Irmao');
      if (anoFinanceiro !== 'todos') {
        q = q.gte('data_vencimento',`${anoFinanceiro}-01-01`).lte('data_vencimento',`${anoFinanceiro}-12-31`);
        if (mesFinanceiro !== 'todos') {
          const m = String(mesFinanceiro).padStart(2,'0');
          const ult = new Date(anoFinanceiro, mesFinanceiro, 0).getDate();
          q = q.gte('data_vencimento',`${anoFinanceiro}-${m}-01`).lte('data_vencimento',`${anoFinanceiro}-${m}-${ult}`);
        }
      }
      const { data: lancs } = await q.limit(300);
      // Usa o campo 'tipo' da própria tabela lancamentos_loja (fonte correta), com fallback para a categoria
      const getTipo = (l) => l.tipo || l.categorias_financeiras?.tipo;
      const rec  = (lancs||[]).filter(l=>getTipo(l)==='receita' && l.status==='pago').reduce((s,l)=>s+parseFloat(l.valor||0),0);
      const desp = (lancs||[]).filter(l=>getTipo(l)==='despesa' && l.status==='pago').reduce((s,l)=>s+parseFloat(l.valor||0),0);
      // Situação real: existe algum lançamento pendente (independente do período de data_vencimento já filtrado)
      const temPendencia = (lancs||[]).some(l => l.status === 'pendente');
      const valorPendente = (lancs||[]).filter(l => l.status === 'pendente').reduce((s,l)=>s+parseFloat(l.valor||0),0);
      setDadosFinanceiro({ receitas:rec, despesas:desp, saldo:rec-desp, temPendencia, valorPendente });
    } catch(e) { console.error(e); }
  };

  const carregarGrausFilosoficos = async () => {
    try {
      const { data } = await supabase.from('vida_maconica').select('*, graus_maconicos(numero_grau, nome_grau, rito, grupo)').eq('irmao_id',irmaoId).order('data_conquista',{ascending:false});
      setGrausFilosoficos(data||[]);
      // todos os graus ativos cadastrados (para saber se o grupo está completo)
      const { data: todos } = await supabase.from('graus_maconicos').select('numero_grau, rito, grupo').eq('ativo', true);
      setGrausCadastrados(todos||[]);
    } catch(e) { setGrausFilosoficos([]); }
  };

  const carregarFamilia = async () => {
    try {
      const [{ data: conj }, { data: pais }, { data: filhos }] = await Promise.all([
        supabase.from('esposas').select('nome, data_nascimento, data_casamento, profissao').eq('irmao_id', irmaoId).maybeSingle(),
        supabase.from('pais').select('tipo, nome, falecido').eq('irmao_id', irmaoId),
        supabase.from('filhos').select('id, nome, data_nascimento, sexo, tipo_vinculo, vivo').eq('irmao_id', irmaoId).order('data_nascimento', { ascending: true }),
      ]);
      setFamilia({
        conjuge: conj || null,
        pai: (pais || []).find(p => p.tipo === 'pai') || null,
        mae: (pais || []).find(p => p.tipo === 'mae') || null,
        filhos: filhos || [],
      });
    } catch (e) { setFamilia({ conjuge: null, pai: null, mae: null, filhos: [] }); }
  };

  const carregarHistoricoCargos = async () => {
    try {
      const { data } = await supabase.from('historico_cargos').select('*').eq('irmao_id', irmaoId).order('ano', { ascending: false });
      setHistoricoCargos(data || []);
    } catch (e) { setHistoricoCargos([]); }
  };

  const carregarComissoes = async () => {
    try {
      const { data } = await supabase.from('comissoes_integrantes').select('*, comissoes(nome,status,origem,data_inicio,data_fim)').eq('irmao_id',irmaoId);
      setComissoesAtivas((data||[]).filter(c=>c.comissoes?.status!=='encerrada'));
      setComissoesInativas((data||[]).filter(c=>c.comissoes?.status==='encerrada'));
    } catch(e) { console.error(e); }
  };

  const carregarEventos = async () => {
    try {
      const { data } = await supabase.from('eventos_participantes').select('*, eventos_loja(nome_evento,descricao,data_aviso)').eq('irmao_id',irmaoId).limit(20);
      setEventosParticipados(data||[]);
    } catch(e) { console.error(e); }
  };

  const fmtMoeda = v => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v||0);
  const fmtData  = d => d ? new Date(d+'T12:00:00').toLocaleDateString('pt-BR') : '—';
  const grauAtual = () => {
    if (!irmao) return '—';
    if (irmao.mestre_instalado) return 'Mestre Instalado';
    if (irmao.data_exaltacao)   return 'Mestre';
    if (irmao.data_elevacao)    return 'Companheiro';
    if (irmao.data_iniciacao)   return 'Aprendiz';
    return '—';
  };

  // ── Estilos reutilizáveis ─────────────────────────────────────────────────
  const sSelect = { padding:'0.35rem 0.65rem', background:'var(--color-surface-2)', color:'var(--color-text)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', fontSize:'0.8rem', cursor:'pointer' };
  const sSection = { marginBottom:'1rem', background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-lg)', padding:'1rem 1.25rem' };
  const sSecTitle = { fontSize:'0.95rem', fontWeight:'700', color:'var(--color-text)', margin:0, marginBottom:'0.85rem', paddingBottom:'0.6rem', borderBottom:'1px solid var(--color-border)', display:'flex', alignItems:'center', gap:'0.4rem' };
  const sMeses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const anoAtual = new Date().getFullYear();

  // ── Derivados do cabeçalho ──
  const COR_GRAU = { 'Aprendiz':'#eab308', 'Companheiro':'#10b981', 'Mestre':'#3b82f6', 'Mestre Instalado':'#3b82f6' };
  const dLocal = d => d ? new Date(String(d).slice(0,10)+'T00:00:00') : null;
  const mesesEntre = (a, b) => {
    const i = dLocal(a); const f = b ? dLocal(b) : new Date();
    if (!i || !f) return null;
    let m = (f.getFullYear()-i.getFullYear())*12 + (f.getMonth()-i.getMonth());
    if (f.getDate() < i.getDate()) m--;
    return Math.max(m, 0);
  };
  const fmtMeses = m => m == null ? '' : m < 1 ? 'menos de 1 mês' : `${Math.floor(m/12) ? Math.floor(m/12)+'a ' : ''}${m%12}m`.trim();
  const idadeAnos = (() => {
    const n = dLocal(irmao?.data_nascimento); if (!n) return null;
    const h = new Date(); let a = h.getFullYear()-n.getFullYear();
    if (h.getMonth()<n.getMonth() || (h.getMonth()===n.getMonth() && h.getDate()<n.getDate())) a--;
    return a;
  })();
  const chip = (texto, cor) => (
    <span style={{display:'inline-block',padding:'0.2rem 0.65rem',borderRadius:'999px',fontSize:'0.72rem',fontWeight:700,background:cor+'26',color:cor,border:`1px solid ${cor}`,whiteSpace:'nowrap'}}>{texto}</span>
  );
  const COR_SIT = { regular:'#10b981', licenciado:'#eab308', irregular:'#f97316', suspenso:'#ef4444', excluido:'#ef4444', falecido:'#64748b', desligado:'#94a3b8', ex_oficio:'#8b5cf6' };

  const gerarRelatorioPresenca = async () => {
    setGerandoRelatorio(true);
    try {
      const h = new Date();
      const hojeStr = `${h.getFullYear()}-${String(h.getMonth()+1).padStart(2,'0')}-${String(h.getDate()).padStart(2,'0')}`;
      const ini = anoPresenca === 'todos' ? '1900-01-01' : `${anoPresenca}-01-01`;
      const fimAno = anoPresenca === 'todos' ? hojeStr : `${anoPresenca}-12-31`;
      const fim = fimAno > hojeStr ? hojeStr : fimAno;
      const { data: sessoes } = await supabase.from('sessoes_presenca')
        .select('id, data_sessao, grau_sessao_id, graus_sessao:grau_sessao_id(nome), classificacoes_sessao:classificacao_id(nome)')
        .gte('data_sessao', ini).lte('data_sessao', fim).order('data_sessao');
      const ids = (sessoes||[]).map(x => x.id);
      let regs = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data: lote } = await supabase.from('registros_presenca')
          .select('membro_id, sessao_id, presente, justificativa').eq('membro_id', irmaoId).in('sessao_id', ids.slice(i, i+200));
        regs = regs.concat(lote || []);
      }
      const grade = {};
      regs.forEach(r => { if (!grade[r.membro_id]) grade[r.membro_id] = {}; grade[r.membro_id][r.sessao_id] = { presente: r.presente, justificativa: r.justificativa }; });
      const { data: hist } = await supabase.from('historico_situacoes').select('*').in('status', ['ativa','vencida']);
      const { data: loja } = await supabase.from('dados_loja').select('*').limit(1).maybeSingle();
      const irmaoRel = { ...irmao, idade: idadeAnos, data_prerrogativa: null };
      if (idadeAnos != null && idadeAnos >= 70) { const n = dLocal(irmao.data_nascimento); n.setFullYear(n.getFullYear()+70); irmaoRel.data_prerrogativa = n; }
      gerarRelatorioIndividualPDF(irmaoRel, sessoes || [], grade, hist || [], loja, ini, fim);
    } catch (e) {
      console.error(e);
      alert('Erro ao gerar o relatório. Tente novamente.');
    } finally {
      setGerandoRelatorio(false);
    }
  };

  // Presença e situação financeira: mesma regra do carregamento (ver carregaSensiveis)
  const verDadosSensiveis = carregaSensiveis;

  // ── Campos de leitura (Dados Pessoais, Contato, Dados Maçônicos) ──
  const sGrade = { display:'grid', gridTemplateColumns:`repeat(auto-fit, minmax(${mobile ? '140px' : '190px'}, 1fr))`, gap:'0.6rem 1rem' };
  const campo = (rotulo, valor) => (
    <div key={rotulo} style={{minWidth:0}}>
      <div style={{fontSize:'0.68rem',fontWeight:700,textTransform:'uppercase',letterSpacing:'0.03em',color:'var(--color-text-muted)'}}>{rotulo}</div>
      <div style={{fontSize:'0.88rem',color: valor ? 'var(--color-text)' : 'var(--color-text-muted)',fontWeight: valor ? 600 : 400,overflowWrap:'anywhere'}}>{valor || 'Não informado'}</div>
    </div>
  );
  const textoEscolaridade = (v) => v ? String(v).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : '';

  const taxaCor = t => t>=90?'#10b981':t>=70?'#3b82f6':t>=50?'#f59e0b':'#ef4444';

  if (loading) return (
    <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:50}}>
      <div style={{background:'var(--color-surface)',borderRadius:'var(--radius-xl)',padding:'2rem',display:'flex',alignItems:'center',gap:'1rem',border:'1px solid var(--color-border)'}}>
        <div style={{width:'2rem',height:'2rem',borderRadius:'50%',borderBottom:'3px solid var(--color-accent)',borderTop:'3px solid transparent',borderLeft:'3px solid transparent',borderRight:'3px solid transparent',animation:'spin 0.8s linear infinite'}} />
        <p style={{color:'var(--color-text)',fontWeight:'600'}}>Carregando perfil...</p>
      </div>
    </div>
  );
  if (!irmao) return null;

  return (
    <div onClick={onClose} style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:50,padding:'1rem'}}>
      <div onClick={(e)=>e.stopPropagation()} style={{background:'var(--color-surface)',borderRadius:'var(--radius-xl)',boxShadow:'var(--shadow-2xl)',width:'100%',maxWidth:'1100px',maxHeight:'90vh',overflow:'hidden',display:'flex',flexDirection:'column',border:'1px solid var(--color-border)'}}>

        {/* Cartão de identificação */}
        {(() => {
          const corG = COR_GRAU[grauAtual()] || '#94a3b8';
          const sit = String(irmao.situacao || 'regular');
          const corS = COR_SIT[sit.toLowerCase().replace(/[-\s]/g,'_')] || '#64748b';
          const iniciais = (irmao.nome||'?').trim().split(/\s+/).filter(Boolean).map((p,i,a)=>(i===0||i===a.length-1)?p[0]:'').join('').toUpperCase();
          return (
            <div style={{borderTop:`5px solid ${corG}`,borderBottom:'1px solid var(--color-border)',padding:'1.1rem 1.5rem',display:'flex',justifyContent:'space-between',alignItems:'center',gap:'1rem',flexShrink:0,background:'var(--color-surface)'}}>
              <div style={{display:'flex',gap:'1rem',alignItems:'center',minWidth:0}}>
                {irmao.foto_url
                  ? <img src={irmao.foto_url} alt={irmao.nome} style={{width:84,height:84,borderRadius:'50%',objectFit:'cover',border:`4px solid ${corG}`,flexShrink:0}} />
                  : <div style={{width:84,height:84,borderRadius:'50%',border:`4px solid ${corG}`,background:corG+'26',color:corG,display:'flex',alignItems:'center',justifyContent:'center',fontSize:'1.8rem',fontWeight:800,flexShrink:0}}>{iniciais}</div>}
                <div style={{minWidth:0}}>
                  <h2 style={{color:'var(--color-text)',fontWeight:800,fontSize:'1.4rem',margin:0,lineHeight:1.2}}>{irmao.nome}</h2>
                  <div style={{display:'flex',flexWrap:'wrap',gap:'0.4rem',marginTop:'0.5rem'}}>
                    {chip(grauAtual(), corG)}
                    {chip(sit.charAt(0).toUpperCase()+sit.slice(1), corS)}
                    {idadeAnos != null && idadeAnos >= 70 && chip('Prerrogativa 70+', '#f59e0b')}
                  </div>
                  <div style={{display:'flex',flexWrap:'wrap',gap:'1rem',marginTop:'0.6rem',fontSize:'0.8rem',color:'var(--color-text-muted)'}}>
                    <span>🪪 CIM <strong style={{color:'var(--color-text)'}}>{irmao.cim||'-'}</strong></span>
                    {idadeAnos != null && <span>🎂 <strong style={{color:'var(--color-text)'}}>{idadeAnos} anos</strong></span>}
                    {irmao.data_iniciacao && <span>🔨 Iniciado em <strong style={{color:'var(--color-text)'}}>{fmtData(irmao.data_iniciacao)}</strong></span>}
                    {irmao.data_iniciacao && <span>⏳ <strong style={{color:'var(--color-text)'}}>{fmtMeses(mesesEntre(irmao.data_iniciacao))}</strong> de maçonaria</span>}
                  </div>
                </div>
              </div>
              <button onClick={onClose} title="Fechar (Esc)" style={{background:'var(--color-surface-2)',border:'1px solid var(--color-border)',color:'var(--color-text)',borderRadius:'50%',width:'2.2rem',height:'2.2rem',fontSize:'1rem',cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}}>✕</button>
            </div>
          );
        })()}

        {/* Conteúdo */}
        <div style={{padding:'1.25rem 1.5rem',overflowY:'auto',flex:1,background:'var(--color-bg)'}}>

          {/* ── Linha do tempo maçônica ──────────────────────────────────── */}
          <section style={sSection}>
            <h3 style={sSecTitle}>🧭 Linha do Tempo Maçônica</h3>
            {(() => {
              const etapas = [
                { k:'ini', ic:'🔨', r:'Iniciação', d:irmao.data_iniciacao, c:COR_GRAU['Aprendiz'] },
                { k:'ele', ic:'📐', r:'Elevação',  d:irmao.data_elevacao,  c:COR_GRAU['Companheiro'] },
                { k:'exa', ic:'⚒️', r:'Exaltação', d:irmao.data_exaltacao, c:COR_GRAU['Mestre'] },
                ...(mobile || irmao.mestre_instalado || irmao.data_instalacao ? [{ k:'ins', ic:'⭐', r:'Instalação', d:irmao.data_instalacao, c:COR_GRAU['Mestre Instalado'] }] : []),
              ];
              return (
                <div className="m-timeline" style={{display:'grid',gridTemplateColumns:`repeat(${etapas.length}, minmax(110px, 1fr))`,overflowX:'auto'}}>
                  {etapas.map((e, idx) => {
                    const feito = !!e.d;
                    const ant = idx > 0 ? etapas[idx-1].d : null;
                    const inter = feito && ant ? fmtMeses(mesesEntre(ant, e.d)) : '';
                    return (
                      <div key={e.k} style={{textAlign:'center'}}>
                        <div style={{display:'flex',alignItems:'center'}}>
                          <div style={{flex:1,height:3,background: idx===0 ? 'transparent' : (feito ? e.c : 'var(--color-border)')}} />
                          <div style={{width:42,height:42,borderRadius:'50%',display:'flex',alignItems:'center',justifyContent:'center',fontSize:'1.15rem',background: feito ? e.c+'26' : 'var(--color-surface)',border:`3px solid ${feito ? e.c : 'var(--color-border)'}`,opacity: feito ? 1 : 0.55}}>{e.ic}</div>
                          <div style={{flex:1,height:3,background: idx===etapas.length-1 ? 'transparent' : (etapas[idx+1].d && feito ? etapas[idx+1].c : 'var(--color-border)')}} />
                        </div>
                        <div style={{marginTop:'0.45rem',fontWeight:700,fontSize:'0.82rem',color:'var(--color-text)'}}>{e.r}</div>
                        <div style={{fontSize:'0.8rem',color: feito ? 'var(--color-text)' : 'var(--color-text-muted)'}}>{feito ? fmtData(e.d) : 'Pendente'}</div>
                        {inter && <div style={{fontSize:'0.68rem',color:'var(--color-text-muted)'}}>após {inter}</div>}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>

          {/* ── Dados Maçônicos ────────────────────────────────────────── */}
          <section style={sSection}>
            <h3 style={sSecTitle}>🔨 Dados Maçônicos</h3>
            <div style={sGrade}>
              {campo('Loja de Origem', irmao.loja_origem)}
              {campo('Oriente', irmao.oriente)}
              {campo('Potência', irmao.grande_oriente)}
              {campo('Oriundo DeMolay/Lowton', irmao.oriundo_demolay_lowton ? 'Sim' : 'Não')}
              {(irmao.mestre_instalado || irmao.data_instalacao) && campo('Instalação', irmao.data_instalacao ? fmtData(irmao.data_instalacao) : 'Mestre Instalado')}
            </div>
          </section>

          {/* ── Dados Pessoais ───────────────────────────────────────────── */}
          <section style={sSection}>
            <h3 style={sSecTitle}>📋 Dados Pessoais</h3>
            <div style={sGrade}>
              {campo('Nascimento', irmao.data_nascimento ? `${fmtData(irmao.data_nascimento)}${idadeAnos != null ? ` (${idadeAnos} anos)` : ''}` : '')}
              {campo('CPF', irmao.cpf ? (docCompleto ? formatarCPF(irmao.cpf) : mascararCPF(irmao.cpf)) : '')}
              {campo('RG', irmao.rg ? (docCompleto ? irmao.rg : mascararRG(irmao.rg)) : '')}
              {campo('Estado Civil', rotuloEstadoCivilCompleto(irmao.estado_civil, irmao.uniao_estavel))}
              {campo('Profissão', irmao.profissao)}
              {campo('Formação', irmao.formacao)}
              {campo('Escolaridade', textoEscolaridade(irmao.escolaridade))}
              {campo('Naturalidade', irmao.naturalidade)}
            </div>
            {!docCompleto && (irmao.cpf || irmao.rg) && (
              <p style={{fontSize:'0.7rem',color:'var(--color-text-muted)',margin:'0.6rem 0 0'}}>🔒 CPF e RG aparecem mascarados no perfil de outro irmão.</p>
            )}
          </section>

          {/* ── Contato ──────────────────────────────────────────────────── */}
          <section style={sSection}>
            <h3 style={sSecTitle}>📞 Contato</h3>
            <div style={sGrade}>
              {campo('E-mail', irmao.email)}
              {campo('Telefone', irmao.telefone ? formatarTelefone(irmao.telefone) : '')}
              {campo('Endereço', [
                [irmao.endereco, irmao.numero].filter(Boolean).join(', '),
                irmao.complemento,
                irmao.bairro,
                [irmao.cidade, irmao.estado].filter(Boolean).join('/'),
                irmao.cep ? `CEP ${irmao.cep}` : '',
              ].filter(Boolean).join(' · '))}
            </div>
          </section>

          {/* ── Família ──────────────────────────────────────────────────── */}
          <section style={sSection}>
            <h3 style={sSecTitle}>👨‍👩‍👧 Família</h3>
            {(() => {
              const { conjuge, pai, mae, filhos } = familia;
              if (!conjuge && !pai && !mae && filhos.length === 0) {
                return <p style={{color:'var(--color-text-muted)',textAlign:'center',padding:'0.5rem',margin:0}}>Nenhum familiar cadastrado</p>;
              }
              const nomePai = (p, fem) => p ? `${p.nome}${p.falecido ? (fem ? ' (falecida)' : ' (falecido)') : ''}` : '';
              return (
                <div style={{display:'flex',flexDirection:'column',gap:'0.85rem'}}>
                  {conjuge && (
                    <div style={sGrade}>
                      {campo('Cônjuge', conjuge.nome)}
                      {conjuge.data_nascimento && campo('Nascimento', fmtData(conjuge.data_nascimento))}
                      {conjuge.data_casamento && campo('Casamento', fmtData(conjuge.data_casamento))}
                      {conjuge.profissao && campo('Profissão', conjuge.profissao)}
                    </div>
                  )}
                  {(pai || mae) && (
                    <div style={sGrade}>
                      {campo('Pai', nomePai(pai, false))}
                      {campo('Mãe', nomePai(mae, true))}
                    </div>
                  )}
                  {filhos.length > 0 && (
                    <div>
                      <div style={{fontSize:'0.68rem',fontWeight:700,textTransform:'uppercase',letterSpacing:'0.03em',color:'var(--color-text-muted)',marginBottom:'0.3rem'}}>Filhos ({filhos.length})</div>
                      <div style={{borderRadius:'var(--radius-lg)',overflow:'hidden',border:'1px solid var(--color-border)'}}>
                        {filhos.map((f, i) => (
                          <div key={f.id || i} style={{display:'flex',justifyContent:'space-between',gap:'0.5rem',padding:'0.5rem 0.75rem',background:i%2===0?'var(--color-surface-2)':'var(--color-surface)',borderBottom:i<filhos.length-1?'1px solid var(--color-border)':'none'}}>
                            <span style={{fontSize:'0.85rem',fontWeight:600,color:'var(--color-text)',minWidth:0,overflowWrap:'anywhere'}}>
                              {f.nome}{f.tipo_vinculo && f.tipo_vinculo !== 'filho' ? ` · ${String(f.tipo_vinculo).replace(/_/g,' ')}` : ''}{f.vivo === false ? ' (falecido)' : ''}
                            </span>
                            {f.data_nascimento && <span style={{fontSize:'0.75rem',color:'var(--color-text-muted)',flexShrink:0}}>{fmtData(f.data_nascimento)}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {verDadosSensiveis && (<>
          {/* ── Presença ─────────────────────────────────────────────────── */}
          <section style={sSection}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'0.85rem',paddingBottom:'0.6rem',borderBottom:'1px solid var(--color-border)'}}>
              <h3 style={{...sSecTitle, marginBottom:0, paddingBottom:0, borderBottom:'none'}}>📊 Presença</h3>
              <div style={{display:'flex',gap:'0.4rem',alignItems:'center'}}>
                <select value={anoPresenca} onChange={e=>setAnoPresenca(e.target.value)} style={sSelect}>
                  <option value="todos">Todos os anos</option>
                  {anosDisponiveis.map(a=><option key={a} value={a}>{a}</option>)}
                </select>
                <button onClick={gerarRelatorioPresenca} disabled={gerandoRelatorio} title="Gera o PDF de presença do período selecionado"
                  style={{padding:'0.35rem 0.8rem',background:'#dc2626',color:'#fff',border:'none',borderRadius:'var(--radius-md)',fontSize:'0.8rem',fontWeight:700,cursor:gerandoRelatorio?'wait':'pointer',opacity:gerandoRelatorio?0.7:1}}>
                  {gerandoRelatorio ? '⏳ Gerando...' : '📄 Relatório PDF'}
                </button>
              </div>
            </div>
            {dadosPresenca && (
              <>
                <div className="pc-presenca" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(110px,1fr))',gap:'0.6rem',marginBottom:'0.75rem'}}>
                  {[
                    {label:'Total Sessões', val:dadosPresenca.totalSessoes,       cor:'var(--color-accent)'},
                    {label:'Presenças',     val:dadosPresenca.presencas,          cor:'#10b981'},
                    {label:'Justificadas',  val:dadosPresenca.ausenciasJustificadas, cor:'#f59e0b'},
                    {label:'Ausências',     val:dadosPresenca.ausenciasInjustificadas, cor:'#ef4444'},
                    {label:'Taxa',          val:`${dadosPresenca.taxa}%`,         cor:taxaCor(dadosPresenca.taxa)},
                  ].map((item,i)=>(
                    <div key={i} style={{borderRadius:'var(--radius-lg)',padding:'0.85rem',background:'var(--color-surface-2)',border:'1px solid var(--color-border)',borderLeft:`4px solid ${item.cor}`,textAlign:'center'}}>
                      <p style={{fontSize:'1.5rem',fontWeight:'800',color:item.cor,margin:0}}>{item.val}</p>
                      <p style={{fontSize:'0.7rem',color:'var(--color-text-muted)',margin:'0.15rem 0 0'}}>{item.label}</p>
                    </div>
                  ))}
                </div>
                {dadosPresenca.ultimasSessoes.length > 0 && (
                  <div style={{background:'var(--color-surface-2)',borderRadius:'var(--radius-lg)',padding:'0.85rem',border:'1px solid var(--color-border)'}}>
                    <p style={{fontSize:'0.78rem',fontWeight:'600',color:'var(--color-text-muted)',marginBottom:'0.5rem'}}>Últimas {dadosPresenca.ultimasSessoes.length} sessões:</p>
                    <div style={{display:'flex',gap:'0.4rem',flexWrap:'wrap'}}>
                      {dadosPresenca.ultimasSessoes.map((s,i)=>(
                        <div key={i} style={{width:'2.5rem',height:'2.5rem',borderRadius:'var(--radius-md)',display:'flex',alignItems:'center',justifyContent:'center',fontWeight:'800',fontSize:'0.9rem',color:'#fff',background:s.status==='P'?'#10b981':s.status==='J'?'#f59e0b':'#ef4444',title:fmtData(s.data)}}>
                          {s.status}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* ── Financeiro ────────────────────────────────────────────────── */}
          <section style={sSection}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'0.85rem',paddingBottom:'0.6rem',borderBottom:'1px solid var(--color-border)',flexWrap:'wrap',gap:'0.5rem'}}>
              <h3 style={{...sSecTitle, marginBottom:0, paddingBottom:0, borderBottom:'none'}}>💰 Situação Financeira</h3>
              <div style={{display:'flex',gap:'0.4rem'}}>
                <select value={anoFinanceiro} onChange={e=>setAnoFinanceiro(e.target.value)} style={sSelect}>
                  <option value="todos">Todos os anos</option>
                  {anosFinanceiroDisponiveis.map(a=><option key={a} value={a}>{a}</option>)}
                </select>
                {anoFinanceiro !== 'todos' && (
                  <select value={mesFinanceiro} onChange={e=>setMesFinanceiro(e.target.value)} style={sSelect}>
                    <option value="todos">Todos os meses</option>
                    {sMeses.map((m,i)=><option key={i} value={i+1}>{m}</option>)}
                  </select>
                )}
              </div>
            </div>
            {dadosFinanceiro && (
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:'0.6rem'}}>
                {[
                  {label:'Receitas',  val:fmtMoeda(dadosFinanceiro.receitas),  cor:'#f97316'},
                  {label:'Despesas',  val:fmtMoeda(dadosFinanceiro.despesas),  cor:'#10b981'},
                  {label:'Saldo',     val:fmtMoeda(dadosFinanceiro.saldo),     cor:dadosFinanceiro.saldo>=0?'#3b82f6':'#ef4444'},
                  {label:'Situação',  val:dadosFinanceiro.temPendencia?`⚠️ Em débito (${fmtMoeda(dadosFinanceiro.valorPendente)})`:'✅ Quite', cor:dadosFinanceiro.temPendencia?'#ef4444':'#10b981'},
                ].map((item,i)=>(
                  <div key={i} style={{borderRadius:'var(--radius-lg)',padding:'0.9rem',background:'var(--color-surface-2)',border:'1px solid var(--color-border)',borderLeft:`4px solid ${item.cor}`}}>
                    <p style={{fontSize:'0.75rem',fontWeight:'600',color:'var(--color-text-muted)',margin:'0 0 0.3rem'}}>{item.label}</p>
                    <p style={{fontSize:'1.1rem',fontWeight:'800',color:item.cor,margin:0}}>{item.val}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          </>)}

          {/* ── Cargos Ocupados na Loja ───────────────────────────────────── */}
          <section style={sSection}>
            <h3 style={sSecTitle}>🏛️ Cargos Ocupados na Loja ({historicoCargos.length})</h3>
            {historicoCargos.length > 0 ? (() => {
              const nCol = Math.min(4, historicoCargos.length);
              const porColuna = Math.ceil(historicoCargos.length / nCol);
              const colunas = Array.from({ length: nCol }, (_, ci) => historicoCargos.slice(ci * porColuna, (ci + 1) * porColuna));
              return (
                <div style={{display:'grid',gridTemplateColumns:`repeat(${nCol}, 1fr)`,gap:'0.75rem'}}>
                  {colunas.map((coluna, ci) => coluna.length > 0 && (
                    <div key={ci} style={{borderRadius:'var(--radius-lg)',overflow:'hidden',border:'1px solid var(--color-border)'}}>
                      {coluna.map((c,i)=>(
                        <div key={c.id} style={{padding:'0.5rem 0.75rem',background:i%2===0?'var(--color-surface-2)':'var(--color-surface)',borderBottom:i<coluna.length-1?'1px solid var(--color-border)':'none'}}>
                          <p style={{fontWeight:'700',color:'var(--color-accent)',margin:'0 0 0.15rem',fontSize:'0.78rem'}}>{c.ano}</p>
                          {c.cargo.split(',').map((cg, cgi) => (
                            <p key={cgi} style={{margin:0,fontSize:'0.78rem',color:'var(--color-text)'}}>{cg.trim()}</p>
                          ))}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              );
            })() : <p style={{color:'var(--color-text-muted)',textAlign:'center',padding:'1rem'}}>Nenhum cargo registrado no histórico</p>}
          </section>

          {/* ── Comissões ─────────────────────────────────────────────────── */}
          <section style={sSection}>
            <h3 style={sSecTitle}>👥 Comissões</h3>
            {/* Ativas */}
            <p style={{fontSize:'0.78rem',fontWeight:'700',color:'#10b981',marginBottom:'0.4rem'}}>✓ Ativas ({comissoesAtivas.length})</p>
            {comissoesAtivas.length > 0 ? (
              <div style={{borderRadius:'var(--radius-lg)',overflow:'hidden',border:'1px solid var(--color-border)',marginBottom:'0.75rem'}}>
                {comissoesAtivas.map((com,i)=>{
                  const orig = com.comissoes?.origem;
                  const anoInicio = com.comissoes?.data_inicio ? new Date(com.comissoes.data_inicio).getFullYear() : null;
                  return (
                    <div key={com.id} className="pc-com-row" style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'0.6rem 1rem',background:i%2===0?'var(--color-surface-2)':'var(--color-surface)',borderBottom:i<comissoesAtivas.length-1?'1px solid var(--color-border)':'none'}}>
                      <div className="pc-com-nome" style={{display:'flex',alignItems:'center',gap:'0.5rem'}}>
                        <span style={{fontSize:'0.72rem',color:orig==='interna'?'#3b82f6':'#8b5cf6'}}>{orig==='interna'?'🏢':'🌐'}</span>
                        <span style={{fontWeight:'600',color:'var(--color-text)',fontSize:'0.875rem'}}>{com.comissoes?.nome||'Sem nome'}</span>
                        {anoInicio && (
                          <span style={{fontSize:'0.68rem',color:'var(--color-text-muted)'}}>({anoInicio})</span>
                        )}
                      </div>
                      <span style={{padding:'0.15rem 0.65rem',borderRadius:'999px',fontSize:'0.72rem',fontWeight:'700',background:'rgba(16,185,129,0.15)',color:'#10b981',border:'1px solid rgba(16,185,129,0.3)'}}>{com.funcao||'Membro'}</span>
                    </div>
                  );
                })}
              </div>
            ) : <p style={{color:'var(--color-text-muted)',fontSize:'0.82rem',paddingLeft:'0.5rem',marginBottom:'0.75rem'}}>Nenhuma comissão ativa</p>}
            {/* Inativas */}
            {comissoesInativas.length > 0 && (
              <>
                <p style={{fontSize:'0.78rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.4rem'}}>✗ Inativas ({comissoesInativas.length})</p>
                <div style={{borderRadius:'var(--radius-lg)',overflow:'hidden',border:'1px solid var(--color-border)',opacity:0.75}}>
                  {comissoesInativas.map((com,i)=>{
                    const anoInicio = com.comissoes?.data_inicio ? new Date(com.comissoes.data_inicio).getFullYear() : null;
                    const anoFim = com.comissoes?.data_fim ? new Date(com.comissoes.data_fim).getFullYear() : null;
                    const periodo = anoInicio ? (anoFim && anoFim !== anoInicio ? `${anoInicio} - ${anoFim}` : `${anoInicio}`) : (com.data_saida ? fmtData(com.data_saida) : '—');
                    return (
                      <div key={com.id} className="pc-com-row" style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'0.5rem 1rem',background:i%2===0?'var(--color-surface-2)':'var(--color-surface)',borderBottom:i<comissoesInativas.length-1?'1px solid var(--color-border)':'none'}}>
                        <span style={{color:'var(--color-text)',fontSize:'0.85rem'}}>{com.comissoes?.nome||'Sem nome'}</span>
                        <span style={{fontSize:'0.72rem',color:'var(--color-text-muted)'}}>{periodo}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* ── Eventos ───────────────────────────────────────────────────── */}
          <section style={{marginBottom:'0.5rem'}}>
            <h3 style={sSecTitle}>🎉 Eventos Participados ({eventosParticipados.length})</h3>
            {eventosParticipados.length > 0 ? (
              <div style={{borderRadius:'var(--radius-lg)',overflow:'hidden',border:'1px solid var(--color-border)',maxHeight:'280px',overflowY:'auto'}}>
                {eventosParticipados.map((ev,i)=>(
                  <div key={ev.id} style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',padding:'0.65rem 1rem',background:i%2===0?'var(--color-surface-2)':'var(--color-surface)',borderBottom:i<eventosParticipados.length-1?'1px solid var(--color-border)':'none'}}>
                    <div style={{flex:1,minWidth:0}}>
                      <p style={{fontWeight:'600',color:'var(--color-text)',margin:0,fontSize:'0.875rem',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{ev.eventos_loja?.nome_evento||'Sem nome'}</p>
                      {ev.eventos_loja?.descricao && <p style={{fontSize:'0.75rem',color:'var(--color-text-muted)',margin:'0.15rem 0 0'}}>{ev.eventos_loja.descricao}</p>}
                    </div>
                    <span style={{fontSize:'0.75rem',color:'var(--color-text-muted)',marginLeft:'1rem',flexShrink:0}}>{fmtData(ev.eventos_loja?.data_aviso)}</span>
                  </div>
                ))}
              </div>
            ) : <p style={{color:'var(--color-text-muted)',textAlign:'center',padding:'1rem'}}>Nenhum evento participado</p>}
          </section>


          {/* ── Graus Filosóficos (agrupados por tipo) — por último ──────── */}
          <section style={{...sSection, marginTop:'1rem', marginBottom:'0.5rem'}}>
            <h3 style={sSecTitle}>🎓 Graus Filosóficos ({grausFilosoficos.length})</h3>
            {grausFilosoficos.length > 0 ? (() => {
              const validos = grausFilosoficos.filter(g => g.graus_maconicos);
              const ritos = [...new Set(validos.map(g => g.graus_maconicos.rito))].sort();
              const fmtUltimo = (g) => `${g.graus_maconicos.numero_grau}° — ${g.graus_maconicos.nome_grau}${g.data_conquista ? ` · ${fmtData(g.data_conquista)}` : ''}`;
              const linhas = [];
              ritos.forEach(rito => {
                const doRito = validos.filter(g => g.graus_maconicos.rito === rito);
                const cadastrados = grausCadastrados.filter(g => g.rito === rito);
                const grupos = {}; const avulsos = [];
                doRito.forEach(g => { const gp = g.graus_maconicos.grupo; if (gp) (grupos[gp] = grupos[gp] || []).push(g); else avulsos.push(g); });
                const ultimo = (lista) => lista.slice().sort((a, b) => b.graus_maconicos.numero_grau - a.graus_maconicos.numero_grau)[0];
                Object.keys(grupos)
                  .sort((a, b) => Math.min(...grupos[a].map(x => x.graus_maconicos.numero_grau)) - Math.min(...grupos[b].map(x => x.graus_maconicos.numero_grau)))
                  .forEach(nome => {
                    const doGrupo = cadastrados.filter(g => g.grupo === nome);
                    const nums = doGrupo.map(g => g.numero_grau);
                    const faixa = nums.length ? ` (${Math.min(...nums)}º ao ${Math.max(...nums)}º)` : '';
                    const total = Math.max(doGrupo.length, grupos[nome].length);
                    const completo = grupos[nome].length >= total;
                    linhas.push({ k: `${rito}-${nome}`, rito, titulo: nome + faixa, status: completo ? 'Completo' : `${grupos[nome].length} de ${total} graus`, completo, ultimo: fmtUltimo(ultimo(grupos[nome])) });
                  });
                avulsos.sort((a, b) => a.graus_maconicos.numero_grau - b.graus_maconicos.numero_grau).forEach(g => {
                  linhas.push({ k: g.id, rito, titulo: `Grau ${g.graus_maconicos.numero_grau}° — ${g.graus_maconicos.nome_grau}`, status: 'Conquistado', completo: false, neutro: true, ultimo: g.data_conquista ? fmtData(g.data_conquista) : '' });
                });
              });
              return (
                <div style={{display:'flex',flexDirection:'column',gap:'0.5rem'}}>
                  {linhas.map(l => (
                    <div key={l.k} style={{borderRadius:'var(--radius-lg)',border:'1px solid var(--color-border)',borderLeft:`4px solid ${l.completo ? '#10b981' : l.neutro ? 'var(--color-accent)' : '#f59e0b'}`,background:'var(--color-surface-2)',padding:'0.6rem 0.8rem'}}>
                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'0.5rem',flexWrap:'wrap'}}>
                        <div style={{minWidth:0}}>
                          {ritos.length > 1 && <div style={{fontSize:'0.62rem',fontWeight:700,textTransform:'uppercase',color:'var(--color-text-muted)'}}>{l.rito}</div>}
                          <div style={{fontWeight:700,fontSize:'0.88rem',color:'var(--color-text)',overflowWrap:'anywhere'}}>{l.titulo}</div>
                        </div>
                        <span style={{flexShrink:0,padding:'0.1rem 0.6rem',borderRadius:'999px',fontSize:'0.7rem',fontWeight:700,whiteSpace:'nowrap',
                          background: l.completo ? 'rgba(16,185,129,0.15)' : l.neutro ? 'var(--color-accent-bg)' : 'rgba(245,158,11,0.15)',
                          color: l.completo ? '#10b981' : l.neutro ? 'var(--color-accent)' : '#f59e0b',
                          border: `1px solid ${l.completo ? 'rgba(16,185,129,0.4)' : l.neutro ? 'var(--color-accent)' : 'rgba(245,158,11,0.4)'}`}}>{l.status}</span>
                      </div>
                      {l.ultimo && <div style={{marginTop:'0.25rem',fontSize:'0.75rem',color:'var(--color-text-muted)',overflowWrap:'anywhere'}}>{l.neutro ? '' : 'Último: '}{l.ultimo}</div>}
                    </div>
                  ))}
                </div>
              );
            })() : <p style={{color:'var(--color-text-muted)',textAlign:'center',padding:'1rem'}}>Nenhum grau filosófico registrado</p>}
          </section>

          {/* ── Comendas ─────────────────────────────────────────────────── */}
          <section style={{...sSection, marginTop:'1rem', marginBottom:'0.5rem'}}>
            <h3 style={sSecTitle}>🎖️ Comendas</h3>
            <QuadrosComendas irmaoId={irmaoId} />
          </section>

        </div>
      </div>
    </div>
  );
};

export default PerfilCompletoIrmao;
