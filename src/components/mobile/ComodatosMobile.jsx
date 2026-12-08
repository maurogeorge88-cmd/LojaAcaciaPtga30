// Comodatos — versão celular (Filantropia): painel, equipamentos e beneficiários (consulta),
// empréstimos com cadastro em passos, devolução e termo em PDF.
import { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../supabaseClient';
import { gerarTermoComodato } from '../../utils/gerarTermoComodatoPDF';

const ACC = 'var(--color-accent)';
const TXT = 'var(--color-text)';
const MUT = 'var(--color-text-muted)';
const BRD = 'var(--color-border)';
const BRD2 = 'var(--color-border-light)';
const SEL = 'rgba(59,130,246,0.14)';
const hojeISO = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const fmtData = (s) => (s ? new Date(String(s).slice(0, 10) + 'T00:00:00').toLocaleDateString('pt-BR') : '—');
const STATUS_EQ = {
  disponivel: { t: 'Disponível', bg: 'rgba(16,185,129,0.16)', c: '#10b981' },
  emprestado: { t: 'Emprestado', bg: 'rgba(59,130,246,0.16)', c: '#60a5fa' },
  manutencao: { t: 'Manutenção', bg: 'rgba(245,158,11,0.16)', c: '#f59e0b' },
  descartado: { t: 'Descartado', bg: 'rgba(148,163,184,0.18)', c: 'var(--color-text-muted)' },
};
const BEN_VAZIO = { nome: '', cpf: '', rg: '', sexo: '', data_nascimento: '', telefone: '', celular: '', email: '', cep: '', endereco: '', numero: '', complemento: '', bairro: '', cidade: '', estado: 'MT', observacoes: '' };

const css = {
  card: { background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 10, padding: '0.6rem 0.75rem', color: TXT },
  kpi: { background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 10, padding: '0.6rem 0.75rem' },
  btnNavy: { background: ACC, color: '#fff', border: 'none', borderRadius: 8, height: '2.75rem', fontWeight: 700, fontSize: '0.9rem', width: '100%' },
  btnCinza: { background: 'transparent', color: MUT, border: `1px solid ${BRD2}`, borderRadius: 8, height: '2.75rem', fontWeight: 600, fontSize: '0.9rem', width: '100%' },
  btnGold: { background: 'var(--color-surface)', color: TXT, border: `1px solid ${BRD}`, borderRadius: 10, padding: '0.8rem', minHeight: '2.9rem', fontWeight: 700, fontSize: '0.95rem', width: '100%', boxSizing: 'border-box', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  input: { width: '100%', height: '2.5rem', padding: '0 0.7rem', borderRadius: 8, background: 'var(--color-bg)', color: TXT, border: `1px solid ${BRD2}`, fontSize: '0.9rem', boxSizing: 'border-box' },
  btnPeq: { background: 'transparent', border: `1px solid ${BRD2}`, color: 'var(--color-accent)', borderRadius: 8, minHeight: '2.25rem', padding: '0 0.8rem', fontSize: '0.8rem', fontWeight: 700, whiteSpace: 'nowrap' },
  label: { fontSize: '0.68rem', fontWeight: 700, color: MUT, textTransform: 'uppercase', margin: '0 0 0.25rem', display: 'block' },
};

const Pill = ({ s }) => { const x = STATUS_EQ[s] || { t: s, bg: 'rgba(148,163,184,0.18)', c: MUT }; return <span style={{ background: x.bg, color: x.c, borderRadius: 99, padding: '2px 9px', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{x.t}</span>; };
const Chip = ({ on, children, onClick }) => (
  <button type="button" onClick={onClick} style={{ border: `1px solid ${on ? 'var(--color-accent)' : BRD2}`, background: on ? ACC : 'transparent', color: on ? '#fff' : TXT, borderRadius: 999, padding: '0.4rem 0.8rem', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap' }}>{children}</button>
);
// Filtro em lista suspensa: botão com o rótulo e o valor; ao tocar sobe uma lista com a quantidade de cada opção.
// opcoes = [[valor, texto, quantidade?], ...]
function Filtro({ rotulo, valor, opcoes, onChange }) {
  const [aberto, setAberto] = useState(false);
  const atual = opcoes.find(o => o[0] === valor) || opcoes[0];
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'var(--color-bg)', color: TXT, border: `1px solid ${aberto ? 'var(--color-accent)' : BRD2}`, borderRadius: 9, padding: '0.35rem 0.7rem', minHeight: '2.8rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, cursor: 'pointer' }}>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: '0.62rem', fontWeight: 700, color: 'var(--color-accent)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{rotulo}</span>
          <span style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{atual?.[1]}</span>
        </span>
        <span style={{ color: MUT, fontSize: '0.8rem', flexShrink: 0 }}>▾</span>
      </button>
      {aberto && createPortal(
        <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3500, display: 'flex', alignItems: 'flex-end', boxSizing: 'border-box' }} onClick={() => setAberto(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', color: TXT, width: '100%', maxHeight: '70dvh', borderRadius: '16px 16px 0 0', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', overflow: 'hidden' }}>
            <div style={{ padding: '0.7rem 1rem', borderBottom: `1px solid ${BRD}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', color: TXT }}>{rotulo}</h3>
              <button onClick={() => setAberto(false)} aria-label="Fechar" style={{ background: 'none', border: 'none', fontSize: '1.6rem', color: MUT, lineHeight: 1, width: 40, height: 40 }}>×</button>
            </div>
            <div style={{ overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '0.2rem 1rem', paddingBottom: 'calc(0.8rem + env(safe-area-inset-bottom, 0px))' }}>
              {opcoes.map(([v, t, n]) => {
                const on = v === valor;
                return (
                  <button key={v} type="button" onClick={() => { onChange(v); setAberto(false); }} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: '3rem', background: 'none', border: 'none', borderBottom: `1px solid ${BRD}`, color: TXT, fontSize: '0.95rem', textAlign: 'left', cursor: 'pointer' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span style={{ width: 18, height: 18, borderRadius: '50%', flexShrink: 0, border: `2px solid ${on ? 'var(--color-accent)' : BRD2}`, background: on ? 'radial-gradient(var(--color-accent) 45%, transparent 50%)' : 'transparent' }} />
                      <span style={{ fontWeight: on ? 700 : 500 }}>{t}</span>
                    </span>
                    {n != null && <span style={{ color: MUT, fontSize: '0.8rem' }}>{n}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>, document.body)}
    </>
  );
}
const Campo = ({ label, children }) => <div style={{ marginBottom: 10 }}><span style={css.label}>{label}</span>{children}</div>;

// Folha que sobe de baixo — renderizada no body (fora do shell, que força padding em position:fixed)
function Folha({ titulo, onFechar, children, rodape, alta }) {
  const n = rodape ? (Array.isArray(rodape.props?.children) ? rodape.props.children.filter(Boolean).length : 1) : 0;
  const alt = alta ? '94dvh' : '88dvh';
  return createPortal(
    <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3000, display: 'flex', alignItems: 'flex-end', boxSizing: 'border-box' }} onClick={onFechar}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', color: TXT, width: '100%', maxHeight: alt, height: alta ? alt : 'auto', borderRadius: '16px 16px 0 0', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', overflow: 'hidden' }}>
        <div style={{ padding: '0.7rem 1rem', borderBottom: `1px solid ${BRD}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0, gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: '1rem', color: TXT, minWidth: 0 }}>{titulo}</h3>
          <button onClick={onFechar} aria-label="Fechar" style={{ background: 'none', border: 'none', fontSize: '1.6rem', color: MUT, lineHeight: 1, width: 40, height: 40, flexShrink: 0 }}>×</button>
        </div>
        <div style={{ padding: '0.9rem 1rem', overflowY: 'auto', WebkitOverflowScrolling: 'touch', flex: 1, minHeight: 0 }}>{children}</div>
        {rodape && (
          <div style={{ padding: '0.7rem 1rem', paddingBottom: 'calc(0.7rem + env(safe-area-inset-bottom, 0px))', borderTop: `1px solid ${BRD}`, display: 'grid', gridTemplateColumns: n === 2 ? '1fr 2fr' : '1fr', gap: 8, flexShrink: 0, background: 'var(--color-surface)' }}>
            {rodape}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export default function ComodatosMobile({ podeEditar = false, showSuccess = () => {}, showError = () => {} }) {
  const [view, setView] = useState('painel'); // painel | equip | benef | emp
  const [loading, setLoading] = useState(true);
  const [equips, setEquips] = useState([]);
  const [bens, setBens] = useState([]);
  const [resps, setResps] = useState({});
  const [emps, setEmps] = useState([]);
  const [irmaos, setIrmaos] = useState([]);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const [e, b, r, c, i] = await Promise.all([
        supabase.from('equipamentos').select('id, numero_patrimonio, status, descricao, estado_conservacao, tipos_equipamentos(id, nome)').order('numero_patrimonio'),
        supabase.from('beneficiarios').select('*').order('nome'),
        supabase.from('responsaveis').select('id, beneficiario_id, nome, parentesco, telefone, celular'),
        supabase.from('comodatos').select('*, beneficiarios(id, nome, cpf, telefone, celular), irmao_responsavel:irmao_responsavel_id(id, nome), itens:comodato_itens(id, equipamento_id, status, data_devolucao_real, equipamentos(id, numero_patrimonio, tipos_equipamentos(nome)))').order('created_at', { ascending: false }),
        supabase.from('irmaos').select('id, nome').in('situacao', ['regular', 'licenciado']).order('nome'),
      ]);
      if (e.error) throw e.error; if (b.error) throw b.error; if (c.error) throw c.error;
      setEquips(e.data || []); setBens(b.data || []); setEmps(c.data || []); setIrmaos(i.data || []);
      const m = {}; (r.data || []).forEach(x => { (m[x.beneficiario_id] = m[x.beneficiario_id] || []).push(x); }); setResps(m);
    } catch (err) { console.error(err); showError('Erro ao carregar comodatos'); }
    setLoading(false);
  }, [showError]);
  useEffect(() => { carregar(); }, []); // eslint-disable-line

  const hoje = hojeISO();
  const vencido = (e) => e.status === 'ativo' && e.data_devolucao_prevista && e.data_devolucao_prevista < hoje;
  const kp = useMemo(() => {
    const n = (s) => equips.filter(x => x.status === s).length;
    const ativos = emps.filter(e => e.status === 'ativo');
    return { total: equips.length, disp: n('disponivel'), emp: n('emprestado'), man: n('manutencao'), des: n('descartado'), ativos: ativos.length, venc: ativos.filter(vencido).length, bens: bens.length };
  }, [equips, emps, bens]); // eslint-disable-line

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: MUT }}>Carregando…</div>;

  const Topo = ({ titulo }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
      <button onClick={() => setView('painel')} style={{ background: 'var(--color-surface-2)', color: 'var(--color-text)', border: `1px solid ${BRD}`, borderRadius: 8, minWidth: 40, height: 40, fontSize: '1.2rem' }}>‹</button>
      <b style={{ fontSize: '1.05rem', color: TXT }}>{titulo}</b>
    </div>
  );

  if (view === 'equip') return <div style={{ padding: 12 }}><Topo titulo="Equipamentos" /><TelaEquip equips={equips} /></div>;
  if (view === 'benef') return <div style={{ padding: 12 }}><Topo titulo="Beneficiários" /><TelaBenef bens={bens} resps={resps} emps={emps} podeEditar={podeEditar} recarregar={carregar} showSuccess={showSuccess} showError={showError} /></div>;
  if (view === 'emp') return <div style={{ padding: 12 }}><Topo titulo="Empréstimos" /><TelaEmp emps={emps} bens={bens} equips={equips} irmaos={irmaos} podeEditar={podeEditar} vencido={vencido} recarregar={carregar} showSuccess={showSuccess} showError={showError} /></div>;

  return (
    <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <div style={css.kpi}><div style={{ fontSize: 24, fontWeight: 700, color: TXT }}>{kp.total}</div><div style={{ fontSize: '0.75rem', color: MUT }}>Equipamentos</div></div>
        <div style={css.kpi}><div style={{ fontSize: 24, fontWeight: 700, color: '#10b981' }}>{kp.disp}</div><div style={{ fontSize: '0.75rem', color: MUT }}>Disponíveis</div></div>
        <div style={css.kpi}><div style={{ fontSize: 24, fontWeight: 700, color: '#60a5fa' }}>{kp.emp}</div><div style={{ fontSize: '0.75rem', color: MUT }}>Emprestados</div></div>
        <div style={css.kpi}><div style={{ fontSize: 24, fontWeight: 700, color: '#f59e0b' }}>{kp.man}</div><div style={{ fontSize: '0.75rem', color: MUT }}>Manutenção</div></div>
      </div>
      <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <div style={css.kpi}><div style={{ fontSize: 24, fontWeight: 700, color: TXT }}>{kp.ativos}</div><div style={{ fontSize: '0.75rem', color: MUT }}>Empréstimos ativos</div></div>
        <div style={css.kpi}><div style={{ fontSize: 24, fontWeight: 700, color: kp.venc ? '#ef4444' : '#10b981' }}>{kp.venc}</div><div style={{ fontSize: '0.75rem', color: MUT }}>Vencidos</div></div>
      </div>
      {kp.venc > 0 && <button onClick={() => setView('emp')} style={{ background: 'rgba(239,68,68,0.14)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.35)', borderRadius: 10, minHeight: '2.75rem', padding: '0 0.8rem', fontWeight: 700, fontSize: '0.9rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span>{kp.venc} empréstimo(s) vencido(s)</span><span>Ver ›</span></button>}
      <button style={css.btnGold} onClick={() => setView('equip')}><span>♿ Equipamentos ({kp.total})</span><span>›</span></button>
      <button style={css.btnGold} onClick={() => setView('benef')}><span>👥 Beneficiários ({kp.bens})</span><span>›</span></button>
      <button style={css.btnGold} onClick={() => setView('emp')}><span>🤝 Empréstimos ({kp.ativos} ativos)</span><span>›</span></button>
    </div>
  );
}

// ───────────── Equipamentos (somente leitura)
function TelaEquip({ equips }) {
  const [st, setSt] = useState('todos');
  const [tipo, setTipo] = useState('todos');
  const [busca, setBusca] = useState('');
  const tipos = useMemo(() => [...new Set(equips.map(e => e.tipos_equipamentos?.nome).filter(Boolean))].sort(), [equips]);
  const porTipo = (e) => tipo === 'todos' || e.tipos_equipamentos?.nome === tipo;
  const porSt = (e) => st === 'todos' || e.status === st;
  const lista = equips.filter(e =>
    porSt(e) && porTipo(e) &&
    (!busca || String(e.numero_patrimonio).toLowerCase().includes(busca.toLowerCase())));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <input style={css.input} placeholder="Buscar pelo número" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div style={{ display: 'flex', gap: 8 }}>
        <Filtro rotulo="Situação" valor={st} onChange={setSt} opcoes={[
          ['todos', 'Todos', equips.filter(porTipo).length],
          ...[['disponivel', 'Disponíveis'], ['emprestado', 'Emprestados'], ['manutencao', 'Manutenção'], ['descartado', 'Descartados']]
            .map(([k, t]) => [k, t, equips.filter(e => porTipo(e) && e.status === k).length]),
        ]} />
        <Filtro rotulo="Tipo" valor={tipo} onChange={setTipo} opcoes={[
          ['todos', 'Todos os tipos', equips.filter(porSt).length],
          ...tipos.map(t => [t, t, equips.filter(e => porSt(e) && e.tipos_equipamentos?.nome === t).length]),
        ]} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: MUT }}>
        <span>{lista.length} equipamento(s)</span>
        {(st !== 'todos' || tipo !== 'todos') && <button type="button" onClick={() => { setSt('todos'); setTipo('todos'); }} style={{ background: 'none', border: 'none', color: 'var(--color-accent)', fontWeight: 700, fontSize: '0.75rem', padding: '0.4rem 0' }}>Limpar filtros</button>}
      </div>
      {lista.map(e => (
        <div key={e.id} style={css.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <b style={{ fontSize: 16, color: TXT }}>{e.numero_patrimonio}</b><Pill s={e.status} />
          </div>
          <div style={{ fontSize: 13, color: TXT, marginTop: 2 }}>{e.tipos_equipamentos?.nome || '—'}{e.descricao ? ` · ${e.descricao}` : ''}</div>
        </div>
      ))}
    </div>
  );
}

// ───────────── Formulário de beneficiário (folha)
function FormBeneficiario({ inicial, onFechar, onSalvo, showError, showSuccess }) {
  const [f, setF] = useState({ ...BEN_VAZIO, ...(inicial || {}) });
  const [end, setEnd] = useState(!!(inicial && (inicial.endereco || inicial.cidade)));
  const [salvando, setSalvando] = useState(false);
  const set = (k) => (e) => setF(p => ({ ...p, [k]: e.target.value }));
  const salvar = async () => {
    if (!f.nome.trim()) { showError('Nome é obrigatório!'); return; }
    setSalvando(true);
    try {
      const { id, created_at, updated_at, ...resto } = f; // eslint-disable-line
      const dados = { ...resto, sexo: f.sexo || null, data_nascimento: f.data_nascimento || null };
      let res;
      if (inicial?.id) res = await supabase.from('beneficiarios').update(dados).eq('id', inicial.id).select().single();
      else res = await supabase.from('beneficiarios').insert([dados]).select().single();
      if (res.error) throw res.error;
      showSuccess(inicial?.id ? 'Beneficiário atualizado!' : 'Beneficiário cadastrado!');
      onSalvo(res.data);
    } catch (err) { console.error(err); showError(err.message || 'Erro ao salvar beneficiário'); }
    setSalvando(false);
  };
  return (
    <Folha titulo={inicial?.id ? 'Editar beneficiário' : 'Novo beneficiário'} onFechar={onFechar} alta
      rodape={<><button style={css.btnCinza} onClick={onFechar}>Cancelar</button><button style={css.btnNavy} disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</button></>}>
      <Campo label="Nome *"><input style={css.input} value={f.nome} onChange={set('nome')} /></Campo>
      <Campo label="CPF"><input style={css.input} inputMode="numeric" value={f.cpf} onChange={set('cpf')} placeholder="000.000.000-00" /></Campo>
      <Campo label="RG"><input style={css.input} value={f.rg} onChange={set('rg')} /></Campo>
      <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <Campo label="Sexo"><select style={css.input} value={f.sexo || ''} onChange={set('sexo')}><option value="">—</option><option value="M">Masculino</option><option value="F">Feminino</option></select></Campo>
        <Campo label="Nascimento"><input type="date" style={css.input} value={f.data_nascimento || ''} onChange={set('data_nascimento')} /></Campo>
      </div>
      <Campo label="Celular"><input style={css.input} inputMode="tel" value={f.celular} onChange={set('celular')} /></Campo>
      <Campo label="Telefone"><input style={css.input} inputMode="tel" value={f.telefone} onChange={set('telefone')} /></Campo>
      <Campo label="E-mail"><input style={css.input} inputMode="email" value={f.email} onChange={set('email')} /></Campo>
      <button type="button" onClick={() => setEnd(!end)} style={{ ...css.btnGold, marginBottom: 10 }}><span>Endereço</span><span>{end ? '▾' : '›'}</span></button>
      {end && <>
        <Campo label="CEP"><input style={css.input} inputMode="numeric" value={f.cep} onChange={set('cep')} /></Campo>
        <Campo label="Rua / endereço"><input style={css.input} value={f.endereco} onChange={set('endereco')} /></Campo>
        <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
          <Campo label="Número"><input style={css.input} value={f.numero} onChange={set('numero')} /></Campo>
          <Campo label="Complemento"><input style={css.input} value={f.complemento} onChange={set('complemento')} /></Campo>
        </div>
        <Campo label="Bairro"><input style={css.input} value={f.bairro} onChange={set('bairro')} /></Campo>
        <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: '3fr 1fr', gap: 8 }}>
          <Campo label="Cidade"><input style={css.input} value={f.cidade} onChange={set('cidade')} /></Campo>
          <Campo label="UF"><input style={css.input} maxLength={2} value={f.estado} onChange={set('estado')} /></Campo>
        </div>
      </>}
      <Campo label="Observações"><textarea style={{ ...css.input, height: 'auto', padding: '0.5rem 0.7rem', minHeight: 70 }} value={f.observacoes || ''} onChange={set('observacoes')} /></Campo>
    </Folha>
  );
}

// ───────────── Beneficiários (lista + ficha; editar só com permissão)
function TelaBenef({ bens, resps, emps, podeEditar, recarregar, showSuccess, showError }) {
  const [busca, setBusca] = useState('');
  const [ficha, setFicha] = useState(null);
  const [form, setForm] = useState(null); // null fechado | {} novo | objeto editar
  const itensAtivos = (id) => emps.filter(e => e.beneficiario_id === id && e.status === 'ativo').reduce((n, e) => n + (e.itens || []).filter(i => i.status === 'emprestado').length, 0);
  const q = busca.toLowerCase();
  const lista = bens.filter(b => !q || (b.nome || '').toLowerCase().includes(q) || (b.cpf || '').includes(busca));
  const fb = ficha && bens.find(b => b.id === ficha);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {podeEditar && <button style={css.btnNavy} onClick={() => setForm({})}>+ Novo beneficiário</button>}
      <input style={css.input} placeholder="Buscar por nome ou CPF" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div style={{ fontSize: '0.75rem', color: MUT }}>{lista.length} beneficiário(s)</div>
      {lista.map(b => { const n = itensAtivos(b.id); return (
        <div key={b.id} style={{ ...css.card, cursor: 'pointer' }} onClick={() => setFicha(b.id)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <b style={{ color: TXT }}>{b.nome}</b>
            <span style={{ fontSize: 12, fontWeight: 600, color: n ? '#60a5fa' : MUT }}>{n ? `${n} item(ns)` : 'sem itens'}</span>
          </div>
          <div style={{ fontSize: 13, color: MUT }}>{b.celular || b.telefone || '—'}</div>
        </div>); })}
      {fb && (
        <Folha titulo="Beneficiário" onFechar={() => setFicha(null)}
          rodape={podeEditar ? <button style={css.btnNavy} onClick={() => { setForm(fb); setFicha(null); }}>✏️ Editar</button> : null}>
          <div style={{ fontSize: 18, fontWeight: 700, color: TXT, marginBottom: 8 }}>{fb.nome}</div>
          {[['CPF', fb.cpf], ['RG', fb.rg], ['Nascimento', fb.data_nascimento ? fmtData(fb.data_nascimento) : ''], ['Celular', fb.celular], ['Telefone', fb.telefone], ['E-mail', fb.email],
            ['Endereço', [fb.endereco, fb.numero, fb.bairro, fb.cidade && `${fb.cidade}/${fb.estado || ''}`].filter(Boolean).join(', ')], ['Observações', fb.observacoes]]
            .filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ marginBottom: 6 }}><span style={css.label}>{k}</span><div style={{ fontSize: 15 }}>{v}</div></div>)}
          {(resps[fb.id] || []).length > 0 && <>
            <div style={{ fontWeight: 700, margin: '12px 0 4px', color: TXT }}>Responsáveis</div>
            {resps[fb.id].map(r => <div key={r.id} style={{ ...css.card, marginBottom: 6 }}><b>{r.nome}</b><div style={{ fontSize: 13, color: MUT }}>{[r.parentesco, r.celular || r.telefone].filter(Boolean).join(' · ')}</div></div>)}
          </>}
          <div style={{ fontWeight: 700, margin: '12px 0 4px', color: TXT }}>Empréstimos</div>
          {emps.filter(e => e.beneficiario_id === fb.id).length === 0 && <div style={{ fontSize: 13, color: MUT }}>Nenhum empréstimo.</div>}
          {emps.filter(e => e.beneficiario_id === fb.id).map(e => (
            <div key={e.id} style={{ ...css.card, marginBottom: 6 }}>
              <div style={{ fontSize: 13 }}>{fmtData(e.data_emprestimo)} · {e.status === 'ativo' ? 'Ativo' : 'Devolvido'}</div>
              <div style={{ fontSize: 13, color: MUT }}>{(e.itens || []).map(i => `${i.equipamentos?.numero_patrimonio} ${i.equipamentos?.tipos_equipamentos?.nome || ''}`).join(' · ')}</div>
            </div>))}
        </Folha>)}
      {form && <FormBeneficiario inicial={form.id ? form : null} onFechar={() => setForm(null)} showError={showError} showSuccess={showSuccess} onSalvo={() => { setForm(null); recarregar(); }} />}
    </div>
  );
}

// ───────────── Empréstimos (lista, novo em passos, devolver, termo)
function TelaEmp({ emps, bens, equips, irmaos, podeEditar, vencido, recarregar, showSuccess, showError }) {
  const [filtro, setFiltro] = useState('ativo');
  const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState(false);
  const [devolver, setDevolver] = useState(null); // { emp, item }
  const [salvando, setSalvando] = useState(false);

  const lista = emps.filter(e => (filtro === 'todos' || e.status === filtro) &&
    (!busca || (e.beneficiarios?.nome || '').toLowerCase().includes(busca.toLowerCase())));

  const confirmarDevolucao = async () => {
    const { emp, item } = devolver; setSalvando(true);
    try {
      const { error } = await supabase.from('comodato_itens').update({ status: 'devolvido', data_devolucao_real: new Date().toISOString() }).eq('id', item.id);
      if (error) throw error;
      await supabase.from('equipamentos').update({ status: 'disponivel' }).eq('id', item.equipamento_id);
      const { data: rest } = await supabase.from('comodato_itens').select('id').eq('comodato_id', emp.id).eq('status', 'emprestado');
      if (!rest || rest.length === 0) await supabase.from('comodatos').update({ status: 'devolvido', data_devolucao_real: new Date().toISOString() }).eq('id', emp.id);
      showSuccess('Equipamento devolvido!');
      setDevolver(null); recarregar();
    } catch (err) { console.error(err); showError('Erro ao devolver equipamento'); }
    setSalvando(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {podeEditar && <button style={css.btnNavy} onClick={() => setNovo(true)}>+ Novo empréstimo</button>}
      <input style={css.input} placeholder="Buscar beneficiário" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div style={{ display: 'flex' }}>
        <Filtro rotulo="Situação" valor={filtro} onChange={setFiltro} opcoes={[
          ['ativo', 'Ativos', emps.filter(e => e.status === 'ativo').length],
          ['devolvido', 'Devolvidos', emps.filter(e => e.status === 'devolvido').length],
          ['todos', 'Todos', emps.length],
        ]} />
      </div>
      <div style={{ fontSize: '0.75rem', color: MUT }}>{lista.length} empréstimo(s)</div>
      {lista.map(e => (
        <div key={e.id} style={css.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <b style={{ color: TXT }}>{e.beneficiarios?.nome || '—'}</b>
            {vencido(e) ? <span style={{ background: 'rgba(239,68,68,0.16)', color: '#ef4444', borderRadius: 99, padding: '2px 9px', fontSize: 12, fontWeight: 600 }}>Vencido</span>
              : <span style={{ background: e.status === 'ativo' ? 'rgba(59,130,246,0.16)' : 'rgba(148,163,184,0.18)', color: e.status === 'ativo' ? '#60a5fa' : MUT, borderRadius: 99, padding: '2px 9px', fontSize: 12, fontWeight: 600 }}>{e.status === 'ativo' ? 'Ativo' : 'Devolvido'}</span>}
          </div>
          <div style={{ fontSize: '0.75rem', color: MUT, margin: '2px 0 6px' }}>Desde {fmtData(e.data_emprestimo)}{e.data_devolucao_prevista ? ` · prevista ${fmtData(e.data_devolucao_prevista)}` : ''}</div>
          {(e.itens || []).map(i => (
            <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: `1px solid ${BRD}` }}>
              <span style={{ fontSize: 14, minWidth: 0, overflowWrap: 'anywhere' }}>{i.equipamentos?.numero_patrimonio} · {i.equipamentos?.tipos_equipamentos?.nome}</span>
              {i.status === 'emprestado'
                ? (podeEditar ? <button onClick={() => setDevolver({ emp: e, item: i })} style={css.btnPeq}>Devolver</button> : <Pill s="emprestado" />)
                : <span style={{ fontSize: '0.75rem', color: MUT }}>devolvido {i.data_devolucao_real ? fmtData(i.data_devolucao_real) : ''}</span>}
            </div>))}
          <button onClick={() => gerarTermoComodato(e, { showSuccess, showError })} style={{ ...css.btnPeq, width: '100%', marginTop: 8 }}>📄 Termo de comodato (PDF)</button>
        </div>))}
      {devolver && (
        <Folha titulo="Confirmar devolução" onFechar={() => setDevolver(null)}
          rodape={<><button style={css.btnCinza} onClick={() => setDevolver(null)}>Cancelar</button><button style={css.btnNavy} disabled={salvando} onClick={confirmarDevolucao}>{salvando ? 'Salvando…' : 'Confirmar'}</button></>}>
          <div style={{ fontSize: 15 }}>Devolver <b>{devolver.item.equipamentos?.numero_patrimonio} · {devolver.item.equipamentos?.tipos_equipamentos?.nome}</b> de <b>{devolver.emp.beneficiarios?.nome}</b>?</div>
        </Folha>)}
      {novo && <NovoEmprestimo bens={bens} equips={equips} irmaos={irmaos} showSuccess={showSuccess} showError={showError} onFechar={() => setNovo(false)} onCriado={() => { setNovo(false); recarregar(); }} />}
    </div>
  );
}

// ───────────── Novo empréstimo em 3 passos
function NovoEmprestimo({ bens, equips, irmaos, showSuccess, showError, onFechar, onCriado }) {
  const [passo, setPasso] = useState(1);
  const [benId, setBenId] = useState(null);
  const [selEq, setSelEq] = useState([]);
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState('todos');
  const [form, setForm] = useState({ data_emprestimo: hojeISO(), data_devolucao_prevista: '', observacoes_entrega: '', irmao_responsavel_id: '' });
  const [novoBen, setNovoBen] = useState(false);
  const [listaBens, setListaBens] = useState(bens);
  const [salvando, setSalvando] = useState(false);

  const disp = equips.filter(e => e.status === 'disponivel');
  const tipos = [...new Set(disp.map(e => e.tipos_equipamentos?.nome).filter(Boolean))].sort();
  const ben = listaBens.find(b => b.id === benId);
  const q = busca.toLowerCase();
  const bensFilt = listaBens.filter(b => !q || (b.nome || '').toLowerCase().includes(q));
  const dispFilt = disp.filter(e => tipo === 'todos' || e.tipos_equipamentos?.nome === tipo);
  const alt = (id) => setSelEq(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);

  const avancar = () => {
    if (passo === 1 && !benId) { showError('Selecione um beneficiário!'); return; }
    if (passo === 2 && selEq.length === 0) { showError('Selecione pelo menos um equipamento!'); return; }
    setPasso(passo + 1);
  };

  const registrar = async () => {
    setSalvando(true);
    try {
      const { data: c, error } = await supabase.from('comodatos').insert([{
        beneficiario_id: benId, data_emprestimo: form.data_emprestimo,
        data_devolucao_prevista: form.data_devolucao_prevista || null,
        observacoes_entrega: form.observacoes_entrega || null,
        irmao_responsavel_id: form.irmao_responsavel_id || null, status: 'ativo',
      }]).select().single();
      if (error) throw error;
      const { error: e2 } = await supabase.from('comodato_itens').insert(selEq.map(id => ({ comodato_id: c.id, equipamento_id: id, status: 'emprestado' })));
      if (e2) throw e2;
      for (const id of selEq) await supabase.from('equipamentos').update({ status: 'emprestado' }).eq('id', id);
      showSuccess(`Empréstimo criado com ${selEq.length} equipamento(s)!`);
      onCriado();
    } catch (err) { console.error(err); showError(err.message || 'Erro ao criar empréstimo'); }
    setSalvando(false);
  };

  return (
    <>
      <Folha titulo={`Novo empréstimo · passo ${passo} de 3`} onFechar={onFechar} alta
        rodape={<>
          {passo > 1 && <button style={css.btnCinza} onClick={() => setPasso(passo - 1)}>Voltar</button>}
          {passo < 3
            ? <button style={css.btnNavy} onClick={avancar}>Continuar{passo === 2 && selEq.length ? ` (${selEq.length})` : ''}</button>
            : <button style={css.btnNavy} disabled={salvando} onClick={registrar}>{salvando ? 'Salvando…' : 'Registrar empréstimo'}</button>}
        </>}>
        {passo === 1 && <>
          <div style={{ fontWeight: 700, color: TXT, marginBottom: 8 }}>Quem vai receber?</div>
          <button style={{ ...css.btnGold, marginBottom: 8 }} onClick={() => setNovoBen(true)}><span>+ Cadastrar novo beneficiário</span><span>›</span></button>
          <input style={{ ...css.input, marginBottom: 8 }} placeholder="Buscar beneficiário" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {bensFilt.map(b => (
              <div key={b.id} onClick={() => setBenId(b.id)} style={{ ...css.card, border: benId === b.id ? '2px solid var(--color-accent)' : `1px solid ${BRD}`, background: benId === b.id ? SEL : 'var(--color-surface)' }}>
                <b>{b.nome}</b><div style={{ fontSize: 13, color: MUT }}>{b.celular || b.telefone || ''}</div>
              </div>))}
          </div>
        </>}
        {passo === 2 && <>
          <div style={{ fontWeight: 700, color: TXT, marginBottom: 8 }}>Quais equipamentos?</div>
          <div style={{ display: 'flex', marginBottom: 8 }}>
            <Filtro rotulo="Tipo" valor={tipo} onChange={setTipo} opcoes={[
              ['todos', 'Todos os tipos', disp.length],
              ...tipos.map(t => [t, t, disp.filter(e => e.tipos_equipamentos?.nome === t).length]),
            ]} />
          </div>
          {dispFilt.length === 0 && <div style={{ color: MUT, fontSize: 14 }}>Nenhum equipamento disponível.</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {dispFilt.map(e => { const on = selEq.includes(e.id); return (
              <div key={e.id} onClick={() => alt(e.id)} style={{ ...css.card, display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: on ? '2px solid var(--color-accent)' : `1px solid ${BRD}`, background: on ? SEL : 'var(--color-surface)' }}>
                <span><b>{e.numero_patrimonio}</b> · {e.tipos_equipamentos?.nome}</span><span style={{ fontSize: 18 }}>{on ? '✅' : '⚪'}</span>
              </div>); })}
          </div>
          <div style={{ fontSize: '0.75rem', color: MUT, marginTop: 8 }}>Só aparecem os equipamentos disponíveis.</div>
        </>}
        {passo === 3 && <>
          <div style={{ fontWeight: 700, color: TXT, marginBottom: 8 }}>Confirmar</div>
          <div style={{ ...css.kpi, marginBottom: 8 }}><span style={css.label}>Beneficiário</span><b>{ben?.nome}</b></div>
          <div style={{ ...css.kpi, marginBottom: 10 }}><span style={css.label}>Equipamentos</span>
            {selEq.map(id => { const e = equips.find(x => x.id === id); return <div key={id}><b>{e?.numero_patrimonio}</b> · {e?.tipos_equipamentos?.nome}</div>; })}</div>
          <Campo label="Data do empréstimo"><input type="date" style={css.input} value={form.data_emprestimo} onChange={(e) => setForm({ ...form, data_emprestimo: e.target.value })} /></Campo>
          <Campo label="Devolução prevista (opcional)"><input type="date" style={css.input} value={form.data_devolucao_prevista} onChange={(e) => setForm({ ...form, data_devolucao_prevista: e.target.value })} /></Campo>
          <Campo label="Irmão responsável (opcional)">
            <select style={css.input} value={form.irmao_responsavel_id} onChange={(e) => setForm({ ...form, irmao_responsavel_id: e.target.value })}>
              <option value="">—</option>{irmaos.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
            </select>
          </Campo>
          <Campo label="Observações (opcional)"><textarea style={{ ...css.input, height: 'auto', padding: '0.5rem 0.7rem', minHeight: 60 }} value={form.observacoes_entrega} onChange={(e) => setForm({ ...form, observacoes_entrega: e.target.value })} /></Campo>
        </>}
      </Folha>
      {novoBen && <FormBeneficiario inicial={null} onFechar={() => setNovoBen(false)} showError={showError} showSuccess={showSuccess}
        onSalvo={(b) => { setListaBens(l => [...l, b].sort((x, y) => (x.nome || '').localeCompare(y.nome || ''))); setBenId(b.id); setNovoBen(false); }} />}
    </>
  );
}
