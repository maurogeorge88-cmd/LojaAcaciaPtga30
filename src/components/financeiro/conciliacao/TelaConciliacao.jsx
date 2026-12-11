import { useCallback, useEffect, useMemo, useState } from 'react';
import { repetidosProvaveis, chaveDescricao, formaSugerida, descricaoLimpa } from '../utils/conciliacaoMatch';
import { nomeBanco } from '../utils/extratoParsers';
import { buscarUltimoFechamento } from '../utils/conferencia';
import { safeConfirm } from '../../../utils/confirmHelper';
import {
  carregarConciliacao, vincular, desvincular, ignorarItens, excluirItens,
  finalizarConciliacao, reabrirConciliacao, criarLancamentoDoExtrato, baixarPendenteComExtrato, salvarSugestao,
} from './conciliacaoDados';
import { btn, btnLeve, chip, cor, dataBR, dataHoraBR, inp, lab, moeda } from './estilos';

// ════════════════════════════════════════════════════════════════════════
// IMPORTAR EXTRATO (DESPESAS) — esquerda: sistema (só o que parece repetido) · direita: importação
// ════════════════════════════════════════════════════════════════════════

const FORMAS = [['pix', 'PIX'], ['transferencia', 'Transferência'], ['debito', 'Débito'], ['boleto', 'Boleto'], ['deposito', 'Depósito']];
const GRADE = '34px minmax(0,1fr) minmax(0,1.25fr) auto';
const th = { padding: '0.55rem 0.6rem', textAlign: 'left', fontSize: '0.72rem', fontWeight: 800, color: 'var(--color-text-muted)', background: 'var(--color-surface-2)', position: 'sticky', top: 0, zIndex: 2, borderBottom: '1px solid var(--color-border)' };
const celula = { padding: '0.5rem 0.6rem', fontSize: '0.8rem', color: 'var(--color-text)', minWidth: 0 };
const corte = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

const mesFechado = (data, meses) => { const [a, m] = String(data).split('-').map(Number); return (meses || []).some(x => Number(x.ano) === a && Number(x.mes) === m); };

export default function TelaConciliacao({ conciliacaoId, userData, onVoltar, showSuccess, showError }) {
  const [dados, setDados] = useState(null);
  const [conferidoAte, setConferidoAte] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [aba, setAba] = useState('tratar');
  const [busca, setBusca] = useState('');
  const [sel, setSel] = useState(new Set());
  const [descs, setDescs] = useState({}); // descrição editada direto na linha: itemId → texto
  const [editando, setEditando] = useState(null); // { itemId, categoriaId, forma, descricao, pendenteId? }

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
    dados.vinculos.forEach(v => {
      if (v.item_id != null) porItem.set(v.item_id, v);
    });
    const grupoLanc = new Map(); // grupo → lancamento_id
    dados.vinculos.forEach(v => { if (v.lancamento_id != null) grupoLanc.set(v.grupo, v.lancamento_id); });
    const vinculados = new Set(dados.vinculos.filter(v => v.lancamento_id != null).map(v => v.lancamento_id));
    const pagos = dados.lancamentos.filter(l => l.valorAssinado < 0 && !vinculados.has(l.id));
    const pend = dados.pendentesLoja.filter(l => l.valorAssinado < 0 && !vinculados.has(l.id));
    const pendentes = itens.filter(i => !i.ignorado && !porItem.has(i.id));
    const rep = repetidosProvaveis(pendentes, pagos, pend);
    return { itens, porItem, grupoLanc, pendentes, rep, pagos, pend, vinculadas: itens.filter(i => porItem.has(i.id)), ignoradas: itens.filter(i => i.ignorado) };
  }, [dados]);

  const travada = (data) => !!conferidoAte && data <= conferidoAte;

  const lista = useMemo(() => {
    if (!der) return [];
    let l = aba === 'tratar' ? [...der.pendentes.filter(i => der.rep.has(i.id)), ...der.pendentes.filter(i => !der.rep.has(i.id))]
      : aba === 'vinculadas' ? der.vinculadas : der.ignoradas;
    const q = busca.trim().toLowerCase();
    if (q) l = l.filter(i => i.descricao.toLowerCase().includes(q) || String(i.valor).includes(q));
    return l;
  }, [der, aba, busca]);

  const sugestaoPara = (i) => {
    const ch = chaveDescricao(i.descricao);
    const s = (dados?.sugestoes || []).find(x => x.chave === ch && x.tipo === 'despesa');
    return { categoriaId: s?.categoria_id ? String(s.categoria_id) : '', forma: s?.forma || formaSugerida(i.descricao), descricao: s?.descricao || '' };
  };

  const categoriasDespesa = useMemo(() => {
    const cats = (dados?.categorias || []).filter(x => x.tipo === 'despesa');
    const pais = new Set(cats.map(x => x.categoria_pai_id).filter(Boolean));
    const nome = new Map(cats.map(x => [x.id, x.nome]));
    return cats.filter(x => !pais.has(x.id)).map(x => ({ id: x.id, rotulo: x.categoria_pai_id && nome.get(x.categoria_pai_id) ? `${nome.get(x.categoria_pai_id)} › ${x.nome}` : x.nome }))
      .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  }, [dados]);

  const executar = async (fn, ok) => {
    setOcupado(true);
    try { await fn(); if (ok) showSuccess?.(ok); await carregar(); }
    catch (e) { console.error(e); showError?.(e.message || String(e)); }
    finally { setOcupado(false); }
  };

  const abrirEditor = (i, pendenteId = null) => {
    const s = sugestaoPara(i);
    setEditando({ itemId: i.id, categoriaId: s.categoriaId, forma: s.forma, descricao: descs[i.id] ?? (s.descricao || descricaoLimpa(i.descricao)), pendenteId });
  };

  const lancar = (i, ed, confirmarRepetido) => {
    if (!ed.categoriaId) { showError?.('Escolha a categoria.'); return; }
    if (!ed.descricao.trim()) { showError?.('Informe a descrição.'); return; }
    if (mesFechado(i.data, dados.mesesFechados)) { showError?.(`O mês de ${dataBR(i.data).slice(3)} está fechado. Não é possível lançar nele.`); return; }
    if (travada(i.data) && !safeConfirm(`Esta despesa (${dataBR(i.data)}) está num período já conferido (até ${dataBR(conferidoAte)}). Lançar mesmo assim?`)) return;
    if (confirmarRepetido && !safeConfirm('O sistema encontrou um lançamento parecido. Lançar assim mesmo, como um novo registro?')) return;
    executar(async () => {
      await criarLancamentoDoExtrato({ conciliacaoId, banco: c.banco, item: i, categoriaId: ed.categoriaId, forma: ed.forma, descricao: ed.descricao.trim(), usuarioId: userData?.id });
      await salvarSugestao({ chave: chaveDescricao(i.descricao), tipo: 'despesa', categoriaId: parseInt(ed.categoriaId), forma: ed.forma, descricao: ed.descricao.trim() }).catch(() => {});
      setEditando(null);
    }, 'Despesa lançada.');
  };

  const mesmoRegistro = (i, r) => {
    if (r.situacao === 'pago') {
      executar(() => vincular(conciliacaoId, [i.id], [r.lanc.id], 'manual'), 'Vinculado ao lançamento existente.');
    } else {
      if (mesFechado(i.data, dados.mesesFechados)) { showError?.('O mês da data do extrato está fechado.'); return; }
      if (!safeConfirm(`Baixar o pendente “${r.lanc.descricao}” com a data do extrato (${dataBR(i.data)})?`)) return;
      executar(() => baixarPendenteComExtrato({ conciliacaoId, item: i, lanc: r.lanc, forma: sugestaoPara(i).forma, usuarioId: userData?.id }), 'Pendente baixado e vinculado.');
    }
  };

  const ignorar = (ids) => executar(() => ignorarItens(ids, 'Ignorada'), 'Ignorada.').then(() => setSel(new Set()));
  const reativar = (ids) => executar(() => ignorarItens(ids, null, false), 'Linha reativada.');
  const excluir = (ids) => {
    if (!ids.length) return;
    if (!safeConfirm(`Excluir ${ids.length} linha(s) da importação? Os lançamentos do sistema NÃO são alterados. Você poderá importar o extrato de novo.`)) return;
    executar(() => excluirItens(ids), 'Linhas excluídas.').then(() => setSel(new Set()));
  };

  const lancarSelecionadas = async () => {
    const itens = der.pendentes.filter(i => sel.has(i.id) && !der.rep.has(i.id));
    if (!itens.length) { showError?.('Marque linhas da aba “A tratar”.'); return; }
    const prontas = itens.map(i => ({ i, s: sugestaoPara(i) })).filter(x => x.s.categoriaId && !mesFechado(x.i.data, dados.mesesFechados));
    const puladas = itens.length - prontas.length;
    if (!prontas.length) { showError?.('Nenhuma das linhas marcadas tem categoria sugerida. Lance uma a uma na primeira vez.'); return; }
    const travadas = prontas.filter(x => travada(x.i.data)).length;
    if (!safeConfirm(`Lançar ${prontas.length} despesa(s) com a categoria lembrada?${travadas ? `\n${travadas} delas estão em período já conferido.` : ''}${puladas ? `\n${puladas} ficarão de fora (sem categoria lembrada ou mês fechado).` : ''}`)) return;
    executar(async () => {
      for (const { i, s } of prontas) await criarLancamentoDoExtrato({ conciliacaoId, banco: c.banco, item: i, categoriaId: s.categoriaId, forma: s.forma, descricao: (descs[i.id] ?? s.descricao) || descricaoLimpa(i.descricao), usuarioId: userData?.id });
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

  const abas = [['tratar', 'A tratar', der.pendentes.length], ['vinculadas', 'Vinculadas', der.vinculadas.length], ['ignoradas', 'Ignoradas', der.ignoradas.length]];
  const marcaveis = lista.filter(i => aba === 'tratar' || aba === 'ignoradas');
  const todosMarcados = marcaveis.length > 0 && marcaveis.every(i => sel.has(i.id));
  const alternarTodos = () => setSel(todosMarcados ? new Set() : new Set(marcaveis.map(i => i.id)));
  const alternar = (id) => setSel(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const renderLinha = (i) => {
    const r = der.rep.get(i.id);
    const v = der.porItem.get(i.id);
    const lancVinc = v ? dados.lancamentos.find(l => l.id === der.grupoLanc.get(v.grupo)) : null;
    const bloqueada = travada(i.data);
    const ed = editando?.itemId === i.id ? editando : null;
    return (
      <div style={{ borderBottom: '1px solid var(--color-border)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: GRADE, alignItems: 'center' }}>
          <div style={{ ...celula, textAlign: 'center' }}>{aba !== 'vinculadas' && <input type="checkbox" checked={sel.has(i.id)} onChange={() => alternar(i.id)} />}</div>

          {/* ESQUERDA — sistema */}
          <div style={{ ...celula, borderRight: '2px solid var(--color-border)', borderLeft: r ? `4px solid ${cor.ambar}` : undefined }}>
            {aba === 'vinculadas' ? (
              lancVinc ? <><div style={{ fontWeight: 700 }} title={lancVinc.descricao}>{corte(lancVinc.descricao || lancVinc.categoria, 46)}</div><div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{dataBR(lancVinc.data)} · {lancVinc.categoria} · {moeda(Math.abs(lancVinc.valorAssinado))}</div></>
                : <span style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>{v?.metodo === 'importacao' ? 'Lançado por esta importação' : 'Lançamento do sistema'}</span>
            ) : r ? (
              <>
                <div style={{ fontWeight: 700 }} title={r.lanc.descricao}>{corte(r.lanc.irmaoNome ? `${r.lanc.irmaoNome} — ${r.lanc.descricao}` : r.lanc.descricao || r.lanc.categoria, 46)}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                  {dataBR(r.lanc.data)} · {r.lanc.categoria} · {moeda(Math.abs(r.lanc.valorAssinado))}{' '}
                  <span style={chip(r.situacao === 'pago' ? cor.verde : cor.ambar)}>{r.situacao === 'pago' ? 'já lançado' : 'pendente'}</span>{' '}
                  <span style={chip(r.comum > 0 ? cor.verde : cor.azul)}>{r.comum > 0 ? 'valor, data e texto' : 'valor e data'}{r.dias ? ` · ${r.dias}d` : ''}</span>
                </div>
              </>
            ) : null}
          </div>

          {/* DIREITA — importação */}
          <div style={celula}>
            <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <div style={{ minWidth: 0 }}>
                {aba === 'tratar' && !finalizada ? (
                  <input style={{ ...inp, fontWeight: 700, padding: '0.25rem 0.5rem' }} title={`Extrato: ${i.descricao}`}
                    value={descs[i.id] ?? (sugestaoPara(i).descricao || descricaoLimpa(i.descricao))}
                    onChange={e => { setDescs(p => ({ ...p, [i.id]: e.target.value })); if (ed) setEditando({ ...ed, descricao: e.target.value }); }} />
                ) : <div style={{ fontWeight: 700 }} title={i.descricao}>{corte(i.descricao, 52)}</div>}
                <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                  {dataBR(i.data)} {bloqueada && <span style={chip(cor.ambar)}>🔒 Período conferido</span>} {i.ignorado && i.motivo_ignorar ? `· ${i.motivo_ignorar}` : ''}
                </div>
              </div>
              <div style={{ fontWeight: 800, color: cor.vermelho, whiteSpace: 'nowrap' }}>{moeda(Math.abs(i.valor))}</div>
            </div>
          </div>

          {/* AÇÕES */}
          <div style={{ ...celula, display: 'flex', gap: '0.35rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {!finalizada && aba === 'tratar' && !r && <><button style={btn(cor.verde)} disabled={ocupado} onClick={() => abrirEditor(i)}>Lançar</button><button style={btnLeve} disabled={ocupado} onClick={() => ignorar([i.id])}>Ignorar</button></>}
            {!finalizada && aba === 'tratar' && r && <>
              <button style={btn(cor.azul)} disabled={ocupado} onClick={() => mesmoRegistro(i, r)}>É o mesmo, vincular</button>
              <button style={btnLeve} disabled={ocupado} onClick={() => abrirEditor(i)}>Lançar assim mesmo</button>
              <button style={btnLeve} disabled={ocupado} onClick={() => ignorar([i.id])}>Ignorar</button></>}
            {!finalizada && aba === 'vinculadas' && v && v.metodo !== 'importacao' && <button style={btnLeve} disabled={ocupado} onClick={() => executar(() => desvincular(conciliacaoId, v.grupo), 'Vínculo desfeito.')}>Desfazer</button>}
            {aba === 'vinculadas' && v?.metodo === 'importacao' && <span style={chip(cor.verde)}>Lançada</span>}
            {!finalizada && aba === 'ignoradas' && <button style={btnLeve} disabled={ocupado} onClick={() => reativar([i.id])}>Reativar</button>}
          </div>
        </div>

        {ed && (
          <div style={{ background: 'var(--color-surface-2)', padding: '0.7rem 0.9rem', display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: '0.6rem', alignItems: 'end' }}>
            <div><label style={lab}>Categoria / subcategoria</label>
              <select style={inp} value={ed.categoriaId} onChange={e => setEditando({ ...ed, categoriaId: e.target.value })}>
                <option value="">Selecione…</option>{categoriasDespesa.map(x => <option key={x.id} value={x.id}>{x.rotulo}</option>)}
              </select></div>
            <div><label style={lab}>Forma</label>
              <select style={inp} value={ed.forma} onChange={e => setEditando({ ...ed, forma: e.target.value })}>{FORMAS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button style={btn(cor.verde, ocupado)} disabled={ocupado} onClick={() => lancar(i, ed, der.rep.has(i.id))}>Confirmar</button>
              <button style={btnLeve} onClick={() => setEditando(null)}>Cancelar</button>
            </div>
          </div>
        )}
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
          <button key={k} onClick={() => { setAba(k); setSel(new Set()); setEditando(null); }}
            style={{ ...btnLeve, ...(aba === k ? { background: 'var(--color-accent)', color: '#fff', borderColor: 'var(--color-accent)' } : {}) }}>{n} ({q})</button>
        ))}
        <input style={{ ...inp, maxWidth: '240px', marginLeft: 'auto' }} placeholder="Buscar descrição ou valor…" value={busca} onChange={e => setBusca(e.target.value)} />
      </div>

      {!finalizada && sel.size > 0 && (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-lg)', padding: '0.5rem 0.8rem', fontSize: '0.82rem', color: 'var(--color-text)' }}>
          <b>{sel.size}</b> marcada(s)
          {aba === 'tratar' && <button style={btn(cor.verde, ocupado)} disabled={ocupado} onClick={lancarSelecionadas}>Lançar selecionadas</button>}
          {aba !== 'ignoradas' && <button style={btnLeve} disabled={ocupado} onClick={() => ignorar([...sel])}>Ignorar</button>}
          {aba === 'ignoradas' && <button style={btnLeve} disabled={ocupado} onClick={() => reativar([...sel])}>Reativar</button>}
          <button style={btnLeve} disabled={ocupado} onClick={() => excluir([...sel])}>Excluir</button>
        </div>
      )}

      <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', overflow: 'hidden' }}>
        <div style={{ display: 'grid', gridTemplateColumns: GRADE }}>
          <div style={{ ...th, textAlign: 'center' }}>{aba !== 'vinculadas' && <input type="checkbox" checked={todosMarcados} onChange={alternarTodos} />}</div>
          <div style={{ ...th, borderRight: '2px solid var(--color-border)' }}>Sistema {aba === 'vinculadas' ? '(lançamento vinculado)' : '(só o que parece repetido)'}</div>
          <div style={th}>Importação (extrato)</div>
          <div style={{ ...th, textAlign: 'right' }}>Ações</div>
        </div>
        <div style={{ maxHeight: '62vh', overflowY: 'auto' }}>
          {lista.length === 0 && <div style={{ padding: '1.2rem', fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
            {aba === 'tratar' ? 'Nada a tratar aqui.' : aba === 'vinculadas' ? 'Nenhuma linha vinculada ainda.' : 'Nenhuma linha ignorada.'}</div>}
          {lista.map(i => <div key={i.id}>{renderLinha(i)}</div>)}
        </div>
      </div>
      <div style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>
        Só despesas pagas pelo banco aparecem aqui (pagamentos em dinheiro não). Linhas com borda laranja têm possível repetido no sistema e aparecem primeiro. Repetido = mesmo valor e data com até 3 dias de diferença. A descrição pode ser editada direto na linha.
      </div>
    </div>
  );
}
