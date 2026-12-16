import { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';
import { buscarPeriodosSituacao } from '../../utils/arcoRealMembros';
import { membrosDaSessao } from '../../utils/elegibilidadeArcoReal';
import { nomeCurto } from '../../utils/calcularAptidaoVoto';

const SITUACAO_COR = {
  regular:    { bg: 'rgba(16,185,129,0.15)', color: '#10b981', border: 'rgba(16,185,129,0.3)' },
  licenciado: { bg: 'rgba(74,222,128,0.15)', color: '#4ade80', border: 'rgba(74,222,128,0.3)' },
};

export default function ModalVisualizarPresencaArcoReal({ sessaoId, onFechar, onEditar, mobile = false }) {
  const [loading, setLoading] = useState(true);
  const [filtroM, setFiltroM] = useState('todos'); // celular
  const [sessao, setSessao] = useState(null);
  const [presencas, setPresencas] = useState([]);

  useEffect(() => { if (sessaoId) carregarDados(); }, [sessaoId]);

  const carregarDados = async () => {
    setLoading(true);
    try {
      const { data: sessaoData, error: sessaoError } = await supabase
        .from('arco_real_sessoes').select('*').eq('id', sessaoId).single();
      if (sessaoError) throw sessaoError;
      setSessao(sessaoData);

      const { data: membrosData } = await supabase
        .from('arco_real_membros')
        .select('id, nome, cargo, situacao, foto_url, ativo, data_exaltacao, data_nascimento, homenagem')
        .eq('ativo', true)
        .order('nome');
      const periodos = await buscarPeriodosSituacao();

      const { data: registrosData } = await supabase
        .from('arco_real_registros_presenca')
        .select('membro_id, presente, justificativa')
        .eq('sessao_id', sessaoId);

      const registrosMap = new Map();
      (registrosData || []).forEach(r => registrosMap.set(r.membro_id, r));

      const lista = membrosDaSessao(membrosData || [], periodos, sessaoData.data_sessao).map(m => {
        const reg = registrosMap.get(m.id) || { presente: false, justificativa: null };
        return { membro: m, presente: reg.presente, justificativa: reg.justificativa };
      });
      setPresencas(lista);
    } catch (e) {
      console.error('Erro ao carregar presença:', e);
    } finally {
      setLoading(false);
    }
  };

  const fmtData = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '-';

  const est = {
    total:  presencas.length,
    pres:   presencas.filter(p => p.presente).length,
    lic:    presencas.filter(p => !p.presente && p.membro.situacao === 'licenciado').length,
    just:   presencas.filter(p => !p.presente && p.justificativa && p.membro.situacao !== 'licenciado').length,
    injust: presencas.filter(p => !p.presente && !p.justificativa && p.membro.situacao !== 'licenciado').length,
  };
  const pct = est.total > 0 ? Math.round((est.pres / est.total) * 100) : 0;

  // ═══════════════ Versão celular (mesmo visual da presença no celular) ═══════════════
  if (mobile) {
    const OURO = '#c9a84c';
    const AZUL = '#2d6a9f';
    const iniciais = (n) => { const p = String(n || '').trim().split(/\s+/); return ((p[0] || '')[0] || '') + (p.length > 1 ? p[p.length - 1][0] : ''); };
    const ausentes = est.total - est.pres;
    const statusDe = (reg) => {
      if (reg.presente) return { t: '✓ Presente', c: '#10b981' };
      if (reg.membro.situacao === 'licenciado') return { t: 'Licença', c: '#94a3b8' };
      if (reg.justificativa) return { t: 'Justificado', c: '#f59e0b' };
      return { t: '✗ Ausente', c: '#ef4444' };
    };
    const lista = presencas.filter(reg => {
      if (filtroM === 'presentes') return reg.presente;
      if (filtroM === 'justificados') return !reg.presente && reg.justificativa && reg.membro.situacao !== 'licenciado';
      if (filtroM === 'ausentes') return !reg.presente && !reg.justificativa && reg.membro.situacao !== 'licenciado';
      return true;
    });
    let dataCurta = '';
    if (sessao) {
      const dataS = new Date(sessao.data_sessao + 'T00:00:00');
      const diaSem = dataS.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
      dataCurta = `${diaSem.charAt(0).toUpperCase()}${diaSem.slice(1)} ${dataS.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
    }
    const btnOuro = { flex: 2, height: '3.1rem', borderRadius: 12, border: 'none', background: OURO, color: '#1e293b', fontWeight: 800, fontSize: 16, cursor: 'pointer' };
    const btnLinha = { flex: 1, height: '3.1rem', borderRadius: 12, background: 'transparent', border: '1px solid var(--color-border-light)', color: 'var(--color-text)', fontWeight: 600, fontSize: 16, cursor: 'pointer' };

    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'var(--color-bg)', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
        <div style={{ padding: '0.75rem 0.75rem calc(6.5rem + env(safe-area-inset-bottom, 0px))', paddingTop: 'calc(0.75rem + env(safe-area-inset-top, 0px))' }}>
          <button type="button" onClick={onFechar} style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', fontSize: 15, fontWeight: 600, padding: '0.3rem 0.1rem 0.6rem', cursor: 'pointer' }}>‹ Voltar às sessões</button>

          {/* Cartão-resumo */}
          <div style={{ background: 'linear-gradient(135deg, #1e3a5f, #152a45)', border: `1px solid ${OURO}55`, borderTop: `3px solid ${OURO}`, borderRadius: 16, padding: '0.9rem 1rem', marginBottom: '0.75rem', color: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, letterSpacing: '0.08em', color: OURO, fontWeight: 700, textTransform: 'uppercase' }}>Sessão {sessao?.classificacao || ''}</div>
                <div style={{ fontSize: 19, fontWeight: 800, marginTop: 2 }}>Arco Real{dataCurta ? ` · ${dataCurta}` : ''}</div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1 }}>{pct}%</div>
                <div style={{ fontSize: 12, color: '#cbd5e1' }}>{est.pres}/{est.total} presentes</div>
              </div>
            </div>
            <div style={{ height: 8, background: 'rgba(255,255,255,0.15)', borderRadius: 4, margin: '0.75rem 0 0.55rem', overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #10b981, #34d399)' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#e2e8f0' }}>
              <span>🟢 {est.pres} presentes</span><span>🔴 {ausentes} ausentes</span>{est.lic > 0 && <span>⏸ {est.lic} licença</span>}
            </div>
          </div>

          {/* Filtros (4 por linha) */}
          <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: '0.75rem' }}>
            {[['todos', 'Todos', est.total], ['presentes', 'Presentes', est.pres], ['justificados', 'Justific.', est.just], ['ausentes', 'Sem motivo', est.injust]].map(([k, rot, n]) => {
              const on = filtroM === k;
              return (
                <button key={k} type="button" onClick={() => setFiltroM(k)}
                  style={{ padding: '0.4rem 0.1rem', borderRadius: 14, fontSize: 13, fontWeight: 700, lineHeight: 1.25, cursor: 'pointer', background: on ? OURO : 'var(--color-surface)', color: on ? '#1e293b' : 'var(--color-text)', border: `1px solid ${on ? OURO : 'var(--color-border)'}` }}>
                  {rot}<br /><span style={{ opacity: 0.7, fontSize: 12 }}>{n}</span>
                </button>
              );
            })}
          </div>

          {/* Lista (só consulta) */}
          <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 14, overflow: 'hidden' }}>
            {loading ? (
              <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--color-text-muted)', fontSize: 15 }}>Carregando presenças...</div>
            ) : lista.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '1.5rem 1rem', color: 'var(--color-text-muted)', fontSize: 15 }}>{presencas.length ? 'Ninguém neste filtro.' : 'Nenhum companheiro elegível para esta sessão.'}</div>
            ) : lista.map((reg) => {
              const m = reg.membro;
              const st = statusDe(reg);
              const c = m.cargo ? OURO : AZUL;
              const extra = [m.cargo || 'Companheiro', m.prerrogativa && 'Prerrogativa'].filter(Boolean).join(' · ');
              return (
                <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0.9rem', minHeight: 64, borderBottom: '1px solid var(--color-border)', background: reg.presente ? 'rgba(16,185,129,0.06)' : 'transparent' }}>
                  {m.foto_url
                    ? <img src={m.foto_url} alt="" style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: `2px solid ${c}` }} />
                    : <div style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 15, color: c, background: `${c}26`, border: `2px solid ${c}` }}>{iniciais(m.nome).toUpperCase()}</div>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--color-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nomeCurto(m.nome)}</div>
                    <div style={{ fontSize: 13, color: 'var(--color-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {extra}{reg.justificativa && !reg.presente ? <span style={{ color: '#f59e0b' }}> · ✎ {reg.justificativa}</span> : null}
                    </div>
                  </div>
                  <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 700, padding: '0.25rem 0.6rem', borderRadius: 999, color: st.c, background: `${st.c}26`, border: `1px solid ${st.c}4d` }}>{st.t}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Barra fixa de baixo */}
        <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 61, display: 'flex', gap: '0.6rem', padding: '0.7rem 0.9rem', paddingBottom: 'calc(0.7rem + env(safe-area-inset-bottom, 0px))', background: 'var(--color-surface)', borderTop: '1px solid var(--color-border)' }}>
          <button type="button" onClick={onFechar} style={btnLinha}>Fechar</button>
          {onEditar && (
            <button type="button" onClick={() => { onFechar(); onEditar(sessaoId); }} style={btnOuro}>✏️ Editar presenças</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60, padding: '1rem' }}>
      <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '56rem', maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: 'var(--shadow-xl)' }}>

        {/* Cabeçalho */}
        <div style={{ background: 'linear-gradient(135deg,#1e3a5f,#2d6a9f)', padding: '1.25rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: '800', color: '#fff', margin: 0 }}>Visualizar Presença — Arco Real</h2>
            {sessao && (
              <div style={{ marginTop: '0.35rem' }}>
                <p style={{ color: 'rgba(255,255,255,0.9)', margin: 0, fontSize: '0.9rem', fontWeight: '600' }}>
                  {sessao.classificacao || 'Sessão'}
                </p>
                <p style={{ color: 'rgba(255,255,255,0.75)', margin: '0.1rem 0 0', fontSize: '0.8rem' }}>
                  Data: {fmtData(sessao.data_sessao)}
                </p>
              </div>
            )}
          </div>
          <button onClick={onFechar} style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', borderRadius: '50%', width: '2rem', height: '2rem', cursor: 'pointer', fontWeight: '700', fontSize: '1.1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>×</button>
        </div>

        {/* Estatísticas */}
        {!loading && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', background: 'var(--color-surface-2)', borderBottom: '1px solid var(--color-border)', flexShrink: 0 }}>
            {[
              { label: 'Total',          val: est.total,  cor: 'var(--color-text)' },
              { label: 'Presentes',      val: est.pres,   cor: '#10b981' },
              { label: 'Licenciados',    val: est.lic,    cor: '#f59e0b' },
              { label: 'Justificados',   val: est.just,   cor: '#f59e0b' },
              { label: 'Injustificados', val: est.injust, cor: '#ef4444' },
            ].map((s, i) => (
              <div key={s.label} style={{ textAlign: 'center', padding: '0.9rem 0.5rem', borderRight: i < 4 ? '1px solid var(--color-border)' : 'none' }}>
                <p style={{ fontSize: '0.72rem', fontWeight: '600', color: 'var(--color-text-muted)', margin: '0 0 0.2rem', textTransform: 'uppercase' }}>{s.label}</p>
                <p style={{ fontSize: '1.6rem', fontWeight: '800', color: s.cor, margin: 0 }}>{s.val}</p>
              </div>
            ))}
          </div>
        )}

        {/* Tabela de presenças */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '3rem', gap: '0.75rem' }}>
              <div style={{ width: '2.5rem', height: '2.5rem', border: '3px solid var(--color-border)', borderTopColor: '#2d6a9f', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
              <p style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem', margin: 0 }}>Carregando presenças...</p>
            </div>
          ) : presencas.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '3rem' }}>Nenhum membro elegível para esta sessão.</p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--color-surface-2)' }}>
                  {['Membro', 'Situação', 'Presença', 'Justificativa'].map((h, i) => (
                    <th key={h} style={{ padding: '0.5rem 0.75rem', textAlign: i === 0 ? 'left' : 'center', fontSize: '0.65rem', fontWeight: '700', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '2px solid var(--color-border)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {presencas.map((reg, idx) => {
                  const ehLic = reg.membro.situacao === 'licenciado';
                  const bgRow = reg.presente
                    ? idx % 2 === 0 ? 'rgba(16,185,129,0.06)' : 'rgba(16,185,129,0.1)'
                    : reg.justificativa
                      ? idx % 2 === 0 ? 'rgba(245,158,11,0.06)' : 'rgba(245,158,11,0.1)'
                      : idx % 2 === 0 ? 'rgba(239,68,68,0.04)' : 'rgba(239,68,68,0.08)';
                  const sitCor = SITUACAO_COR[reg.membro.situacao] || { bg: 'var(--color-surface-2)', color: 'var(--color-text-muted)', border: 'var(--color-border)' };
                  return (
                    <tr key={reg.membro.id} style={{ background: bgRow, borderBottom: '1px solid var(--color-border)' }}>
                      <td style={{ padding: '0.55rem 0.75rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          {reg.membro.foto_url && (
                            <img src={reg.membro.foto_url} alt={reg.membro.nome} style={{ width: '2rem', height: '2rem', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                          )}
                          <div>
                            <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: '600', color: 'var(--color-text)' }}>{reg.membro.nome}</p>
                            {reg.membro.cargo && (
                              <p style={{ margin: 0, fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>{reg.membro.cargo}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '0.55rem 0.75rem', textAlign: 'center' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: '700', padding: '0.2rem 0.6rem', borderRadius: '999px', background: sitCor.bg, color: sitCor.color, border: `1px solid ${sitCor.border}` }}>
                          {ehLic ? 'Licenciado' : 'Regular'}
                        </span>
                      </td>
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

        {/* Rodapé */}
        <div style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid var(--color-border)', background: 'var(--color-surface)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>Taxa de Presença:</span>
            <span style={{ fontSize: '1.1rem', fontWeight: '800', color: pct >= 70 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#ef4444' }}>{pct}%</span>
            <div style={{ width: '80px', height: '6px', background: 'var(--color-surface-2)', borderRadius: '999px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${pct}%`, background: pct >= 70 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#ef4444', borderRadius: '999px', transition: 'width 0.3s' }} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            {onEditar && <button
              onClick={() => { onFechar(); onEditar(sessaoId); }}
              style={{ padding: '0.5rem 1.1rem', background: '#10b981', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: '700', cursor: 'pointer', fontSize: '0.875rem' }}
            >
              ✏️ Editar Presenças
            </button>}
            <button onClick={onFechar} style={{ padding: '0.5rem 1.1rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', fontWeight: '600', cursor: 'pointer', fontSize: '0.875rem' }}>
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
