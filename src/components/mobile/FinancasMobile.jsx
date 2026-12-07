import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../supabaseClient';
import { ehAjusteInternoTronco } from '../financeiro/utils/ajusteTronco';

// 🏦 Finanças da Loja — versão celular (somente consulta)
// Mesmas regras de cálculo do PC (FinancasLoja.jsx / ModalResumoIrmaos.jsx).

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MESES_CURTO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const SITUACOES_ATIVAS = ['regular', 'licenciado'];

const num = (v) => parseFloat(v) || 0;
const ehTronco = (l) => !!l.categorias_financeiras?.nome?.toLowerCase().includes('tronco');

const nomeCurto = (nome) => {
  if (!nome) return '';
  const p = nome.trim().split(/\s+/);
  if (p.length <= 2) return nome;
  if (['de', 'da', 'do', 'dos', 'das'].includes(p[1].toLowerCase())) return `${p[0]} ${p[p.length - 1]}`;
  return `${p[0]} ${p[1]}`;
};

// Busca todas as páginas (limite de 1000 linhas do Supabase)
async function buscarTudo(montarQuery) {
  let tudo = [];
  let inicio = 0;
  const tamanho = 1000;
  while (true) {
    const { data, error } = await montarQuery().range(inicio, inicio + tamanho - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    tudo = tudo.concat(data);
    if (data.length < tamanho) break;
    inicio += tamanho;
  }
  return tudo;
}

// ── Regras do PC ──────────────────────────────────────────────────────────
function calcularResumo(lancamentos, saldoAnterior, caixaFisico) {
  const receitasBancarias = lancamentos
    .filter(l => {
      const isTroncoDeposito = ehTronco(l) && l.eh_transferencia_interna === true && l.categorias_financeiras?.tipo === 'receita';
      if (isTroncoDeposito) return true;
      return l.categorias_financeiras?.tipo === 'receita' && l.status === 'pago' &&
        l.tipo_pagamento !== 'compensacao' && l.tipo_pagamento !== 'dinheiro' && !l.eh_transferencia_interna;
    })
    .reduce((s, l) => s + num(l.valor), 0);

  const receitasDinheiro = lancamentos
    .filter(l => l.categorias_financeiras?.tipo === 'receita' && l.status === 'pago' &&
      l.tipo_pagamento === 'dinheiro' && !l.eh_transferencia_interna && !ehTronco(l))
    .reduce((s, l) => s + num(l.valor), 0);

  const depositos = lancamentos
    .filter(l => l.categorias_financeiras?.tipo === 'receita' && l.status === 'pago' &&
      l.eh_transferencia_interna === true && !ehTronco(l))
    .reduce((s, l) => s + num(l.valor), 0);

  const despesasBancarias = lancamentos
    .filter(l => {
      if (ehTronco(l) && l.tipo_pagamento === 'dinheiro') return false;
      if (ehAjusteInternoTronco(l)) return false;
      return l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pago' &&
        l.tipo_pagamento !== 'compensacao' && l.tipo_pagamento !== 'dinheiro' && !l.eh_transferencia_interna;
    })
    .reduce((s, l) => s + num(l.valor), 0);

  const despesasDinheiro = lancamentos
    .filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pago' &&
      l.tipo_pagamento === 'dinheiro' && l.eh_transferencia_interna === false && !ehTronco(l))
    .reduce((s, l) => s + num(l.valor), 0);

  const receitas = receitasBancarias + receitasDinheiro;
  const despesas = despesasBancarias + despesasDinheiro;

  const receitasPendentes = lancamentos
    .filter(l => l.categorias_financeiras?.tipo === 'receita' && l.status === 'pendente' && !l.eh_transferencia_interna)
    .reduce((s, l) => s + num(l.valor), 0);
  const despesasPendentes = lancamentos
    .filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pendente' && !l.eh_transferencia_interna)
    .reduce((s, l) => s + num(l.valor), 0);

  const saldoBancario = saldoAnterior + receitasBancarias + depositos - despesasBancarias;
  return {
    receitas, despesas, saldoPeriodo: receitas - despesas,
    saldoBancario, caixaFisico, saldoTotal: saldoBancario + caixaFisico,
    receitasPendentes, despesasPendentes,
  };
}

async function carregarLancamentosPeriodo(mes, ano) {
  return buscarTudo(() => {
    let q = supabase
      .from('lancamentos_loja')
      .select('id, valor, status, tipo_pagamento, data_pagamento, data_vencimento, eh_transferencia_interna, categorias_financeiras(nome, tipo)');
    if (ano > 0) {
      const ini = mes > 0 ? `${ano}-${String(mes).padStart(2, '0')}-01` : `${ano}-01-01`;
      const fim = mes > 0 ? `${ano}-${String(mes).padStart(2, '0')}-${new Date(ano, mes, 0).getDate()}` : `${ano}-12-31`;
      q = q.or(`and(status.eq.pago,data_pagamento.gte.${ini},data_pagamento.lte.${fim}),and(status.eq.pendente,data_vencimento.gte.${ini},data_vencimento.lte.${fim})`);
    }
    return q;
  });
}

async function carregarAnosDisponiveis() {
  const data = await buscarTudo(() => supabase.from('lancamentos_loja').select('data_pagamento, data_vencimento, status'));
  const anos = new Set();
  data.forEach(l => {
    const ref = l.status === 'pago' ? l.data_pagamento : l.data_vencimento;
    if (ref) anos.add(parseInt(ref.substring(0, 4), 10));
  });
  return [...anos].sort((x, y) => y - x);
}

async function carregarSaldoAnterior(mes, ano) {
  if (!(ano > 0)) return 0;
  const limite = mes > 0 ? `${ano}-${String(mes).padStart(2, '0')}-01` : `${ano}-01-01`;
  const data = await buscarTudo(() => supabase
    .from('lancamentos_loja')
    .select('valor, tipo_pagamento, eh_transferencia_interna, categorias_financeiras(tipo, nome)')
    .eq('status', 'pago')
    .lt('data_pagamento', limite));
  const rec = data.filter(l => l.categorias_financeiras?.tipo === 'receita' && l.tipo_pagamento !== 'compensacao' &&
    l.tipo_pagamento !== 'dinheiro' && !l.eh_transferencia_interna).reduce((s, l) => s + num(l.valor), 0);
  const dep = data.filter(l => l.categorias_financeiras?.tipo === 'receita' && l.eh_transferencia_interna === true)
    .reduce((s, l) => s + num(l.valor), 0);
  const desp = data.filter(l => !ehAjusteInternoTronco(l) && l.categorias_financeiras?.tipo === 'despesa' &&
    l.tipo_pagamento !== 'compensacao' && l.tipo_pagamento !== 'dinheiro' && !l.eh_transferencia_interna)
    .reduce((s, l) => s + num(l.valor), 0);
  return rec + dep - desp;
}

async function carregarCaixaFisico() {
  const data = await buscarTudo(() => supabase
    .from('lancamentos_loja')
    .select('valor, tipo_pagamento, eh_transferencia_interna, categorias_financeiras(tipo, nome)')
    .eq('status', 'pago'));
  const recebido = data.filter(l => l.categorias_financeiras?.tipo === 'receita' && l.tipo_pagamento === 'dinheiro' &&
    !l.eh_transferencia_interna && !ehTronco(l)).reduce((s, l) => s + num(l.valor), 0);
  const sangrias = data.filter(l => l.eh_transferencia_interna === true && l.categorias_financeiras?.tipo === 'despesa' && !ehTronco(l))
    .reduce((s, l) => s + num(l.valor), 0);
  const despDinheiro = data.filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.tipo_pagamento === 'dinheiro' &&
    l.eh_transferencia_interna === false && !ehTronco(l)).reduce((s, l) => s + num(l.valor), 0);
  return recebido - sangrias - despDinheiro;
}

async function carregarTronco() {
  const { data: catReceita } = await supabase.from('categorias_financeiras').select('id').ilike('nome', 'Tronco de Solidariedade').maybeSingle();
  const { data: catPai } = await supabase.from('categorias_financeiras').select('id').ilike('nome', 'Tronco Saida').maybeSingle();
  const ids = [];
  if (catReceita?.id) ids.push(catReceita.id);
  if (catPai?.id) {
    ids.push(catPai.id);
    const { data: filhas } = await supabase.from('categorias_financeiras').select('id').eq('categoria_pai_id', catPai.id);
    (filhas || []).forEach(f => ids.push(f.id));
  }
  if (ids.length === 0) return { banco: 0, especie: 0, total: 0 };
  const lista = await buscarTudo(() => supabase
    .from('lancamentos_loja')
    .select('valor, tipo_pagamento, eh_transferencia_interna, categorias_financeiras(tipo)')
    .in('categoria_id', ids)
    .eq('status', 'pago'));
  const soma = (f) => lista.filter(f).reduce((s, l) => s + num(l.valor), 0);
  const banco = soma(l => l.categorias_financeiras?.tipo === 'receita' && l.tipo_pagamento !== 'dinheiro')
    - soma(l => l.categorias_financeiras?.tipo === 'despesa' && l.tipo_pagamento !== 'dinheiro' && !l.eh_transferencia_interna);
  const especie = soma(l => l.categorias_financeiras?.tipo === 'receita' && l.tipo_pagamento === 'dinheiro' && !l.eh_transferencia_interna)
    - soma(l => l.categorias_financeiras?.tipo === 'despesa' && l.tipo_pagamento === 'dinheiro');
  return { banco, especie, total: banco + especie };
}

// ── UI ────────────────────────────────────────────────────────────────────
const card = { background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', padding: '0.7rem 0.8rem' };
const rotulo = { fontSize: '0.74rem', color: 'var(--color-text-muted)', margin: 0, fontWeight: 600 };
const valorEst = (cor) => ({ fontSize: '1.15rem', fontWeight: 800, margin: '0.15rem 0 0', color: cor || 'var(--color-text)' });
const nota = { fontSize: '0.68rem', color: 'var(--color-text-muted)', margin: '0.15rem 0 0' };
const secao = { fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '1rem 0.15rem 0.4rem' };
const grade2 = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem' };

const chip = (ativo) => ({
  flexShrink: 0, padding: '0.45rem 0.8rem', borderRadius: '999px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
  border: `1px solid ${ativo ? 'var(--color-accent)' : 'var(--color-border)'}`,
  background: ativo ? 'var(--color-accent)' : 'var(--color-surface-2)',
  color: ativo ? '#fff' : 'var(--color-text)',
});
const selecao = { width: '100%', padding: '0.55rem 0.6rem', fontSize: '0.88rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)' };
const linhaChips = { display: 'flex', gap: '0.4rem', overflowX: 'auto', paddingBottom: '0.35rem', marginBottom: '0.35rem' };

export default function FinancasMobile() {
  const hoje = new Date();
  const [aba, setAba] = useState('geral');
  const [mostrar, setMostrar] = useState(false);
  const [mes, setMes] = useState(hoje.getMonth() + 1);
  const [ano, setAno] = useState(hoje.getFullYear());
  const [modo, setModo] = useState('mes'); // 'todos' | 'ano' | 'mes'
  const [anosGeral, setAnosGeral] = useState([]);

  const [resumo, setResumo] = useState(null);
  const [saldoAnterior, setSaldoAnterior] = useState(0);
  const [tronco, setTronco] = useState({ banco: 0, especie: 0, total: 0 });
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  const brl = (v) => (mostrar ? 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'R$ ••••••');
  const corSaldo = (v) => (v >= 0 ? undefined : '#ef4444');

  // Caixa físico e Tronco: histórico completo, não dependem do mês
  const [caixa, setCaixa] = useState(0);
  useEffect(() => {
    let vivo = true;
    Promise.all([carregarCaixaFisico(), carregarTronco()])
      .then(([c, t]) => { if (vivo) { setCaixa(c); setTronco(t); } })
      .catch(() => { /* resumo mostra o erro se for o caso */ });
    carregarAnosDisponiveis().then(a => { if (vivo) setAnosGeral(a); }).catch(() => {});
    return () => { vivo = false; };
  }, []);

  useEffect(() => {
    let vivo = true;
    setCarregando(true); setErro('');
    const mesEf = modo === 'mes' ? mes : 0;
    const anoEf = modo === 'todos' ? 0 : ano;
    Promise.all([carregarLancamentosPeriodo(mesEf, anoEf), carregarSaldoAnterior(mesEf, anoEf)])
      .then(([lanc, ant]) => { if (vivo) { setSaldoAnterior(ant); setResumo({ lanc }); } })
      .catch((e) => { if (vivo) setErro('Não foi possível carregar o financeiro. ' + (e?.message || '')); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [modo, mes, ano]);

  const r = useMemo(() => (resumo ? calcularResumo(resumo.lanc, saldoAnterior, caixa) : null), [resumo, saldoAnterior, caixa]);

  const mudarMes = (d) => {
    let m = mes + d, a = ano;
    if (m < 1) { m = 12; a -= 1; }
    if (m > 12) { m = 1; a += 1; }
    setMes(m); setAno(a);
  };

  // ── Irmãos por mês/ano ──
  const [irmaosLanc, setIrmaosLanc] = useState(null);
  const [irmaosMap, setIrmaosMap] = useState({});
  const [anoI, setAnoI] = useState('todos');
  const [mesI, setMesI] = useState('todos');
  const [filtroI, setFiltroI] = useState('todos');
  const [aberto, setAberto] = useState(null);
  const [erroI, setErroI] = useState('');

  useEffect(() => {
    if ((aba !== 'irmaos' && aba !== 'devedores') || irmaosLanc) return;
    let vivo = true;
    (async () => {
      try {
        const { data: ir } = await supabase.from('irmaos').select('id, nome, situacao').order('nome');
        const mapa = {}; (ir || []).forEach(i => { mapa[i.id] = i; });
        const lista = await buscarTudo(() => supabase
          .from('lancamentos_loja')
          .select('origem_irmao_id, valor, status, tipo, data_vencimento, categorias_financeiras(tipo)')
          .eq('origem_tipo', 'Irmao')
          .not('origem_irmao_id', 'is', null));
        if (vivo) { setIrmaosMap(mapa); setIrmaosLanc(lista); }
      } catch (e) { if (vivo) setErroI('Não foi possível carregar os irmãos. ' + (e?.message || '')); }
    })();
    return () => { vivo = false; };
  }, [aba, irmaosLanc]);

  const anosDisp = useMemo(() => (irmaosLanc
    ? [...new Set(irmaosLanc.map(l => l.data_vencimento?.substring(0, 4)).filter(Boolean))].sort((a, b) => b - a)
    : []), [irmaosLanc]);

  const mesesDisp = useMemo(() => (irmaosLanc && anoI !== 'todos'
    ? [...new Set(irmaosLanc
      .filter(l => l.data_vencimento?.startsWith(anoI))
      .map(l => l.data_vencimento.substring(5, 7)))].sort()
    : []), [irmaosLanc, anoI]);

  const linhas = useMemo(() => {
    if (!irmaosLanc) return [];
    const porIrmao = {};
    irmaosLanc.forEach(l => {
      // O filtro vale para todos os lançamentos (pagos e pendentes), pelo vencimento.
      const ref = l.data_vencimento;
      if (anoI !== 'todos' && !ref?.startsWith(anoI)) return;
      if (mesI !== 'todos' && ref?.substring(5, 7) !== mesI) return;
      const id = l.origem_irmao_id;
      const ir = irmaosMap[id];
      if (!porIrmao[id]) porIrmao[id] = { id, nome: ir?.nome || `Irmão #${id}`, situacao: (ir?.situacao || '').toLowerCase(), totD: 0, totR: 0, pendD: 0, pendR: 0 };
      const v = num(l.valor);
      const tipo = l.categorias_financeiras?.tipo || l.tipo;
      if (tipo === 'despesa') { porIrmao[id].totD += v; if (l.status === 'pendente') porIrmao[id].pendD += v; }
      else if (tipo === 'receita') { porIrmao[id].totR += v; if (l.status === 'pendente') porIrmao[id].pendR += v; }
    });
    return Object.values(porIrmao)
      .filter(i => SITUACOES_ATIVAS.includes(i.situacao) && (i.totD > 0 || i.totR > 0))
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [irmaosLanc, irmaosMap, anoI, mesI]);

  // ── Resumo Irmãos (quem deve agora, maior valor primeiro) ──
  const [filtroD, setFiltroD] = useState('mes_venc');
  const [abertoD, setAbertoD] = useState(null);
  const devedores = useMemo(() => {
    if (!irmaosLanc) return [];
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const hojeStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const anoMes = hojeStr.substring(0, 7);
    const mapa = {};
    irmaosLanc.forEach(l => {
      if (l.status !== 'pendente') return;
      const id = l.origem_irmao_id;
      const ir = irmaosMap[id];
      if (!ir || !SITUACOES_ATIVAS.includes((ir.situacao || '').toLowerCase())) return;
      if (!mapa[id]) mapa[id] = { id, nome: ir.nome, venc: 0, mes: 0, fut: 0, lojaDeve: 0 };
      const v = num(l.valor);
      const tipo = l.categorias_financeiras?.tipo || l.tipo;
      const venc = l.data_vencimento || '';
      if (tipo === 'despesa') { mapa[id].lojaDeve += v; return; }
      if (tipo !== 'receita') return;
      if (venc < hojeStr) mapa[id].venc += v;
      else if (venc.substring(0, 7) === anoMes) mapa[id].mes += v;
      else mapa[id].fut += v;
    });
    return Object.values(mapa);
  }, [irmaosLanc, irmaosMap]);
  const valorD = (i) => (filtroD === 'mes' ? i.mes : filtroD === 'mes_venc' ? i.venc + i.mes : i.venc + i.mes + i.fut);
  const listaD = devedores.filter(i => valorD(i) > 0).sort((a, b) => valorD(b) - valorD(a));
  const totalD = listaD.reduce((s, i) => s + valorD(i), 0);
  const rotuloD = filtroD === 'mes' ? 'Devido no mês' : filtroD === 'mes_venc' ? 'Devido (mês + vencidos)' : 'Total devido';

  const devendo = linhas.filter(i => i.pendR > 0);
  const totalDevido = devendo.reduce((s, i) => s + i.pendR, 0);
  const exibidas = filtroI === 'devendo' ? devendo : filtroI === 'emdia' ? linhas.filter(i => i.pendR === 0) : linhas;
  const periodoTxt = anoI === 'todos' ? 'Todo o período' : mesI === 'todos' ? `Ano ${anoI}` : `${MESES[parseInt(mesI, 10) - 1]} / ${anoI}`;

  return (
    <div>
      {/* Abas + olho */}
      <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.7rem' }}>
        {[['geral', '📊 Geral'], ['irmaos', '👥 Irmãos'], ['devedores', '💰 Resumo Irmãos']].map(([k, t]) => (
          <button key={k} onClick={() => setAba(k)}
            style={{ ...chip(aba === k), flex: k === 'devedores' ? 1.6 : 1, borderRadius: 'var(--radius-lg)', padding: '0.45rem 0.3rem', fontSize: '0.74rem', whiteSpace: 'nowrap' }}>{t}</button>
        ))}
        <button onClick={() => setMostrar(!mostrar)} aria-label="Mostrar ou ocultar valores"
          style={{ ...chip(false), borderRadius: 'var(--radius-lg)', minWidth: '2.8rem', fontSize: '1rem' }}>{mostrar ? '🙈' : '👁️'}</button>
      </div>

      {aba === 'geral' && (
        <>
          <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.5rem' }}>
            {[['todos', 'Tudo'], ['ano', 'Por ano'], ['mes', 'Mês / ano']].map(([k, t]) => (
              <button key={k} onClick={() => setModo(k)} style={{ ...chip(modo === k), flex: 1, borderRadius: 'var(--radius-lg)' }}>{t}</button>
            ))}
          </div>

          {modo === 'ano' && (
            <select value={ano} onChange={e => setAno(parseInt(e.target.value, 10))} style={{ ...selecao, marginBottom: '0.3rem' }}>
              {[...new Set([...anosGeral, ano])].sort((x, y) => y - x).map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          )}

          {modo === 'mes' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem' }}>
              <button onClick={() => mudarMes(-1)} style={{ ...chip(false), borderRadius: 'var(--radius-lg)', minWidth: '2.8rem', fontSize: '1rem' }} aria-label="Mês anterior">‹</button>
              <div style={{ ...card, flex: 1, textAlign: 'center', padding: '0.5rem' }}>
                <span style={{ fontSize: '0.95rem', fontWeight: 800 }}>{MESES[mes - 1]} / {ano}</span>
              </div>
              <button onClick={() => mudarMes(1)} style={{ ...chip(false), borderRadius: 'var(--radius-lg)', minWidth: '2.8rem', fontSize: '1rem' }} aria-label="Próximo mês">›</button>
            </div>
          )}

          {erro && <p style={{ color: '#ef4444', fontSize: '0.85rem', textAlign: 'center' }}>{erro}</p>}
          {carregando && !r && <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '2rem 0' }}>Carregando…</p>}

          {r && (
            <div style={{ opacity: carregando ? 0.55 : 1, transition: 'opacity .15s' }}>
              <p style={secao}>Período</p>
              <div style={grade2}>
                <div style={card}><p style={{ ...rotulo, color: '#10b981' }}>📈 Receitas pagas</p><p style={valorEst('#10b981')}>{brl(r.receitas)}</p><p style={nota}>Total recebido</p></div>
                <div style={card}><p style={{ ...rotulo, color: '#ef4444' }}>📉 Despesas pagas</p><p style={valorEst('#ef4444')}>{brl(r.despesas)}</p><p style={nota}>Total pago</p></div>
                <div style={card}><p style={{ ...rotulo, color: '#06b6d4' }}>📊 Saldo do período</p><p style={valorEst(r.saldoPeriodo >= 0 ? '#06b6d4' : '#ef4444')}>{brl(r.saldoPeriodo)}</p><p style={nota}>Receitas − despesas</p></div>
                <div style={card}><p style={{ ...rotulo, color: '#8b5cf6' }}>💰 Saldo anterior</p><p style={valorEst(saldoAnterior >= 0 ? '#8b5cf6' : '#ef4444')}>{brl(saldoAnterior)}</p><p style={nota}>{modo === 'mes' ? `Antes de ${MESES_CURTO[mes - 1]}/${ano}` : modo === 'ano' ? `Antes de ${ano}` : 'Período base'}</p></div>
              </div>

              <p style={secao}>Saldos atuais</p>
              <div style={grade2}>
                <div style={card}><p style={{ ...rotulo, color: '#0ea5e9' }}>🏦 Saldo bancário</p><p style={valorEst(r.saldoBancario >= 0 ? '#0ea5e9' : '#ef4444')}>{brl(r.saldoBancario)}</p><p style={nota}>PIX, transf., cartão</p></div>
                <div style={card}><p style={{ ...rotulo, color: '#10b981' }}>💵 Caixa físico</p><p style={valorEst('#10b981')}>{brl(r.caixaFisico)}</p><p style={nota}>Dinheiro não depositado</p></div>
              </div>
              <div style={{ ...card, marginTop: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div><p style={{ ...rotulo, color: 'var(--color-accent)' }}>💎 Saldo total</p><p style={nota}>Bancário + caixa</p></div>
                <p style={{ ...valorEst(r.saldoTotal >= 0 ? 'var(--color-accent)' : '#ef4444'), margin: 0 }}>{brl(r.saldoTotal)}</p>
              </div>

              <p style={secao}>Pendências do período</p>
              <div style={grade2}>
                <div style={card}><p style={{ ...rotulo, color: '#f59e0b' }}>⏳ A receber</p><p style={valorEst('#f59e0b')}>{brl(r.receitasPendentes)}</p><p style={nota}>Pendentes</p></div>
                <div style={card}><p style={rotulo}>⏰ A pagar</p><p style={valorEst()}>{brl(r.despesasPendentes)}</p><p style={nota}>Pendentes</p></div>
              </div>

              <p style={secao}>Tronco de Solidariedade</p>
              <div style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '0.55rem', borderBottom: '1px solid var(--color-border)' }}>
                  <p style={rotulo}>💰 Saldo acumulado</p>
                  <p style={{ ...valorEst(tronco.total >= 0 ? undefined : '#ef4444'), margin: 0 }}>{brl(tronco.total)}</p>
                </div>
                <div style={{ ...grade2, marginTop: '0.55rem' }}>
                  <div><p style={rotulo}>🏦 Banco</p><p style={{ ...valorEst(tronco.banco >= 0 ? 'var(--color-accent)' : '#ef4444'), fontSize: '1rem' }}>{brl(tronco.banco)}</p></div>
                  <div><p style={rotulo}>💵 Espécie</p><p style={{ ...valorEst(tronco.especie >= 0 ? '#10b981' : '#ef4444'), fontSize: '1rem' }}>{brl(tronco.especie)}</p></div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {aba === 'irmaos' && (
        <>
          {erroI && <p style={{ color: '#ef4444', fontSize: '0.85rem', textAlign: 'center' }}>{erroI}</p>}
          {!irmaosLanc && !erroI && <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '2rem 0' }}>Carregando…</p>}

          {irmaosLanc && (
            <>
              <div style={{ ...grade2, marginBottom: '0.4rem' }}>
                <div>
                  <p style={{ ...rotulo, margin: '0 0.15rem 0.25rem' }}>Ano</p>
                  <select value={anoI} onChange={e => { setAnoI(e.target.value); setMesI('todos'); setAberto(null); }} style={selecao}>
                    <option value="todos">Todos os anos</option>
                    {anosDisp.map(a => <option key={a} value={a}>{a}</option>)}
                  </select>
                </div>
                <div>
                  <p style={{ ...rotulo, margin: '0 0.15rem 0.25rem' }}>Mês</p>
                  <select value={mesI} onChange={e => { setMesI(e.target.value); setAberto(null); }} disabled={anoI === 'todos'}
                    style={{ ...selecao, opacity: anoI === 'todos' ? 0.5 : 1 }}>
                    <option value="todos">Ano todo</option>
                    {mesesDisp.map(m => <option key={m} value={m}>{MESES[parseInt(m, 10) - 1]}</option>)}
                  </select>
                </div>
              </div>

              <p style={{ ...nota, margin: '0.2rem 0.15rem 0.5rem' }}>{periodoTxt}</p>

              <div style={grade2}>
                <div style={card}><p style={{ ...rotulo, color: '#f59e0b' }}>Total devido à Loja</p><p style={valorEst('#f59e0b')}>{brl(totalDevido)}</p></div>
                <div style={card}><p style={rotulo}>Irmãos devendo</p><p style={valorEst()}>{devendo.length} de {linhas.length}</p></div>
              </div>

              <div style={{ display: 'flex', gap: '0.4rem', margin: '0.7rem 0 0.5rem' }}>
                {[['todos', 'Todos'], ['devendo', 'Devendo'], ['emdia', 'Em dia']].map(([k, t]) => (
                  <button key={k} onClick={() => { setFiltroI(k); setAberto(null); }} style={{ ...chip(filtroI === k), flex: 1 }}>{t}</button>
                ))}
              </div>

              {exibidas.length === 0 && <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.5rem 0' }}>Nenhum irmão nesta seleção.</p>}

              {exibidas.map(i => {
                const dev = i.pendR > 0;
                const aberta = aberto === i.id;
                return (
                  <div key={i.id} style={{ ...card, padding: 0, marginBottom: '0.4rem', overflow: 'hidden' }}>
                    <div onClick={() => setAberto(aberta ? null : i.id)}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.65rem 0.8rem', cursor: 'pointer' }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: '0.9rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nomeCurto(i.nome)}</span>
                      {i.situacao === 'licenciado' && <span style={{ fontSize: '0.65rem', fontWeight: 700, padding: '0.1rem 0.45rem', borderRadius: '999px', background: 'var(--color-surface-2)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>Licenciado</span>}
                      <span style={{ fontSize: '0.74rem', fontWeight: 800, padding: '0.15rem 0.55rem', borderRadius: '999px', whiteSpace: 'nowrap',
                        background: dev ? 'rgba(245,158,11,0.15)' : 'rgba(16,185,129,0.15)', color: dev ? '#f59e0b' : '#10b981' }}>
                        {dev ? `Deve ${brl(i.pendR)}` : 'Em dia'}
                      </span>
                      <span style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>{aberta ? '▾' : '▸'}</span>
                    </div>
                    {aberta && (
                      <div style={{ borderTop: '1px solid var(--color-border)', padding: '0.5rem 0.8rem 0.65rem', fontSize: '0.8rem' }}>
                        {[
                          ['Recebido do irmão', i.totR - i.pendR, '#10b981'],
                          ['Valor devido (irmão → Loja)', i.pendR, '#f59e0b'],
                          ['Pago ao irmão', i.totD - i.pendD, undefined],
                          ['Loja deve (Loja → irmão)', i.pendD, '#7c3aed'],
                        ].map(([t, v, c]) => (
                          <div key={t} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.2rem 0' }}>
                            <span style={{ color: 'var(--color-text-muted)' }}>{t}</span>
                            <span style={{ fontWeight: 700, color: c }}>{brl(v)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
      {aba === 'devedores' && (
        <>
          {erroI && <p style={{ color: '#ef4444', fontSize: '0.85rem', textAlign: 'center' }}>{erroI}</p>}
          {!irmaosLanc && !erroI && <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '2rem 0' }}>Carregando…</p>}
          {irmaosLanc && (
            <>
              <p style={{ ...rotulo, margin: '0 0.15rem 0.3rem' }}>Valores pendentes</p>
              <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.6rem' }}>
                {[['mes', 'Mês atual'], ['mes_venc', 'Mês + vencidos'], ['total', 'Total geral']].map(([k, t]) => (
                  <button key={k} onClick={() => { setFiltroD(k); setAbertoD(null); }}
                    style={{ ...chip(filtroD === k), flex: 1, borderRadius: 'var(--radius-lg)', padding: '0.55rem 0.2rem', fontSize: '0.76rem', whiteSpace: 'nowrap' }}>{t}</button>
                ))}
              </div>
              <div style={grade2}>
                <div style={card}><p style={{ ...rotulo, color: '#f59e0b' }}>{rotuloD}</p><p style={valorEst('#f59e0b')}>{brl(totalD)}</p></div>
                <div style={card}><p style={rotulo}>Irmãos devendo</p><p style={valorEst()}>{listaD.length}</p></div>
              </div>
              <p style={{ ...nota, margin: '0.6rem 0.15rem 0.4rem' }}>Ordenado do maior para o menor valor</p>

              {listaD.length === 0 && <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.5rem 0' }}>✅ Nenhum irmão com pendência neste filtro.</p>}

              {listaD.map((i, idx) => {
                const aberta = abertoD === i.id;
                return (
                  <div key={i.id} style={{ ...card, padding: 0, marginBottom: '0.4rem', overflow: 'hidden' }}>
                    <div onClick={() => setAbertoD(aberta ? null : i.id)}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.65rem 0.8rem', cursor: 'pointer' }}>
                      <span style={{ width: '1.4rem', height: '1.4rem', borderRadius: '50%', background: 'var(--color-surface-2)', fontSize: '0.7rem', fontWeight: 700, color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{idx + 1}</span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: '0.9rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nomeCurto(i.nome)}</span>
                      <span style={{ fontSize: '0.9rem', fontWeight: 800, color: '#f59e0b', whiteSpace: 'nowrap' }}>{brl(valorD(i))}</span>
                      <span style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>{aberta ? '▾' : '▸'}</span>
                    </div>
                    {aberta && (
                      <div style={{ borderTop: '1px solid var(--color-border)', padding: '0.5rem 0.8rem 0.65rem', fontSize: '0.8rem' }}>
                        {[['Vencido', i.venc, '#ef4444'], ['Mês atual', i.mes, undefined], ['Futuro', i.fut, undefined], ['Loja deve ao irmão', i.lojaDeve, '#7c3aed']].map(([t, v, c]) => (
                          <div key={t} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.2rem 0' }}>
                            <span style={{ color: 'var(--color-text-muted)' }}>{t}</span>
                            <span style={{ fontWeight: 700, color: c }}>{brl(v)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
    </div>
  );
}
