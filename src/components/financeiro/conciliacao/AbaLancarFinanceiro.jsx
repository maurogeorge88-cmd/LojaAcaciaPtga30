import { useMemo, useState } from 'react';
import { chaveDescricao, centavos, descricaoLimpa, diasEntre, formaSugerida, tokens } from '../utils/conciliacaoMatch';
import { btn, btnLeve, chip, cor, dataBR, inp, moeda } from './estilos';

// ════════════════════════════════════════════════════════════════════════
// LANÇAR NO FINANCEIRO — para cada linha do extrato sem par:
//   • escolher categoria/subcategoria e LANÇAR em Finanças da Loja (já pago, na data do extrato); ou
//   • BAIXAR um lançamento pendente da Loja com o mesmo valor.
// Receitas de irmãos (quitação de vários registros) ficam fora desta versão.
// ════════════════════════════════════════════════════════════════════════

const FORMAS = [['pix', '📱 PIX'], ['transferencia', '🏦 Transferência'], ['deposito', '🏧 Depósito'], ['debito', '💳 Débito'], ['credito', '💳 Crédito'], ['cheque', '📝 Cheque']];

const th = { padding: '0.6rem 0.6rem', textAlign: 'left', fontSize: '0.72rem', fontWeight: 800, color: 'var(--color-text-muted)', background: 'var(--color-surface-2)', position: 'sticky', top: 0, zIndex: 2, borderBottom: '2px solid var(--color-border)', whiteSpace: 'nowrap' };
const td = { padding: '0.4rem 0.6rem', fontSize: '0.8rem', color: 'var(--color-text)', borderBottom: '1px solid var(--color-border)', verticalAlign: 'top' };
const sel = { ...inp, padding: '0.3rem 0.4rem', fontSize: '0.78rem' };

export default function AbaLancarFinanceiro({ itens, categorias, sugestoes, pendentesLoja, mesesFechados, desabilitado, onLancar, onBaixar, onLancarVarios }) {
  const [edit, setEdit] = useState({});        // alterações feitas pelo usuário por linha
  const [marcados, setMarcados] = useState(new Set());

  const mapaSug = useMemo(() => new Map(sugestoes.map(s => [`${s.chave}|${s.tipo}`, s])), [sugestoes]);
  const catPorId = useMemo(() => new Map(categorias.map(c => [c.id, c])), [categorias]);

  const mesFechado = (iso) => { const d = new Date(iso + 'T12:00:00'); return mesesFechados.some(m => m.mes === d.getMonth() + 1 && m.ano === d.getFullYear()); };

  // valores iniciais da linha: o que foi lembrado antes (se houver) ou o que o texto do extrato indica
  const padrao = (item) => {
    const tipo = Number(item.valor) < 0 ? 'despesa' : 'receita';
    const s = mapaSug.get(`${chaveDescricao(item.descricao)}|${tipo}`);
    let cat = '', sub = '';
    const c = s ? catPorId.get(s.categoria_id) : null;
    if (c) { if (c.categoria_pai_id) { cat = String(c.categoria_pai_id); sub = String(c.id); } else cat = String(c.id); }
    return { cat, sub, forma: (s && s.forma) || formaSugerida(item.descricao), desc: descricaoLimpa(item.descricao), lembrada: !!c };
  };
  const dados = (item) => ({ ...padrao(item), ...(edit[item.id] || {}) });
  const mudar = (id, campos) => setEdit(prev => ({ ...prev, [id]: { ...(prev[id] || {}), ...campos } }));

  const principais = (tipo) => categorias.filter(c => c.tipo === tipo && !c.categoria_pai_id);
  const subs = (catId) => categorias.filter(c => String(c.categoria_pai_id) === String(catId));
  const catFinal = (f) => f.sub || f.cat;

  // pendentes da Loja com o mesmo valor (e sentido), perto da data do extrato
  const candidatos = (item) => {
    const tk = tokens(item.descricao);
    return pendentesLoja
      .filter(l => centavos(l.valorAssinado) === centavos(item.valor) && l.data)
      .map(l => { let comum = 0; tokens(`${l.descricao} ${l.observacoes}`).forEach(t => { if (tk.has(t)) comum++; }); return { l, comum, dias: diasEntre(item.data, l.data) }; })
      .filter(x => x.dias <= 90)
      .sort((a, b) => b.comum - a.comum || a.dias - b.dias)
      .slice(0, 3);
  };

  const alternar = (id) => setMarcados(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const prontos = itens.filter(i => marcados.has(i.id) && catFinal(dados(i)) && !mesFechado(i.data));

  const lancar = (item) => { const f = dados(item); onLancar(item, { categoriaId: catFinal(f), forma: f.forma, descricao: f.desc.trim() || descricaoLimpa(item.descricao) }); };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', maxWidth: '760px' }}>
          Escolha a categoria (e subcategoria) de cada linha e clique em <b>Lançar</b>: o lançamento entra em Finanças da Loja já pago, na data do extrato, e a linha fica conciliada.
          Se já existir um lançamento <b>pendente</b> com o mesmo valor, use <b>Baixar</b>. Receitas de irmãos não são tratadas aqui.
        </div>
        <button style={btn(cor.verde, desabilitado || prontos.length === 0)} disabled={desabilitado || prontos.length === 0}
          onClick={() => { onLancarVarios(prontos.map(i => { const f = dados(i); return { item: i, categoriaId: catFinal(f), forma: f.forma, descricao: f.desc.trim() || descricaoLimpa(i.descricao) }; })); setMarcados(new Set()); }}>
          ➕ Lançar selecionados ({prontos.length})
        </button>
      </div>

      <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', overflow: 'hidden' }}>
        <div style={{ maxHeight: '64vh', overflow: 'auto' }}>
          <table style={{ width: '100%', minWidth: '1240px', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' }}>
            <colgroup><col style={{ width: 34 }} /><col style={{ width: 92 }} /><col /><col style={{ width: 112 }} /><col style={{ width: 170 }} /><col style={{ width: 170 }} /><col style={{ width: 152 }} /><col style={{ width: 116 }} /></colgroup>
            <thead><tr><th style={th} /><th style={th}>Data</th><th style={th}>Descrição (editável)</th><th style={{ ...th, textAlign: 'right' }}>Valor</th><th style={th}>Categoria</th><th style={th}>Subcategoria</th><th style={th}>Forma</th><th style={{ ...th, textAlign: 'center' }}>Ação</th></tr></thead>
            <tbody>
              {itens.length === 0 && <tr><td colSpan={8} style={{ ...td, textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.2rem' }}>Nenhuma linha do extrato pendente. 🎉</td></tr>}
              {itens.map(item => {
                const f = dados(item); const v = Number(item.valor); const tipo = v < 0 ? 'despesa' : 'receita';
                const fechado = mesFechado(item.data); const cands = candidatos(item);
                const bloqueado = desabilitado || fechado;
                const ok = !!catFinal(f);
                return (
                  <tr key={item.id} style={{ background: marcados.has(item.id) ? `${cor.azul}22` : 'transparent' }}>
                    <td style={td}><input type="checkbox" checked={marcados.has(item.id)} onChange={() => alternar(item.id)} disabled={bloqueado} style={{ marginTop: '0.5rem' }} /></td>
                    <td style={{ ...td, color: 'var(--color-text-muted)', whiteSpace: 'nowrap', paddingTop: '0.7rem' }}>{dataBR(item.data)}</td>
                    <td style={td}>
                      <input style={sel} value={f.desc} onChange={e => mudar(item.id, { desc: e.target.value })} title={item.descricao} disabled={bloqueado} />
                      <div style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)', marginTop: '0.15rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.descricao}>Extrato: {item.descricao}</div>
                      {fechado && <span style={chip(cor.vermelho)}>🔒 mês fechado</span>}
                      {!fechado && cands.map(({ l }) => (
                        <div key={l.id} style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', marginTop: '0.3rem', background: `${cor.ambar}1f`, border: `1px solid ${cor.ambar}66`, borderRadius: 'var(--radius-md)', padding: '0.2rem 0.4rem' }}>
                          <span style={{ fontSize: '0.72rem', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${l.descricao} — ${l.categoria}`}>Pendente: {l.descricao || l.categoria} · venc. {dataBR(l.data)}</span>
                          <button style={{ ...btn(cor.ambar, desabilitado), padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} disabled={desabilitado} onClick={() => onBaixar(item, l, f.forma)}>Baixar</button>
                        </div>
                      ))}
                    </td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 800, paddingTop: '0.7rem', color: v < 0 ? cor.vermelho : cor.verde }}>{moeda(v)}</td>
                    <td style={td}>
                      <select style={sel} value={f.cat} disabled={bloqueado} onChange={e => mudar(item.id, { cat: e.target.value, sub: '', lembrada: false })}>
                        <option value="">Selecione…</option>
                        {principais(tipo).map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                      </select>
                      {f.lembrada && <div style={{ fontSize: '0.66rem', color: cor.ambar, marginTop: '0.15rem' }}>💡 lembrada da última vez</div>}
                    </td>
                    <td style={td}>
                      <select style={sel} value={f.sub} disabled={bloqueado || !f.cat || subs(f.cat).length === 0} onChange={e => mudar(item.id, { sub: e.target.value })}>
                        <option value="">{f.cat && subs(f.cat).length === 0 ? '(sem subcategoria)' : '—'}</option>
                        {subs(f.cat).map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                      </select>
                    </td>
                    <td style={td}>
                      <select style={sel} value={f.forma} disabled={bloqueado} onChange={e => mudar(item.id, { forma: e.target.value })}>
                        {FORMAS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}
                      </select>
                    </td>
                    <td style={{ ...td, textAlign: 'center' }}>
                      <button style={btn(cor.verde, bloqueado || !ok)} disabled={bloqueado || !ok} onClick={() => lancar(item)} title={ok ? 'Criar o lançamento em Finanças' : 'Escolha a categoria'}>➕ Lançar</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
