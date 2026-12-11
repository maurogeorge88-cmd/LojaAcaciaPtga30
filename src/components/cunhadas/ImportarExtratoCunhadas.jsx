import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../supabaseClient';
import ModalBase from '../financeiro/components/ModalBase';
import { BANCOS, lerExtrato } from '../financeiro/utils/extratoParsers';
import { chaveDescricao, descricaoLimpa, formaSugerida } from '../financeiro/utils/conciliacaoMatch';
import { arred, btn, btnLeve, chip, cor, dataBR, dataHoraBR, inp, lab, moeda } from '../financeiro/conciliacao/estilos';

// ════════════════════════════════════════════════════════════════════════
// IMPORTAR EXTRATO — Financeiro das Cunhadas
// Importa o extrato (por período), guarda as linhas e permite lançar cada uma
// em financeiro_cunhadas escolhendo categoria/subcategoria. Receita de
// "Mensalidade" também marca a mensalidade da cunhada como paga.
// ════════════════════════════════════════════════════════════════════════

const BLOCO = 1000;
const FORMAS = [['pix', '📱 PIX'], ['transferencia', '🏦 Transferência'], ['deposito', '🏧 Depósito'], ['debito', '💳 Débito'], ['cheque', '📝 Cheque']];
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const th = { padding: '0.6rem 0.6rem', textAlign: 'left', fontSize: '0.72rem', fontWeight: 800, color: 'var(--color-text-muted)', background: 'var(--color-surface-2)', position: 'sticky', top: 0, zIndex: 2, borderBottom: '2px solid var(--color-border)', whiteSpace: 'nowrap' };
const td = { padding: '0.4rem 0.6rem', fontSize: '0.8rem', color: 'var(--color-text)', borderBottom: '1px solid var(--color-border)', verticalAlign: 'top' };
const sel = { ...inp, padding: '0.3rem 0.4rem', fontSize: '0.78rem' };

const todasPaginas = async (montar) => {
  const out = [];
  for (let de = 0; ; de += BLOCO) {
    const { data, error } = await montar().range(de, de + BLOCO - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < BLOCO) break;
  }
  return out;
};
const emBlocos = (arr, n = 400) => { const r = []; for (let i = 0; i < arr.length; i += n) r.push(arr.slice(i, i + n)); return r; };

const mesISO = (iso) => String(iso).substring(0, 7);           // 'YYYY-MM'
const somaMes = (ym, n) => { const [a, m] = ym.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export default function ImportarExtratoCunhadas({ categorias, cunhadas, config, userData, showMsg, onLancado }) {
  const [itens, setItens] = useState([]);
  const [sugestoes, setSugestoes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erroTabela, setErroTabela] = useState('');
  const [aba, setAba] = useState('pendentes');
  const [edit, setEdit] = useState({});
  const [marcados, setMarcados] = useState(new Set());
  const [ocupado, setOcupado] = useState(false);
  const [modal, setModal] = useState(false);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('todas');   // todas | credito | debito

  const usuario = userData?.email || userData?.nome || null;

  const carregar = async () => {
    setCarregando(true); setErroTabela('');
    try {
      const dados = await todasPaginas(() => supabase.from('cunhadas_extrato_itens').select('*').order('data', { ascending: false }).order('id', { ascending: false }));
      setItens(dados);
      const { data: sg } = await supabase.from('cunhadas_extrato_sugestoes').select('chave, tipo, categoria_id, forma');
      setSugestoes(sg || []);
    } catch (e) {
      setErroTabela(e.message || 'Erro ao carregar. O SQL 20261210c já foi executado?');
    } finally { setCarregando(false); }
  };
  useEffect(() => { carregar(); }, []);

  const mapaSug = useMemo(() => new Map(sugestoes.map(s => [`${s.chave}|${s.tipo}`, s])), [sugestoes]);
  const catPorId = useMemo(() => new Map(categorias.map(c => [String(c.id), c])), [categorias]);
  const valorMens = parseFloat(config?.valor_mensalidade || '0') || 0;
  const diaVenc = parseInt(config?.dia_vencimento || '10') || 10;

  const pend = itens.filter(i => !i.ignorado && !i.lancamento_id);
  const lanc = itens.filter(i => i.lancamento_id);
  const ign = itens.filter(i => i.ignorado && !i.lancamento_id);
  const termo = busca.trim().toLowerCase();
  const baseAba = aba === 'pendentes' ? pend : aba === 'lancados' ? lanc : ign;
  const porBusca = baseAba.filter(i => !termo || i.descricao.toLowerCase().includes(termo) || String(i.valor).includes(termo) || moeda(i.valor).includes(termo));
  const creditos = porBusca.filter(i => Number(i.valor) > 0);
  const debitos = porBusca.filter(i => Number(i.valor) < 0);
  const somaC = arred(creditos.reduce((t, i) => t + Number(i.valor), 0));
  const somaD = arred(debitos.reduce((t, i) => t + Number(i.valor), 0));
  const lista = filtro === 'credito' ? creditos : filtro === 'debito' ? debitos : porBusca;

  const principais = (tipo) => categorias.filter(c => c.tipo === tipo && !c.categoria_pai_id).sort((a, b) => a.nome.localeCompare(b.nome));
  const subs = (catId) => categorias.filter(c => String(c.categoria_pai_id) === String(catId)).sort((a, b) => a.nome.localeCompare(b.nome));

  const padrao = (item) => {
    const tipo = Number(item.valor) < 0 ? 'despesa' : 'receita';
    const s = mapaSug.get(`${chaveDescricao(item.descricao)}|${tipo}`);
    let cat = '', sub = '';
    const c = s ? catPorId.get(String(s.categoria_id)) : null;
    if (c) { if (c.categoria_pai_id) { cat = String(c.categoria_pai_id); sub = String(c.id); } else cat = String(c.id); }
    const qtdSug = valorMens > 0 && Number(item.valor) > 0 && Math.abs(Number(item.valor) % valorMens) < 0.005 ? Math.round(Number(item.valor) / valorMens) : 1;
    return { cat, sub, forma: (s && s.forma) || formaSugerida(item.descricao), desc: descricaoLimpa(item.descricao), cunhada: '', mes: mesISO(item.data), qtd: qtdSug, lembrada: !!c };
  };
  const dados = (item) => ({ ...padrao(item), ...(edit[item.id] || {}) });
  const mudar = (id, campos) => setEdit(prev => ({ ...prev, [id]: { ...(prev[id] || {}), ...campos } }));
  const catFinal = (f) => f.sub || f.cat;
  const ehMensalidade = (item, f) => Number(item.valor) > 0 && /mensalid/i.test(catPorId.get(String(catFinal(f)))?.nome || '');
  const pronto = (item) => { const f = dados(item); return !!catFinal(f) && (!ehMensalidade(item, f) || !!f.cunhada); };

  // ── lançar uma linha em financeiro_cunhadas ─────────────────────────────
  const lancarUm = async (item) => {
    const f = dados(item);
    const tipo = Number(item.valor) < 0 ? 'despesa' : 'receita';
    const valor = Math.abs(Number(item.valor));
    const mens = ehMensalidade(item, f);
    const qtd = Math.max(1, parseInt(f.qtd) || 1);
    const meses = mens ? Array.from({ length: qtd }, (_, k) => somaMes(f.mes, k)) : [];
    const rotulo = (ym) => `${MESES[parseInt(ym.split('-')[1]) - 1]}/${ym.split('-')[0]}`;
    const descricao = mens ? (qtd === 1 ? `Mensalidade - ${rotulo(meses[0])}` : `Mensalidade Adiantada - ${qtd}`) : (f.desc.trim() || descricaoLimpa(item.descricao));
    const obs = `Importado do extrato${mens ? ` · ${meses.map(rotulo).join(', ')}` : ''}`;

    const { data: criado, error } = await supabase.from('financeiro_cunhadas').insert([{
      tipo, categoria_id: catFinal(f), descricao, valor, data_lancamento: item.data, pago: true,
      forma_pagamento: f.forma, cunhada_id: mens ? f.cunhada : null, observacoes: obs,   // só mensalidade leva a cunhada: receita com cunhada conta como mensalidade paga na Situação
    }]).select('id').single();
    if (error) throw error;
    const desfazer = () => supabase.from('financeiro_cunhadas').delete().eq('id', criado.id);

    if (mens) {
      for (const ym of meses) {
        const [a, m] = ym.split('-').map(Number);
        const dia = Math.min(diaVenc, new Date(a, m, 0).getDate());
        const { error: eM } = await supabase.from('mensalidades_cunhadas').upsert({
          cunhada_id: f.cunhada, mes: m, ano: a, valor: arred(valor / qtd), pago: true, data_pagamento: item.data,
          data_vencimento: `${a}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`,
        }, { onConflict: 'cunhada_id,mes,ano', ignoreDuplicates: false });
        if (eM) { await desfazer(); throw eM; }
      }
    }

    const { data: marcou, error: eI } = await supabase.from('cunhadas_extrato_itens')
      .update({ lancamento_id: String(criado.id), lancado_em: new Date().toISOString(), lancado_por: usuario })
      .eq('id', item.id).select('id');
    if (eI || !marcou?.length) { await desfazer(); throw eI || new Error('Sem permissão para marcar a linha como lançada.'); }

    try { await supabase.from('cunhadas_extrato_sugestoes').upsert([{ chave: chaveDescricao(item.descricao), tipo, categoria_id: catFinal(f), forma: f.forma, atualizado_em: new Date().toISOString() }], { onConflict: 'chave,tipo' }); } catch { /* opcional */ }
    onLancado?.();
  };

  const rodar = async (fn, ok) => {
    setOcupado(true);
    try { await fn(); await carregar(); if (ok) showMsg?.('sucesso', ok); }
    catch (e) { console.error(e); showMsg?.('erro', 'Erro: ' + (e.message || e)); await carregar(); }
    finally { setOcupado(false); }
  };

  const lancar = (item) => rodar(() => lancarUm(item), 'Lançado no financeiro.');
  const lancarSelecionados = () => rodar(async () => {
    let ok = 0;
    for (const item of pend.filter(i => marcados.has(i.id) && pronto(i))) {
      try { await lancarUm(item); ok++; } catch (e) { throw new Error(`${ok} lançada(s). Parou em "${item.descricao}": ${e.message}`); }
    }
    setMarcados(new Set());
    showMsg?.('sucesso', `${ok} linha(s) lançada(s) no financeiro.`);
  });
  const ignorar = (ids, ignorarSim) => rodar(async () => {
    const { data, error } = await supabase.from('cunhadas_extrato_itens')
      .update({ ignorado: ignorarSim, motivo_ignorar: ignorarSim ? 'Não é do financeiro das Cunhadas' : null }).in('id', ids).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Sem permissão para alterar.');
    setMarcados(new Set());
  }, ignorarSim ? 'Linha(s) ignorada(s).' : 'Linha(s) restaurada(s).');
  const excluir = (ids) => {
    if (!ids.length) return;
    const lancadas = itens.filter(i => ids.includes(i.id) && i.lancamento_id).length;
    const aviso = lancadas ? `\n\n${lancadas} delas já foram lançadas: o lançamento continua no financeiro (só a linha do extrato é removida).` : '';
    if (!window.confirm(`Excluir ${ids.length} linha(s) do extrato importado? Depois você pode importar de novo.${aviso}`)) return;
    rodar(async () => {
      const { data, error } = await supabase.from('cunhadas_extrato_itens').delete().in('id', ids).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Sem permissão para excluir.');
      setMarcados(new Set());
    }, `${ids.length} linha(s) excluída(s).`);
  };
  const soltar = (item) => {
    if (!window.confirm('Desfazer a marca de "lançado"? O lançamento continua no financeiro; se quiser removê-lo, exclua lá.')) return;
    rodar(async () => {
      const { data, error } = await supabase.from('cunhadas_extrato_itens').update({ lancamento_id: null, lancado_em: null, lancado_por: null }).eq('id', item.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Sem permissão para alterar.');
    }, 'Linha voltou para as pendentes.');
  };

  const alternar = (id) => setMarcados(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const todosMarcados = lista.length > 0 && lista.every(i => marcados.has(i.id));
  const prontos = pend.filter(i => marcados.has(i.id) && pronto(i));

  const tabBtn = (id, rotulo) => (
    <button key={id} onClick={() => { setAba(id); setMarcados(new Set()); }}
      style={{ ...btnLeve, ...(aba === id ? { background: 'var(--color-accent)', color: '#fff', borderColor: 'var(--color-accent)' } : {}) }}>{rotulo}</button>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', maxWidth: '720px' }}>
          Importe o extrato da conta das Cunhadas, escolha a categoria de cada linha e clique em <b>Lançar</b>. O lançamento entra no financeiro já pago, na data do extrato.
          Em receita de <b>Mensalidade</b>, informe a cunhada e os meses: a mensalidade também fica paga (mais de 1 mês vira pagamento adiantado). Outras receitas e despesas entram só nos Lançamentos. As linhas ficam guardadas até você lançar ou ignorar.
        </div>
        <button style={btn(cor.verde)} onClick={() => setModal(true)}>📥 Importar extrato</button>
      </div>

      {erroTabela && <div style={{ background: `${cor.vermelho}22`, border: `1px solid ${cor.vermelho}`, color: cor.vermelho, borderRadius: 'var(--radius-lg)', padding: '0.6rem 0.8rem', fontSize: '0.85rem' }}>⚠️ {erroTabela}</div>}

      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
        {tabBtn('pendentes', `Pendentes (${pend.length})`)}
        {tabBtn('lancados', `Lançadas (${lanc.length})`)}
        {tabBtn('ignorados', `Ignoradas (${ign.length})`)}
        <span style={{ width: '1px', alignSelf: 'stretch', background: 'var(--color-border)', margin: '0 0.2rem' }} />
        {[['todas', `Todas (${porBusca.length})`], ['credito', `⬆ Créditos (${creditos.length}) ${moeda(somaC)}`], ['debito', `⬇ Despesas (${debitos.length}) ${moeda(Math.abs(somaD))}`]].map(([id, r]) => (
          <button key={id} onClick={() => { setFiltro(id); setMarcados(new Set()); }}
            style={{ ...btnLeve, ...(filtro === id ? { background: id === 'debito' ? cor.vermelho : id === 'credito' ? cor.verde : 'var(--color-accent)', color: '#fff' } : {}) }}>{r}</button>
        ))}
        <input style={{ ...inp, maxWidth: '260px', marginLeft: 'auto' }} placeholder="🔎 Buscar texto ou valor" value={busca} onChange={e => setBusca(e.target.value)} />
        {aba === 'pendentes' && <>
          <button style={btnLeve} disabled={ocupado || marcados.size === 0} onClick={() => ignorar([...marcados], true)}>🚫 Ignorar ({marcados.size})</button>
          <button style={btn(cor.verde, ocupado || prontos.length === 0)} disabled={ocupado || prontos.length === 0} onClick={lancarSelecionados}>➕ Lançar selecionadas ({prontos.length})</button>
        </>}
        {aba === 'ignorados' && <button style={btnLeve} disabled={ocupado || marcados.size === 0} onClick={() => ignorar([...marcados], false)}>↩ Restaurar ({marcados.size})</button>}
        <button style={btn(cor.vermelho, ocupado || marcados.size === 0)} disabled={ocupado || marcados.size === 0} onClick={() => excluir([...marcados])}>🗑 Excluir ({marcados.size})</button>
      </div>

      <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', overflow: 'hidden' }}>
        <div style={{ maxHeight: '64vh', overflow: 'auto' }}>
          {aba === 'pendentes' ? (
            <table style={{ width: '100%', minWidth: '1240px', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' }}>
              <colgroup><col style={{ width: 34 }} /><col style={{ width: 92 }} /><col /><col style={{ width: 112 }} /><col style={{ width: 170 }} /><col style={{ width: 170 }} /><col style={{ width: 152 }} /><col style={{ width: 116 }} /></colgroup>
              <thead><tr>
                <th style={th}><input type="checkbox" checked={todosMarcados} onChange={() => setMarcados(todosMarcados ? new Set() : new Set(lista.map(i => i.id)))} /></th>
                <th style={th}>Data</th><th style={th}>Descrição (editável)</th><th style={{ ...th, textAlign: 'right' }}>Valor</th>
                <th style={th}>Categoria</th><th style={th}>Subcategoria</th><th style={th}>Forma</th><th style={{ ...th, textAlign: 'center' }}>Ação</th>
              </tr></thead>
              <tbody>
                {!carregando && lista.length === 0 && <tr><td colSpan={8} style={{ ...td, textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.2rem' }}>{itens.length === 0 ? 'Nada importado ainda. Clique em "Importar extrato".' : 'Nenhuma linha pendente. 🎉'}</td></tr>}
                {lista.map(item => {
                  const f = dados(item); const v = Number(item.valor); const tipo = v < 0 ? 'despesa' : 'receita';
                  const mens = ehMensalidade(item, f); const ok = pronto(item);
                  return (
                    <tr key={item.id} style={{ background: marcados.has(item.id) ? `${cor.azul}22` : 'transparent' }}>
                      <td style={td}><input type="checkbox" checked={marcados.has(item.id)} onChange={() => alternar(item.id)} style={{ marginTop: '0.5rem' }} /></td>
                      <td style={{ ...td, color: 'var(--color-text-muted)', whiteSpace: 'nowrap', paddingTop: '0.7rem' }}>{dataBR(item.data)}</td>
                      <td style={td}>
                        {mens
                          ? <div style={{ fontSize: '0.8rem', fontWeight: 700, padding: '0.3rem 0' }}>📅 Mensalidade</div>
                          : <input style={sel} value={f.desc} onChange={e => mudar(item.id, { desc: e.target.value })} title={item.descricao} />}
                        {mens && <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', marginTop: '0.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.descricao}>{item.descricao}</div>}
                        {mens && (
                          <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.3rem', flexWrap: 'wrap', alignItems: 'center' }}>
                            <select style={{ ...sel, width: '190px', borderColor: mens && !f.cunhada ? cor.vermelho : undefined }} value={f.cunhada} onChange={e => mudar(item.id, { cunhada: e.target.value })}>
                              <option value="">Qual cunhada? (obrigatório)</option>
                              {cunhadas.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                            </select>
                            {<>
                              <input type="month" style={{ ...sel, width: '140px' }} value={f.mes} onChange={e => mudar(item.id, { mes: e.target.value })} title="Primeiro mês pago" />
                              <input type="number" min="1" max="24" style={{ ...sel, width: '64px' }} value={f.qtd} onChange={e => mudar(item.id, { qtd: e.target.value })} title="Quantidade de meses" />
                              <span style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>mês(es)</span>
                            </>}
                          </div>
                        )}
                      </td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 800, paddingTop: '0.7rem', color: v < 0 ? cor.vermelho : cor.verde }}>{moeda(v)}</td>
                      <td style={td}>
                        <select style={sel} value={f.cat} onChange={e => mudar(item.id, { cat: e.target.value, sub: '', lembrada: false })}>
                          <option value="">Selecione…</option>
                          {principais(tipo).map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                        </select>
                        {f.lembrada && <div style={{ fontSize: '0.66rem', color: cor.ambar, marginTop: '0.15rem' }}>💡 lembrada da última vez</div>}
                      </td>
                      <td style={td}>
                        <select style={sel} value={f.sub} disabled={!f.cat || subs(f.cat).length === 0} onChange={e => mudar(item.id, { sub: e.target.value })}>
                          <option value="">{f.cat && subs(f.cat).length === 0 ? '(sem subcategoria)' : '—'}</option>
                          {subs(f.cat).map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                        </select>
                      </td>
                      <td style={td}>
                        <select style={sel} value={f.forma} onChange={e => mudar(item.id, { forma: e.target.value })}>
                          {FORMAS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}
                        </select>
                      </td>
                      <td style={{ ...td, textAlign: 'center' }}>
                        <button style={btn(cor.verde, ocupado || !ok)} disabled={ocupado || !ok} onClick={() => lancar(item)} title={ok ? 'Criar o lançamento no financeiro' : (mens ? 'Escolha a cunhada' : 'Escolha a categoria')}>➕ Lançar</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' }}>
              <colgroup><col style={{ width: 34 }} /><col style={{ width: 100 }} /><col /><col style={{ width: 120 }} /><col style={{ width: 230 }} />{aba === 'lancados' && <col style={{ width: 120 }} />}</colgroup>
              <thead><tr>
                <th style={th}><input type="checkbox" checked={todosMarcados} onChange={() => setMarcados(todosMarcados ? new Set() : new Set(lista.map(i => i.id)))} /></th>
                <th style={th}>Data</th><th style={th}>Descrição</th><th style={{ ...th, textAlign: 'right' }}>Valor</th><th style={th}>{aba === 'lancados' ? 'Lançado' : 'Motivo'}</th>
                {aba === 'lancados' && <th style={{ ...th, textAlign: 'center' }}>Ação</th>}
              </tr></thead>
              <tbody>
                {!carregando && lista.length === 0 && <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.2rem' }}>Nenhuma linha.</td></tr>}
                {lista.map(item => (
                  <tr key={item.id}>
                    <td style={td}><input type="checkbox" checked={marcados.has(item.id)} onChange={() => alternar(item.id)} /></td>
                    <td style={{ ...td, whiteSpace: 'nowrap', color: 'var(--color-text-muted)' }}>{dataBR(item.data)}</td>
                    <td style={{ ...td, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.descricao}>{item.descricao}</td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 800, color: Number(item.valor) < 0 ? cor.vermelho : cor.verde }}>{moeda(item.valor)}</td>
                    <td style={td}>{aba === 'lancados' ? <span style={chip(cor.azul)}>➕ {dataHoraBR(item.lancado_em)}</span> : <span style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem' }}>{item.motivo_ignorar || '—'}</span>}</td>
                    {aba === 'lancados' && <td style={{ ...td, textAlign: 'center' }}><button style={btnLeve} disabled={ocupado} onClick={() => soltar(item)}>↩ Desfazer</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <ModalImportar aberto={modal} onFechar={() => setModal(false)} usuario={usuario}
        onImportado={async (n) => { setModal(false); await carregar(); setAba('pendentes'); showMsg?.('sucesso', `${n} linha(s) importada(s).`); }} showMsg={showMsg} />
    </div>
  );
}

// ── Modal: banco → arquivo → período → prévia → importar ─────────────────
function ModalImportar({ aberto, onFechar, usuario, onImportado, showMsg }) {
  const [banco, setBanco] = useState('sicredi');
  const [arquivo, setArquivo] = useState(null);
  const [leitura, setLeitura] = useState(null);
  const [ini, setIni] = useState('');
  const [fim, setFim] = useState('');
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState('');
  const [repetidas, setRepetidas] = useState(new Set());
  const [pular, setPular] = useState(true);
  const [importando, setImportando] = useState(false);
  const info = BANCOS.find(b => b.id === banco);

  useEffect(() => { if (aberto) { setBanco('sicredi'); setArquivo(null); setLeitura(null); setIni(''); setFim(''); setErro(''); setRepetidas(new Set()); setPular(true); } }, [aberto]);

  const escolher = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    setArquivo(f); setLeitura(null); setErro(''); setLendo(true);
    try { const r = await lerExtrato(banco, f); setLeitura(r); setIni(r.periodoArquivo.ini || ''); setFim(r.periodoArquivo.fim || ''); }
    catch (err) { console.error(err); setErro(err.message || 'Não consegui ler o arquivo.'); }
    finally { setLendo(false); }
  };

  const linhas = useMemo(() => (leitura && ini && fim ? leitura.linhas.filter(l => l.data >= ini && l.data <= fim) : []), [leitura, ini, fim]);

  useEffect(() => {
    if (!leitura || !ini || !fim || ini > fim) { setRepetidas(new Set()); return; }
    let ativo = true;
    todasPaginas(() => supabase.from('cunhadas_extrato_itens').select('chave, id').gte('data', ini).lte('data', fim).order('id'))
      .then(r => { if (ativo) setRepetidas(new Set(r.map(x => x.chave))); }).catch(() => {});
    return () => { ativo = false; };
  }, [leitura, ini, fim]);

  const novas = pular ? linhas.filter(l => !repetidas.has(l.chave)) : linhas;
  const rep = linhas.filter(l => repetidas.has(l.chave)).length;
  const cred = arred(novas.filter(l => l.valor > 0 && !l.ignorar).reduce((s, l) => s + l.valor, 0));
  const deb = arred(novas.filter(l => l.valor < 0 && !l.ignorar).reduce((s, l) => s + l.valor, 0));

  const importar = async () => {
    setImportando(true); setErro('');
    try {
      for (const bloco of emBlocos(novas)) {
        const { error } = await supabase.from('cunhadas_extrato_itens').insert(bloco.map(l => ({
          banco, arquivo_nome: arquivo?.name || null, data: l.data, descricao: l.descricao, documento: l.documento || null, valor: l.valor, saldo: l.saldo ?? null,
          chave: l.chave, ignorado: !!l.ignorar, motivo_ignorar: l.ignorar ? (l.motivoIgnorar || null) : null, importado_por: usuario,
        })));
        if (error) throw error;
      }
      onImportado(novas.length);
    } catch (e) { console.error(e); setErro('Erro ao importar: ' + e.message); showMsg?.('erro', 'Erro ao importar o extrato: ' + e.message); }
    finally { setImportando(false); }
  };

  const pode = leitura && ini && fim && ini <= fim && novas.length > 0 && !importando;

  return (
    <ModalBase aberto={aberto} onFechar={importando ? () => {} : onFechar} titulo="📥 Importar extrato — Cunhadas" tamanho="3xl">
      <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.8rem' }}>
          <div><label style={lab}>Banco</label>
            <select style={inp} value={banco} onChange={e => { setBanco(e.target.value); setArquivo(null); setLeitura(null); setErro(''); }}>{BANCOS.map(b => <option key={b.id} value={b.id}>{b.nome}</option>)}</select></div>
          <div><label style={lab}>Arquivo do extrato ({info?.aceita})</label>
            <input key={banco} type="file" accept={info?.aceita} onChange={escolher} style={{ ...inp, padding: '0.35rem 0.6rem' }} /></div>
        </div>
        {lendo && <div style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>⏳ Lendo o arquivo…</div>}
        {erro && <div style={{ background: `${cor.vermelho}22`, border: `1px solid ${cor.vermelho}`, color: cor.vermelho, borderRadius: 'var(--radius-lg)', padding: '0.6rem 0.8rem', fontSize: '0.85rem' }}>{erro}</div>}
        {leitura && <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: '0.8rem', alignItems: 'end' }}>
            <div><label style={lab}>Importar de</label><input type="date" style={inp} value={ini} onChange={e => setIni(e.target.value)} /></div>
            <div><label style={lab}>até</label><input type="date" style={inp} value={fim} onChange={e => setFim(e.target.value)} /></div>
            <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>O arquivo vai de {dataBR(leitura.periodoArquivo.ini)} a {dataBR(leitura.periodoArquivo.fim)}. Só o período escolhido é importado.</div>
          </div>
          {ini && fim && ini > fim && <div style={{ color: cor.vermelho, fontSize: '0.82rem' }}>A data inicial não pode ser maior que a final.</div>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.85rem', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-lg)', padding: '0.7rem 0.9rem' }}>
            <span><b>{novas.length}</b> linhas</span><span style={{ color: cor.verde }}>Entradas {moeda(cred)}</span><span style={{ color: cor.vermelho }}>Saídas {moeda(Math.abs(deb))}</span>
          </div>
          {rep > 0 && (
            <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem', background: `${cor.ambar}22`, border: `1px solid ${cor.ambar}`, borderRadius: 'var(--radius-lg)', padding: '0.6rem 0.8rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={pular} onChange={e => setPular(e.target.checked)} />{rep} linha(s) deste período já foram importadas antes. Pular as repetidas (recomendado).
            </label>
          )}
        </>}
        <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
          <button style={btnLeve} onClick={onFechar} disabled={importando}>Cancelar</button>
          <button style={btn(cor.verde, !pode)} disabled={!pode} onClick={importar}>{importando ? '⏳ Importando…' : '📥 Importar'}</button>
        </div>
      </div>
    </ModalBase>
  );
}
