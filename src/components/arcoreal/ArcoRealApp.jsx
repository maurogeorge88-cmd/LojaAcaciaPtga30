import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../supabaseClient';
import { buscarPeriodosSituacao } from '../../utils/arcoRealMembros';
import { situacaoNaData } from '../../utils/elegibilidadeArcoReal';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const CLASSIFICACOES = ['Econômica', 'Especial', 'Magna', 'Extraordinária'];
const COR_CLASS = {
  'Econômica': ['rgba(16,185,129,0.14)', '#10b981', 'rgba(16,185,129,0.35)'],
  'Especial': ['rgba(139,92,246,0.14)', '#8b5cf6', 'rgba(139,92,246,0.35)'],
  'Magna': ['rgba(245,158,11,0.14)', '#f59e0b', 'rgba(245,158,11,0.35)'],
  'Extraordinária': ['rgba(239,68,68,0.14)', '#ef4444', 'rgba(239,68,68,0.35)'],
};
const corClass = (n) => COR_CLASS[n] || ['var(--color-surface-2)', 'var(--color-text-muted)', 'var(--color-border)'];
const corPct = (p) => (p >= 70 ? '#10b981' : p >= 50 ? '#f59e0b' : '#ef4444');
const fmtBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');

const paginar = async (montar) => {
  let todos = [], de = 0;
  while (true) {
    const { data, error } = await montar().range(de, de + 999);
    if (error) throw error;
    todos = todos.concat(data || []);
    if (!data || data.length < 1000) break;
    de += 1000;
  }
  return todos;
};

const pilula = (bg, cor, borda) => ({ display: 'inline-flex', alignItems: 'center', padding: '0.15rem 0.6rem', borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, background: bg, color: cor, border: `1px solid ${borda}`, whiteSpace: 'nowrap' });
const filtroSel = { height: '2.1rem', padding: '0 0.6rem', background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: '0.8rem' };
const btnIcone = (cor) => ({ width: 34, height: 34, borderRadius: 8, border: `1px solid ${cor}55`, background: `${cor}1f`, color: cor, cursor: 'pointer', fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' });

// "Sessões Realizadas" — mesma ideia da ListaSessoes da Loja: sessões do ano
// agrupadas por mês (recolhíveis), com presença, visitantes e ações numa linha só.
export default function ListaSessoesArcoReal({ podeEditar, onVisualizar, onEditarPresenca, onNovaSessao, showSuccess, showError, mobile = false }) {
  const [acoesDe, setAcoesDe] = useState(null); // celular: sessão com a janela de ações aberta
  const [loading, setLoading] = useState(true);
  const [sessoes, setSessoes] = useState([]);
  const [stats, setStats] = useState({});      // { sessaoId: { total, pres, just, injust, lic } }
  const [visitantes, setVisitantes] = useState({});
  const [anos, setAnos] = useState([new Date().getFullYear()]);
  const [ano, setAno] = useState(new Date().getFullYear());
  const [classFiltro, setClassFiltro] = useState('');
  const [fechados, setFechados] = useState({}); // meses recolhidos
  const [excluindo, setExcluindo] = useState(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('arco_real_sessoes').select('data_sessao');
      const lista = [...new Set([...(data || []).map(s => new Date(s.data_sessao + 'T00:00:00').getFullYear()), new Date().getFullYear()])].sort((a, b) => b - a);
      setAnos(lista);
      if (!lista.includes(ano)) setAno(lista[0]);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { carregar(); }, [ano]); // eslint-disable-line react-hooks/exhaustive-deps

  const carregar = async () => {
    setLoading(true);
    try {
      const { data: ss, error } = await supabase.from('arco_real_sessoes').select('*')
        .gte('data_sessao', `${ano}-01-01`).lte('data_sessao', `${ano}-12-31`).order('data_sessao', { ascending: false });
      if (error) throw error;
      setSessoes(ss || []);
      const ids = (ss || []).map(s => s.id);
      const st = {}, vis = {};
      if (ids.length) {
        const [{ data: membros }, periodos, regs, vs] = await Promise.all([
          supabase.from('arco_real_membros').select('id, situacao, ativo, data_exaltacao, data_nascimento, homenagem'),
          buscarPeriodosSituacao(),
          paginar(() => supabase.from('arco_real_registros_presenca').select('sessao_id, membro_id, presente, justificativa').in('sessao_id', ids)),
          paginar(() => supabase.from('arco_real_visitantes_sessao').select('id, sessao_id').in('sessao_id', ids)),
        ]);
        const mm = new Map((membros || []).map(m => [m.id, m]));
        const dataDe = new Map((ss || []).map(s => [s.id, s.data_sessao]));
        regs.forEach(r => {
          const m = mm.get(r.membro_id), dt = dataDe.get(r.sessao_id);
          if (!m || !dt || !situacaoNaData(m, periodos, dt).elegivel) return; // não elegível na data: ignora
          const x = st[r.sessao_id] || (st[r.sessao_id] = { total: 0, pres: 0, just: 0, injust: 0, lic: 0 });
          x.total++;
          if (r.presente) x.pres++;
          else if (situacaoNaData(m, periodos, dt).licenca) x.lic++;
          else if (r.justificativa) x.just++;
          else x.injust++;
        });
        vs.forEach(v => { vis[v.sessao_id] = (vis[v.sessao_id] || 0) + 1; });
      }
      setStats(st); setVisitantes(vis);
    } catch (e) {
      console.error(e);
      showError?.('Erro ao carregar sessões.');
    } finally {
      setLoading(false);
    }
  };

  const filtradas = useMemo(() => sessoes.filter(s => !classFiltro || (classFiltro === '__sem' ? !s.classificacao : s.classificacao === classFiltro)), [sessoes, classFiltro]);
  const grupos = useMemo(() => {
    const g = [];
    filtradas.forEach(s => {
      const chave = s.data_sessao.slice(0, 7);
      const ult = g[g.length - 1];
      if (ult && ult.chave === chave) ult.itens.push(s); else g.push({ chave, mes: parseInt(chave.slice(5), 10), itens: [s] });
    });
    return g;
  }, [filtradas]);

  const pctSessao = (id) => { const x = stats[id]; return x && x.total > 0 ? Math.round((x.pres / x.total) * 100) : null; };
  const mediaGrupo = (itens) => {
    const ps = itens.map(s => pctSessao(s.id)).filter(p => p !== null);
    return ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length) : null;
  };

  const excluir = async () => {
    const alvo = excluindo; setExcluindo(null);
    try {
      const { error } = await supabase.from('arco_real_sessoes').delete().eq('id', alvo.id).select();
      if (error) throw error;
      showSuccess?.('Sessão excluída com sucesso!');
      carregar();
    } catch { showError?.('Erro ao excluir sessão.'); }
  };

  const totalAno = sessoes.length;
  const pctAno = (() => { const ps = sessoes.map(s => pctSessao(s.id)).filter(p => p !== null); return ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length) : null; })();

  const janelaExcluir = excluindo && (
        <div onClick={() => setExcluindo(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--color-border)', borderTop: '3px solid #ef4444', width: '100%', maxWidth: 420, padding: '1.4rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--color-text)' }}>🗑️ Excluir sessão?</h3>
            <p style={{ margin: '0.75rem 0 0', fontSize: '0.9rem', color: 'var(--color-text)' }}><strong>{fmtBR(excluindo.data_sessao)}</strong>{excluindo.classificacao ? ` · ${excluindo.classificacao}` : ''}</p>
            {stats[excluindo.id]?.total > 0 && (
              <div style={{ marginTop: '0.75rem', padding: '0.65rem 0.8rem', borderRadius: 'var(--radius-md)', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.35)', fontSize: '0.8rem', color: 'var(--color-text)' }}>
                ⚠️ Esta sessão tem <strong>{stats[excluindo.id].total} registros de presença</strong>. A exclusão pode apagá-los junto e afeta os relatórios.
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.65rem', marginTop: '1.25rem' }}>
              <button onClick={() => setExcluindo(null)} style={{ flex: 1, height: '2.6rem', background: 'transparent', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontWeight: 600, cursor: 'pointer' }}>Cancelar</button>
              <button onClick={excluir} style={{ flex: 1, height: '2.6rem', background: '#ef4444', color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', fontWeight: 700, cursor: 'pointer' }}>Excluir</button>
            </div>
          </div>
        </div>
      );

  // ═══════════════ Versão celular (mesmo modelo da Loja: linha do tempo com anel de %) ═══════════════
  if (mobile) {
    const OURO = '#c9a84c';
    const AZUL = '#2d6a9f';
    const hoje = new Date().toISOString().slice(0, 10);
    const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const DIAS_LONGO = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    const diaSem = (d, longo) => (longo ? DIAS_LONGO : DIAS)[new Date(d + 'T00:00:00').getDay()];
    const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    const totalVisitantes = sessoes.reduce((t, s) => t + (visitantes[s.id] || 0), 0);
    const semRegistro = sessoes.filter(s => s.data_sessao <= hoje && !stats[s.id]?.total).length;
    const mesAtual = hoje.slice(0, 7);
    const aberto = (chave, i) => (chave in fechados ? !fechados[chave] : i === 0 || chave === mesAtual);

    const anel = (s, tam = 56) => {
      const x = stats[s.id];
      if (s.data_sessao > hoje || !x?.total) {
        const fut = s.data_sessao > hoje;
        return <div style={{ width: tam, height: tam, flexShrink: 0, borderRadius: '50%', border: `3px dashed ${fut ? 'var(--color-surface-3)' : '#f59e0b'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: fut ? 18 : 16, fontWeight: 800, color: '#f59e0b' }}>{fut ? '🗓' : '!'}</div>;
      }
      const pc = pctSessao(s.id);
      const cor = corPct(pc);
      return (
        <div style={{ width: tam, height: tam, flexShrink: 0, borderRadius: '50%', background: `conic-gradient(${cor} 0 ${pc}%, var(--color-surface-2) ${pc}% 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: tam - 12, height: tam - 12, borderRadius: '50%', background: 'var(--color-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: tam > 58 ? 15 : 13, fontWeight: 800, color: 'var(--color-text)' }}>{pc}%</div>
        </div>
      );
    };

    const filtros = [['', 'Todas'], ['Econômica', 'Econômica'], ['Especial', 'Especial'], ['Magna', 'Magna'], ['Extraordinária', 'Extraord.']];

    return (
      <div style={{ padding: '0.75rem 0.75rem 1.5rem' }}>
        {/* Números do ano: 4 quadros, 2 por linha */}
        <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.4rem', marginBottom: '0.7rem' }}>
          {[
            [totalAno, 'Total de Sessões', '📑', AZUL],
            [pctAno == null ? '—' : `${pctAno}%`, '% de Presença', '✅', '#10b981'],
            [totalVisitantes, 'Visitantes', '👥', '#3b82f6'],
            [semRegistro, 'Sem registro', '⚠️', '#f59e0b'],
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
          <select value={ano} onChange={e => setAno(Number(e.target.value))} aria-label="Ano"
            style={{ width: '6rem', flexShrink: 0, height: '2.75rem', padding: '0 0.7rem', borderRadius: 12, fontSize: 16, fontWeight: 700, background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)' }}>
            {anos.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          {podeEditar && onNovaSessao && (
            <button onClick={onNovaSessao} style={{ flex: 1, height: '2.75rem', borderRadius: 12, border: 'none', background: OURO, color: '#1e293b', fontWeight: 800, fontSize: 16, cursor: 'pointer' }}>＋ Nova sessão</button>
          )}
        </div>

        {/* Filtro por classificação: 4 por linha, sobra centralizada */}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginBottom: '0.8rem' }}>
          {filtros.map(([v, rot]) => {
            const on = classFiltro === v;
            return (
              <button key={rot} type="button" onClick={() => setClassFiltro(v)}
                style={{ width: 'calc(25% - 4.5px)', padding: '0.5rem 0.1rem', borderRadius: 999, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer',
                  background: on ? OURO : 'var(--color-surface)', color: on ? '#1e293b' : 'var(--color-text)', border: `1px solid ${on ? OURO : 'var(--color-border)'}` }}>
                {rot}
              </button>
            );
          })}
        </div>

        {loading ? <p style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}>Carregando...</p>
          : grupos.length === 0 ? <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', fontSize: 15 }}>Nenhuma sessão em {ano}{classFiltro ? ' nesta classificação' : ''}.</p>
          : grupos.map((g, i) => {
            const ab = aberto(g.chave, i);
            return (
              <div key={g.chave} style={{ marginBottom: '0.4rem' }}>
                <button onClick={() => setFechados(f => ({ ...f, [g.chave]: ab }))}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.55rem 0.2rem', background: 'none', border: 'none', cursor: 'pointer',
                    color: ab ? OURO : 'var(--color-text-muted)', fontWeight: 800, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <span>{MESES[g.mes - 1]} {g.chave.slice(0, 4)}</span>
                  <span>{g.itens.length} {g.itens.length === 1 ? 'sessão' : 'sessões'} {ab ? '▾' : '▸'}</span>
                </button>
                {ab && (
                  <div style={{ position: 'relative', paddingLeft: 16, marginTop: '0.2rem' }}>
                    <div style={{ position: 'absolute', left: 5, top: 6, bottom: 8, width: 2, background: 'var(--color-surface-2)' }} />
                    {g.itens.map(s => {
                      const x = stats[s.id];
                      const futura = s.data_sessao > hoje;
                      const cor = corClass(s.classificacao)[1];
                      const vis = visitantes[s.id] || 0;
                      const linha3 = s.observacoes ? `💬 ${s.observacoes}` : futura ? 'Agendada' : x?.total ? `${x.pres} de ${x.total} companheiros${vis ? ` · 👥 ${vis}` : ''}` : '⚠ Lançar presença';
                      return (
                        <div key={s.id} role="button" onClick={() => setAcoesDe(s)}
                          style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 14, padding: '0.65rem 0.75rem', marginBottom: '0.5rem', cursor: 'pointer' }}>
                          <div style={{ position: 'absolute', left: -16, top: '50%', marginTop: -6, width: 12, height: 12, borderRadius: '50%', background: OURO, boxShadow: '0 0 0 3px var(--color-bg)' }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-muted)' }}>{diaSem(s.data_sessao)} {ddmm(s.data_sessao)}</div>
                            <div style={{ fontSize: 16, fontWeight: 800, color: s.classificacao ? cor : 'var(--color-text)', marginTop: 1 }}>{s.classificacao || 'Sessão'}</div>
                            <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: !futura && !x?.total && !s.observacoes ? '#f59e0b' : 'var(--color-text-muted)' }}>{linha3}</div>
                          </div>
                          {anel(s)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

        {/* Janela da sessão: resumo + ações em quadros */}
        {acoesDe && (() => {
          const s = acoesDe;
          const x = stats[s.id];
          const vis = visitantes[s.id] || 0;
          const fechar = () => setAcoesDe(null);
          const mini = (v, r, c) => (
            <div key={r} style={{ textAlign: 'center', background: 'var(--color-bg)', borderRadius: 12, padding: '0.5rem 0.1rem' }}>
              <div style={{ fontSize: 19, fontWeight: 800, color: c }}>{v}</div>
              <div style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>{r}</div>
            </div>
          );
          const quadro = (ic, rot, onClick, cor, borda) => (
            <button key={rot} type="button" onClick={() => { fechar(); onClick(); }}
              style={{ width: 'calc(33.333% - 6px)', background: 'var(--color-bg)', border: `1px solid ${borda}`, borderRadius: 14, padding: '0.75rem 0.2rem', color: cor, cursor: 'pointer' }}>
              <div style={{ fontSize: 22 }}>{ic}</div>
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 3 }}>{rot}</div>
            </button>
          );
          return (
            <div onClick={fechar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 60, display: 'flex', alignItems: 'flex-end' }}>
              <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxHeight: '90vh', overflowY: 'auto', background: 'var(--color-surface)', borderRadius: '22px 22px 0 0', padding: '0.6rem 1rem', paddingBottom: 'calc(1.2rem + env(safe-area-inset-bottom, 0px))', boxSizing: 'border-box', boxShadow: '0 -6px 24px rgba(0,0,0,0.4)' }}>
                <div style={{ width: 40, height: 5, borderRadius: 3, background: 'var(--color-surface-3)', margin: '0 auto 0.9rem' }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.9rem' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-muted)' }}>{diaSem(s.data_sessao, true)}, {fmtBR(s.data_sessao)}</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: s.classificacao ? corClass(s.classificacao)[1] : 'var(--color-text)' }}>Sessão {s.classificacao || ''}</div>
                    {s.observacoes && <div style={{ fontSize: 13, color: 'var(--color-text-muted)', wordBreak: 'break-word' }}>💬 {s.observacoes}</div>}
                  </div>
                  {anel(s, 64)}
                </div>
                {s.data_sessao > hoje ? (
                  <div style={{ textAlign: 'center', fontSize: 14, color: 'var(--color-text-muted)', background: 'var(--color-bg)', borderRadius: 12, padding: '0.7rem', marginBottom: '0.9rem' }}>🗓 Sessão agendada</div>
                ) : !x?.total ? (
                  <div style={{ textAlign: 'center', fontSize: 14, color: '#f59e0b', background: 'rgba(245,158,11,0.1)', borderRadius: 12, padding: '0.7rem', marginBottom: '0.9rem' }}>⚠ Presença ainda não lançada</div>
                ) : (
                  <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: '0.9rem' }}>
                    {mini(x.pres, 'Presentes', '#10b981')}
                    {mini(x.just, 'Justific.', '#f59e0b')}
                    {mini(x.injust, 'Sem motivo', '#ef4444')}
                    {mini(vis, 'Visitantes', '#3b82f6')}
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginBottom: '0.7rem' }}>
                  {quadro('👁️', 'Ver presença', () => onVisualizar?.(s.id), '#10b981', 'rgba(16,185,129,0.45)')}
                  {podeEditar && quadro('📋', 'Registrar', () => onEditarPresenca?.(s.id), '#60a5fa', 'rgba(59,130,246,0.55)')}
                  {podeEditar && quadro('🗑️', 'Excluir', () => setExcluindo(s), '#ef4444', 'rgba(239,68,68,0.45)')}
                </div>
                <button type="button" onClick={fechar} style={{ width: '100%', height: '3rem', borderRadius: 12, background: 'transparent', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)', fontWeight: 600, fontSize: 16, cursor: 'pointer' }}>Fechar</button>
              </div>
            </div>
          );
        })()}
        {janelaExcluir}
      </div>
    );
  }

  return (
    <div style={{ padding: '1.5rem', maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--color-text)', margin: 0 }}>📑 Sessões Realizadas</h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)', margin: '0.2rem 0 0' }}>{totalAno} sessão(ões) em {ano}{pctAno !== null ? ` · presença média ${pctAno}%` : ''}</p>
        </div>
        {podeEditar && onNovaSessao && (
          <button onClick={onNovaSessao} style={{ height: '2.5rem', padding: '0 1.1rem', background: 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: 700, cursor: 'pointer' }}>➕ Nova Sessão</button>
        )}
      </div>

      <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', padding: '0.75rem 1.25rem', background: 'var(--color-surface-2)', borderBottom: '1px solid var(--color-border)' }}>
          <select value={ano} onChange={e => setAno(Number(e.target.value))} style={filtroSel} aria-label="Ano">{anos.map(a => <option key={a} value={a}>{a}</option>)}</select>
          <select value={classFiltro} onChange={e => setClassFiltro(e.target.value)} style={filtroSel} aria-label="Classificação">
            <option value="">Todas as classificações</option>
            {CLASSIFICACOES.map(c => <option key={c} value={c}>{c}</option>)}
            <option value="__sem">Sem classificação</option>
          </select>
          {grupos.length > 0 && (
            <button onClick={() => setFechados(grupos.every(g => fechados[g.chave]) ? {} : Object.fromEntries(grupos.map(g => [g.chave, true])))} style={{ background: 'none', border: 'none', color: 'var(--color-accent)', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
              {grupos.every(g => fechados[g.chave]) ? 'Expandir todos' : 'Recolher todos'}
            </button>
          )}
        </div>

        {loading ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>Carregando...</div>
        ) : grupos.length === 0 ? (
          <div style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>
            <p style={{ fontSize: '2rem', margin: '0 0 0.5rem' }}>📭</p>Nenhuma sessão em {ano}.
          </div>
        ) : grupos.map(g => {
          const aberto = !fechados[g.chave];
          const media = mediaGrupo(g.itens);
          return (
            <div key={g.chave}>
              <button onClick={() => setFechados(f => ({ ...f, [g.chave]: aberto }))} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 1.25rem', background: 'var(--color-bg)', border: 'none', borderBottom: '1px solid var(--color-border)', cursor: 'pointer', textAlign: 'left' }}>
                <span style={{ color: 'var(--color-accent)', fontSize: '0.8rem' }}>{aberto ? '▼' : '▶'}</span>
                <span style={{ fontWeight: 800, color: 'var(--color-text)', fontSize: '0.95rem' }}>📅 {MESES[g.mes - 1]} de {g.chave.slice(0, 4)}</span>
                <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem' }}>
                  <span style={pilula('var(--color-surface-2)', 'var(--color-text-muted)', 'var(--color-border)')}>{g.itens.length} {g.itens.length === 1 ? 'sessão' : 'sessões'}</span>
                  {media !== null && <span style={pilula(`${corPct(media)}22`, corPct(media), `${corPct(media)}55`)}>presença média {media}%</span>}
                </span>
              </button>

              {aberto && g.itens.map(s => {
                const x = stats[s.id];
                const p = pctSessao(s.id);
                const [bg, cor, bd] = corClass(s.classificacao);
                const futura = s.data_sessao > new Date().toISOString().slice(0, 10);
                return (
                  <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', padding: '0.75rem 1.25rem', borderBottom: '1px solid var(--color-border)' }}>
                    <div style={{ width: 96, flexShrink: 0 }}>
                      <div style={{ fontWeight: 800, color: 'var(--color-text)', fontSize: '0.9rem' }}>{fmtBR(s.data_sessao)}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>{['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][new Date(s.data_sessao + 'T00:00:00').getDay()]}</div>
                    </div>

                    <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                      {s.classificacao ? <span style={pilula(bg, cor, bd)}>{s.classificacao}</span> : <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Sem classificação</span>}
                      {s.observacoes && <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', margin: '0.3rem 0 0', wordBreak: 'break-word' }}>💬 {s.observacoes}</p>}
                    </div>

                    <div style={{ flex: '0 0 190px', textAlign: 'center' }}>
                      {futura ? <span style={pilula('var(--color-surface-2)', 'var(--color-text-muted)', 'var(--color-border)')}>🗓 Agendada</span>
                        : !x ? <span style={pilula('rgba(245,158,11,0.14)', '#f59e0b', 'rgba(245,158,11,0.35)')}>⚠ Sem registro</span>
                        : (
                          <>
                            <span style={pilula(`${corPct(p)}22`, corPct(p), `${corPct(p)}55`)}>{p}% ({x.pres}/{x.total})</span>
                            <div style={{ height: 5, borderRadius: 999, background: 'var(--color-border)', margin: '0.35rem 0.5rem' }}><div style={{ width: `${p}%`, height: '100%', borderRadius: 999, background: corPct(p) }} /></div>
                            <div style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>
                              {x.total - x.pres} ausente(s){x.just > 0 && ` · ${x.just} justif.`}{x.lic > 0 && ` · ${x.lic} lic.`}
                            </div>
                          </>
                        )}
                    </div>

                    <div style={{ width: 56, textAlign: 'center', flexShrink: 0 }} title="Visitantes">
                      <span style={pilula('rgba(59,130,246,0.14)', '#3b82f6', 'rgba(59,130,246,0.35)')}>👥 {visitantes[s.id] || 0}</span>
                    </div>

                    <div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}>
                      <button style={btnIcone('#10b981')} title="Visualizar presença" onClick={() => onVisualizar?.(s.id)}>👁️</button>
                      {podeEditar && <button style={btnIcone('#3b82f6')} title="Registrar / editar presença" onClick={() => onEditarPresenca?.(s.id)}>📋</button>}
                      {podeEditar && <button style={btnIcone('#ef4444')} title="Excluir sessão" onClick={() => setExcluindo(s)}>🗑️</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {janelaExcluir}
    </div>
  );
}

