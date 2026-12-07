import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../supabaseClient';
import { ehAjusteInternoTronco } from '../financeiro/utils/ajusteTronco';

// 🏦 Finanças da Loja — versão celular (somente consulta)
// Mesmas regras de cálculo do PC (FinancasLoja.jsx / ModalResumoIrmaos.jsx).

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MESES_CURTO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const SITUACOES_ATIVAS = ['regular', 'licenciado'];
const QTD_INICIAL = 6; // registros mostrados dentro de cada irmão antes do "Ver mais"

const num = (v) => parseFloat(v) || 0;
const ehTronco = (l) => !!l.categorias_financeiras?.nome?.toLowerCase().includes('tronco');
const dm = (iso) => (iso ? `${iso.substring(8, 10)}/${iso.substring(5, 7)}` : '—');
const hojeLocal = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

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

// ── Regras do PC (despesas) — usadas no card do Geral e na aba Despesas Loja ──
const ehDespesaBancariaPaga = (l) => {
  if (ehTronco(l) && l.tipo_pagamento === 'dinheiro') return false;
  if (ehAjusteInternoTronco(l)) return false;
  return l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pago' &&
    l.tipo_pagamento !== 'compensacao' && l.tipo_pagamento !== 'dinheiro' && !l.eh_transferencia_interna;
};
const ehDespesaDinheiroPaga = (l) =>
  l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pago' &&
  l.tipo_pagamento === 'dinheiro' && l.eh_transferencia_interna === false && !ehTronco(l);
const ehDespesaPaga = (l) => ehDespesaBancariaPaga(l) || ehDespesaDinheiroPaga(l);
const ehDespesaPendente = (l) =>
  l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pendente' && !l.eh_transferencia_interna;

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

  const despesasBancarias = lancamentos.filter(ehDespesaBancariaPaga).reduce((s, l) => s + num(l.valor), 0);
  const despesasDinheiro = lancamentos.filter(ehDespesaDinheiroPaga).reduce((s, l) => s + num(l.valor), 0);

  const receitas = receitasBancarias + receitasDinheiro;
  const despesas = despesasBancarias + despesasDinheiro;

  const receitasPendentes = lancamentos
    .filter(l => l.categorias_financeiras?.tipo === 'receita' && l.status === 'pendente' && !l.eh_transferencia_interna)
    .reduce((s, l) => s + num(l.valor), 0);
  const despesasPendentes = lancamentos.filter(ehDespesaPendente).reduce((s, l) => s + num(l.valor), 0);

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
      .select('id, valor, status, descricao, categoria_id, tipo_pagamento, data_pagamento, data_vencimento, eh_transferencia_interna, categorias_financeiras(nome, tipo)');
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

async function carregarArcoReal() {
  const { data, error } = await supabase.from('arco_real_lancamentos').select('tipo, valor, status');
  if (error) throw error;
  const lista = data || [];
  const receita = lista.filter(l => l.tipo === 'receita' && l.status === 'pago').reduce((s, l) => s + num(l.valor), 0);
  const despesa = lista.filter(l => l.tipo === 'despesa').reduce((s, l) => s + num(l.valor), 0);
  return { receita, despesa, saldo: receita - despesa };
}

// ── UI ────────────────────────────────────────────────────────────────────
const card = { background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', padding: '0.7rem 0.8rem' };
const rotulo = { fontSize: '0.74rem', color: 'var(--color-text-muted)', margin: 0, fontWeight: 600 };
const valorEst = (cor) => ({ fontSize: '1.15rem', fontWeight: 800, margin: '0.15rem 0 0', color: cor || 'var(--color-text)' });
const nota = { fontSize: '0.68rem', color: 'var(--color-text-muted)', margin: '0.15rem 0 0' };
const secao = { fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '1rem 0.15rem 0.4rem' };
const grade2 = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem' };
const separador = { height: '1px', background: 'var(--color-border)', margin: '0.7rem 0' };

const chip = (ativo) => ({
  flexShrink: 0, padding: '0.45rem 0.8rem', borderRadius: '999px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
  border: `1px solid ${ativo ? 'var(--color-accent)' : 'var(--color-border)'}`,
  background: ativo ? 'var(--color-accent)' : 'var(--color-surface-2)',
  color: ativo ? '#fff' : 'var(--color-text)',
});
const botao = (ativo) => ({ ...chip(ativo), flex: 1, borderRadius: 'var(--radius-lg)', padding: '0.55rem 0.3rem', fontSize: '0.78rem', whiteSpace: 'nowrap' });
const selecao = { width: '100%', padding: '0.55rem 0.6rem', fontSize: '0.88rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)' };

// Situação de um lançamento (pago / vencido / pendente / cancelado)
function situacaoDe(l, hojeStr) {
  if (l.status === 'cancelado') return { txt: 'Cancelado', cor: 'var(--color-text-muted)', data: l.data_vencimento };
  if (l.status === 'pago') return { txt: 'Pago', cor: '#10b981', data: l.data_pagamento || l.data_vencimento };
  const vencido = (l.data_vencimento || '') < hojeStr;
  return { txt: vencido ? 'Vencido' : 'Pendente', cor: vencido ? '#ef4444' : '#f59e0b', data: l.data_vencimento };
}

// Registro compacto: título + valor; data - situação
function Registro({ titulo, valor, data, txt, cor, extra, corValor }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', padding: '0.4rem 0', borderTop: '1px solid var(--color-border)' }}>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: '0.84rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{titulo}</p>
        <p style={{ margin: '0.1rem 0 0', fontSize: '0.72rem', color: cor, fontWeight: 600 }}>
          {dm(data)} - {txt}{extra ? <span style={{ color: 'var(--color-text-muted)', fontWeight: 500 }}> · {extra}</span> : null}
        </p>
      </div>
      <span style={{ fontSize: '0.84rem', fontWeight: 800, whiteSpace: 'nowrap', color: corValor }}>{valor}</span>
    </div>
  );
}

// Lista de registros de um irmão, agrupada por mês (mais recente primeiro)
function RegistrosIrmao({ regs, brl, hojeStr }) {
  const [todos, setTodos] = useState(false);
  const ordenados = useMemo(() => [...regs].sort((a, b) => (b.data_vencimento || '').localeCompare(a.data_vencimento || '')), [regs]);
  const visiveis = todos ? ordenados : ordenados.slice(0, QTD_INICIAL);
  if (ordenados.length === 0) return <p style={{ ...nota, padding: '0.4rem 0' }}>Nenhum registro neste filtro.</p>;
  let mesAnterior = '';
  return (
    <div>
      {visiveis.map(l => {
        const mesChave = (l.data_vencimento || '').substring(0, 7);
        const cab = mesChave !== mesAnterior;
        mesAnterior = mesChave;
        const s = situacaoDe(l, hojeStr);
        const tipo = l.categorias_financeiras?.tipo || l.tipo;
        const ehLoja = tipo === 'despesa'; // Loja → irmão
        const parcela = l.parcela_numero && l.parcela_total ? ` · ${l.parcela_numero}/${l.parcela_total}` : '';
        return (
          <React.Fragment key={l.id}>
            {cab && (
              <p style={{ margin: '0.7rem 0 0.1rem', fontSize: '0.8rem', fontWeight: 800 }}>
                {mesChave ? `${MESES[parseInt(mesChave.substring(5, 7), 10) - 1]}/${mesChave.substring(0, 4)}` : 'Sem data'}
              </p>
            )}
            <Registro
              titulo={(l.descricao || 'Lançamento') + parcela}
              valor={brl(l.valor)}
              data={s.data}
              txt={s.txt}
              cor={s.cor}
              extra={ehLoja ? (l.status === 'pago' ? 'Loja pagou a ele' : 'Loja deve a ele') : null}
              corValor={ehLoja ? '#7c3aed' : undefined}
            />
          </React.Fragment>
        );
      })}
      {ordenados.length > QTD_INICIAL && (
        <button onClick={() => setTodos(!todos)} style={{ ...chip(false), width: '100%', marginTop: '0.5rem', borderRadius: 'var(--radius-md)', fontSize: '0.76rem' }}>
          {todos ? 'Mostrar menos' : `Ver mais ${ordenados.length - QTD_INICIAL} registros`}
        </button>
      )}
    </div>
  );
}

export default function FinancasMobile() {
  const hoje = new Date();
  const hojeStr = hojeLocal();
  const [aba, setAba] = useState('geral'); // geral | devedores | irmaos | despesas
  const [mostrar, setMostrar] = useState(false);

  const brl = (v) => (mostrar ? 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'R$ ••••••');

  // ── Geral ──
  const [mes, setMes] = useState(hoje.getMonth() + 1);
  const [ano, setAno] = useState(hoje.getFullYear());
  const [modo, setModo] = useState('mes'); // 'todos' | 'ano' | 'mes'
  const [anosGeral, setAnosGeral] = useState([]);
  const [resumo, setResumo] = useState(null);
  const [saldoAnterior, setSaldoAnterior] = useState(0);
  const [tronco, setTronco] = useState({ banco: 0, especie: 0, total: 0 });
  const [arco, setArco] = useState(null);
  const [caixa, setCaixa] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    Promise.all([carregarCaixaFisico(), carregarTronco()])
      .then(([c, t]) => { if (vivo) { setCaixa(c); setTronco(t); } })
      .catch(() => { /* o resumo mostra o erro se for o caso */ });
    carregarArcoReal().then(a => { if (vivo) setArco(a); }).catch(() => {});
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

  // ── Dados de irmãos (abas Irmãos e Resumo Irmãos) ──
  const [irmaosLanc, setIrmaosLanc] = useState(null);
  const [irmaosMap, setIrmaosMap] = useState({});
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
          .select('*, categorias_financeiras(tipo)')
          .eq('origem_tipo', 'Irmao')
          .not('origem_irmao_id', 'is', null));
        if (vivo) { setIrmaosMap(mapa); setIrmaosLanc(lista); }
      } catch (e) { if (vivo) setErroI('Não foi possível carregar os irmãos. ' + (e?.message || '')); }
    })();
    return () => { vivo = false; };
  }, [aba, irmaosLanc]);

  // ── Aba Irmãos ──
  const [anoI, setAnoI] = useState(String(hoje.getFullYear()));
  const [mesI, setMesI] = useState(String(hoje.getMonth() + 1).padStart(2, '0'));
  const [filtroI, setFiltroI] = useState('todos');
  const [aberto, setAberto] = useState(null);

  const anoAtualStr = String(hoje.getFullYear());
  const mesAtualStr = String(hoje.getMonth() + 1).padStart(2, '0');
  const anosDisp = useMemo(() => (irmaosLanc
    ? [...new Set([anoAtualStr, ...irmaosLanc.map(l => l.data_vencimento?.substring(0, 4)).filter(Boolean)])].sort((a, b) => b - a)
    : []), [irmaosLanc, anoAtualStr]);

  const mesesDisp = useMemo(() => (irmaosLanc && anoI !== 'todos'
    ? [...new Set([
      ...(anoI === anoAtualStr ? [mesAtualStr] : []),
      ...irmaosLanc.filter(l => l.data_vencimento?.startsWith(anoI)).map(l => l.data_vencimento.substring(5, 7)),
    ])].sort()
    : []), [irmaosLanc, anoI, anoAtualStr, mesAtualStr]);

  const linhas = useMemo(() => {
    if (!irmaosLanc) return [];
    const porIrmao = {};
    const fora = {}; // pendências (irmão deve) fora do período escolhido: { id: { ant, fut } }
    irmaosLanc.forEach(l => {
      const ref = l.data_vencimento || '';
      const id = l.origem_irmao_id;
      const tipo = l.categorias_financeiras?.tipo || l.tipo;

      // pendência do irmão fora do período → "anteriores" / "futuras"
      if (l.status === 'pendente' && tipo === 'receita' && anoI !== 'todos' && ref) {
        let antes = false, depois = false;
        if (mesI === 'todos') { antes = ref.substring(0, 4) < anoI; depois = ref.substring(0, 4) > anoI; }
        else { const ym = `${anoI}-${mesI}`; antes = ref.substring(0, 7) < ym; depois = ref.substring(0, 7) > ym; }
        if (antes || depois) {
          if (!fora[id]) fora[id] = { ant: false, fut: false };
          if (antes) fora[id].ant = true;
          if (depois) fora[id].fut = true;
        }
      }

      // O filtro vale para todos os lançamentos (pagos e pendentes), pelo vencimento.
      if (anoI !== 'todos' && !ref.startsWith(anoI)) return;
      if (mesI !== 'todos' && ref.substring(5, 7) !== mesI) return;
      const ir = irmaosMap[id];
      if (!porIrmao[id]) porIrmao[id] = { id, nome: ir?.nome || `Irmão #${id}`, situacao: (ir?.situacao || '').toLowerCase(), totD: 0, totR: 0, pendD: 0, pendR: 0, regs: [] };
      porIrmao[id].regs.push(l);
      const v = num(l.valor);
      if (tipo === 'despesa') { porIrmao[id].totD += v; if (l.status === 'pendente') porIrmao[id].pendD += v; }
      else if (tipo === 'receita') { porIrmao[id].totR += v; if (l.status === 'pendente') porIrmao[id].pendR += v; }
    });
    return Object.values(porIrmao)
      .filter(i => SITUACOES_ATIVAS.includes(i.situacao) && (i.totD > 0 || i.totR > 0))
      .map(i => ({ ...i, fora: fora[i.id] || null }))
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [irmaosLanc, irmaosMap, anoI, mesI]);

  const devendo = linhas.filter(i => i.pendR > 0);
  const totalDevido = devendo.reduce((s, i) => s + i.pendR, 0);
  const exibidas = filtroI === 'devendo' ? devendo : filtroI === 'emdia' ? linhas.filter(i => i.pendR === 0) : linhas;
  const periodoTxt = anoI === 'todos' ? 'Todo o período' : mesI === 'todos' ? `Ano ${anoI}` : `${MESES[parseInt(mesI, 10) - 1]} / ${anoI}`;

  // ── Aba Resumo Irmãos (quem deve agora, maior valor primeiro) ──
  const [filtroD, setFiltroD] = useState('mes_venc');
  const [abertoD, setAbertoD] = useState(null);
  const devedores = useMemo(() => {
    if (!irmaosLanc) return [];
    const anoMes = hojeStr.substring(0, 7);
    const mapa = {};
    irmaosLanc.forEach(l => {
      if (l.status !== 'pendente') return;
      const id = l.origem_irmao_id;
      const ir = irmaosMap[id];
      if (!ir || !SITUACOES_ATIVAS.includes((ir.situacao || '').toLowerCase())) return;
      if (!mapa[id]) mapa[id] = { id, nome: ir.nome, venc: 0, mes: 0, fut: 0, lojaDeve: 0, regs: [] };
      const v = num(l.valor);
      const tipo = l.categorias_financeiras?.tipo || l.tipo;
      const venc = l.data_vencimento || '';
      if (tipo === 'despesa') { mapa[id].lojaDeve += v; mapa[id].regs.push({ ...l, _faixa: 'loja' }); return; }
      if (tipo !== 'receita') return;
      const faixa = venc < hojeStr ? 'venc' : venc.substring(0, 7) === anoMes ? 'mes' : 'fut';
      mapa[id][faixa === 'venc' ? 'venc' : faixa === 'mes' ? 'mes' : 'fut'] += v;
      mapa[id].regs.push({ ...l, _faixa: faixa });
    });
    return Object.values(mapa);
  }, [irmaosLanc, irmaosMap, hojeStr]);
  const valorD = (i) => (filtroD === 'mes' ? i.mes : filtroD === 'mes_venc' ? i.venc + i.mes : i.venc + i.mes + i.fut);
  const listaD = devedores.filter(i => valorD(i) > 0).sort((a, b) => valorD(b) - valorD(a));
  const totalD = listaD.reduce((s, i) => s + valorD(i), 0);
  const rotuloD = filtroD === 'mes' ? 'Devido no mês' : filtroD === 'mes_venc' ? 'Devido (mês + vencidos)' : 'Total devido';

  // ── Aba Despesas Loja ──
  const [tipoD, setTipoD] = useState('pagas'); // pagas | apagar
  const [modoD, setModoD] = useState('mes');
  const [mesD, setMesD] = useState(hoje.getMonth() + 1);
  const [anoD, setAnoD] = useState(hoje.getFullYear());
  const [despLanc, setDespLanc] = useState(null);
  const [categorias, setCategorias] = useState([]);
  const [erroD, setErroD] = useState('');
  const [abCat, setAbCat] = useState(null);
  const [abSub, setAbSub] = useState(null);

  useEffect(() => {
    if (aba !== 'despesas') return;
    let vivo = true;
    setErroD('');
    const mesEf = modoD === 'mes' ? mesD : 0;
    const anoEf = modoD === 'todos' ? 0 : anoD;
    Promise.all([
      carregarLancamentosPeriodo(mesEf, anoEf),
      categorias.length ? Promise.resolve(categorias) : supabase.from('categorias_financeiras').select('id, nome, tipo, categoria_pai_id').then(({ data, error }) => { if (error) throw error; return data || []; }),
    ])
      .then(([lanc, cats]) => { if (vivo) { setDespLanc(lanc); setCategorias(cats); setAbCat(null); setAbSub(null); } })
      .catch((e) => { if (vivo) setErroD('Não foi possível carregar as despesas. ' + (e?.message || '')); });
    return () => { vivo = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba, modoD, mesD, anoD]);

  const mudarMesD = (d) => {
    let m = mesD + d, a = anoD;
    if (m < 1) { m = 12; a -= 1; }
    if (m > 12) { m = 1; a += 1; }
    setMesD(m); setAnoD(a);
  };

  const arvoreDesp = useMemo(() => {
    if (!despLanc) return { total: 0, grupos: [] };
    const porId = {}; categorias.forEach(c => { porId[c.id] = c; });
    const lista = despLanc.filter(tipoD === 'pagas' ? ehDespesaPaga : ehDespesaPendente);
    const raizes = {};
    let total = 0;
    lista.forEach(l => {
      // sobe até a categoria raiz; a subcategoria é o filho direto da raiz no caminho
      let atual = porId[l.categoria_id];
      let sub = null;
      let guarda = 0;
      while (atual?.categoria_pai_id && porId[atual.categoria_pai_id] && guarda++ < 6) {
        sub = atual;
        atual = porId[atual.categoria_pai_id];
      }
      const raiz = atual || { id: 0, nome: l.categorias_financeiras?.nome || 'Sem categoria' };
      const g = raizes[raiz.id] || (raizes[raiz.id] = { id: raiz.id, nome: raiz.nome, total: 0, subs: {} });
      const chaveSub = sub ? sub.id : 0;
      const s = g.subs[chaveSub] || (g.subs[chaveSub] = { id: chaveSub, nome: sub ? sub.nome : 'Sem subcategoria', total: 0, regs: [] });
      const v = num(l.valor);
      g.total += v; s.total += v; total += v;
      s.regs.push(l);
    });
    const grupos = Object.values(raizes).sort((a, b) => b.total - a.total).map(g => ({
      ...g,
      subs: Object.values(g.subs).sort((a, b) => b.total - a.total).map(s => ({
        ...s,
        regs: s.regs.sort((a, b) => ((b.data_pagamento || b.data_vencimento) || '').localeCompare((a.data_pagamento || a.data_vencimento) || '')),
      })),
    }));
    return { total, grupos };
  }, [despLanc, categorias, tipoD]);

  const periodoD = modoD === 'todos' ? 'Todo o período' : modoD === 'ano' ? `Ano ${anoD}` : `${MESES[mesD - 1]} / ${anoD}`;

  const carregandoDados = (v) => v === null;
  const mensagemCarregando = <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '2rem 0' }}>Carregando…</p>;

  return (
    <div>
      {/* Linha 1: Geral · Resumo Irmãos · Ocultar/Visualizar */}
      <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.4rem' }}>
        <button onClick={() => setAba('geral')} style={botao(aba === 'geral')}>📊 Geral</button>
        <button onClick={() => setAba('devedores')} style={{ ...botao(aba === 'devedores'), flex: 1.5 }}>💰 Resumo Irmãos</button>
        <button onClick={() => setMostrar(!mostrar)} aria-label="Mostrar ou ocultar valores" style={{ ...botao(false), flex: 1.3 }}>{mostrar ? '🙈 Ocultar' : '👁️ Visualizar'}</button>
      </div>
      {/* Linha 2: Irmãos · Despesas Loja */}
      <div style={{ display: 'flex', gap: '0.4rem' }}>
        <button onClick={() => setAba('irmaos')} style={botao(aba === 'irmaos')}>👥 Irmãos</button>
        <button onClick={() => setAba('despesas')} style={botao(aba === 'despesas')}>🧾 Despesas Loja</button>
      </div>

      <div style={separador} />

      {/* ───────────── GERAL ───────────── */}
      {aba === 'geral' && (
        <>
          <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.5rem' }}>
            {[['todos', 'Tudo'], ['ano', 'Por ano'], ['mes', 'Mês / ano']].map(([k, t]) => (
              <button key={k} onClick={() => setModo(k)} style={botao(modo === k)}>{t}</button>
            ))}
          </div>

          {modo === 'ano' && (
            <select value={ano} onChange={e => setAno(parseInt(e.target.value, 10))} style={selecao}>
              {[...new Set([...anosGeral, ano])].sort((x, y) => y - x).map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          )}

          {modo === 'mes' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button onClick={() => mudarMes(-1)} style={{ ...chip(false), borderRadius: 'var(--radius-lg)', minWidth: '2.8rem', fontSize: '1rem' }} aria-label="Mês anterior">‹</button>
              <div style={{ ...card, flex: 1, textAlign: 'center', padding: '0.5rem' }}>
                <span style={{ fontSize: '0.95rem', fontWeight: 800 }}>{MESES[mes - 1]} / {ano}</span>
              </div>
              <button onClick={() => mudarMes(1)} style={{ ...chip(false), borderRadius: 'var(--radius-lg)', minWidth: '2.8rem', fontSize: '1rem' }} aria-label="Próximo mês">›</button>
            </div>
          )}

          <div style={separador} />

          {erro && <p style={{ color: '#ef4444', fontSize: '0.85rem', textAlign: 'center' }}>{erro}</p>}
          {carregando && !r && mensagemCarregando}

          {r && (
            <div style={{ opacity: carregando ? 0.55 : 1, transition: 'opacity .15s' }}>
              <p style={{ ...secao, marginTop: 0 }}>Período</p>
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

              <p style={secao}>Arco Real</p>
              <div style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '0.55rem', borderBottom: '1px solid var(--color-border)' }}>
                  <p style={rotulo}>🔺 Valor disponível</p>
                  <p style={{ ...valorEst(!arco || arco.saldo >= 0 ? '#2563eb' : '#ef4444'), margin: 0 }}>{arco ? brl(arco.saldo) : '…'}</p>
                </div>
                <div style={{ ...grade2, marginTop: '0.55rem' }}>
                  <div><p style={rotulo}>✅ Receita</p><p style={{ ...valorEst('#10b981'), fontSize: '1rem' }}>{arco ? brl(arco.receita) : '…'}</p></div>
                  <div><p style={rotulo}>🔺 Despesa</p><p style={{ ...valorEst('#ef4444'), fontSize: '1rem' }}>{arco ? brl(arco.despesa) : '…'}</p></div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ───────────── IRMÃOS ───────────── */}
      {aba === 'irmaos' && (
        <>
          {erroI && <p style={{ color: '#ef4444', fontSize: '0.85rem', textAlign: 'center' }}>{erroI}</p>}
          {!irmaosLanc && !erroI && mensagemCarregando}

          {irmaosLanc && (
            <>
              <div style={{ ...grade2, marginBottom: '0.5rem' }}>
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

              <div style={{ display: 'flex', gap: '0.4rem' }}>
                {[['todos', 'Todos'], ['devendo', 'Devendo'], ['emdia', 'Em dia']].map(([k, t]) => (
                  <button key={k} onClick={() => { setFiltroI(k); setAberto(null); }} style={botao(filtroI === k)}>{t}</button>
                ))}
              </div>

              <div style={separador} />

              <p style={{ ...nota, margin: '0 0.15rem 0.5rem' }}>{periodoTxt}</p>
              <div style={grade2}>
                <div style={card}><p style={{ ...rotulo, color: '#f59e0b' }}>Total devido à Loja</p><p style={valorEst('#f59e0b')}>{brl(totalDevido)}</p></div>
                <div style={card}><p style={rotulo}>Irmãos devendo</p><p style={valorEst()}>{devendo.length} de {linhas.length}</p></div>
              </div>

              <div style={{ height: '0.6rem' }} />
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
                    {i.fora && (
                      <p style={{ margin: 0, padding: '0 0.8rem 0.55rem', fontSize: '0.72rem', fontWeight: 700, color: '#f59e0b' }}>
                        ⚠️ {i.fora.ant && i.fora.fut ? 'Contém Outras Pendências' : i.fora.ant ? 'Contém Pendências Anteriores' : 'Contém Pendências Futuras'}
                      </p>
                    )}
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
                        <RegistrosIrmao regs={i.regs} brl={brl} hojeStr={hojeStr} />
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </>
      )}

      {/* ───────────── RESUMO IRMÃOS ───────────── */}
      {aba === 'devedores' && (
        <>
          {erroI && <p style={{ color: '#ef4444', fontSize: '0.85rem', textAlign: 'center' }}>{erroI}</p>}
          {!irmaosLanc && !erroI && mensagemCarregando}
          {irmaosLanc && (
            <>
              <p style={{ ...rotulo, margin: '0 0.15rem 0.3rem' }}>Valores pendentes</p>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                {[['mes', 'Mês atual'], ['mes_venc', 'Mês + vencidos'], ['total', 'Total geral']].map(([k, t]) => (
                  <button key={k} onClick={() => { setFiltroD(k); setAbertoD(null); }} style={botao(filtroD === k)}>{t}</button>
                ))}
              </div>

              <div style={separador} />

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

      {/* ───────────── DESPESAS LOJA ───────────── */}
      {aba === 'despesas' && (
        <>
          <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.5rem' }}>
            <button onClick={() => { setTipoD('pagas'); setAbCat(null); setAbSub(null); }} style={botao(tipoD === 'pagas')}>Pagas</button>
            <button onClick={() => { setTipoD('apagar'); setAbCat(null); setAbSub(null); }} style={botao(tipoD === 'apagar')}>A pagar</button>
          </div>
          <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.5rem' }}>
            {[['todos', 'Tudo'], ['ano', 'Por ano'], ['mes', 'Mês / ano']].map(([k, t]) => (
              <button key={k} onClick={() => setModoD(k)} style={botao(modoD === k)}>{t}</button>
            ))}
          </div>
          {modoD === 'ano' && (
            <select value={anoD} onChange={e => setAnoD(parseInt(e.target.value, 10))} style={selecao}>
              {[...new Set([...anosGeral, anoD])].sort((x, y) => y - x).map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
          {modoD === 'mes' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button onClick={() => mudarMesD(-1)} style={{ ...chip(false), borderRadius: 'var(--radius-lg)', minWidth: '2.8rem', fontSize: '1rem' }} aria-label="Mês anterior">‹</button>
              <div style={{ ...card, flex: 1, textAlign: 'center', padding: '0.5rem' }}>
                <span style={{ fontSize: '0.95rem', fontWeight: 800 }}>{MESES[mesD - 1]} / {anoD}</span>
              </div>
              <button onClick={() => mudarMesD(1)} style={{ ...chip(false), borderRadius: 'var(--radius-lg)', minWidth: '2.8rem', fontSize: '1rem' }} aria-label="Próximo mês">›</button>
            </div>
          )}

          <div style={separador} />

          {erroD && <p style={{ color: '#ef4444', fontSize: '0.85rem', textAlign: 'center' }}>{erroD}</p>}
          {carregandoDados(despLanc) && !erroD && mensagemCarregando}

          {despLanc && (
            <>
              <div style={{ ...card, marginBottom: '0.6rem' }}>
                <p style={{ ...rotulo, color: tipoD === 'pagas' ? '#ef4444' : undefined }}>{tipoD === 'pagas' ? '📉 Despesas pagas' : '⏰ Despesas a pagar'} · {periodoD}</p>
                <p style={valorEst(tipoD === 'pagas' ? '#ef4444' : undefined)}>{brl(arvoreDesp.total)}</p>
              </div>

              {arvoreDesp.grupos.length === 0 && <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '1.5rem 0' }}>Nenhuma despesa neste período.</p>}

              {arvoreDesp.grupos.map(g => {
                const catAberta = abCat === g.id;
                return (
                  <div key={g.id} style={{ ...card, padding: 0, marginBottom: '0.4rem', overflow: 'hidden' }}>
                    <div onClick={() => { setAbCat(catAberta ? null : g.id); setAbSub(null); }}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', padding: '0.65rem 0.8rem', cursor: 'pointer' }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: '0.88rem', fontWeight: 700 }}>{catAberta ? '▾' : '▸'} {g.nome}</span>
                      <span style={{ fontSize: '0.88rem', fontWeight: 800, whiteSpace: 'nowrap' }}>{brl(g.total)}</span>
                    </div>
                    {catAberta && (
                      <div style={{ borderTop: '1px solid var(--color-border)', padding: '0.2rem 0.8rem 0.5rem' }}>
                        {g.subs.map(s => {
                          const chave = `${g.id}-${s.id}`;
                          const subAberta = abSub === chave;
                          return (
                            <div key={chave}>
                              <div onClick={() => setAbSub(subAberta ? null : chave)}
                                style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', padding: '0.5rem 0', cursor: 'pointer', fontSize: '0.82rem' }}>
                                <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>{subAberta ? '▾' : '▸'} {s.nome}</span>
                                <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{brl(s.total)}</span>
                              </div>
                              {subAberta && (
                                <div style={{ paddingLeft: '0.6rem' }}>
                                  {s.regs.map(l => {
                                    const st = situacaoDe(l, hojeStr);
                                    return <Registro key={l.id} titulo={l.descricao || 'Lançamento'} valor={brl(l.valor)} data={st.data} txt={st.txt} cor={st.cor} />;
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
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
