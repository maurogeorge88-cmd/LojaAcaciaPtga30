import React, { useState, useEffect } from 'react';
import { supabase } from '../supabaseClient';
import { gerarPresencaSessaoPDF } from '../utils/gerarPresencaSessaoPDF';
import { gerarListaPresencaPDF } from '../utils/gerarListaPresencaPDF';
import { normalizarCargo } from './administracao/cargosAdmin';

const calcularIdade = (dataNascimento) => {
  if (!dataNascimento) return null;
  const hoje = new Date();
  const nascimento = new Date(dataNascimento);
  let idade = hoje.getFullYear() - nascimento.getFullYear();
  const mes = hoje.getMonth() - nascimento.getMonth();
  if (mes < 0 || (mes === 0 && hoje.getDate() < nascimento.getDate())) idade--;
  return idade;
};

const GRAU_COR = {
  'Aprendiz':         { bg: 'rgba(139,92,246,0.15)', color: '#7c3aed', border: 'rgba(139,92,246,0.3)' },
  'Companheiro':      { bg: 'rgba(6,182,212,0.15)',  color: '#0891b2', border: 'rgba(6,182,212,0.3)'  },
  'Mestre':           { bg: 'rgba(245,158,11,0.15)', color: '#b45309', border: 'rgba(245,158,11,0.3)' },
  'Mestre Instalado': { bg: 'rgba(16,185,129,0.15)', color: '#065f46', border: 'rgba(16,185,129,0.3)' },
};

export default function ModalVisualizarPresenca({ sessaoId, onFechar, onEditar }) {
  const [loading, setLoading]       = useState(true);
  const [sessao, setSessao]         = useState(null);
  const [presencas, setPresencas]   = useState([]);
  const [visitantes, setVisitantes] = useState([]);
  const [visitanteForm, setVisitanteForm] = useState({ nome_visitante: '', nome_loja: '', cidade: '' });

  useEffect(() => { if (sessaoId) carregarDados(); }, [sessaoId]);

  const carregarDados = async () => {
    try {
      setLoading(true);
      const { data: sessaoData, error: sessaoError } = await supabase
        .from('sessoes_presenca')
        .select('*, graus_sessao:grau_sessao_id(nome,grau_minimo_requerido), classificacoes_sessao:classificacao_id(nome)')
        .eq('id', sessaoId).single();
      if (sessaoError) throw sessaoError;
      setSessao(sessaoData);

      const { data: historicoSituacoes } = await supabase
        .from('historico_situacoes').select('*').in('status', ['ativa', 'vencida']);

      const grauMinimo = sessaoData?.graus_sessao?.grau_minimo_requerido
        ? parseInt(sessaoData.graus_sessao.grau_minimo_requerido) : null;

      const { data: todosIrmaos } = await supabase
        .from('irmaos')
        .select('id,nome,cim,foto_url,data_nascimento,situacao,data_iniciacao,data_ingresso_loja,data_elevacao,data_exaltacao,mestre_instalado,data_instalacao,data_falecimento')
        .eq('status', 'ativo').order('nome');

      const { data: registrosPresenca } = await supabase
        .from('registros_presenca').select('membro_id,presente,justificativa').eq('sessao_id', sessaoId);

      const { data: visitantesData } = await supabase
        .from('visitantes_sessao').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: false });
      setVisitantes(visitantesData || []);

      const registrosMap = new Map();
      registrosPresenca?.forEach(r => registrosMap.set(r.membro_id, r));

      const dataSessao = new Date(sessaoData.data_sessao + 'T00:00:00');

      const presencasComGrau = (todosIrmaos || []).filter(irmao => {
        if (!irmao) return false;
        const situacaoBloqueadora = historicoSituacoes?.find(sit => {
          if (sit.membro_id !== irmao.id) return false;
          const tipo = sit.tipo_situacao?.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (!['desligado','desligamento','irregular','suspenso','excluido','ex-oficio'].includes(tipo)) return false;
          const di = new Date(sit.data_inicio + 'T00:00:00');
          if (dataSessao < di) return false;
          if (sit.data_fim) { const df = new Date(sit.data_fim + 'T00:00:00'); return dataSessao >= di && dataSessao <= df; }
          return dataSessao >= di;
        });
        if (situacaoBloqueadora) return false;
        const dataIngresso = irmao.data_ingresso_loja
          ? new Date(irmao.data_ingresso_loja + 'T00:00:00')
          : irmao.data_iniciacao ? new Date(irmao.data_iniciacao + 'T00:00:00') : null;
        if (!dataIngresso || dataSessao < dataIngresso) return false;
        if (irmao.data_falecimento && dataSessao > new Date(irmao.data_falecimento + 'T00:00:00')) return false;
        if (grauMinimo === 2) { if (!irmao.data_elevacao) return false; return dataSessao >= new Date(irmao.data_elevacao + 'T00:00:00'); }
        if (grauMinimo === 3) { if (!irmao.data_exaltacao) return false; return dataSessao >= new Date(irmao.data_exaltacao + 'T00:00:00'); }
        return true;
      }).map(irmao => {
        let grau = 'Sem Grau';
        if (irmao.data_exaltacao && dataSessao >= new Date(irmao.data_exaltacao + 'T00:00:00')) {
          if (irmao.mestre_instalado) {
            grau = (irmao.data_instalacao && dataSessao >= new Date(irmao.data_instalacao + 'T00:00:00')) ? 'Mestre Instalado' : 'Mestre';
          } else { grau = 'Mestre'; }
        } else if (irmao.data_elevacao && dataSessao >= new Date(irmao.data_elevacao + 'T00:00:00')) {
          grau = 'Companheiro';
        } else if (irmao.data_iniciacao) { grau = 'Aprendiz'; }

        const idade = calcularIdade(irmao.data_nascimento);
        const registro = registrosMap.get(irmao.id) || { presente: false, justificativa: null };
        return { id: `presenca-${irmao.id}`, membro_id: irmao.id, irmaos: irmao, presente: registro.presente, justificativa: registro.justificativa, grau, tem_prerrogativa: idade >= 70 };
      });

      setPresencas(presencasComGrau);
    } catch (e) { console.error('Erro ao carregar presença:', e); }
    finally { setLoading(false); }
  };

  const fmtData = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '-';

  const adicionarVisitante = async () => {
    if (!visitanteForm.nome_visitante || !visitanteForm.nome_loja || !visitanteForm.cidade) return;
    const { error } = await supabase.from('visitantes_sessao').insert([{ sessao_id: sessaoId, ...visitanteForm }]);
    if (!error) { carregarDados(); setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '' }); }
  };

  const excluirVisitante = async (id) => {
    const { error } = await supabase.from('visitantes_sessao').delete().eq('id', id);
    if (!error) carregarDados();
  };

  const est = {
    total:    presencas.length,
    pres:     presencas.filter(p => p.presente).length,
    lic:      presencas.filter(p => !p.presente && p.irmaos?.situacao?.toLowerCase() === 'licenciado').length,
    just:     presencas.filter(p => !p.presente && p.justificativa && p.irmaos?.situacao?.toLowerCase() !== 'licenciado').length,
    injust:   presencas.filter(p => !p.presente && !p.justificativa && p.irmaos?.situacao?.toLowerCase() !== 'licenciado').length,
  };
  const pct = est.total > 0 ? Math.round((est.pres / est.total) * 100) : 0;

  const [gerandoPdf, setGerandoPdf] = useState(false);
  const gerarPdf = async (modo = 'relatorio') => {
    setGerandoPdf(true);
    try {
      const { data: loja } = await supabase.from('dados_loja').select('*').limit(1).maybeSingle();
      let logo = null;
      if (loja?.logo_url) {
        try {
          const rsp = await fetch(loja.logo_url); const blob = await rsp.blob();
          logo = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
        } catch (e) { /* sem logo */ }
      }
      const ordem = (a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR');
      const presentes = presencas.filter(p => p.presente).map(p => ({ nome: p.irmaos?.nome || '', cim: p.irmaos?.cim, grau: p.grau })).sort(ordem);
      const ausentes = presencas.filter(p => !p.presente).map(p => ({
        nome: p.irmaos?.nome || '',
        situacao: p.irmaos?.situacao?.toLowerCase() === 'licenciado' ? 'Licenciado'
          : p.justificativa ? `Justificada: ${p.justificativa}` : 'Sem justificativa',
      })).sort(ordem);
      // CIM/Grau: o que foi gravado na visita; senão, o do cadastro do irmão na Loja (Lojas Maçônicas)
      let cadastro = [];
      try { const { data: ci } = await supabase.from('irmaos_lojas').select('nome, loja_id, cim, grau'); cadastro = ci || []; } catch (e) { /* sem cadastro */ }
      const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      const achar = (v) => {
        const n = norm(v.nome_visitante);
        const mesmos = cadastro.filter(c => norm(c.nome) === n);
        return mesmos.find(c => v.loja_id && String(c.loja_id) === String(v.loja_id)) || (mesmos.length === 1 ? mesmos[0] : null);
      };
      // Loja/Potência/Oriente: sempre do cadastro de Lojas Maçônicas (padroniza o que foi digitado nas visitas)
      let cadLojas = [];
      try { const { data: cl } = await supabase.from('lojas_visitantes').select('id, prefixo, nome, oriente, potencia, eh_potencia'); cadLojas = cl || []; } catch (e) { /* sem cadastro */ }
      const rotuloLoja = (l) => (l.eh_potencia ? l.nome : `${(l.prefixo || 'ARLS').trim()} ${l.nome}`.trim());
      const lojaDaVisita = (v) => {
        if (v.loja_id) { const l = cadLojas.find(x => String(x.id) === String(v.loja_id)); if (l) return l; }
        const txt = norm(v.nome_loja);
        return cadLojas.filter(l => !l.eh_potencia && txt.includes(norm(rotuloLoja(l)))).sort((a, b) => rotuloLoja(b).length - rotuloLoja(a).length)[0] || null;
      };
      const vis = visitantes.map(v => {
        const c = achar(v); const l = lojaDaVisita(v);
        return { nome: v.nome_visitante, cim: v.cim || c?.cim, grau: v.grau || c?.grau,
          loja: l ? rotuloLoja(l) : v.nome_loja, potencia: l?.potencia || '', oriente: l?.oriente || v.cidade, autoridade: v.eh_autoridade };
      })
        .sort(ordem);
      // Chanceler e Venerável Mestre da gestão do ano da sessão (assinaturas)
      let chanceler = null; let veneravel = null;
      try {
        const anoSessao = String(sessao?.data_sessao || '').substring(0, 4);
        const { data: cargos } = await supabase.from('corpo_administrativo').select('cargo, irmao_id, ano_exercicio').eq('ano_exercicio', anoSessao);
        const buscar = async (chave) => {
          const reg = (cargos || []).find(c => normalizarCargo(c.cargo) === chave);
          if (!reg?.irmao_id) return null;
          const { data: ir } = await supabase.from('irmaos').select('nome').eq('id', reg.irmao_id).maybeSingle();
          return ir?.nome ? { nome: ir.nome, cargo: reg.cargo } : null;
        };
        chanceler = await buscar('chanceler');
        veneravel = await buscar('veneravel mestre');
      } catch (e) { /* sem assinaturas: linhas em branco */ }
      if (modo === 'lista') {
        // Licenciado só aparece se compareceu; prerrogativa aparece normalmente
        const lista = presencas
          .filter(p => p.presente || p.irmaos?.situacao?.toLowerCase() !== 'licenciado')
          .map(p => ({ nome: p.irmaos?.nome || '', cim: p.irmaos?.cim, grau: p.grau || p.irmaos?.grau, presente: !!p.presente }))
          .sort(ordem);
        gerarListaPresencaPDF({ sessao, irmaos: lista, visitantes: vis, chanceler, veneravel, dadosLoja: loja || {}, logo });
        return;
      }
      gerarPresencaSessaoPDF({ sessao, presentes, ausentes, visitantes: vis, elegiveis: presencas.length, chanceler, dadosLoja: loja || {}, logo });
    } catch (e) { console.error('Erro ao gerar PDF:', e); alert('Não foi possível gerar o PDF.'); }
    finally { setGerandoPdf(false); }
  };

  const sInput = { background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '0.4rem 0.6rem', fontSize: '0.82rem', flex: 1 };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }}>
      <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '56rem', maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: 'var(--shadow-xl)' }}>

        {/* ── Cabeçalho ── */}
        <div style={{ background: 'var(--color-accent)', padding: '1.25rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: '800', color: '#fff', margin: 0 }}>Visualizar Presença</h2>
            {sessao && (
              <div style={{ marginTop: '0.35rem' }}>
                <p style={{ color: 'rgba(255,255,255,0.9)', margin: 0, fontSize: '0.9rem', fontWeight: '600' }}>
                  {sessao.graus_sessao?.nome}{sessao.classificacoes_sessao ? ` - ${sessao.classificacoes_sessao.nome}` : ''}
                </p>
                <p style={{ color: 'rgba(255,255,255,0.75)', margin: '0.1rem 0 0', fontSize: '0.8rem' }}>
                  Data: {fmtData(sessao.data_sessao)}
                </p>
              </div>
            )}
          </div>
          <button onClick={onFechar} style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', borderRadius: '50%', width: '2rem', height: '2rem', cursor: 'pointer', fontWeight: '700', fontSize: '1.1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>×</button>
        </div>

        {/* ── Estatísticas ── */}
        {!loading && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', background: 'var(--color-surface-2)', borderBottom: '1px solid var(--color-border)', flexShrink: 0 }}>
            {[
              { label: 'Total',         val: est.total,  cor: 'var(--color-text)' },
              { label: 'Presentes',     val: est.pres,   cor: '#10b981' },
              { label: 'Licenciados',   val: est.lic,    cor: '#f59e0b' },
              { label: 'Justificados',  val: est.just,   cor: '#f59e0b' },
              { label: 'Injustificados',val: est.injust, cor: '#ef4444' },
            ].map((s, i) => (
              <div key={s.label} style={{ textAlign: 'center', padding: '0.9rem 0.5rem', borderRight: i < 4 ? '1px solid var(--color-border)' : 'none' }}>
                <p style={{ fontSize: '0.72rem', fontWeight: '600', color: 'var(--color-text-muted)', margin: '0 0 0.2rem', textTransform: 'uppercase' }}>{s.label}</p>
                <p style={{ fontSize: '1.6rem', fontWeight: '800', color: s.cor, margin: 0 }}>{s.val}</p>
              </div>
            ))}
          </div>
        )}

        {/* ── Tabela de presenças ── */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '3rem', gap: '0.75rem' }}>
              <div style={{ width: '2.5rem', height: '2.5rem', border: '3px solid var(--color-border)', borderTopColor: 'var(--color-accent)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem', margin: 0 }}>Carregando presenças...</p>
            </div>
          ) : presencas.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '3rem' }}>Nenhuma presença registrada nesta sessão.</p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--color-surface-2)' }}>
                  {['Irmão', 'Grau', 'Presença', 'Justificativa'].map((h, i) => (
                    <th key={h} style={{ padding: '0.5rem 0.75rem', textAlign: i === 0 ? 'left' : 'center', fontSize: '0.65rem', fontWeight: '700', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '2px solid var(--color-border)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {presencas.map((reg, idx) => {
                  const ehLic  = reg.irmaos?.situacao?.toLowerCase() === 'licenciado';
                  const bgRow  = reg.presente
                    ? idx % 2 === 0 ? 'rgba(16,185,129,0.06)' : 'rgba(16,185,129,0.1)'
                    : reg.justificativa
                      ? idx % 2 === 0 ? 'rgba(245,158,11,0.06)' : 'rgba(245,158,11,0.1)'
                      : idx % 2 === 0 ? 'rgba(239,68,68,0.04)' : 'rgba(239,68,68,0.08)';
                  const grauCor = GRAU_COR[reg.grau] || { bg: 'var(--color-surface-2)', color: 'var(--color-text-muted)', border: 'var(--color-border)' };
                  return (
                    <tr key={reg.id} style={{ background: bgRow, borderBottom: '1px solid var(--color-border)' }}>
                      {/* Irmão */}
                      <td style={{ padding: '0.55rem 0.75rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          {reg.irmaos.foto_url && (
                            <img src={reg.irmaos.foto_url} alt={reg.irmaos.nome} style={{ width: '2rem', height: '2rem', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                          )}
                          <div>
                            <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: '600', color: 'var(--color-text)' }}>{reg.irmaos.nome}</p>
                            <div style={{ display: 'flex', gap: '0.3rem', marginTop: '0.15rem', flexWrap: 'wrap' }}>
                              {ehLic && (
                                <span style={{ fontSize: '0.62rem', fontWeight: '700', padding: '0.1rem 0.4rem', borderRadius: '999px', background: 'rgba(245,158,11,0.15)', color: '#b45309', border: '1px solid rgba(245,158,11,0.3)' }}>Licenciado</span>
                              )}
                              {reg.tem_prerrogativa && (
                                <span style={{ fontSize: '0.62rem', fontWeight: '700', padding: '0.1rem 0.4rem', borderRadius: '999px', background: 'rgba(139,92,246,0.15)', color: '#7c3aed', border: '1px solid rgba(139,92,246,0.3)' }}>Prerrogativa</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      {/* Grau */}
                      <td style={{ padding: '0.55rem 0.75rem', textAlign: 'center' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: '700', padding: '0.2rem 0.6rem', borderRadius: '999px', background: grauCor.bg, color: grauCor.color, border: `1px solid ${grauCor.border}` }}>
                          {reg.grau}
                        </span>
                      </td>
                      {/* Presença */}
                      <td style={{ padding: '0.55rem 0.75rem', textAlign: 'center' }}>
                        {reg.presente ? (
                          <span style={{ fontSize: '0.75rem', fontWeight: '700', padding: '0.2rem 0.65rem', borderRadius: '999px', background: 'rgba(16,185,129,0.15)', color: '#10b981', border: '1px solid rgba(16,185,129,0.3)' }}>✓ Presente</span>
                        ) : ehLic ? (
                          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>—</span>
                        ) : reg.justificativa ? (
                          <span style={{ fontSize: '0.75rem', fontWeight: '700', padding: '0.2rem 0.65rem', borderRadius: '999px', background: 'rgba(245,158,11,0.15)', color: '#b45309', border: '1px solid rgba(245,158,11,0.3)' }}>J Justificado</span>
                        ) : (
                          <span style={{ fontSize: '0.75rem', fontWeight: '700', padding: '0.2rem 0.65rem', borderRadius: '999px', background: 'rgba(239,68,68,0.15)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)' }}>✗ Ausente</span>
                        )}
                      </td>
                      {/* Justificativa */}
                      <td style={{ padding: '0.55rem 0.75rem', textAlign: 'center' }}>
                        {reg.justificativa ? (
                          <span style={{ fontSize: '0.75rem', color: 'var(--color-text)', background: 'rgba(245,158,11,0.1)', padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-md)', display: 'inline-block' }}>{reg.justificativa}</span>
                        ) : (
                          <span style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem' }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Visitantes ── */}
        <div style={{ padding: '0.75rem 1rem', borderTop: '1px solid var(--color-border)', background: 'var(--color-surface-2)', flexShrink: 0 }}>
          <h3 style={{ fontSize: '0.9rem', fontWeight: '700', color: 'var(--color-text)', margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            👥 Visitantes {visitantes.length > 0 && <span style={{ fontSize: '0.72rem', background: 'var(--color-accent-bg)', color: 'var(--color-accent)', borderRadius: '999px', padding: '0.1rem 0.5rem', fontWeight: '700' }}>{visitantes.length}</span>}
          </h3>
          {visitantes.length === 0 ? (
            <p style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem', margin: 0 }}>Nenhum visitante registrado.</p>
          ) : (
            <div style={{ maxHeight: '130px', overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                <thead>
                  <tr style={{ background: 'var(--color-surface-3)' }}>
                    {['Nome', 'Loja', 'Cidade'].map(h => (
                      <th key={h} style={{ padding: '0.35rem 0.6rem', textAlign: 'left', fontWeight: '700', color: 'var(--color-text-muted)', fontSize: '0.65rem', textTransform: 'uppercase', position: 'sticky', top: 0, background: 'var(--color-surface-3)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visitantes.map((v, i) => (
                    <tr key={v.id} style={{ background: v.eh_autoridade ? 'rgba(201,168,76,0.12)' : (i % 2 === 0 ? 'var(--color-surface)' : 'var(--color-surface-2)'), borderTop: '1px solid var(--color-border)' }}>
                      <td style={{ padding: '0.35rem 0.6rem', color: 'var(--color-text)' }}>
                        {v.eh_autoridade && (
                          <span title={v.cargo_autoridade || 'Autoridade da Potência'} style={{ marginRight: '0.3rem' }}>🎖️</span>
                        )}
                        {v.nome_visitante}
                      </td>
                      <td style={{ padding: '0.35rem 0.6rem', color: 'var(--color-text-muted)' }}>{v.nome_loja}</td>
                      <td style={{ padding: '0.35rem 0.6rem', color: 'var(--color-text-muted)' }}>{v.cidade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ── Rodapé ── */}
        <div style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid var(--color-border)', background: 'var(--color-surface)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>Taxa de Presença:</span>
            <span style={{ fontSize: '1.1rem', fontWeight: '800', color: pct >= 70 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#ef4444' }}>{pct}%</span>
            <div style={{ width: '80px', height: '6px', background: 'var(--color-surface-2)', borderRadius: '999px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${pct}%`, background: pct >= 70 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#ef4444', borderRadius: '999px', transition: 'width 0.3s' }} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              onClick={() => gerarPdf('relatorio')} disabled={gerandoPdf || !sessao}
              style={{ padding: '0.5rem 1.1rem', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: '700', cursor: gerandoPdf ? 'wait' : 'pointer', fontSize: '0.875rem' }}
            >
              {gerandoPdf ? 'Gerando…' : '📄 Gerar PDF'}
            </button>
            <button
              onClick={() => gerarPdf('lista')} disabled={gerandoPdf || !sessao}
              style={{ padding: '0.5rem 1.1rem', background: '#7c3aed', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: '700', cursor: gerandoPdf ? 'wait' : 'pointer', fontSize: '0.875rem' }}
            >
              {gerandoPdf ? 'Gerando…' : '📋 Lista de Presença'}
            </button>
            <button
              onClick={() => { onFechar(); if (onEditar) onEditar(sessaoId); }}
              style={{ padding: '0.5rem 1.1rem', background: '#10b981', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: '700', cursor: 'pointer', fontSize: '0.875rem' }}
            >
              ✏️ Editar Presenças
            </button>
            <button
              onClick={onFechar}
              style={{ padding: '0.5rem 1.1rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', fontWeight: '600', cursor: 'pointer', fontSize: '0.875rem' }}
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
