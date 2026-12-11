import { useCallback, useEffect, useMemo, useState } from 'react';
import { repetidosProvaveis, chaveDescricao, formaSugerida, descricaoLimpa } from '../utils/conciliacaoMatch';
import { nomeBanco } from '../utils/extratoParsers';
import { buscarUltimoFechamento } from '../utils/conferencia';
import { safeConfirm } from '../../../utils/confirmHelper';
import {
  carregarConciliacao, ignorarItens, excluirItens,
  finalizarConciliacao, reabrirConciliacao, criarLancamentoDoExtrato, salvarSugestao,
} from './conciliacaoDados';
import { btn, btnLeve, chip, cor, dataBR, dataHoraBR, inp, lab, moeda } from './estilos';

// ════════════════════════════════════════════════════════════════════════
// IMPORTAR EXTRATO (DESPESAS) — esquerda: sistema (só o que parece repetido) · direita: importação
// ════════════════════════════════════════════════════════════════════════

// colunas: ☐ · Sistema (só repetido) · Data · Descrição · Categoria · Subcategoria · Valor · Ações
const GRADE = '34px minmax(340px,1.6fr) 92px minmax(240px,1.1fr) 150px 150px 104px 200px';
const LARGURA_MIN = '1400px';
const th = { padding: '0.55rem 0.6rem', textAlign: 'left', fontSize: '0.72rem', fontWeight: 800, color: 'var(--color-text-muted)', background: 'var(--color-surface-2)', position: 'sticky', top: 0, zIndex: 2, borderBottom: '1px solid var(--color-border)' };
const celula = { padding: '0.4rem 0.6rem', fontSize: '0.8rem', color: 'var(--color-text)', minWidth: 0 };
const corte = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');
const campo = { ...inp, padding: '0.3rem 0.4rem', fontSize: '0.74rem' };

const mesFechado = (data, meses) => { const [a, m] = String(data).split('-').map(Number); return (meses || []).some(x => Number(x.ano) === a && Number(x.mes) === m); };

export default function TelaConciliacao({ conciliacaoId, userData, onVoltar, showSuccess, showError }) {
  const [dados, setDados] = useState(null);
  const [conferidoAte, setConferidoAte] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [aba, setAba] = useState('tratar');
  const [busca, setBusca] = useState('');
  const [sel, setSel] = useState(new Set());
  const [linhas, setLinhas] = useState({}); // edição direto na linha: itemId → { descricao, cat, sub }

  const carregar = useCallback(async () => {
    try {
      setCarregando(true);
      const [d, f] = await Promise.all([carregarConciliacao(conciliacaoId), buscarUltimoFechamento().catch(() => null)]);
      setDados(d); setConferidoAte(f?.data_corte || null);
    } catch (e) { console.error(e); showError?.('Erro ao abrir a importação: ' + e.message); }
    finally { setCarregando(false); }
  }, [conciliacaoId, showError]);
  useEffect(() => { carregar(); }, [carregar]);

  const c = dados?.conciliacao;
  const finalizada = c?.status === 'finalizada';

  const der = useMemo(() => {
    if (!dados) return null;
    const itens = dados.itens.filter(i => Number(i.valor) < 0).map(i => ({ ...i, valor: Number(i.valor) }));
    const porItem = new Map();
    dados.vinculos.forEach(v => { if (v.item_id != null) porItem.set(v.item_id, v); });
    const grupoLanc = new Map();
    dados.vinculos.forEach(v => { if (v.lancamento_id != null) grupoLanc.set(v.grupo, v.lancamento_id); });
    const vinculados = new Set(dados.vinculos.filter(v => v.lancamento_id != null).map(v => v.lancamento_id));
    const pagos = dados.lancamentos.filter(l => l.valorAssinado < 0 && !vinculados.has(l.id));
    const pend = dados.pendentesLoja.filter(l => l.valorAssinado < 0 && !vinculados.has(l.id));
    const pendentes = itens.filter(i => !i.ignorado && !porItem.has(i.id));
    const rep = repetidosProvaveis(pendentes, pagos, pend);
    return { itens, porItem, grupoLanc, pendentes, rep, vinculadas: itens.filter(i => porItem.has(i.id)), ignoradas: itens.filter(i => i.ignorado) };
  }, [dados]);

  const travada = (data) => !!conferidoAte && data <= conferidoAte;

  const lista = useMemo(() => {
    if (!der) return [];
    let l = aba === 'tratar' ? [...der.pendentes.filter(i => der.rep.has(i.id)), ...der.pendentes.filter(i => !der.rep.has(i.id))]
      : aba === 'lancadas' ? der.vinculadas : der.ignoradas;
    const q = busca.trim().toLowerCase();
    if (q) l = l.filter(i => i.descricao.toLowerCase().includes(q) || String(i.valor).includes(q));
    return l;
  }, [der, aba, busca]);

  // categorias de despesa: pais e subcategorias
  const cats = useMemo(() => {
    const todas = (dados?.categorias || []).filter(x => x.tipo === 'despesa');
    const porId = new Map(todas.map(x => [String(x.id), x]));
    const filhos = new Map();
    todas.forEach(x => { if (x.categoria_pai_id != null) { const k = String(x.categoria_pai_id); filhos.set(k, [...(filhos.get(k) || []), x]); } });
    const pais = todas.filter(x => x.categoria_pai_id == null || !porId.has(String(x.categoria_pai_id))).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    filhos.forEach(arr => arr.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')));
    return { pais, filhos, porId };
  }, [dados]);

  // valores atuais da linha (o que o usuário editou ou o que o sistema lembrou)
  const valoresLinha = (i) => {
    const ed = linhas[i.id] || {};
    const ch = chaveDescricao(i.descricao);
    const sg = (dados?.sugestoes || []).find(x => x.chave === ch && x.tipo === 'despesa');
    let cat = '', sub = '';
    if (sg?.categoria_id) {
      const k = cats.porId.get(String(sg.categoria_id));
      if (k && k.categoria_pai_id != null && cats.porId.has(String(k.categoria_pai_id))) { cat = String(k.categoria_pai_id); sub = String(k.id); }
      else if (k) cat = String(k.id);
    }
    return {
      descricao: ed.descricao ?? (sg?.descricao || descricaoLimpa(i.descricao)),
      cat: ed.cat ?? cat, sub: ed.sub ?? sub,
      forma: sg?.forma || formaSugerida(i.descricao),
    };
  };
  const mudar = (id, campos) => setLinhas(p => ({ ...p, [id]: { ...(p[id] || {}), ...campos } }));
  const categoriaFinal = (v) => {
    if (!v.cat) return { erro: 'Escolha a categoria.' };
    const subs = cats.filhos.get(v.cat) || [];
    if (subs.length && !v.sub) return { erro: 'Escolha a subcategoria.' };
    return { id: v.sub || v.cat };
  };

  const executar = async (fn, ok) => {
    setOcupado(true);
    try { await fn(); if (ok) showSuccess?.(ok); await carregar(); }
    catch (e) { console.error(e); showError?.(e.message || String(e)); }
    finally { setOcupado(false); }
  };

  const lancar = (i, novamente) => {
    const v = valoresLinha(i);
    const cf = categoriaFinal(v);
    if (cf.erro) { showError?.(cf.erro); return; }
    if (!v.descricao.trim()) { showError?.('Informe a descrição.'); return; }
    if (mesFechado(i.data, dados.mesesFechados)) { showError?.(`O mês de ${dataBR(i.data).slice(3)} está fechado. Não é possível lançar nele.`); return; }
    if (travada(i.data) && !safeConfirm(`Esta despesa (${dataBR(i.data)}) está num período já conferido (até ${dataBR(conferidoAte)}). Lançar mesmo assim?`)) return;
    if (novamente && !safeConfirm('Já existe um lançamento parecido no sistema. Lançar novamente, como um novo registro?')) return;
    executar(async () => {
      await criarLancamentoDoExtrato({ conciliacaoId, banco: c.banco, item: i, categoriaId: cf.id, forma: v.forma, descricao: v.descricao.trim(), usuarioId: userData?.id });
      await salvarSugestao({ chave: chaveDescricao(i.descricao), tipo: 'despesa', categoriaId: parseInt(cf.id), forma: v.forma, descricao: v.descricao.trim() }).catch(() => {});
    }, 'Despesa lançada.');
  };

  const ignorar = (ids) => executar(() => ignorarItens(ids, 'Ignorada'), 'Ignorada.').then(() => setSel(new Set()));
  const reativar = (ids) => executar(() => ignorarItens(ids, null, false), 'Linha reativada.');
  const excluir = (ids) => {
    if (!ids.length) return;
    if (!safeConfirm(`Excluir ${ids.length} linha(s) da importação? Os lançamentos do sistema NÃO são alterados. Você poderá importar o extrato de novo.`)) return;
    executar(() => excluirItens(ids), 'Linhas excluídas.').then(() => setSel(new Set()));
  };

  const lancarSelecionadas = () => {
    const itens = der.pendentes.filter(i => sel.has(i.id) && !der.rep.has(i.id));
    if (!itens.length) { showError?.('Marque linhas sem repetido na aba “A tratar”.'); return; }
    const prontas = itens.map(i => ({ i, v: valoresLinha(i) })).map(x => ({ ...x, cf: categoriaFinal(x.v) }))
      .filter(x => !x.cf.erro && x.v.descricao.trim() && !mesFechado(x.i.data, dados.mesesFechados));
    const puladas = itens.length - prontas.length;
    if (!prontas.length) { showError?.('Nenhuma das linhas marcadas está com categoria/subcategoria definida.'); return; }
    const travadas = prontas.filter(x => travada(x.i.data)).length;
    if (!safeConfirm(`Lançar ${prontas.length} despesa(s)?${travadas ? `\n${travadas} delas estão em período já conferido.` : ''}${puladas ? `\n${puladas} ficarão de fora (sem categoria/subcategoria ou mês fechado).` : ''}`)) return;
    executar(async () => {
      for (const { i, v, cf } of prontas) {
        await criarLancamentoDoExtrato({ conciliacaoId, banco: c.banco, item: i, categoriaId: cf.id, forma: v.forma, descricao: v.descricao.trim(), usuarioId: userData?.id });
        await salvarSugestao({ chave: chaveDescricao(i.descricao), tipo: 'despesa', categoriaId: parseInt(cf.id), forma: v.forma, descricao: v.descricao.trim() }).catch(() => {});
      }
      setSel(new Set());
    }, `${prontas.length} despesa(s) lançada(s).`);
  };

  const finalizar = () => {
    const faltam = der.pendentes.length;
    if (!safeConfirm(faltam ? `Ainda há ${faltam} linha(s) sem tratamento. Finalizar mesmo assim?` : 'Finalizar esta importação?')) return;
    executar(() => finalizarConciliacao(conciliacaoId, userData?.email, null), 'Importação finalizada.');
  };

  if (carregando && !dados) return <div style={{ color: 'var(--color-text-muted)', padding: '1rem' }}>⏳ Carregando…</div>;
  if (!dados || !der) return <div style={{ padding: '1rem' }}><button style={btnLeve} onClick={onVoltar}>← Voltar</button></div>;

  const abas = [['tratar', 'A tratar', der.pendentes.length], ['lancadas', 'Lançadas', der.vinculadas.length], ['ignoradas', 'Ignoradas', der.ignoradas.length]];
  const marcaveis = lista.filter(() => aba === 'tratar' || aba === 'ignoradas');
  const todosMarcados = marcaveis.length > 0 && marcaveis.every(i => sel.has(i.id));
  const alternarTodos = () => setSel(todosMarcados ? new Set() : new Set(marcaveis.map(i => i.id)));
  const alternar = (id) => setSel(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const renderLinha = (i) => {
    const r = der.rep.get(i.id);
    const v = der.porItem.get(i.id);
    const lancVinc = v ? dados.lancamentos.find(l => l.id === der.grupoLanc.get(v.grupo)) : null;
    const editavel = aba === 'tratar' && !finalizada;
    const vl = editavel ? valoresLinha(i) : null;
    const subs = vl ? (cats.filhos.get(vl.cat) || []) : [];
    const ladoSistema = aba === 'lancadas' ? lancVinc : r?.lanc;
    return (
      <div style={{ display: 'grid', gridTemplateColumns: GRADE, alignItems: 'center', minHeight: '58px', borderBottom: '1px solid var(--color-border)', background: r && aba === 'tratar' ? `${cor.ambar}0d` : undefined }}>
        <div style={{ ...celula, textAlign: 'center' }}>{aba !== 'lancadas' && <input type="checkbox" checked={sel.has(i.id)} onChange={() => alternar(i.id)} />}</div>

        {/* Sistema */}
        <div style={{ ...celula, borderRight: '2px solid var(--color-border)', borderLeft: r && aba === 'tratar' ? `4px solid ${cor.ambar}` : '4px solid transparent', alignSelf: 'stretch', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          {ladoSistema ? (
            <>
              <div style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={ladoSistema.descricao}>{ladoSistema.irmaoNome ? `${ladoSistema.irmaoNome} — ` : ''}{ladoSistema.descricao || ladoSistema.categoria}</div>
              <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {dataBR(ladoSistema.data)} · {moeda(Math.abs(ladoSistema.valorAssinado))}
                {r && <> · <span style={{ color: r.situacao === 'pago' ? cor.verde : cor.ambar, fontWeight: 700 }}>{r.situacao === 'pago' ? 'já lançado' : 'pendente'}</span> · {r.comum > 0 ? 'valor, data e texto' : 'valor e data'}{r.dias ? ` (${r.dias}d)` : ''}</>}
              </div>
            </>
          ) : aba === 'lancadas' ? <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Lançada por esta importação</span> : null}
        </div>

        {/* Data */}
        <div style={celula}>
          <div>{dataBR(i.data)}</div>
          {travada(i.data) && <div title={`Conferido até ${dataBR(conferidoAte)}`} style={{ fontSize: '0.64rem', color: cor.ambar, fontWeight: 700 }}>🔒 Conferido</div>}
        </div>

        {/* Descrição */}
        <div style={celula}>
          {editavel
            ? <input style={{ ...campo, fontWeight: 700, fontSize: '0.72rem' }} title={`Extrato: ${i.descricao}`} value={vl.descricao} onChange={e => mudar(i.id, { descricao: e.target.value })} />
            : <div style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={i.descricao}>{i.descricao}{aba === 'ignoradas' && i.motivo_ignorar ? ` · ${i.motivo_ignorar}` : ''}</div>}
        </div>

        {/* Categoria */}
        <div style={celula}>
          {editavel ? (
            <select style={campo} value={vl.cat} onChange={e => mudar(i.id, { cat: e.target.value, sub: '' })}>
              <option value="">Categoria…</option>{cats.pais.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select>
          ) : aba === 'lancadas' && lancVinc ? <span style={{ fontSize: '0.78rem' }}>{lancVinc.categoria}</span> : null}
        </div>

        {/* Subcategoria */}
        <div style={celula}>
          {editavel && (
            <select style={{ ...campo, opacity: subs.length ? 1 : 0.5 }} value={vl.sub} disabled={!subs.length} onChange={e => mudar(i.id, { sub: e.target.value })}>
              <option value="">{!vl.cat ? 'Escolha a categoria' : subs.length ? 'Subcategoria…' : '— sem subcategoria —'}</option>
              {subs.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select>
          )}
        </div>

        {/* Valor */}
        <div style={{ ...celula, textAlign: 'right', fontWeight: 800, color: cor.vermelho, whiteSpace: 'nowrap' }}>{moeda(Math.abs(i.valor))}</div>

        {/* Ações */}
        <div style={{ ...celula, display: 'flex', gap: '0.35rem', justifyContent: 'flex-end', alignItems: 'center' }}>
          {editavel && <>
            <button style={r ? { ...btn(cor.azul, ocupado), whiteSpace: 'normal', lineHeight: 1.1, fontSize: '0.72rem', padding: '0.3rem 0.6rem', textAlign: 'center' } : btn(cor.verde, ocupado)} disabled={ocupado} onClick={() => lancar(i, !!r)}>{r ? <>Lançar<br />Novamente</> : 'Lançar'}</button>
            <button style={btnLeve} disabled={ocupado} onClick={() => ignorar([i.id])}>Ignorar</button>
          </>}
          {aba === 'lancadas' && <span style={chip(cor.verde)}>Lançada</span>}
          {!finalizada && aba === 'ignoradas' && <button style={btnLeve} disabled={ocupado} onClick={() => reativar([i.id])}>Reativar</button>}
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button style={btnLeve} onClick={onVoltar}>← Voltar</button>
        <div style={{ fontWeight: 800, color: 'var(--color-text)' }}>🏦 {nomeBanco(c.banco)} · {dataBR(c.periodo_ini)} a {dataBR(c.periodo_fim)}</div>
        <span style={chip(finalizada ? cor.verde : cor.ambar)}>{finalizada ? `Finalizada ${dataHoraBR(c.finalizado_em)}` : 'Em andamento'}</span>
        {conferidoAte && <span style={chip(cor.azul)}>Conferido até {dataBR(conferidoAte)}</span>}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '0.5rem' }}>
          {finalizada ? <button style={btnLeve} onClick={() => executar(() => reabrirConciliacao(conciliacaoId), 'Importação reaberta.')}>Reabrir</button>
            : <button style={btn(cor.verde)} disabled={ocupado} onClick={finalizar}>Finalizar</button>}
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
        {abas.map(([k, n, q]) => (
          <button key={k} onClick={() => { setAba(k); setSel(new Set()); }}
            style={{ ...btnLeve, ...(aba === k ? { background: 'var(--color-accent)', color: '#fff', borderColor: 'var(--color-accent)' } : {}) }}>{n} ({q})</button>
        ))}
        <input style={{ ...inp, maxWidth: '240px', marginLeft: 'auto' }} placeholder="Buscar descrição ou valor…" value={busca} onChange={e => setBusca(e.target.value)} />
      </div>

      {!finalizada && sel.size > 0 && (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-lg)', padding: '0.5rem 0.8rem', fontSize: '0.82rem', color: 'var(--color-text)' }}>
          <b>{sel.size}</b> marcada(s)
          {aba === 'tratar' && <button style={btn(cor.verde, ocupado)} disabled={ocupado} onClick={lancarSelecionadas}>Lançar selecionadas</button>}
          {aba === 'tratar' && <button style={btnLeve} disabled={ocupado} onClick={() => ignorar([...sel])}>Ignorar</button>}
          {aba === 'ignoradas' && <button style={btnLeve} disabled={ocupado} onClick={() => reativar([...sel])}>Reativar</button>}
          <button style={btnLeve} disabled={ocupado} onClick={() => excluir([...sel])}>Excluir</button>
        </div>
      )}

      <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <div style={{ minWidth: LARGURA_MIN }}>
            <div style={{ display: 'grid', gridTemplateColumns: GRADE }}>
              <div style={{ ...th, textAlign: 'center' }}>{aba !== 'lancadas' && <input type="checkbox" checked={todosMarcados} onChange={alternarTodos} />}</div>
              <div style={{ ...th, borderRight: '2px solid var(--color-border)', paddingLeft: '1rem' }}>Sistema (só o que parece repetido)</div>
              <div style={th}>Data</div>
              <div style={th}>Descrição (importação)</div>
              <div style={th}>Categoria</div>
              <div style={th}>Subcategoria</div>
              <div style={{ ...th, textAlign: 'right' }}>Valor</div>
              <div style={{ ...th, textAlign: 'right' }}>Ações</div>
            </div>
            <div style={{ maxHeight: '62vh', overflowY: 'auto' }}>
              {lista.length === 0 && <div style={{ padding: '1.2rem', fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                {aba === 'tratar' ? 'Nada a tratar aqui.' : aba === 'lancadas' ? 'Nenhuma despesa lançada ainda.' : 'Nenhuma linha ignorada.'}</div>}
              {lista.map(i => <div key={i.id}>{renderLinha(i)}</div>)}
            </div>
          </div>
        </div>
      </div>
      <div style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
        Só despesas pagas pelo banco aparecem no lado do sistema (pagamentos em dinheiro não). Linhas com borda laranja têm possível repetido e aparecem primeiro (mesmo valor e data com até 3 dias de diferença). A forma de pagamento é definida pelo texto do extrato.
      </div>
    </div>
  );
}
