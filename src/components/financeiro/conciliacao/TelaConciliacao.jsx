import { useCallback, useEffect, useMemo, useState } from 'react';
import ModalBase from '../components/ModalBase';
import { identificar, centavos, chaveDescricao } from '../utils/conciliacaoMatch';
import AbaLancarFinanceiro from './AbaLancarFinanceiro';
import { nomeBanco } from '../utils/extratoParsers';
import { normalizarTexto } from '../utils/conciliacaoTexto';
import { safeConfirm } from '../../../utils/confirmHelper';
import {
  carregarConciliacao, vincular, vincularVarios, desvincular, ignorarItens, criarRegra,
  finalizarConciliacao, reabrirConciliacao, criarLancamentoDoExtrato, baixarPendenteComExtrato, salvarSugestao,
} from './conciliacaoDados';
import { arred, btn, btnLeve, chip, cor, dataBR, dataHoraBR, inp, lab, moeda } from './estilos';

// Estrutura derivada (pura): grupos de vínculos, pendências e sugestões
const montar = (dados) => {
  const { itens, vinculos, lancamentos } = dados;
  const itemPorId = new Map(itens.map(i => [i.id, i]));
  const lancPorId = new Map(lancamentos.map(l => [l.id, l]));
  const gruposMap = new Map();
  vinculos.forEach(v => {
    const g = gruposMap.get(v.grupo) || { grupo: v.grupo, itemIds: [], lancIds: [], metodo: v.metodo, confianca: v.confianca };
    if (v.item_id != null) g.itemIds.push(v.item_id); else g.lancIds.push(v.lancamento_id);
    gruposMap.set(v.grupo, g);
  });
  const grupos = [...gruposMap.values()];
  const itemGrupo = new Set(), lancGrupo = new Set();
  grupos.forEach(g => { g.itemIds.forEach(i => itemGrupo.add(i)); g.lancIds.forEach(l => lancGrupo.add(l)); });
  const pendItens = itens.filter(i => !i.ignorado && !itemGrupo.has(i.id)).map(i => ({ ...i, valor: Number(i.valor) }));
  const pendLancs = lancamentos.filter(l => !lancGrupo.has(l.id));
  const ignorados = itens.filter(i => i.ignorado);
  return { itemPorId, lancPorId, grupos, pendItens, pendLancs, ignorados };
};

// ── Tabela (mesmo padrão das telas de Finanças: cabeçalho cinza, linhas com divisória) ──
const ALT = '1.9rem';
const th = { padding: '0.6rem 0.6rem', textAlign: 'left', fontSize: '0.72rem', fontWeight: 800, color: 'var(--color-text-muted)', background: 'var(--color-surface-2)', position: 'sticky', top: 0, zIndex: 2, borderBottom: '2px solid var(--color-border)', whiteSpace: 'nowrap' };
const td = { padding: '0.3rem 0.6rem', fontSize: '0.8rem', color: 'var(--color-text)', borderBottom: '1px solid var(--color-border)', verticalAlign: 'middle', overflow: 'hidden' };
const lin = { height: ALT, lineHeight: ALT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const linChk = { height: ALT, display: 'flex', alignItems: 'center', justifyContent: 'center' };
const divisor = { borderLeft: '2px solid var(--color-border)' };
const COL_ITEM = [34, 100, null, 112];           // ☐ · Data · Descrição · Valor
const COL_LANC = [34, 100, null, 130, 112];      // ☐ · Data · Descrição · Categoria · Valor

const descItem = (i) => (i.documento ? `${i.descricao}` : i.descricao);
const descLanc = (l) => `${l.irmaoNome ? l.irmaoNome + ' — ' : ''}${l.descricao || l.categoria}${l.tronco ? ' (Tronco)' : ''}`;
const Valor = ({ v }) => <span style={{ fontWeight: 800, color: v < 0 ? cor.vermelho : cor.verde }}>{moeda(v)}</span>;
const Chk = ({ marcado, onChange, desabilitado }) => <div style={linChk}>{!desabilitado && <input type="checkbox" checked={!!marcado} onChange={onChange} style={{ cursor: 'pointer' }} />}</div>;
const Pilha = ({ lista, render, style }) => <div>{lista.map((x, k) => <div key={x.id ?? k} style={{ ...style, borderTop: k ? '1px dashed var(--color-border)' : 'none' }}>{render(x)}</div>)}</div>;

export default function TelaConciliacao({ conciliacaoId, autoAoAbrir, userData, onVoltar, showSuccess, showError }) {
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [aba, setAba] = useState('todos');
  const [busca, setBusca] = useState('');
  const [selI, setSelI] = useState(new Set());
  const [selL, setSelL] = useState(new Set());
  const [recusadas, setRecusadas] = useState(new Set());
  const [modalIgnorar, setModalIgnorar] = useState(false);
  const [modalFinalizar, setModalFinalizar] = useState(false);
  const [motivo, setMotivo] = useState('Tarifa bancária');
  const [regraSempre, setRegraSempre] = useState(false);
  const [regraTexto, setRegraTexto] = useState('');
  const [obs, setObs] = useState('');

  const c = dados?.conciliacao;
  const finalizada = c?.status === 'finalizada';
  const der = useMemo(() => (dados ? montar(dados) : null), [dados]);
  const sug = useMemo(() => {
    if (!der) return new Map();
    // certezas ainda não vinculadas (ex.: depois de "Desfazer") também aparecem como sugestão, nunca ficam invisíveis
    const { altas, sugestoes } = identificar(der.pendItens, der.pendLancs);
    const todas = new Map(sugestoes);
    altas.forEach(a => todas.set(a.itemId, a));
    return todas;
  }, [der]);
  const sugestoesAtivas = useMemo(() => [...sug.entries()].filter(([id]) => !recusadas.has(id)), [sug, recusadas]);

  const recarregar = useCallback(async () => {
    const r = await carregarConciliacao(conciliacaoId);
    setDados(r);
    return r;
  }, [conciliacaoId]);

  // abre e, na primeira vez após importar, já vincula o que for certeza (alta)
  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        setCarregando(true);
        let r = await carregarConciliacao(conciliacaoId);
        if (!ativo) return;
        if (autoAoAbrir && r.vinculos.length === 0) {
          const d = montar(r);
          const { altas } = identificar(d.pendItens, d.pendLancs);
          if (altas.length) {
            await vincularVarios(conciliacaoId, altas, 'auto', 'alta');
            r = await carregarConciliacao(conciliacaoId);
            showSuccess?.(`${altas.length} linha(s) vinculada(s) automaticamente.`);
          }
        }
        if (ativo) setDados(r);
      } catch (e) {
        console.error(e); showError?.('Erro ao abrir a conciliação: ' + e.message);
      } finally { if (ativo) setCarregando(false); }
    })();
    return () => { ativo = false; };
  }, [conciliacaoId]); // eslint-disable-line react-hooks/exhaustive-deps

  const executar = async (fn, okMsg) => {
    setOcupado(true);
    try { await fn(); await recarregar(); if (okMsg) showSuccess?.(okMsg); }
    catch (e) { console.error(e); showError?.(e.message || 'Erro na operação.'); try { await recarregar(); } catch { /* mantém tela */ } }
    finally { setOcupado(false); }
  };

  const toggle = (setFn) => (id) => setFn(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const limparSel = () => { setSelI(new Set()); setSelL(new Set()); };

  const somaI = der ? [...selI].reduce((s, id) => s + Number(der.itemPorId.get(id)?.valor || 0), 0) : 0;
  const somaL = der ? [...selL].reduce((s, id) => s + Number(der.lancPorId.get(id)?.valorAssinado || 0), 0) : 0;
  const diferenca = arred(somaI - somaL);

  const acaoVincular = async () => {
    if (!selI.size || !selL.size) return;
    if (centavos(diferenca) !== 0 && !safeConfirm(`A diferença entre extrato e sistema é de ${moeda(diferenca)}. Vincular mesmo assim?`)) return;
    await executar(async () => { await vincular(conciliacaoId, [...selI], [...selL], 'manual'); limparSel(); }, 'Vinculado.');
  };

  const aceitarSugestao = (itemId, lancId) => executar(() => vincular(conciliacaoId, [itemId], [lancId], 'sugestao', 'media'), 'Sugestão aceita.');
  const aceitarTodas = async () => {
    if (!sugestoesAtivas.length) return;
    if (!safeConfirm(`Aceitar as ${sugestoesAtivas.length} sugestões de uma vez? Confira antes se fizer sentido.`)) return;
    await executar(() => vincularVarios(conciliacaoId, sugestoesAtivas.map(([itemId, p]) => ({ itemId, lancId: p.lancId })), 'sugestao', 'media'), 'Sugestões aceitas.');
  };
  const rodarIdentificacao = () => executar(async () => {
    const { altas } = identificar(der.pendItens, der.pendLancs);
    if (!altas.length) { showSuccess?.('Nenhuma identificação nova com certeza alta. Veja as sugestões.'); return; }
    await vincularVarios(conciliacaoId, altas, 'auto', 'alta');
    showSuccess?.(`${altas.length} linha(s) vinculada(s) automaticamente.`);
  });
  const acaoDesvincular = (grupo, importado) => {
    if (!safeConfirm(importado ? 'Desfazer este vínculo? O lançamento criado/baixado continua em Finanças; só a conciliação é desfeita.' : 'Desfazer este vínculo?')) return;
    executar(() => desvincular(conciliacaoId, grupo), 'Vínculo desfeito.');
  };

  // ── Importação para Finanças da Loja ──────────────────────────────────
  const checarMes = (iso) => {
    const d = new Date(iso + 'T12:00:00');
    if (dados.mesesFechados.some(m => m.mes === d.getMonth() + 1 && m.ano === d.getFullYear())) throw new Error(`🔒 O mês ${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} está fechado em Finanças.`);
  };
  const lancarUm = async (item, f) => {
    checarMes(item.data);
    await criarLancamentoDoExtrato({ conciliacaoId, banco: c.banco, item, categoriaId: f.categoriaId, forma: f.forma, descricao: f.descricao, usuarioId: userData?.id });
    try { await salvarSugestao({ chave: chaveDescricao(item.descricao), tipo: Number(item.valor) < 0 ? 'despesa' : 'receita', categoriaId: parseInt(f.categoriaId), forma: f.forma }); } catch { /* sugestão é opcional */ }
  };
  const lancarNovo = (item, f) => executar(() => lancarUm(item, f), 'Lançamento criado em Finanças e conciliado.');
  const lancarVarios = (lista) => executar(async () => {
    let ok = 0;
    for (const x of lista) {
      try { await lancarUm(x.item, x); ok++; }
      catch (e) { throw new Error(`${ok} lançado(s). Parou em "${x.descricao}": ${e.message}`); }
    }
    showSuccess?.(`${ok} lançamento(s) criado(s) em Finanças e conciliado(s).`);
  });
  const baixarPendente = (item, lanc, forma) => {
    if (!safeConfirm(`Baixar "${lanc.descricao || lanc.categoria}" (vencimento ${dataBR(lanc.data)}) como pago em ${dataBR(item.data)}?`)) return;
    executar(async () => { checarMes(item.data); await baixarPendenteComExtrato({ conciliacaoId, item, lanc, forma, usuarioId: userData?.id }); }, 'Lançamento pendente baixado e conciliado.');
  };

  const abrirIgnorar = () => {
    const primeiro = der.itemPorId.get([...selI][0]);
    setRegraTexto(normalizarTexto(primeiro?.descricao || '').replace(/[0-9./-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40));
    setRegraSempre(false); setMotivo('Tarifa bancária'); setModalIgnorar(true);
  };
  const confirmarIgnorar = () => executar(async () => {
    await ignorarItens([...selI], motivo, true);
    if (regraSempre && regraTexto.trim()) await criarRegra({ banco: c.banco, texto: regraTexto, motivo, usuario: userData?.email });
    limparSel(); setModalIgnorar(false);
  }, 'Linhas ignoradas.');
  const reativar = (id) => executar(() => ignorarItens([id], null, false), 'Linha reativada.');

  const confirmarFinalizar = () => executar(async () => { await finalizarConciliacao(conciliacaoId, userData?.email, obs); setModalFinalizar(false); }, 'Conciliação finalizada.');
  const reabrir = () => executar(() => reabrirConciliacao(conciliacaoId), 'Conciliação reaberta.');

  if (carregando || !dados || !der) return <div style={{ padding: '2rem', color: 'var(--color-text-muted)' }}>⏳ Carregando conciliação…</div>;

  // ── linhas da grade ──────────────────────────────────────────────────
  const termo = normalizarTexto(busca);
  const casaBusca = (txt, valor) => !termo || normalizarTexto(txt).includes(termo) || (valor != null && moeda(valor).replace(/\s/g, '').includes(busca.replace(/\s/g, '')));

  const linhas = [];
  der.grupos.forEach(g => {
    const its = g.itemIds.map(id => der.itemPorId.get(id)).filter(Boolean);
    const ls = g.lancIds.map(id => der.lancPorId.get(id)).filter(Boolean);
    const data = [...its.map(i => i.data), ...ls.map(l => l.data)].sort()[0];
    linhas.push({ tipo: 'grupo', data, its, ls, g });
  });
  const itensComSug = new Set(), lancsComSug = new Set();
  sugestoesAtivas.forEach(([itemId, p]) => {
    const it = der.pendItens.find(i => i.id === itemId); const l = der.lancPorId.get(p.lancId);
    if (it && l) { itensComSug.add(itemId); lancsComSug.add(p.lancId); linhas.push({ tipo: 'sug', data: it.data, its: [it], ls: [l], p }); }
  });
  der.pendItens.filter(i => !itensComSug.has(i.id)).forEach(i => linhas.push({ tipo: 'item', data: i.data, its: [i], ls: [] }));
  der.pendLancs.filter(l => !lancsComSug.has(l.id)).forEach(l => linhas.push({ tipo: 'lanc', data: l.data, its: [], ls: [l] }));
  der.ignorados.forEach(i => linhas.push({ tipo: 'ign', data: i.data, its: [i], ls: [] }));
  const ordemTipo = { grupo: 0, sug: 1, item: 2, lanc: 3, ign: 4 };
  linhas.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : ordemTipo[a.tipo] - ordemTipo[b.tipo]));

  const visiveis = linhas.filter(r => {
    if (aba === 'conferidos' && r.tipo !== 'grupo') return false;
    if (aba === 'sugestoes' && r.tipo !== 'sug') return false;
    if (aba === 'ignorados' && r.tipo !== 'ign') return false;
    if (aba === 'todos' && r.tipo === 'ign') return false;
    const txt = [...r.its.map(i => i.descricao), ...r.ls.map(l => `${l.descricao} ${l.irmaoNome} ${l.categoria}`)].join(' ');
    const val = r.its[0] ? Number(r.its[0].valor) : r.ls[0]?.valorAssinado;
    return casaBusca(txt, val);
  });

  const pendI = der.pendItens.filter(i => casaBusca(i.descricao, Number(i.valor)));
  const pendL = der.pendLancs.filter(l => casaBusca(`${l.descricao} ${l.irmaoNome} ${l.categoria}`, l.valorAssinado));

  const totais = {
    conc: der.grupos.length, sug: sugestoesAtivas.length, pendI: der.pendItens.length, pendL: der.pendLancs.length, ign: der.ignorados.length,
    valPendI: arred(der.pendItens.reduce((s, i) => s + i.valor, 0)), valPendL: arred(der.pendLancs.reduce((s, l) => s + l.valorAssinado, 0)),
  };
  const abas = [['todos', 'Todos'], ['conferidos', `Conferidos (${totais.conc})`], ['sugestoes', `Sugestões (${totais.sug})`], ['pendentes', `Pendentes (${totais.pendI + totais.pendL})`], ['lancar', `➕ Lançar no financeiro (${totais.pendI})`], ['ignorados', `Ignorados (${totais.ign})`]];
  const desab = finalizada || ocupado;

  const statusCentro = (r) => {
    if (r.tipo === 'grupo') {
      const auto = r.g.metodo === 'auto';
      return (<>
        <span style={chip(auto ? cor.verde : cor.azul)}>{auto ? '✔ Automático' : r.g.metodo === 'sugestao' ? '✔ Sugestão aceita' : r.g.metodo === 'importacao' ? '➕ Importado' : '🔗 Manual'}</span>
        {r.its.length + r.ls.length > 2 && <span style={{ fontSize: '0.65rem', color: 'var(--color-text-muted)' }}>{r.its.length}×{r.ls.length}</span>}
        {!desab && <button title="Desfazer vínculo" style={{ ...btnLeve, padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} onClick={() => acaoDesvincular(r.g.grupo, r.g.metodo === 'importacao')}>Desfazer</button>}
      </>);
    }
    if (r.tipo === 'sug') {
      return (<>
        <span style={chip(cor.ambar)}>? Sugestão</span>
        {!desab && <div style={{ display: 'flex', gap: '0.25rem' }}>
          <button title="Aceitar" style={{ ...btn(cor.verde), padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} onClick={() => aceitarSugestao(r.its[0].id, r.ls[0].id)}>✔</button>
          <button title="Recusar sugestão" style={{ ...btnLeve, padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} onClick={() => setRecusadas(prev => new Set(prev).add(r.its[0].id))}>✖</button>
        </div>}
      </>);
    }
    if (r.tipo === 'ign') return (<>
      <span style={chip(cor.cinza)}>ignorada</span>
      {!desab && <button style={{ ...btnLeve, padding: '0.15rem 0.5rem', fontSize: '0.7rem' }} onClick={() => reativar(r.its[0].id)}>Reativar</button>}
    </>);
    return <span style={chip(cor.cinza)}>sem par</span>;
  };
  const fundo = { grupo: `${cor.verde}14`, sug: `${cor.ambar}1f`, item: 'transparent', lanc: 'transparent', ign: 'transparent' };
  const borda = { grupo: cor.verde, sug: cor.ambar, item: cor.cinza, lanc: cor.cinza, ign: cor.cinza };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', paddingBottom: selI.size + selL.size ? '5rem' : 0 }}>
      {/* Cabeçalho */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button style={btnLeve} onClick={onVoltar}>← Voltar</button>
          <div>
            <div style={{ fontWeight: 800, color: 'var(--color-text)' }}>🏦 {nomeBanco(c.banco)} · {dataBR(c.periodo_ini)} a {dataBR(c.periodo_fim)}</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{c.arquivo_nome} · {finalizada ? `finalizada em ${dataHoraBR(c.finalizado_em)}` : 'em andamento — tudo é salvo automaticamente'}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {!finalizada && <button style={btnLeve} disabled={ocupado} onClick={rodarIdentificacao}>🔄 Identificar automaticamente</button>}
          {!finalizada && sugestoesAtivas.length > 0 && <button style={btn(cor.ambar)} disabled={ocupado} onClick={aceitarTodas}>✔ Aceitar sugestões ({sugestoesAtivas.length})</button>}
          {!finalizada && <button style={btn(cor.verde)} disabled={ocupado} onClick={() => { setObs(c.observacoes || ''); setModalFinalizar(true); }}>✅ Finalizar</button>}
          {finalizada && <button style={btnLeve} disabled={ocupado} onClick={reabrir}>↩ Reabrir</button>}
        </div>
      </div>

      {/* Resumo */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.8rem' }}>
        <span style={chip(cor.verde)}>{totais.conc} conferidos</span>
        <span style={chip(cor.ambar)}>{totais.sug} sugestões</span>
        <span style={chip(cor.vermelho)}>{totais.pendI} do extrato sem par ({moeda(totais.valPendI)})</span>
        <span style={chip(cor.vermelho)}>{totais.pendL} do sistema sem par ({moeda(totais.valPendL)})</span>
        <span style={chip(cor.cinza)}>{totais.ign} ignoradas</span>
      </div>

      {/* Abas + busca */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
          {abas.map(([k, rot]) => (
            <button key={k} onClick={() => setAba(k)} style={{ ...btnLeve, background: aba === k ? 'var(--color-accent)' : 'var(--color-surface-2)', color: aba === k ? '#fff' : 'var(--color-text)' }}>{rot}</button>
          ))}
        </div>
        <input style={{ ...inp, maxWidth: '260px' }} placeholder="🔎 Buscar texto ou valor" value={busca} onChange={e => setBusca(e.target.value)} />
      </div>

      {/* Tabela: extrato (esquerda) × sistema (direita) */}
      {aba === 'lancar' ? (
        <AbaLancarFinanceiro itens={pendI} categorias={dados.categorias} sugestoes={dados.sugestoes} pendentesLoja={dados.pendentesLoja} mesesFechados={dados.mesesFechados}
          desabilitado={desab} onLancar={lancarNovo} onBaixar={baixarPendente} onLancarVarios={lancarVarios} />
      ) : aba === 'pendentes' ? (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.8rem' }}>
          <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', overflow: 'hidden' }}>
            <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' }}>
                <colgroup>{COL_ITEM.map((w, k) => <col key={k} style={w ? { width: w } : {}} />)}</colgroup>
                <thead><tr><th style={th} /><th style={th}>Data</th><th style={th}>Extrato do banco — {pendI.length} sem par</th><th style={{ ...th, textAlign: 'right' }}>Valor</th></tr></thead>
                <tbody>
                  {pendI.length === 0 && <tr><td style={{ ...td, textAlign: 'center', color: 'var(--color-text-muted)' }} colSpan={4}>Nada pendente aqui. 🎉</td></tr>}
                  {pendI.map(i => (
                    <tr key={i.id} style={{ background: selI.has(i.id) ? `${cor.azul}22` : 'transparent', cursor: desab ? 'default' : 'pointer' }} onClick={desab ? undefined : () => toggle(setSelI)(i.id)}>
                      <td style={td}><Chk marcado={selI.has(i.id)} onChange={() => {}} desabilitado={desab} /></td>
                      <td style={{ ...td, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}><div style={lin}>{dataBR(i.data)}</div></td>
                      <td style={td} title={i.descricao}><div style={lin}>{i.descricao}</div></td>
                      <td style={{ ...td, textAlign: 'right' }}><div style={lin}><Valor v={Number(i.valor)} /></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', overflow: 'hidden' }}>
            <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' }}>
                <colgroup>{COL_LANC.map((w, k) => <col key={k} style={w ? { width: w } : {}} />)}</colgroup>
                <thead><tr><th style={th} /><th style={th}>Data</th><th style={th}>Sistema — {pendL.length} sem par</th><th style={th}>Categoria</th><th style={{ ...th, textAlign: 'right' }}>Valor</th></tr></thead>
                <tbody>
                  {pendL.length === 0 && <tr><td style={{ ...td, textAlign: 'center', color: 'var(--color-text-muted)' }} colSpan={5}>Nada pendente aqui. 🎉</td></tr>}
                  {pendL.map(l => (
                    <tr key={l.id} style={{ background: selL.has(l.id) ? `${cor.azul}22` : 'transparent', cursor: desab ? 'default' : 'pointer' }} onClick={desab ? undefined : () => toggle(setSelL)(l.id)}>
                      <td style={td}><Chk marcado={selL.has(l.id)} onChange={() => {}} desabilitado={desab} /></td>
                      <td style={{ ...td, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}><div style={lin}>{dataBR(l.data)}</div></td>
                      <td style={td} title={`${l.descricao} ${l.observacoes}`}><div style={lin}>{descLanc(l)}</div></td>
                      <td style={{ ...td, color: 'var(--color-text-muted)' }}><div style={lin}>{l.categoria}</div></td>
                      <td style={{ ...td, textAlign: 'right' }}><div style={lin}><Valor v={l.valorAssinado} /></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', overflow: 'hidden' }}>
          <div style={{ maxHeight: '64vh', overflow: 'auto' }}>
            <table style={{ width: '100%', minWidth: '1120px', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' }}>
              <colgroup>
                {COL_ITEM.map((w, k) => <col key={`a${k}`} style={w ? { width: w } : {}} />)}
                <col style={{ width: 132 }} />
                {COL_LANC.map((w, k) => <col key={`b${k}`} style={w ? { width: w } : {}} />)}
              </colgroup>
              <thead>
                <tr>
                  <th style={th} /><th style={th}>Data</th><th style={th}>Extrato do banco ({nomeBanco(c.banco)})</th><th style={{ ...th, textAlign: 'right' }}>Valor</th>
                  <th style={{ ...th, textAlign: 'center', ...divisor }}>Situação</th>
                  <th style={{ ...th, ...divisor }} /><th style={th}>Data</th><th style={th}>Sistema (lançamentos)</th><th style={th}>Categoria</th><th style={{ ...th, textAlign: 'right' }}>Valor</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.length === 0 && <tr><td style={{ ...td, textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.2rem' }} colSpan={10}>Nenhum registro nesta visão.</td></tr>}
                {visiveis.map((r, idx) => {
                  const marcavelI = r.tipo === 'item', marcavelL = r.tipo === 'lanc';
                  const selRow = (marcavelI && selI.has(r.its[0].id)) || (marcavelL && selL.has(r.ls[0].id));
                  const fundoLinha = selRow ? `${cor.azul}22` : fundo[r.tipo];
                  const tdL = { ...td, background: fundoLinha };
                  const aoClicar = desab ? undefined : marcavelI ? () => toggle(setSelI)(r.its[0].id) : marcavelL ? () => toggle(setSelL)(r.ls[0].id) : undefined;
                  return (
                    <tr key={`${r.tipo}-${r.g?.grupo || r.its[0]?.id || r.ls[0]?.id}-${idx}`} onClick={aoClicar} style={{ cursor: aoClicar ? 'pointer' : 'default' }}>
                      {r.its.length ? (<>
                        <td style={{ ...tdL, borderLeft: `3px solid ${borda[r.tipo]}` }}>{marcavelI ? <Chk marcado={selI.has(r.its[0].id)} onChange={() => {}} desabilitado={desab} /> : <div style={linChk} />}</td>
                        <td style={{ ...tdL, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}><Pilha lista={r.its} style={lin} render={i => dataBR(i.data)} /></td>
                        <td style={{ ...tdL, opacity: r.tipo === 'ign' ? 0.6 : 1 }}><Pilha lista={r.its} style={lin} render={i => <span title={i.descricao}>{i.descricao}{i.ignorado && i.motivo_ignorar ? ` · ${i.motivo_ignorar}` : ''}</span>} /></td>
                        <td style={{ ...tdL, textAlign: 'right' }}><Pilha lista={r.its} style={lin} render={i => <Valor v={Number(i.valor)} />} /></td>
                      </>) : (
                        <td style={{ ...tdL, borderLeft: `3px solid ${borda[r.tipo]}`, color: 'var(--color-text-muted)', textAlign: 'center', fontStyle: 'italic' }} colSpan={4}><div style={lin}>— sem lançamento no extrato —</div></td>
                      )}
                      <td style={{ ...tdL, ...divisor, textAlign: 'center' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem', padding: '0.15rem 0' }}>{statusCentro(r)}</div>
                      </td>
                      {r.ls.length ? (<>
                        <td style={{ ...tdL, ...divisor }}>{marcavelL ? <Chk marcado={selL.has(r.ls[0].id)} onChange={() => {}} desabilitado={desab} /> : <div style={linChk} />}</td>
                        <td style={{ ...tdL, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}><Pilha lista={r.ls} style={lin} render={l => dataBR(l.data)} /></td>
                        <td style={tdL}><Pilha lista={r.ls} style={lin} render={l => <span title={`${l.descricao} ${l.observacoes}`}>{descLanc(l)}</span>} /></td>
                        <td style={{ ...tdL, color: 'var(--color-text-muted)' }}><Pilha lista={r.ls} style={lin} render={l => l.categoria} /></td>
                        <td style={{ ...tdL, textAlign: 'right' }}><Pilha lista={r.ls} style={lin} render={l => <Valor v={l.valorAssinado} />} /></td>
                      </>) : (
                        <td style={{ ...tdL, ...divisor, color: 'var(--color-text-muted)', textAlign: 'center', fontStyle: 'italic' }} colSpan={5}><div style={lin}>— sem lançamento no sistema —</div></td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {!finalizada && <div style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)' }}>Para juntar manualmente: marque a(s) linha(s) do extrato e a(s) do sistema (aba "Todos" ou "Pendentes") e use a barra que aparece embaixo.</div>}

      {/* Barra de vínculo manual */}
      {!finalizada && (selI.size + selL.size > 0) && (
        <div style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: '1rem', zIndex: 40, background: 'var(--color-surface)', border: '1px solid var(--color-accent)', borderRadius: 'var(--radius-xl)', padding: '0.7rem 1rem', boxShadow: '0 12px 40px rgba(0,0,0,0.45)', color: 'var(--color-text)', display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap', maxWidth: '95vw' }}>
          <span style={{ fontSize: '0.82rem' }}>Extrato: <b>{selI.size}</b> = <b>{moeda(somaI)}</b></span>
          <span style={{ fontSize: '0.82rem' }}>Sistema: <b>{selL.size}</b> = <b>{moeda(somaL)}</b></span>
          <span style={{ fontSize: '0.82rem', color: selI.size && selL.size ? (centavos(diferenca) === 0 ? cor.verde : cor.vermelho) : 'var(--color-text-muted)', fontWeight: 800 }}>Diferença {moeda(diferenca)}</span>
          <button style={btn(cor.verde, !selI.size || !selL.size || ocupado)} disabled={!selI.size || !selL.size || ocupado} onClick={acaoVincular}>🔗 Vincular</button>
          <button style={btn(cor.cinza, !selI.size || ocupado)} disabled={!selI.size || ocupado} onClick={abrirIgnorar}>🚫 Ignorar extrato</button>
          <button style={btnLeve} onClick={limparSel}>Limpar</button>
        </div>
      )}

      {/* Ignorar */}
      <ModalBase aberto={modalIgnorar} onFechar={() => setModalIgnorar(false)} titulo={`🚫 Ignorar ${selI.size} linha(s) do extrato`} tamanho="lg">
        <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
          <div><label style={lab}>Motivo</label>
            <select style={inp} value={motivo} onChange={e => setMotivo(e.target.value)}>
              {['Tarifa bancária', 'Aplicação/resgate automático', 'Juros / IOF', 'Movimento fora do financeiro da Loja', 'Outro'].map(m => <option key={m}>{m}</option>)}
            </select></div>
          <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem' }}>
            <input type="checkbox" checked={regraSempre} onChange={e => setRegraSempre(e.target.checked)} /> Ignorar sempre (nas próximas importações do {nomeBanco(c.banco)}) linhas com este trecho:
          </label>
          {regraSempre && <input style={inp} value={regraTexto} onChange={e => setRegraTexto(e.target.value)} placeholder="trecho da descrição" />}
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
            <button style={btnLeve} onClick={() => setModalIgnorar(false)}>Cancelar</button>
            <button style={btn(cor.cinza, ocupado)} disabled={ocupado} onClick={confirmarIgnorar}>Ignorar</button>
          </div>
        </div>
      </ModalBase>

      {/* Finalizar */}
      <ModalBase aberto={modalFinalizar} onFechar={() => setModalFinalizar(false)} titulo="✅ Finalizar conciliação" tamanho="lg">
        <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem', fontSize: '0.88rem', color: 'var(--color-text)' }}>
          <div>✔ {totais.conc} conferidos · ? {totais.sug} sugestões não aceitas · 🚫 {totais.ign} ignoradas</div>
          <div style={{ color: (totais.pendI + totais.pendL) ? cor.vermelho : cor.verde }}>
            {totais.pendI} linha(s) do extrato sem par ({moeda(totais.valPendI)}) e {totais.pendL} lançamento(s) do sistema sem par ({moeda(totais.valPendL)}).
          </div>
          {(totais.pendI + totais.pendL) > 0 && <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>Dá para finalizar com pendências; elas ficam registradas e você pode reabrir depois.</div>}
          <div><label style={lab}>Observações (opcional)</label><textarea style={inp} rows={3} value={obs} onChange={e => setObs(e.target.value)} /></div>
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
            <button style={btnLeve} onClick={() => setModalFinalizar(false)}>Cancelar</button>
            <button style={btn(cor.verde, ocupado)} disabled={ocupado} onClick={confirmarFinalizar}>Finalizar</button>
          </div>
        </div>
      </ModalBase>
    </div>
  );
}
