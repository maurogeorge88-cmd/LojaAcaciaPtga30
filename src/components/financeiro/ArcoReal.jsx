import { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';
import LancamentoLoteArcoReal from '../arcoreal/LancamentoLoteArcoReal';
import ModalAbatimentoArcoReal from '../arcoreal/ModalAbatimentoArcoReal';
import ModalSituacaoMembrosArcoReal from '../arcoreal/ModalSituacaoMembrosArcoReal';
import { gerarRelatorioPendenciasArcoRealPDF } from '../../utils/gerarRelatorioPendenciasArcoRealPDF';
import { gerarPDFFechamentoArcoReal } from '../../utils/pdfFechamentoArcoReal';

const fmtR   = (v) => 'R$ ' + Math.abs(Number(v || 0)).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
const fmtD   = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '—';

// Primeiro + segundo nome; se o segundo for preposição (de/da/do/das/dos),
// usa o último nome no lugar — mesma lógica do relatório em PDF.
const formatarNomeMembro = (nomeCompleto) => {
  if (!nomeCompleto) return '';
  const partes = nomeCompleto.trim().split(' ').filter(p => p.length > 0);
  if (partes.length <= 2) return nomeCompleto;
  const preposicoes = ['de', 'da', 'do', 'das', 'dos'];
  if (preposicoes.includes(partes[1].toLowerCase())) {
    return `${partes[0]} ${partes[partes.length - 1]}`;
  }
  return partes.slice(0, 2).join(' ');
};

const TIPO_PAGAMENTO_ABREV = {
  pix: 'Pix', dinheiro: 'Din', cartao: 'Cart', transferencia: 'Transf',
  boleto: 'Bol', compensacao: 'Comp', deposito: 'Dep',
};
const abreviarTipoPagamento = (tp) => {
  if (!tp) return '—';
  return TIPO_PAGAMENTO_ABREV[tp.toLowerCase()] || (tp.charAt(0).toUpperCase() + tp.slice(1, 4));
};
const hojeISO = () => { const h = new Date(); return h.getFullYear() + '-' + String(h.getMonth()+1).padStart(2,'0') + '-' + String(h.getDate()).padStart(2,'0'); };
const MESES  = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const TIPOS_PAGAMENTO = [
  { value: 'dinheiro', label: '💵 Dinheiro' },
  { value: 'pix', label: '📱 PIX' },
  { value: 'transferencia', label: '🏦 Transferência' },
  { value: 'deposito', label: '🏧 Depósito' },
  { value: 'debito', label: '💳 Débito' },
  { value: 'credito', label: '💳 Crédito' },
  { value: 'cheque', label: '📝 Cheque' },
  { value: 'compensacao', label: '🔄 Compensação' },
];

// Busca todas as páginas de uma consulta, em blocos de 1000 (limite padrão
// do Supabase por requisição) — evita truncar dados silenciosamente quando
// arco_real_lancamentos crescer além de 1000 registros.
// "montarQuery" deve ser uma função que retorna um NOVO query builder a
// cada chamada (sem .range() aplicado), pra poder reaplicar range por página.
const buscarPaginado = async (montarQuery) => {
  const TAMANHO = 1000;
  let pagina = 0;
  let todos = [];
  while (true) {
    const { data, error } = await montarQuery().range(pagina * TAMANHO, pagina * TAMANHO + TAMANHO - 1);
    if (error) throw error;
    todos = todos.concat(data || []);
    if (!data || data.length < TAMANHO) break;
    pagina++;
  }
  return todos;
};

export default function ArcoReal({ isOpen, onClose, showSuccess, showError, modoPagina = false, somenteLeitura = false, mobile = false }) {
  const agora = new Date();
  const [lancs, setLancs]       = useState([]);
  const [loading, setLoading]   = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [modalLoteAberto, setModalLoteAberto] = useState(false);
  const [salvando, setSalvando]             = useState(false);
  const [editandoId, setEditandoId]         = useState(null);
  const [confirmExcluir, setConfirmExcluir] = useState(null);
  const [categorias, setCategorias] = useState([]);
  const [membros, setMembros] = useState([]);
  const [anosDisponiveis, setAnosDisponiveis] = useState([agora.getFullYear()]);
  const [totaisGerais, setTotaisGerais] = useState({ saldoAnterior: 0, recebidoGeral: 0, despesaGeral: 0, saldoGeral: 0, pendReceitaGeral: 0, pendDespesaGeral: 0 });
  const [viewAgrupado, setViewAgrupado] = useState(() => {
    try { return localStorage.getItem('arco_real_view_agrupado') !== 'false'; } catch { return true; }
  });
  const [expandedOrigens, setExpandedOrigens] = useState(new Set());
  const [quitando, setQuitando] = useState(null); // lançamento sendo quitado
  const [troncoArcoReal, setTroncoArcoReal] = useState({ banco: 0, especie: 0, total: 0 });
  const [modalSangriaTroncoAberto, setModalSangriaTroncoAberto] = useState(false);
  const [valorSangriaTronco, setValorSangriaTronco] = useState('');
  const [obsSangriaTronco, setObsSangriaTronco] = useState('');
  const [salvandoSangria, setSalvandoSangria] = useState(false);
  const [menuRegistrosAberto, setMenuRegistrosAberto] = useState(false);
  const [menuRelatoriosAberto, setMenuRelatoriosAberto] = useState(false);
  const [modalFechamentoAberto, setModalFechamentoAberto] = useState(false);
  const [modalSituacaoAberto, setModalSituacaoAberto] = useState(false);
  const [fechamentoForm, setFechamentoForm] = useState({ tipo: 'mensal', ano: agora.getFullYear(), mes: agora.getMonth() + 1, semestre: 1 });
  const [gerandoFechamento, setGerandoFechamento] = useState(false);
  const [seletorExtratoAberto, setSeletorExtratoAberto] = useState(false);
  const [seletorExtratoLoteAberto, setSeletorExtratoLoteAberto] = useState(false);
  const [membrosExtratoLote, setMembrosExtratoLote] = useState([]);
  const [gerandoExtratoLote, setGerandoExtratoLote] = useState(false);
  const [modalAbatimentoAberto, setModalAbatimentoAberto] = useState(false);
  const [membroAbatimento, setMembroAbatimento] = useState(null);
  const [debitosAbatimento, setDebitosAbatimento] = useState([]);
  const [creditosAbatimento, setCreditosAbatimento] = useState([]);
  const [seletorMembroAbatimentoAberto, setSeletorMembroAbatimentoAberto] = useState(false);
  const [quitacaoForm, setQuitacaoForm] = useState({ data_pagamento: hojeISO(), tipo_pagamento: 'pix' });
  // Celular (mesmo jeito do Finanças da Loja no celular): abas, valores ocultos até tocar no 👁
  const [abaM, setAbaM] = useState('geral');
  const [verValoresM, setVerValoresM] = useState(false);
  const [filtroLancM, setFiltroLancM] = useState('todos');
  const [membroAbertoM, setMembroAbertoM] = useState(null);
  const [salvandoQuitacao, setSalvandoQuitacao] = useState(false);
  const [form, setForm]                     = useState({
    tipo: 'receita', descricao: '', valor: '',
    data_vencimento: hojeISO(), status: 'pago', observacoes: '', categoria_id: '', tipo_pagamento: 'pix', origem_membro_id: ''
  });

  // Filtros — mesmo padrão da tela do Finanças da Loja
  const [filtros, setFiltros] = useState({
    mes: agora.getMonth() + 1,  // padrão: mês atual
    ano: agora.getFullYear(),   // sempre um ano específico (nunca "todos")
    tipo: '',                   // '' | 'receita' | 'despesa'
    categoria: '',              // nome da subcategoria
    status: '',                 // '' | 'pago' | 'pendente'
    origem: '',                 // '' | 'manual' | 'loja'
  });

  useEffect(() => { if (isOpen) { carregar(); carregarCategorias(); carregarTotaisGerais(); carregarMembros(); calcularTroncoArcoReal(); } }, [isOpen, filtros.mes, filtros.ano, filtros.tipo, filtros.categoria, filtros.status, filtros.origem]);
  useEffect(() => { if (isOpen) carregarAnosDisponiveis(); }, [isOpen]);

  // ── Tronco de Solidariedade do Arco Real — mesma lógica da Loja, filtrando
  // pela categoria exata pra nunca misturar com o Tronco da própria Loja. ──
  const calcularTroncoArcoReal = async () => {
    try {
      const { data: catReceita } = await supabase
        .from('categorias_financeiras')
        .select('id')
        .ilike('nome', 'Tronco Arco Real')
        .maybeSingle();

      const { data: catDespesaPai } = await supabase
        .from('categorias_financeiras')
        .select('id')
        .ilike('nome', 'Tronco Saida Arco Real')
        .maybeSingle();

      const idsCatTronco = [];
      if (catReceita?.id) idsCatTronco.push(catReceita.id);
      if (catDespesaPai?.id) {
        idsCatTronco.push(catDespesaPai.id);
        const { data: filhas } = await supabase
          .from('categorias_financeiras')
          .select('id')
          .eq('categoria_pai_id', catDespesaPai.id);
        (filhas || []).forEach(f => idsCatTronco.push(f.id));
      }

      if (idsCatTronco.length === 0) {
        setTroncoArcoReal({ banco: 0, especie: 0, total: 0 });
        return;
      }

      const { data, error } = await supabase
        .from('arco_real_lancamentos')
        .select('tipo, valor, tipo_pagamento')
        .in('categoria_id', idsCatTronco)
        .eq('status', 'pago');
      if (error) throw error;

      const lista = data || [];
      const receitasBanco = lista.filter(l => l.tipo === 'receita' && l.tipo_pagamento !== 'dinheiro').reduce((s, l) => s + parseFloat(l.valor), 0);
      const despesasBanco = lista.filter(l => l.tipo === 'despesa' && l.tipo_pagamento !== 'dinheiro').reduce((s, l) => s + parseFloat(l.valor), 0);
      const receitasEspecie = lista.filter(l => l.tipo === 'receita' && l.tipo_pagamento === 'dinheiro').reduce((s, l) => s + parseFloat(l.valor), 0);
      const despesasEspecie = lista.filter(l => l.tipo === 'despesa' && l.tipo_pagamento === 'dinheiro').reduce((s, l) => s + parseFloat(l.valor), 0);

      const banco = receitasBanco - despesasBanco;
      const especie = receitasEspecie - despesasEspecie;
      setTroncoArcoReal({ banco, especie, total: banco + especie });
    } catch (e) {
      console.error('Erro ao calcular Tronco do Arco Real:', e);
      setTroncoArcoReal({ banco: 0, especie: 0, total: 0 });
    }
  };

  // Sangria: move dinheiro (espécie) do Tronco pro banco — cria um par
  // despesa (saída espécie) + receita (entrada banco), igual à Loja.
  const fazerSangriaTroncoArcoReal = async () => {
    if (somenteLeitura) { showError('Esta tela está em modo somente leitura.'); return; }
    const valor = parseFloat(valorSangriaTronco);
    if (!valor || valor <= 0) { showError('Informe um valor válido.'); return; }
    if (valor > troncoArcoReal.especie) {
      showError(`Valor maior que o disponível no Tronco (Espécie): ${fmtR(troncoArcoReal.especie)}`);
      return;
    }

    setSalvandoSangria(true);
    try {
      const { data: catDespesa } = await supabase
        .from('categorias_financeiras').select('id').ilike('nome', 'Tronco Saida Arco Real').maybeSingle();
      const { data: catReceita } = await supabase
        .from('categorias_financeiras').select('id').ilike('nome', 'Tronco Arco Real').maybeSingle();

      if (!catDespesa?.id || !catReceita?.id) {
        showError('Categorias "Tronco Saida Arco Real" e/ou "Tronco Arco Real" não encontradas!');
        return;
      }

      const hoje = new Date().toISOString().split('T')[0];

      const { error: errDesp } = await supabase.from('arco_real_lancamentos').insert({
        tipo: 'despesa', categoria_id: catDespesa.id,
        descricao: `🔻 Sangria Tronco Arco Real${obsSangriaTronco ? ` - ${obsSangriaTronco}` : ''}`,
        valor, data_vencimento: hoje, data_pagamento: hoje, tipo_pagamento: 'dinheiro', status: 'pago',
        origem: 'manual', lancamento_loja_id: null,
        observacoes: `Sangria Tronco Arco Real - Espécie → Banco. ${obsSangriaTronco || ''}`.trim(),
      });
      if (errDesp) throw errDesp;

      const { error: errRec } = await supabase.from('arco_real_lancamentos').insert({
        tipo: 'receita', categoria_id: catReceita.id,
        descricao: `🔺 Depósito Tronco Arco Real${obsSangriaTronco ? ` - ${obsSangriaTronco}` : ''}`,
        valor, data_vencimento: hoje, data_pagamento: hoje, tipo_pagamento: 'pix', status: 'pago',
        origem: 'manual', lancamento_loja_id: null,
        observacoes: `Depósito Tronco Arco Real - Espécie → Banco. ${obsSangriaTronco || ''}`.trim(),
      });
      if (errRec) throw errRec;

      showSuccess(`✅ Sangria de ${fmtR(valor)} realizada!`);
      setModalSangriaTroncoAberto(false);
      setValorSangriaTronco(''); setObsSangriaTronco('');
      calcularTroncoArcoReal();
      carregar();
      carregarTotaisGerais();
    } catch (e) {
      showError('Erro ao fazer sangria: ' + e.message);
    } finally {
      setSalvandoSangria(false);
    }
  };

  const carregarMembros = async () => {
    try {
      const { data } = await supabase.from('arco_real_membros').select('id, nome, cpf').order('nome');
      setMembros(data || []);
    } catch (e) { setMembros([]); }
  };


  const carregarAnosDisponiveis = async () => {
    try {
      const data = await buscarPaginado(() =>
        supabase.from('arco_real_lancamentos').select('data_vencimento, data_pagamento')
      );
      const anos = new Set();
      (data || []).forEach(l => {
        if (l.data_pagamento) anos.add(parseInt(l.data_pagamento.substring(0, 4), 10));
        if (l.data_vencimento) anos.add(parseInt(l.data_vencimento.substring(0, 4), 10));
      });
      anos.add(agora.getFullYear()); // sempre inclui o ano atual, mesmo sem lançamentos ainda
      setAnosDisponiveis([...anos].sort((a, b) => b - a));
    } catch (e) { setAnosDisponiveis([agora.getFullYear()]); }
  };

  const carregarCategorias = async () => {
    try {
      // 1. Encontrar a(s) categoria(s)-pai "Arco Real" (uma para receita, uma para despesa)
      const { data: pais } = await supabase
        .from('categorias_financeiras')
        .select('id')
        .ilike('nome', 'arco real')
        .is('categoria_pai_id', null);

      const idsPais = (pais || []).map(p => p.id);
      if (idsPais.length === 0) { setCategorias([]); return; }

      // 2. Buscar todas as subcategorias filhas dessas categorias-pai
      const { data } = await supabase
        .from('categorias_financeiras')
        .select('id, nome, tipo, categoria_pai_id')
        .in('categoria_pai_id', idsPais)
        .order('nome');
      setCategorias(data || []);
    } catch (e) { setCategorias([]); }
  };

  // ── Carregar lançamentos da tabela própria ─────────────────────────────────
  const carregar = async () => {
    setLoading(true);
    try {
      const ano = filtros.ano;

      const montarQuery = () => {
        let q = supabase
          .from('arco_real_lancamentos')
          .select(`
            *,
            categoria_manual:categoria_id(nome),
            lancamento_origem:lancamento_loja_id(categoria_id, categorias_financeiras(nome)),
            membro_manual:origem_membro_id(nome)
          `)
          .order('data_pagamento', { ascending: false });

        if (filtros.mes && filtros.mes !== 0) {
          const ini = `${ano}-${String(filtros.mes).padStart(2,'0')}-01`;
          const fim = `${ano}-${String(filtros.mes).padStart(2,'0')}-${new Date(ano, filtros.mes, 0).getDate()}`;
          q = q.or(`and(data_pagamento.gte.${ini},data_pagamento.lte.${fim}),and(data_pagamento.is.null,data_vencimento.gte.${ini},data_vencimento.lte.${fim})`);
        } else {
          q = q.or(`and(data_pagamento.gte.${ano}-01-01,data_pagamento.lte.${ano}-12-31),and(data_pagamento.is.null,data_vencimento.gte.${ano}-01-01,data_vencimento.lte.${ano}-12-31)`);
        }

        if (filtros.tipo)   q = q.eq('tipo', filtros.tipo);
        if (filtros.status) q = q.eq('status', filtros.status);
        if (filtros.origem) q = q.eq('origem', filtros.origem);

        return q;
      };

      const data = await buscarPaginado(montarQuery);

      let lista = data || [];
      if (filtros.categoria) {
        lista = lista.filter(l => (subcategoria(l) || 'Sem subcategoria') === filtros.categoria);
      }
      setLancs(lista);
    } catch(e) {
      showError('Erro ao carregar: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  // ── Totais gerais (Saldos Atuais / Pendências) ───────────────────────────
  // Saldo Anterior: tudo antes do início do período (mês/ano) selecionado.
  // Saldos Atuais / Pendências: total corrente (sem limite de data), mas
  // respeitando os filtros de Tipo, Categoria e Origem — igual à tabela.
  const carregarTotaisGerais = async () => {
    try {
      const data = await buscarPaginado(() =>
        supabase
          .from('arco_real_lancamentos')
          .select(`
            tipo, valor, status, data_pagamento, data_vencimento, origem, tipo_pagamento,
            categoria_manual:categoria_id(nome),
            lancamento_origem:lancamento_loja_id(categoria_id, categorias_financeiras(nome))
          `)
      );
      let todos = (data || []).filter(l => l.tipo_pagamento !== 'compensacao');

      if (filtros.tipo)   todos = todos.filter(l => l.tipo === filtros.tipo);
      if (filtros.origem) todos = todos.filter(l => l.origem === filtros.origem);
      if (filtros.categoria) {
        todos = todos.filter(l => (subcategoria(l) || 'Sem subcategoria') === filtros.categoria);
      }

      const ano = filtros.ano;
      const dataLimite = filtros.mes && filtros.mes !== 0
        ? `${ano}-${String(filtros.mes).padStart(2,'0')}-01`
        : `${ano}-01-01`;
      const dataFimPeriodo = filtros.mes && filtros.mes !== 0
        ? `${ano}-${String(filtros.mes).padStart(2,'0')}-${new Date(ano, filtros.mes, 0).getDate()}`
        : `${ano}-12-31`;

      const dataEfetiva = (l) => l.data_pagamento || l.data_vencimento;

      // Tudo ANTES do período selecionado (histórico acumulado)
      const antesDoPeriodo = todos.filter(l => dataEfetiva(l) && dataEfetiva(l) < dataLimite);
      const recebidoAntes = antesDoPeriodo.filter(l => l.tipo === 'receita' && l.status === 'pago').reduce((s,l)=>s+Number(l.valor||0),0);
      const despesaAntes  = antesDoPeriodo.filter(l => l.tipo === 'despesa').reduce((s,l)=>s+Number(l.valor||0),0);
      const saldoAnterior = recebidoAntes - despesaAntes;

      // Só o período selecionado (mês, ou ano inteiro se mês="Todos")
      const doPeriodo = todos.filter(l => dataEfetiva(l) && dataEfetiva(l) >= dataLimite && dataEfetiva(l) <= dataFimPeriodo);
      const recebidoPeriodo = doPeriodo.filter(l => l.tipo === 'receita' && l.status === 'pago').reduce((s,l)=>s+Number(l.valor||0),0);
      const despesaPeriodo  = doPeriodo.filter(l => l.tipo === 'despesa').reduce((s,l)=>s+Number(l.valor||0),0);

      // Saldos Atuais = Saldo Anterior + resultado do período selecionado
      // (garantido por construção, não é uma consulta "geral" independente)
      const recebidoGeral = recebidoAntes + recebidoPeriodo;
      const despesaGeral  = despesaAntes + despesaPeriodo;
      const saldoGeral    = saldoAnterior + (recebidoPeriodo - despesaPeriodo);

      const pendReceitaGeral = todos.filter(l => l.tipo === 'receita' && l.status === 'pendente').reduce((s,l)=>s+Number(l.valor||0),0);
      const pendDespesaGeral = todos.filter(l => l.tipo === 'despesa' && l.status === 'pendente').reduce((s,l)=>s+Number(l.valor||0),0);

      setTotaisGerais({
        saldoAnterior,
        recebidoGeral,
        despesaGeral,
        saldoGeral,
        pendReceitaGeral,
        pendDespesaGeral,
      });
    } catch (e) {
      console.error('Erro ao carregar totais gerais do Arco Real:', e.message);
    }
  };


  // ── Salvar lançamento manual na tabela própria ─────────────────────────────
  const salvarLancamento = async () => {
    if (somenteLeitura) { showError('Esta tela está em modo somente leitura.'); return; }
    if (!form.descricao.trim()) { showError('Informe a descrição.'); return; }
    if (!form.valor || parseFloat(form.valor) <= 0) { showError('Informe um valor válido.'); return; }
    if (!form.data_vencimento) { showError('Informe a data.'); return; }
    setSalvando(true);
    try {
      const { error } = await supabase.from('arco_real_lancamentos').insert([{
        tipo:            form.tipo,
        descricao:       form.descricao.trim(),
        valor:           parseFloat(form.valor),
        data_vencimento: form.data_vencimento,
        data_pagamento:  form.status === 'pago' ? form.data_vencimento : null,
        status:          form.status,
        observacoes:     form.observacoes.trim() || null,
        origem:          'manual',
        lancamento_loja_id: null,
        categoria_id:    form.categoria_id || null,
        tipo_pagamento:  form.tipo_pagamento || null,
        origem_membro_id: form.origem_membro_id || null,
      }]);
      if (error) throw error;
      showSuccess('✅ Lançamento registrado!');
      setForm({ tipo:'receita', descricao:'', valor:'', data_vencimento: hojeISO(), status:'pago', observacoes:'', categoria_id:'', tipo_pagamento:'pix', origem_membro_id:'' });
      setShowForm(false);
      carregar();
      carregarTotaisGerais();
    } catch(e) {
      showError('Erro ao salvar: ' + e.message);
    } finally {
      setSalvando(false);
    }
  };

  // ── Excluir lançamento ────────────────────────────────────────────────────────
  const excluirLancamento = async (id) => {
    if (somenteLeitura) { showError('Esta tela está em modo somente leitura.'); return; }
    try {
      const { error } = await supabase.from('arco_real_lancamentos').delete().eq('id', id);
      if (error) throw error;
      setConfirmExcluir(null);
      showSuccess('🗑️ Lançamento excluído!');
      carregar();
      carregarTotaisGerais();
    } catch(e) {
      showError('Erro ao excluir: ' + e.message);
    }
  };

  // ── Abrir edição ───────────────────────────────────────────────────────────
  // ── Quitação (marcar como pago) ─────────────────────────────────────────────
  // ── Abatimento (compensação entre membro e Arco Real) ───────────────────────
  // ── Extrato financeiro individual / em lote ─────────────────────────────────
  const LOGO_ARCO_REAL = supabase.storage.from('arcoreal').getPublicUrl('logo.png').data.publicUrl;

  const buscarPendenciasDoMembro = async (membroId) => {
    const { data, error } = await supabase
      .from('arco_real_lancamentos')
      .select('tipo, descricao, valor, data_vencimento')
      .eq('origem_membro_id', membroId)
      .eq('status', 'pendente')
      .order('data_vencimento');
    if (error) throw error;
    return data || [];
  };

  const gerarExtratoIndividual = async (membro) => {
    setSeletorExtratoAberto(false);
    try {
      const pendencias = await buscarPendenciasDoMembro(membro.id);
      gerarRelatorioPendenciasArcoRealPDF(membro, pendencias, LOGO_ARCO_REAL);
    } catch (e) {
      showError(e.message.includes('não possui lançamentos pendentes')
        ? `${membro.nome} não possui pendências financeiras.`
        : 'Erro ao gerar relatório: ' + e.message);
    }
  };

  const gerarExtratosEmLote = async () => {
    if (membrosExtratoLote.length === 0) {
      showError('Selecione pelo menos um membro.');
      return;
    }
    setGerandoExtratoLote(true);
    let gerados = 0, semPendencia = 0;
    try {
      for (const membroId of membrosExtratoLote) {
        const membro = membros.find(m => m.id === membroId);
        if (!membro) continue;
        try {
          const pendencias = await buscarPendenciasDoMembro(membroId);
          gerarRelatorioPendenciasArcoRealPDF(membro, pendencias, LOGO_ARCO_REAL);
          gerados++;
          // Pequena pausa entre downloads — evita o navegador bloquear
          // múltiplos arquivos baixando ao mesmo tempo.
          await new Promise(r => setTimeout(r, 400));
        } catch (e) {
          if (e.message.includes('não possui lançamentos pendentes')) semPendencia++;
          else throw e;
        }
      }
      showSuccess(`✅ ${gerados} relatório(s) gerado(s)${semPendencia > 0 ? ` — ${semPendencia} membro(s) sem pendência, pulado(s)` : ''}!`);
      setSeletorExtratoLoteAberto(false);
      setMembrosExtratoLote([]);
    } catch (e) {
      showError('Erro ao gerar relatórios em lote: ' + e.message);
    } finally {
      setGerandoExtratoLote(false);
    }
  };

  const abrirSeletorAbatimento = () => {
    setSeletorMembroAbatimentoAberto(true);
  };

  const selecionarMembroAbatimento = async (membro) => {
    setSeletorMembroAbatimentoAberto(false);
    try {
      const { data, error } = await supabase
        .from('arco_real_lancamentos')
        .select('id, tipo, descricao, valor, data_vencimento, categoria_id, origem_membro_id, observacoes')
        .eq('origem_membro_id', membro.id)
        .eq('status', 'pendente')
        .order('data_vencimento');
      if (error) throw error;

      const debitos  = (data || []).filter(l => l.tipo === 'receita');
      const creditos = (data || []).filter(l => l.tipo === 'despesa');

      if (debitos.length === 0 && creditos.length === 0) {
        showError(`${membro.nome} não tem valores a serem abatidos — nenhuma pendência em nome dele.`);
        return;
      }
      if (debitos.length === 0) {
        showError(`${membro.nome} não tem valores a serem abatidos — ele não deve nada pendente (só tem reembolso a receber).`);
        return;
      }
      if (creditos.length === 0) {
        showError(`${membro.nome} não tem valores a serem abatidos — não há reembolso/crédito pendente em nome dele (a despesa precisa estar vinculada a ele).`);
        return;
      }

      setMembroAbatimento(membro);
      setDebitosAbatimento(debitos);
      setCreditosAbatimento(creditos);
      setModalAbatimentoAberto(true);
    } catch (e) {
      showError('Erro ao carregar pendências do membro: ' + e.message);
    }
  };

  const abrirQuitacao = (l) => {
    setQuitando(l);
    setQuitacaoForm({ data_pagamento: hojeISO(), tipo_pagamento: l.tipo_pagamento || 'pix' });
  };

  const confirmarQuitacao = async () => {
    if (somenteLeitura) { showError('Esta tela está em modo somente leitura.'); return; }
    if (!quitando) return;
    if (!quitacaoForm.data_pagamento) { showError('Informe a data de pagamento.'); return; }
    setSalvandoQuitacao(true);
    try {
      const { error } = await supabase.from('arco_real_lancamentos').update({
        status: 'pago',
        data_pagamento: quitacaoForm.data_pagamento,
        tipo_pagamento: quitacaoForm.tipo_pagamento,
      }).eq('id', quitando.id);
      if (error) throw error;
      showSuccess('✅ Lançamento quitado!');
      setQuitando(null);
      carregar();
      carregarTotaisGerais();
    } catch (e) {
      showError('Erro ao quitar: ' + e.message);
    } finally {
      setSalvandoQuitacao(false);
    }
  };

  const abrirEditar = (l) => {
    setEditandoId(l.id);
    setForm({
      tipo:            l.tipo,
      descricao:       l.descricao || '',
      valor:           String(l.valor || ''),
      data_vencimento: l.data_vencimento || hojeISO(),
      status:          l.status || 'pago',
      observacoes:     l.observacoes || '',
      categoria_id:    l.categoria_id || '',
      tipo_pagamento:  l.tipo_pagamento || 'pix',
      origem_membro_id: l.origem_membro_id || '',
    });
    setShowForm(true);
    // Scroll para o form
    setTimeout(() => document.getElementById('arco-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  };

  // ── Salvar edição ──────────────────────────────────────────────────────────
  const salvarEdicao = async () => {
    if (somenteLeitura) { showError('Esta tela está em modo somente leitura.'); return; }
    if (!form.descricao.trim()) { showError('Informe a descrição.'); return; }
    if (!form.valor || parseFloat(form.valor) <= 0) { showError('Informe um valor válido.'); return; }
    if (!form.data_vencimento) { showError('Informe a data.'); return; }
    setSalvando(true);
    try {
      const { error } = await supabase.from('arco_real_lancamentos').update({
        tipo:            form.tipo,
        descricao:       form.descricao.trim(),
        valor:           parseFloat(form.valor),
        data_vencimento: form.data_vencimento,
        data_pagamento:  form.status === 'pago' ? form.data_vencimento : null,
        status:          form.status,
        observacoes:     form.observacoes.trim() || null,
        categoria_id:    form.categoria_id || null,
        tipo_pagamento:  form.tipo_pagamento || null,
        origem_membro_id: form.origem_membro_id || null,
      }).eq('id', editandoId);
      if (error) throw error;
      showSuccess('✅ Lançamento atualizado!');
      setEditandoId(null);
      setShowForm(false);
      setForm({ tipo:'receita', descricao:'', valor:'', data_vencimento: hojeISO(), status:'pago', observacoes:'', categoria_id:'', tipo_pagamento:'pix', origem_membro_id:'' });
      carregar();
      carregarTotaisGerais();
    } catch(e) {
      showError('Erro ao salvar: ' + e.message);
    } finally {
      setSalvando(false);
    }
  };

  // ── Cálculos ───────────────────────────────────────────────────────────────
  // Compensação (abatimento entre irmão e Arco Real) nunca entra nos totais:
  // não é dinheiro de verdade entrando/saindo, é só um acerto de contas interno.
  const receitas = lancs.filter(l => l.tipo === 'receita');
  const despesas = lancs.filter(l => l.tipo === 'despesa' && l.tipo_pagamento !== 'compensacao');
  const recPagas = receitas.filter(l => l.status === 'pago' && l.tipo_pagamento !== 'compensacao');
  const recPend  = receitas.filter(l => l.status === 'pendente');
  const totRec   = recPagas.reduce((s, l) => s + Number(l.valor || 0), 0);
  const totPend  = recPend.reduce((s, l) => s + Number(l.valor || 0), 0);
  const totDesp  = despesas.reduce((s, l) => s + Number(l.valor || 0), 0);
  const saldo    = totRec - totDesp;

  // ── Subcategoria (resolvida via join, sem depender do trigger) ─────────────
  const subcategoria = (l) => l.categoria_manual?.nome || l.lancamento_origem?.categorias_financeiras?.nome || null;

  const agruparPorSubcategoria = (lista) => {
    const grupos = {};
    lista.forEach(l => {
      const nome = subcategoria(l) || 'Sem subcategoria';
      if (!grupos[nome]) grupos[nome] = { nome, valor: 0, qtd: 0 };
      grupos[nome].valor += Number(l.valor || 0);
      grupos[nome].qtd += 1;
    });
    return Object.values(grupos).sort((a, b) => b.valor - a.valor);
  };

  const todasSubcategorias = [...new Set(lancs.map(l => subcategoria(l) || 'Sem subcategoria'))].sort();
  const lancsFiltrados = lancs; // filtragem já acontece toda em carregar()

  // ── Linha de lançamento — reutilizada no modo Agrupado e Detalhado ─────────
  const renderLinhaLancamento = (l, i) => (
    <div key={l.id} style={{ display:'grid',gridTemplateColumns:'85px minmax(150px,1fr) 110px 75px 75px 170px 100px 65px 140px',gap:'0.6rem',padding:'0.45rem 1rem',borderBottom:'1px solid var(--color-border)',background:i%2===0?'var(--color-surface)':'var(--color-surface-2)',fontSize:'0.8rem',alignItems:'center' }}>
      <span style={{ color:'var(--color-text-muted)' }}>{fmtD(l.data_pagamento || l.data_vencimento)}</span>
      <span style={{ color:'var(--color-text)',fontWeight:'600',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }} title={l.descricao}>{l.descricao}</span>
      <span style={{ fontSize:'0.72rem',color:'var(--color-text-muted)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }} title={subcategoria(l) || 'Sem subcategoria'}>
        {subcategoria(l) || '—'}
      </span>
      <span style={{ fontSize:'0.68rem',padding:'0.15rem 0.4rem',borderRadius:'999px',textAlign:'center',fontWeight:'600',
        background:l.origem==='manual'?'rgba(99,102,241,0.12)':'rgba(100,116,139,0.12)',
        color:l.origem==='manual'?'#6366f1':'#64748b' }}
        title={l.origem==='manual' && l.lancamento_loja_id ? 'Pago e sincronizado com o Finanças da Loja' : undefined}>
        {l.origem==='manual'?'Manual':'Loja'}{l.origem==='manual' && l.lancamento_loja_id ? ' 🔗' : ''}
      </span>
      <span style={{ fontSize:'0.68rem',fontWeight:'700',color:l.tipo==='receita'?'#16a34a':'#dc2626' }}>
        {l.tipo==='receita'?'Receita':'Despesa'}
      </span>
      <span style={{ fontSize:'0.75rem',color:'var(--color-text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }} title={l.membro_manual?.nome || ''}>
        {l.membro_manual?.nome ? formatarNomeMembro(l.membro_manual.nome) : '—'}
      </span>
      <span style={{ fontWeight:'700',color:l.tipo==='receita'?'#16a34a':'#dc2626',textAlign:'right',whiteSpace:'nowrap' }}>{fmtR(l.valor)}</span>
      <span style={{ fontSize:'0.7rem',color:'var(--color-text-muted)',fontWeight:'600',textAlign:'center' }} title={l.tipo_pagamento || ''}>
        {abreviarTipoPagamento(l.tipo_pagamento)}
      </span>
      <div style={{ display:'flex',gap:'0.35rem',justifyContent:'flex-end',alignItems:'center',flexWrap:'nowrap' }}>
        <span style={{ fontSize:'0.65rem',color:l.status==='pago'?'#16a34a':'#d97706',fontWeight:'600',whiteSpace:'nowrap' }}>
          {l.status==='pago'?'✓ Pago':'⏳ Pend.'}
        </span>
        {!somenteLeitura && (<>
        <button onClick={() => abrirEditar(l)} title="Editar"
          style={{ padding:'0.15rem 0.35rem',background:'var(--color-accent-bg)',color:'var(--color-accent)',border:'1px solid var(--color-accent)',borderRadius:'4px',cursor:'pointer',fontSize:'0.65rem',fontWeight:700,flexShrink:0 }}>
          ✏️
        </button>
        {l.status === 'pendente' && (
          <button onClick={() => abrirQuitacao(l)} title="Quitar"
            style={{ padding:'0.15rem 0.35rem',background:'rgba(16,185,129,0.12)',color:'#10b981',border:'1px solid rgba(16,185,129,0.35)',borderRadius:'4px',cursor:'pointer',fontSize:'0.65rem',fontWeight:700,flexShrink:0 }}>
            ✅
          </button>
        )}
        <button onClick={() => setConfirmExcluir(l)} title="Excluir"
          style={{ padding:'0.15rem 0.35rem',background:'rgba(239,68,68,0.12)',color:'#ef4444',border:'1px solid rgba(239,68,68,0.3)',borderRadius:'4px',cursor:'pointer',fontSize:'0.65rem',fontWeight:700,flexShrink:0 }}>
          🗑️
        </button>
        </>)}
      </div>
    </div>
  );


  const receitasPorSub = agruparPorSubcategoria(receitas.filter(l => lancsFiltrados.includes(l)));
  const despesasPorSub = agruparPorSubcategoria(despesas.filter(l => lancsFiltrados.includes(l)));

  // ── PDF ────────────────────────────────────────────────────────────────────
  const gerarPDF = async (opcoes = {}) => {
    try {
      showSuccess(opcoes.mensagemInicial || 'Gerando PDF...');
      const logoArcoReal = supabase.storage.from('arcoreal').getPublicUrl('logo.png').data.publicUrl;
      const { default: jsPDF }  = await import('jspdf');
      const doc = new jsPDF();
      let y = 10;

      // Dados: por padrão usa o que já está carregado na tela (comportamento
      // de sempre); o Fechamento passa seu próprio conjunto independente do
      // filtro visível na tela.
      const dadosItens  = opcoes.lancamentos || lancsFiltrados;
      const dadosTotais = opcoes.lancamentos || lancs;
      const labelFiltro = opcoes.label || ((filtros.mes && filtros.mes !== 0 ? MESES[filtros.mes-1] + '/' : 'Ano ') + filtros.ano);
      const saldoAnteriorUsado = opcoes.saldoAnterior !== undefined ? opcoes.saldoAnterior : totaisGerais.saldoAnterior;

      // Recalcula os totais do "Quadro Resumo" a partir de dadosTotais —
      // no caso padrão isso reproduz exatamente totRec/totPend/totDesp/saldo
      // já existentes; no Fechamento, reflete o período escolhido.
      const recPagasCalc  = dadosTotais.filter(l => l.tipo === 'receita' && l.status === 'pago' && l.tipo_pagamento !== 'compensacao');
      const recPendCalc   = dadosTotais.filter(l => l.tipo === 'receita' && l.status === 'pendente');
      const despesasCalc  = dadosTotais.filter(l => l.tipo === 'despesa' && l.tipo_pagamento !== 'compensacao');
      const totRecCalc    = recPagasCalc.reduce((s, l) => s + Number(l.valor || 0), 0);
      const totPendCalc   = recPendCalc.reduce((s, l) => s + Number(l.valor || 0), 0);
      const totDespCalc   = despesasCalc.reduce((s, l) => s + Number(l.valor || 0), 0);
      const saldoCalc     = totRecCalc - totDespCalc;

      const rodape = () => {
        const tot = doc.getNumberOfPages();
        for (let p = 1; p <= tot; p++) {
          doc.setPage(p);
          doc.setFontSize(7); doc.setFont('helvetica','normal'); doc.setTextColor(150);
          doc.text('SysMaçom-MG - Desenvolvedor: Mauro George', 15, 290);
          doc.text('Página ' + p + ' de ' + tot, 105, 290, { align:'center' });
          doc.text('Emitido em ' + new Date().toLocaleDateString('pt-BR'), 195, 290, { align:'right' });
          doc.setTextColor(0);
        }
      };

      if (logoArcoReal) {
        try { doc.addImage(logoArcoReal, 'PNG', 88, y, 28, 28); y += 33; } catch {}
      }

      doc.setFontSize(13); doc.setFont('helvetica','bold'); doc.setTextColor(0);
      doc.text('Capítulo Guardiões da Aliança Nº 04', 105, y, { align:'center' }); y += 6;
      doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor(80);
      doc.text('Arco Real - Controle Financeiro', 105, y, { align:'center' }); y += 5;
      doc.setFontSize(12); doc.setFont('helvetica','bold'); doc.setTextColor(0);
      doc.text((opcoes.tituloRelatorio || 'Extrato de Movimentação') + ' — ' + labelFiltro, 105, y, { align:'center' }); y += 10;

      const renderBanner = (titulo, corBanner) => {
        if (y > 260) { doc.addPage(); y = 15; }
        doc.setFillColor(corBanner[0], corBanner[1], corBanner[2]);
        doc.rect(15, y, 180, 8, 'F');
        doc.setTextColor(255,255,255); doc.setFontSize(12); doc.setFont('helvetica','bold');
        doc.text(titulo, 105, y+5.5, { align:'center' });
        doc.setTextColor(0);
        y += 12;
      };

      // Mesmo padrão visual do relatório da Loja: faixa por tipo (Receita/Despesa),
      // sub-faixa por subcategoria, itens, subtotal por subcategoria.
      const renderTipo = (tipo, lista, corBanner, corSubtotal) => {
        const grupos = agruparPorSubcategoria(lista);
        if (grupos.length === 0) return;

        renderBanner(tipo === 'receita' ? 'Receita' : 'Despesa', corBanner);

        grupos.forEach(grupo => {
          if (y > 250) { doc.addPage(); y = 15; }

          // Sub-faixa da subcategoria (mesmo azul claro usado na Loja)
          doc.setFillColor(173,216,230);
          doc.rect(15, y, 180, 6, 'F');
          doc.setFontSize(10); doc.setFont('helvetica','bold'); doc.setTextColor(0);
          doc.text(grupo.nome, 17, y+4.2);
          y += 9;

          // Cabeçalho das colunas
          doc.setFontSize(8); doc.setFont('helvetica','bold'); doc.setTextColor(60);
          doc.text('Data', 17, y); doc.text('Descrição', 43, y);
          doc.text('Origem', 140, y); doc.text('Status', 165, y);
          doc.text('Valor', 192, y, { align:'right' });
          y += 4;
          doc.setDrawColor(180); doc.setLineWidth(0.2); doc.line(15, y, 195, y); y += 3;

          doc.setFont('helvetica','normal');
          const itens = lista.filter(l => (subcategoria(l) || 'Sem subcategoria') === grupo.nome);
          itens.forEach(l => {
            if (y > 275) { doc.addPage(); y = 15; }
            doc.setTextColor(0);
            doc.text(fmtD(l.data_pagamento || l.data_vencimento), 17, y);
            doc.text((l.descricao||'').substring(0,42), 43, y);
            doc.setTextColor(l.origem==='manual'?99:100, l.origem==='manual'?102:100, l.origem==='manual'?241:100);
            doc.text(l.origem==='manual'?'Manual':'Loja', 140, y);
            doc.setTextColor(l.status==='pago'?22:217, l.status==='pago'?163:119, l.status==='pago'?74:6);
            doc.text(l.status==='pago'?'Pago':'Pend.', 165, y);
            doc.setTextColor(corSubtotal[0], corSubtotal[1], corSubtotal[2]);
            doc.text(fmtR(l.valor), 192, y, { align:'right' });
            doc.setTextColor(0);
            y += 5;
          });

          y += 1;
          doc.setDrawColor(0); doc.setLineWidth(0.4); doc.line(15, y, 195, y); y += 4.5;
          doc.setFontSize(9); doc.setFont('helvetica','bold'); doc.setTextColor(0);
          doc.text('Sub Total ' + grupo.nome, 150, y, { align:'right' });
          doc.setTextColor(corSubtotal[0], corSubtotal[1], corSubtotal[2]);
          doc.text(fmtR(grupo.valor), 192, y, { align:'right' });
          doc.setTextColor(0);
          y += 9;
        });
      };

      const receitasParaPDF = dadosItens.filter(l => l.tipo === 'receita');
      const despesasParaPDF = dadosItens.filter(l => l.tipo === 'despesa');

      renderTipo('receita', receitasParaPDF, [33,150,243], [16,120,60]);
      renderTipo('despesa', despesasParaPDF, [154,205,50], [220,38,38]);

      // ── Resumo por Subcategoria (Receita/Despesa) ─────────────────────────
      if (y > 230) { doc.addPage(); y = 15; }
      doc.setFontSize(11); doc.setFont('helvetica','bold'); doc.setTextColor(0);
      doc.text('Resumo por Subcategoria', 15, y); y += 6;

      const receitasPorSubPDF = agruparPorSubcategoria(receitasParaPDF);
      const despesasPorSubPDF = agruparPorSubcategoria(despesasParaPDF);

      if (receitasPorSubPDF.length > 0) {
        doc.setFillColor(33,150,243); doc.rect(15, y, 180, 6, 'F');
        doc.setTextColor(255,255,255); doc.setFontSize(9); doc.setFont('helvetica','bold');
        doc.text('Receitas', 17, y+4.2);
        y += 9;
        doc.setFontSize(8.5); doc.setTextColor(0);
        receitasPorSubPDF.forEach((g,i) => {
          if (y > 275) { doc.addPage(); y = 15; }
          doc.setFillColor(i%2===0?248:255,i%2===0?248:255,i%2===0?248:255); doc.rect(15,y-3.7,180,5,'F');
          doc.setFont('helvetica','normal'); doc.setTextColor(0);
          doc.text(g.nome + ' (' + g.qtd + ')', 17, y);
          doc.setFont('helvetica','bold'); doc.setTextColor(16,120,60);
          doc.text(fmtR(g.valor), 192, y, { align:'right' });
          doc.setTextColor(0);
          y += 5;
        });
        y += 3;
      }

      if (despesasPorSubPDF.length > 0) {
        if (y > 260) { doc.addPage(); y = 15; }
        doc.setFillColor(154,205,50); doc.rect(15, y, 180, 6, 'F');
        doc.setTextColor(255,255,255); doc.setFontSize(9); doc.setFont('helvetica','bold');
        doc.text('Despesas', 17, y+4.2);
        y += 9;
        doc.setFontSize(8.5); doc.setTextColor(0);
        despesasPorSubPDF.forEach((g,i) => {
          if (y > 275) { doc.addPage(); y = 15; }
          doc.setFillColor(i%2===0?248:255,i%2===0?248:255,i%2===0?248:255); doc.rect(15,y-3.7,180,5,'F');
          doc.setFont('helvetica','normal'); doc.setTextColor(0);
          doc.text(g.nome + ' (' + g.qtd + ')', 17, y);
          doc.setFont('helvetica','bold'); doc.setTextColor(220,38,38);
          doc.text(fmtR(g.valor), 192, y, { align:'right' });
          doc.setTextColor(0);
          y += 5;
        });
        y += 3;
      }

      // Saldo do período filtrado
      if (y > 265) { doc.addPage(); y = 15; }
      const saldoPeriodo = receitasParaPDF.reduce((s,l)=>s+Number(l.valor||0),0) - despesasParaPDF.reduce((s,l)=>s+Number(l.valor||0),0);
      doc.setDrawColor(0); doc.setLineWidth(0.4); doc.line(15, y, 195, y); y += 5;
      doc.setFontSize(10); doc.setFont('helvetica','bold'); doc.setTextColor(0);
      doc.text('Saldo do Período', 150, y, { align:'right' });
      doc.setTextColor(saldoPeriodo>0?37:saldoPeriodo<0?220:16, saldoPeriodo>0?99:saldoPeriodo<0?38:120, saldoPeriodo>0?235:saldoPeriodo<0?38:60);
      doc.text(fmtR(saldoPeriodo), 192, y, { align:'right' });
      doc.setTextColor(0);
      y += 12;

      // ── Quadro Resumo (final) ──────────────────────────────────────────────
      if (y > 240) { doc.addPage(); y = 15; }
      doc.setFontSize(11); doc.setFont('helvetica','bold'); doc.setTextColor(0);
      doc.text('Quadro Resumo', 15, y); y += 6;
      [
        { label:'Saldo Anterior', val: saldoAnteriorUsado, cor: saldoAnteriorUsado>=0?[37,99,235]:[220,38,38] },
        { label:'Receitas Arco Real - Pg', val: totRecCalc,  cor:[16,120,60] },
        { label:'Receitas Arco Real - Pend.', val: totPendCalc, cor:[200,130,0] },
        { label:'Despesas Arco Real - Pg', val: totDespCalc, cor:[200,0,0] },
        { label: 'Saldo do Período', val: saldoCalc, cor: saldoCalc>0?[37,99,235]:saldoCalc<0?[220,38,38]:[16,120,60] },
        { label: 'Saldo Total (Acumulado)', val: saldoAnteriorUsado + saldoCalc, cor: (saldoAnteriorUsado + saldoCalc)>0?[37,99,235]:(saldoAnteriorUsado + saldoCalc)<0?[220,38,38]:[16,120,60] },
      ].forEach((lr, i) => {
        const bg = i%2===0?[245,245,245]:[255,255,255]; doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.rect(15, y, 180, 7, 'F');
        doc.setDrawColor(200); doc.setLineWidth(0.2); doc.rect(15, y, 180, 7, 'S');
        doc.setFont('helvetica','bold'); doc.setTextColor(60); doc.setFontSize(9);
        doc.text(lr.label, 20, y+4.5);
        doc.setTextColor(lr.cor[0], lr.cor[1], lr.cor[2]); doc.text(fmtR(lr.val), 192, y+4.5, { align:'right' });
        y += 7;
      });

      rodape();
      doc.save(opcoes.nomeArquivo || ('ArcoReal_' + labelFiltro.replace(/\//g,'_').replace(/ /g,'_') + '.pdf'));
      showSuccess(opcoes.mensagemFinal || 'PDF gerado!');
    } catch(e) {
      showError('Erro ao gerar PDF: ' + e.message);
    }
  };

  // ── Fechamento (mensal/semestral/anual) — busca seu próprio período,
  // independente do que está filtrado na tela, e reaproveita gerarPDF. ──────
  const gerarFechamento = async (tipoPeriodo, ano, valorPeriodo) => {
    await gerarPDFFechamentoArcoReal({
      tipoPeriodo,
      ano,
      mes: tipoPeriodo === 'mensal' ? valorPeriodo : undefined,
      semestre: tipoPeriodo === 'semestral' ? valorPeriodo : undefined,
      logoUrl: LOGO_ARCO_REAL,
      showSuccess,
      showError,
    });
  };

  if (!isOpen) return null;

  const sInp = { background:'var(--color-surface)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.45rem 0.75rem',fontSize:'0.875rem',width:'100%' };

  // Página cheia (dentro da área do Arco Real) ou modal (aberto de dentro
  // do Finanças da Loja) — no modo página não existe "moldura" de card
  // nenhuma, tudo fica direto na tela, igual ao Finanças da Loja.
  const wrapperStyle = modoPagina
    ? {}
    : { position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:9999,padding:'1rem' };

  const cardStyle = modoPagina
    ? { background:'transparent' }
    : { background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-xl)',width:'100%',maxWidth:'1200px',maxHeight:'92vh',overflow:'hidden',display:'flex',flexDirection:'column',boxShadow:'0 24px 64px rgba(0,0,0,0.4)' };


  // ── Celular: só consulta (lançar, quitar e relatórios ficam na versão completa) ──
  if (modoPagina && mobile) {
    const TXT = 'var(--color-text)', MUT = 'var(--color-text-muted)', BRD = 'var(--color-border)', BRD2 = 'var(--color-border-light)', ACC = 'var(--color-accent)';
    const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
    const v = (n) => (verValoresM ? fmtR(n) : 'R$ ••••••');
    const mudarMes = (d) => setFiltros(f => {
      if (!f.mes) return { ...f, ano: f.ano + d };
      let m = f.mes + d, a = f.ano;
      if (m < 1) { m = 12; a -= 1; } if (m > 12) { m = 1; a += 1; }
      return { ...f, mes: m, ano: a };
    });
    const rotuloPeriodo = filtros.mes ? `${MESES[filtros.mes - 1]} / ${filtros.ano}` : `Ano de ${filtros.ano}`;
    const cardM = (titulo, valor, cor, sub) => (
      <div style={{ background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 12, padding: '0.6rem 0.7rem', minWidth: 0 }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: cor }}>{titulo}</div>
        <div style={{ fontSize: '1.05rem', fontWeight: 800, color: cor, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{valor}</div>
        {sub && <div style={{ fontSize: '0.66rem', color: MUT }}>{sub}</div>}
      </div>
    );
    const secao = (t) => <div style={{ fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.06em', color: MUT, textTransform: 'uppercase', margin: '0.4rem 0 0' }}>{t}</div>;
    const grade = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 };
    const abaBtn = (k, t) => (
      <button key={k} type="button" onClick={() => setAbaM(k)} style={{ flex: 1, minWidth: 0, minHeight: '2.5rem', borderRadius: 10, fontWeight: 700, fontSize: '0.8rem', border: `1px solid ${abaM === k ? ACC : BRD2}`, background: abaM === k ? ACC : 'var(--color-surface)', color: abaM === k ? '#fff' : TXT }}>{t}</button>
    );
    const nomeDe = (l) => (l.membro_manual?.nome ? formatarNomeMembro(l.membro_manual.nome) : 'Arco Real');
    const linhaLanc = (l) => (
      <div key={l.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '0.55rem 0.7rem', borderBottom: `1px solid ${BRD}`, borderLeft: `3px solid ${l.tipo === 'receita' ? '#16a34a' : '#dc2626'}` }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.84rem', fontWeight: 700, color: TXT, overflowWrap: 'anywhere' }}>{l.descricao}</div>
          <div style={{ fontSize: '0.7rem', color: MUT }}>{fmtD(l.data_pagamento || l.data_vencimento)} · {nomeDe(l)}{subcategoria(l) ? ` · ${subcategoria(l)}` : ''}</div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ fontSize: '0.85rem', fontWeight: 800, color: l.tipo === 'receita' ? '#16a34a' : '#dc2626' }}>{v(l.valor)}</div>
          <div style={{ fontSize: '0.64rem', fontWeight: 700, color: l.status === 'pago' ? '#16a34a' : '#d97706' }}>{l.status === 'pago' ? '✓ Pago' : '⏳ Pendente'}</div>
        </div>
      </div>
    );
    // Membros: movimento de cada companheiro no período
    const porMembro = {};
    lancs.filter(l => l.origem_membro_id && l.tipo_pagamento !== 'compensacao').forEach(l => {
      const k = l.origem_membro_id;
      if (!porMembro[k]) porMembro[k] = { id: k, nome: l.membro_manual?.nome || '—', pago: 0, pend: 0, itens: [] };
      if (l.tipo === 'receita' && l.status === 'pago') porMembro[k].pago += Number(l.valor || 0);
      if (l.status === 'pendente') porMembro[k].pend += Number(l.valor || 0);
      porMembro[k].itens.push(l);
    });
    const listaMembros = Object.values(porMembro).sort((a, b) => b.pend - a.pend || a.nome.localeCompare(b.nome));
    const lancsM = lancs.filter(l => filtroLancM === 'todos' ? true : filtroLancM === 'pendente' ? l.status === 'pendente' : l.tipo === filtroLancM);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '0.75rem 0.6rem 1.2rem' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {abaBtn('geral', '📊 Geral')}{abaBtn('membros', '👥 Membros')}{abaBtn('lancamentos', '📋 Lançam.')}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {[[true, 'Mês'], [false, 'Ano todo']].map(([porMes, t]) => {
            const on = porMes ? !!filtros.mes : !filtros.mes;
            return <button key={t} type="button" onClick={() => setFiltros(f => ({ ...f, mes: porMes ? (f.mes || agora.getMonth() + 1) : 0 }))} style={{ flex: 1, minHeight: '2.3rem', borderRadius: 10, fontWeight: 700, fontSize: '0.8rem', border: `1px solid ${on ? ACC : BRD2}`, background: on ? ACC : 'transparent', color: on ? '#fff' : TXT }}>{t}</button>;
          })}
          <button type="button" onClick={() => setVerValoresM(x => !x)} aria-label={verValoresM ? 'Ocultar valores' : 'Mostrar valores'} style={{ width: '2.9rem', minHeight: '2.3rem', borderRadius: 10, border: `1px solid ${BRD2}`, background: 'var(--color-surface)', fontSize: '1rem' }}>{verValoresM ? '🙈' : '👁️'}</button>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button type="button" onClick={() => mudarMes(-1)} style={{ width: '2.6rem', height: '2.6rem', borderRadius: 10, border: `1px solid ${BRD2}`, background: 'var(--color-surface)', color: TXT, fontSize: '1.1rem' }}>‹</button>
          <div style={{ flex: 1, textAlign: 'center', fontWeight: 800, color: TXT, background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 10, padding: '0.55rem 0' }}>{rotuloPeriodo}</div>
          <button type="button" onClick={() => mudarMes(1)} style={{ width: '2.6rem', height: '2.6rem', borderRadius: 10, border: `1px solid ${BRD2}`, background: 'var(--color-surface)', color: TXT, fontSize: '1.1rem' }}>›</button>
        </div>
        {loading && <p style={{ textAlign: 'center', color: MUT, padding: '1rem' }}>Carregando...</p>}

        {!loading && abaM === 'geral' && (<>
          {secao('Período')}
          <div style={grade}>
            {cardM('📈 Receitas pagas', v(totRec), '#16a34a', `${recPagas.length} lançamento(s)`)}
            {cardM('📉 Despesas', v(totDesp), '#dc2626', `${despesas.length} lançamento(s)`)}
            {cardM('📊 Saldo do período', v(saldo), saldo >= 0 ? '#3b82f6' : '#dc2626', 'Receitas − despesas')}
            {cardM('💰 Saldo anterior', v(totaisGerais.saldoAnterior), '#8b5cf6', 'Antes do período')}
          </div>
          {secao('Saldo atual')}
          <div style={{ background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 12, padding: '0.7rem 0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#3b82f6' }}>💎 Valor atual</span>
            <span style={{ fontSize: '1.1rem', fontWeight: 800, color: totaisGerais.saldoGeral >= 0 ? '#3b82f6' : '#dc2626' }}>{v(totaisGerais.saldoGeral)}</span>
          </div>
          {secao('Pendências (geral)')}
          <div style={grade}>
            {cardM('⏳ A receber', v(totaisGerais.pendReceitaGeral), '#f59e0b', 'Pendentes')}
            {cardM('⏰ A pagar', v(totaisGerais.pendDespesaGeral), TXT, 'Pendentes')}
          </div>
          {secao('Tronco do Arco Real')}
          <div style={{ background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 12, padding: '0.7rem 0.8rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: TXT }}>💰 Saldo acumulado</span>
              <span style={{ fontSize: '1.05rem', fontWeight: 800, color: TXT }}>{v(troncoArcoReal.total)}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8, paddingTop: 8, borderTop: `1px solid ${BRD}` }}>
              <div><div style={{ fontSize: '0.7rem', color: MUT }}>🏦 Banco</div><div style={{ fontWeight: 800, color: '#3b82f6' }}>{v(troncoArcoReal.banco)}</div></div>
              <div><div style={{ fontSize: '0.7rem', color: MUT }}>💵 Espécie</div><div style={{ fontWeight: 800, color: '#16a34a' }}>{v(troncoArcoReal.especie)}</div></div>
            </div>
          </div>
        </>)}

        {!loading && abaM === 'membros' && (<>
          <div style={{ fontSize: '0.75rem', color: MUT }}>{listaMembros.length} companheiro(s) com lançamento em {rotuloPeriodo.toLowerCase()}</div>
          {listaMembros.map(m => {
            const aberto = membroAbertoM === m.id;
            return (
              <div key={m.id} style={{ background: 'var(--color-surface)', border: `1px solid ${m.pend > 0 ? 'rgba(245,158,11,0.5)' : BRD}`, borderRadius: 12, overflow: 'hidden' }}>
                <button type="button" onClick={() => setMembroAbertoM(aberto ? null : m.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '0.65rem 0.8rem', background: 'transparent', border: 'none', color: TXT, textAlign: 'left' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', overflowWrap: 'anywhere' }}>{formatarNomeMembro(m.nome)}</div>
                    <div style={{ fontSize: '0.7rem', color: MUT }}>{m.itens.length} lançamento(s)</div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#16a34a' }}>{v(m.pago)}</div>
                    {m.pend > 0 && <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#f59e0b' }}>⏳ {v(m.pend)}</div>}
                  </div>
                  <span style={{ color: MUT, fontSize: '0.8rem' }}>{aberto ? '▴' : '▾'}</span>
                </button>
                {aberto && <div style={{ borderTop: `1px solid ${BRD}` }}>{m.itens.map(linhaLanc)}</div>}
              </div>
            );
          })}
          {listaMembros.length === 0 && <div style={{ padding: '1.5rem', textAlign: 'center', color: MUT }}>Nenhum lançamento de companheiro no período.</div>}
        </>)}

        {!loading && abaM === 'lancamentos' && (<>
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
            {[['todos', 'Todos'], ['receita', 'Receitas'], ['despesa', 'Despesas'], ['pendente', 'Pendentes']].map(([k, t]) => (
              <button key={k} type="button" onClick={() => setFiltroLancM(k)} style={{ border: `1px solid ${filtroLancM === k ? ACC : BRD2}`, background: filtroLancM === k ? ACC : 'transparent', color: filtroLancM === k ? '#fff' : TXT, borderRadius: 999, padding: '0.4rem 0.8rem', fontSize: '0.78rem', fontWeight: 600, whiteSpace: 'nowrap' }}>{t}</button>
            ))}
          </div>
          <div style={{ fontSize: '0.75rem', color: MUT }}>{lancsM.length} lançamento(s)</div>
          <div style={{ background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 12, overflow: 'hidden' }}>
            {lancsM.map(linhaLanc)}
            {lancsM.length === 0 && <div style={{ padding: '1.5rem', textAlign: 'center', color: MUT }}>Nenhum lançamento.</div>}
          </div>
        </>)}

        <p style={{ textAlign: 'center', color: MUT, fontSize: '0.75rem', margin: '0.3rem 0 0' }}>Para lançar, quitar ou gerar relatórios, use a versão completa (PC).</p>
      </div>
    );
  }

  return (
    <div style={wrapperStyle}>
      <div style={cardStyle}>

        {/* Header */}
        <div style={{ background:'linear-gradient(135deg,#1e3a5f,#2d6a9f)',padding:'1.25rem 1.5rem',display:'flex',justifyContent:'space-between',alignItems:'center',borderRadius: modoPagina ? 'var(--radius-xl)' : 0, marginBottom: modoPagina ? '1rem' : 0 }}>
          <div>
            <h2 style={{ color:'#fff',fontWeight:'800',fontSize:'1.2rem',margin:0 }}>🔺 Arco Real — Controle Financeiro</h2>
            <p style={{ color:'rgba(255,255,255,0.75)',margin:'0.2rem 0 0',fontSize:'0.82rem' }}>{lancs.length} registro(s) no período</p>
          </div>
          {!modoPagina && (
            <button onClick={onClose} style={{ background:'rgba(255,255,255,0.15)',border:'none',color:'#fff',borderRadius:'50%',width:'2.25rem',height:'2.25rem',fontSize:'1.3rem',fontWeight:'700',cursor:'pointer' }}>×</button>
          )}
        </div>

        <div style={{ flex:1,overflowY: modoPagina ? 'visible' : 'auto',padding:'1.25rem',display:'flex',flexDirection:'column',gap:'1rem' }}>

          {/* Modal: novo lançamento / editar lançamento */}
          {showForm && (
            <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" style={{zIndex:10000}} onClick={() => { setShowForm(false); setEditandoId(null); }}>
              <div id="arco-form" className="rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto" style={{ background:'var(--color-surface)',border:'1px solid var(--color-border)' }} onClick={e => e.stopPropagation()}>
                <div className="sticky top-0 border-b px-6 py-4" style={{ background:'linear-gradient(135deg,#1e3a5f,#2d6a9f)',borderColor:'var(--color-border)' }}>
                  <h3 className="text-lg font-bold" style={{ color:'#fff' }}>
                    {editandoId ? '✏️ Editar Lançamento' : '+ Novo Lançamento Manual'}
                  </h3>
                </div>

                <div className="p-6" style={{ display:'flex',flexDirection:'column',gap:'0.75rem' }}>

              {/* Tipo */}
              <div style={{ display:'flex',gap:'0.5rem' }}>
                {[['receita','✅ Receita (Entrada)'],['despesa','🔺 Repasse (Saída)']].map(([v,l]) => (
                  <button key={v} onClick={() => setForm(f=>({...f,tipo:v}))}
                    style={{ flex:1,padding:'0.45rem',borderRadius:'var(--radius-md)',border:'1px solid',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',
                      background:form.tipo===v?(v==='receita'?'#16a34a':'#dc2626'):'var(--color-surface)',
                      color:form.tipo===v?'#fff':'var(--color-text)',
                      borderColor:form.tipo===v?(v==='receita'?'#16a34a':'#dc2626'):'var(--color-border)' }}>
                    {l}
                  </button>
                ))}
              </div>

              <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:'0.5rem' }}>
                <div style={{ gridColumn:'1 / -1' }}>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Descrição *</label>
                  <input value={form.descricao} onChange={e=>setForm(f=>({...f,descricao:e.target.value}))}
                    placeholder="Ex: Doação Acácia ao Arco Real" style={sInp} />
                </div>
                <div style={{ gridColumn:'1 / -1' }}>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Subcategoria</label>
                  <select value={form.categoria_id} onChange={e=>setForm(f=>({...f,categoria_id:e.target.value}))} style={sInp}>
                    <option value="">— Sem subcategoria —</option>
                    {categorias.filter(c => c.tipo === form.tipo).map(c => (
                      <option key={c.id} value={c.id}>{c.nome}</option>
                    ))}
                  </select>
                </div>
                <div style={{ gridColumn:'1 / -1' }}>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Membro (opcional)</label>
                  <select value={form.origem_membro_id} onChange={e=>setForm(f=>({...f,origem_membro_id:e.target.value}))} style={sInp}>
                    <option value="">— Arco Real (institucional, sem membro) —</option>
                    {membros.map(m => (
                      <option key={m.id} value={m.id}>{m.nome}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Valor *</label>
                  <input type="number" step="0.01" value={form.valor} onChange={e=>setForm(f=>({...f,valor:e.target.value}))}
                    placeholder="0,00" style={sInp} />
                </div>
                <div>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Data de Pagamento *</label>
                  <input type="date" value={form.data_vencimento} onChange={e=>setForm(f=>({...f,data_vencimento:e.target.value}))} style={sInp} />
                </div>
                <div>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Tipo de Pagamento</label>
                  <select value={form.tipo_pagamento} onChange={e=>setForm(f=>({...f,tipo_pagamento:e.target.value}))} style={sInp}>
                    {TIPOS_PAGAMENTO.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div style={{ gridColumn:'1 / -1' }}>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Status *</label>
                  <div style={{ display:'flex',gap:'0.5rem' }}>
                    {[['pago','✓ Pago/Realizado'],['pendente','⏳ Pendente']].map(([v,l]) => (
                      <button key={v} onClick={() => setForm(f=>({...f,status:v}))}
                        style={{ flex:1,padding:'0.4rem',borderRadius:'var(--radius-md)',border:'1px solid',fontWeight:'600',fontSize:'0.82rem',cursor:'pointer',
                          background:form.status===v?(v==='pago'?'#16a34a':'#d97706'):'var(--color-surface)',
                          color:form.status===v?'#fff':'var(--color-text)',
                          borderColor:form.status===v?(v==='pago'?'#16a34a':'#d97706'):'var(--color-border)' }}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ gridColumn:'1 / -1' }}>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Observações</label>
                  <input value={form.observacoes} onChange={e=>setForm(f=>({...f,observacoes:e.target.value}))}
                    placeholder="Opcional" style={sInp} />
                </div>
              </div>

              <div style={{ display:'flex', gap:'0.5rem' }}>
                <button onClick={editandoId ? salvarEdicao : salvarLancamento} disabled={salvando}
                  style={{ flex:1,padding:'0.6rem',background:form.tipo==='receita'?'#16a34a':'#dc2626',color:'#fff',border:'none',borderRadius:'var(--radius-lg)',fontWeight:'700',cursor:salvando?'not-allowed':'pointer',opacity:salvando?0.7:1 }}>
                  {salvando ? 'Salvando...' : editandoId ? '💾 Salvar Alterações' : '💾 Salvar Lançamento'}
                </button>
                <button onClick={() => { setEditandoId(null); setShowForm(false); setForm({ tipo:'receita', descricao:'', valor:'', data_vencimento: hojeISO(), status:'pago', observacoes:'', categoria_id:'', tipo_pagamento:'pix', origem_membro_id:'' }); }}
                  style={{ padding:'0.6rem 1rem',background:'var(--color-surface)',color:'var(--color-text-muted)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-lg)',fontWeight:'600',cursor:'pointer' }}>
                  Cancelar
                </button>
              </div>
                </div>
              </div>
            </div>
          )}

          {loading ? (
            <div style={{ textAlign:'center',padding:'2rem',color:'var(--color-text-muted)' }}>Carregando...</div>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_220px] gap-3" style={{ alignItems:'stretch' }}>
              <div style={{ minWidth:0, display:'flex', flexDirection:'column', gap:'0.75rem', height:'100%' }}>
              {/* LINHA 1: Saldo Anterior | Receitas · Despesas · Saldo */}
              <div className="grid grid-cols-1 md:grid-cols-[1fr_3fr] gap-2" style={{ flex:1, alignItems:'stretch' }}>

              {/* Saldo Anterior */}
              <div style={{ background:'var(--color-surface-2)', border:'1px solid rgba(30,58,95,0.4)', borderRadius:'var(--radius-lg)', padding:'0.6rem 0.75rem', borderTop:'3px solid #1e3a5f' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:'0.4rem', marginBottom:'0.5rem' }}>
                    <div style={{ width:'3px', height:'10px', background:'#1e3a5f', borderRadius:'2px' }} />
                    <span style={{ fontSize:'0.62rem', fontWeight:'700', color:'#3b82f6', textTransform:'uppercase', letterSpacing:'0.07em' }}>Saldo Anterior</span>
                  </div>
                  <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.6rem' }}>
                    <p style={{ margin:'0 0 0.2rem', fontSize:'0.68rem', fontWeight:'700', color:'var(--color-text-muted)', textTransform:'uppercase' }}>Saldo Anterior</p>
                    <p style={{ margin:0, fontSize:'1.25rem', fontWeight:'800', color: totaisGerais.saldoAnterior >= 0 ? '#3b82f6' : '#dc2626' }}>{fmtR(totaisGerais.saldoAnterior)}</p>
                  </div>
              </div>

              {/* Receitas · Despesas · Saldo (do período filtrado) */}
              <div style={{ background:'var(--color-surface-2)', border:'1px solid rgba(45,106,159,0.4)', borderRadius:'var(--radius-lg)', padding:'0.6rem 0.75rem', borderTop:'3px solid #2d6a9f' }}>
                <div style={{ display:'flex', alignItems:'center', gap:'0.4rem', marginBottom:'0.5rem' }}>
                  <div style={{ width:'3px', height:'10px', background:'#2d6a9f', borderRadius:'2px' }} />
                  <span style={{ fontSize:'0.62rem', fontWeight:'700', color:'#60a5fa', textTransform:'uppercase', letterSpacing:'0.07em' }}>Receitas · Despesas · Saldo</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    { label:'Recebido (Pago)',  val:totRec,  sub:recPagas.length+' lançamento(s)', cor:'#16a34a' },
                    { label:'Despesas Arco Real', val:totDesp, sub:despesas.length+' lançamento(s)', cor:'#dc2626' },
                    { label: 'Saldo do Período', val:saldo, sub: saldo>0?'Positivo':saldo<0?'Negativo':'Zerado', cor: saldo>0?'#2563eb':saldo<0?'#dc2626':'#16a34a' },
                  ].map((c,i) => (
                    <div key={i} style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.6rem' }}>
                      <p style={{ margin:'0 0 0.2rem', fontSize:'0.68rem', fontWeight:'700', color:'var(--color-text-muted)', textTransform:'uppercase' }}>{c.label}</p>
                      <p style={{ margin:'0 0 0.2rem', fontSize:'1.1rem', fontWeight:'800', color:c.cor }}>{fmtR(c.val)}</p>
                      <p style={{ margin:0, fontSize:'0.64rem', color:'var(--color-text-muted)' }}>{c.sub}</p>
                    </div>
                  ))}
                </div>
              </div>
              </div>{/* fim linha 1 */}

              {/* LINHA 2: Saldos Atuais | Pendências */}
              <div className="grid grid-cols-1 md:grid-cols-[1fr_2fr] gap-2" style={{ flex:1, alignItems:'stretch' }}>

              {/* Saldos Atuais (sempre o total corrente, não filtrado por período) */}
              <div style={{ background:'var(--color-surface-2)', border:'1px solid rgba(59,130,246,0.4)', borderRadius:'var(--radius-lg)', padding:'0.6rem 0.75rem', borderTop:'3px solid #3b82f6' }}>
                <div style={{ display:'flex', alignItems:'center', gap:'0.4rem', marginBottom:'0.5rem' }}>
                  <div style={{ width:'3px', height:'10px', background:'#3b82f6', borderRadius:'2px' }} />
                  <span style={{ fontSize:'0.62rem', fontWeight:'700', color:'#3b82f6', textTransform:'uppercase', letterSpacing:'0.07em' }}>Saldos Atuais</span>
                </div>
                <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.6rem' }}>
                  <p style={{ margin:'0 0 0.2rem', fontSize:'0.68rem', fontWeight:'700', color:'var(--color-text-muted)', textTransform:'uppercase' }}>Valor Atual</p>
                  <p style={{ margin:0, fontSize:'1.25rem', fontWeight:'800', color: totaisGerais.saldoGeral>0?'#3b82f6':totaisGerais.saldoGeral<0?'#dc2626':'#16a34a' }}>{fmtR(totaisGerais.saldoGeral)}</p>
                </div>
              </div>

              {/* Pendências (sempre o total corrente) */}
              <div style={{ background:'var(--color-surface-2)', border:'1px solid rgba(14,165,233,0.4)', borderRadius:'var(--radius-lg)', padding:'0.6rem 0.75rem', borderTop:'3px solid #0ea5e9' }}>
                <div style={{ display:'flex', alignItems:'center', gap:'0.4rem', marginBottom:'0.5rem' }}>
                  <div style={{ width:'3px', height:'10px', background:'#0ea5e9', borderRadius:'2px' }} />
                  <span style={{ fontSize:'0.62rem', fontWeight:'700', color:'#0ea5e9', textTransform:'uppercase', letterSpacing:'0.07em' }}>Pendências</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.6rem' }}>
                    <p style={{ margin:'0 0 0.2rem', fontSize:'0.68rem', fontWeight:'700', color:'var(--color-text-muted)', textTransform:'uppercase' }}>A Receber</p>
                    <p style={{ margin:0, fontSize:'1.1rem', fontWeight:'800', color:'#d97706' }}>{fmtR(totaisGerais.pendReceitaGeral)}</p>
                  </div>
                  <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.6rem' }}>
                    <p style={{ margin:'0 0 0.2rem', fontSize:'0.68rem', fontWeight:'700', color:'var(--color-text-muted)', textTransform:'uppercase' }}>A Pagar</p>
                    <p style={{ margin:0, fontSize:'1.1rem', fontWeight:'800', color:'#d97706' }}>{fmtR(totaisGerais.pendDespesaGeral)}</p>
                  </div>
                </div>
              </div>
              </div>{/* fim linha 2 */}

              </div>

              {/* COLUNA DIREITA: Tronco de Solidariedade do Arco Real */}
              <div style={{ background:'var(--color-surface-2)',border:'1px solid rgba(245,158,11,0.35)',borderRadius:'var(--radius-lg)',padding:'0.6rem 0.75rem',borderTop:'3px solid #f59e0b',display:'flex',flexDirection:'column' }}>
                <div style={{ display:'flex',alignItems:'center',gap:'0.4rem',marginBottom:'0.5rem' }}>
                  <div style={{ width:'3px',height:'10px',background:'#f59e0b',borderRadius:'2px' }} />
                  <span style={{ fontSize:'0.62rem',fontWeight:'700',color:'#f59e0b',textTransform:'uppercase',letterSpacing:'0.07em' }}>Tronco Arco Real</span>
                </div>
                <div style={{ background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-lg)',padding:'0.75rem',display:'flex',flexDirection:'column',gap:'0.5rem',flex:1 }}>
                  <div style={{ display:'flex',alignItems:'center',gap:'0.5rem',paddingBottom:'0.5rem',borderBottom:'1px solid var(--color-border)' }}>
                    <span style={{ fontSize:'1.3rem' }}>💰</span>
                    <div style={{ flex:1,textAlign:'center' }}>
                      <p style={{ fontSize:'0.74rem',fontWeight:'700',margin:0,color:'var(--color-text)' }}>Tronco Arco Real</p>
                      <p style={{ fontSize:'0.6rem',margin:'0.1rem 0 0',color:'var(--color-text-muted)' }}>Saldo acumulado</p>
                      <p style={{ fontSize:'0.95rem',fontWeight:'800',marginTop:'0.2rem',color: troncoArcoReal.total>=0?'var(--color-text)':'#ef4444' }}>{fmtR(troncoArcoReal.total)}</p>
                    </div>
                  </div>

                  <div style={{ background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem' }}>
                    <div style={{ display:'flex',alignItems:'flex-start',gap:'0.4rem' }}>
                      <span style={{ fontSize:'1rem' }}>🏦</span>
                      <div style={{ flex:1,minWidth:0 }}>
                        <p style={{ fontSize:'0.75rem',fontWeight:'600',margin:0,color:'var(--color-text)' }}>Banco</p>
                        <p style={{ fontSize:'0.58rem',margin:0,color:'var(--color-text-muted)' }}>PIX, Transf., Cartão</p>
                        <p style={{ fontSize:'0.85rem',fontWeight:'800',marginTop:'0.2rem',color: troncoArcoReal.banco>=0?'var(--color-accent)':'#ef4444' }}>{fmtR(troncoArcoReal.banco)}</p>
                      </div>
                    </div>
                  </div>

                  <div style={{ background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem' }}>
                    <div style={{ display:'flex',alignItems:'flex-start',gap:'0.4rem',marginBottom:'0.4rem' }}>
                      <span style={{ fontSize:'1rem' }}>💵</span>
                      <div style={{ flex:1,minWidth:0 }}>
                        <p style={{ fontSize:'0.75rem',fontWeight:'600',margin:0,color:'var(--color-text)' }}>Espécie</p>
                        <p style={{ fontSize:'0.58rem',margin:0,color:'var(--color-text-muted)' }}>Dinheiro físico</p>
                        <p style={{ fontSize:'0.85rem',fontWeight:'800',marginTop:'0.2rem',color: troncoArcoReal.especie>=0?'#10b981':'#ef4444' }}>{fmtR(troncoArcoReal.especie)}</p>
                      </div>
                    </div>
                    {troncoArcoReal.especie > 0 && !somenteLeitura && (
                      <button onClick={() => setModalSangriaTroncoAberto(true)}
                        style={{ width:'100%',padding:'0.35rem',background:'#f59e0b',color:'#111827',border:'none',borderRadius:'var(--radius-md)',fontWeight:'700',fontSize:'0.68rem',cursor:'pointer' }}>
                        🔥 Fazer Sangria
                      </button>
                    )}
                  </div>
                </div>
              </div>
              </div>


              {/* Filtros — mesmo padrão do Finanças da Loja (abaixo dos quadros) */}
              <div style={{ background:'var(--color-surface-2)',padding:'0.85rem 1rem',borderRadius:'var(--radius-lg)',border:'1px solid var(--color-border)' }}>
                <div style={{ display:'flex',gap:'1rem',alignItems:'flex-end',flexWrap:'wrap' }}>
                  <div>
                    <label style={{ display:'block',fontSize:'0.7rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Mês</label>
                    <select value={filtros.mes} onChange={e=>setFiltros(f=>({...f,mes:parseInt(e.target.value)}))} style={{...sInp,width:'auto'}}>
                      <option value={0}>Todos</option>
                      {MESES.map((m,i) => <option key={i} value={i+1}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={{ display:'block',fontSize:'0.7rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Ano</label>
                    <select value={filtros.ano} onChange={e=>setFiltros(f=>({...f,ano:parseInt(e.target.value)}))} style={{...sInp,width:'auto'}}>
                      {anosDisponiveis.map(a => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={{ display:'block',fontSize:'0.7rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Tipo</label>
                    <select value={filtros.tipo} onChange={e=>setFiltros(f=>({...f,tipo:e.target.value}))} style={{...sInp,width:'auto'}}>
                      <option value="">Todos</option>
                      <option value="receita">Receita</option>
                      <option value="despesa">Despesa</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display:'block',fontSize:'0.7rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Categoria</label>
                    <select value={filtros.categoria} onChange={e=>setFiltros(f=>({...f,categoria:e.target.value}))} style={{...sInp,width:'auto',minWidth:'180px'}}>
                      <option value="">Todas</option>
                      {categorias.map(c => <option key={c.id} value={c.nome}>{c.nome}</option>)}
                      <option value="Sem subcategoria">Sem subcategoria</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display:'block',fontSize:'0.7rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Status</label>
                    <select value={filtros.status} onChange={e=>setFiltros(f=>({...f,status:e.target.value}))} style={{...sInp,width:'auto'}}>
                      <option value="">Todos</option>
                      <option value="pago">Pago</option>
                      <option value="pendente">Pendente</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display:'block',fontSize:'0.7rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Origem</label>
                    <select value={filtros.origem} onChange={e=>setFiltros(f=>({...f,origem:e.target.value}))} style={{...sInp,width:'auto'}}>
                      <option value="">Todas</option>
                      <option value="manual">Manual</option>
                      <option value="loja">Loja</option>
                    </select>
                  </div>
                  <div style={{ marginLeft:'auto',display:'flex',gap:'0.5rem',position:'relative' }}>
                    {/* Menu Registros */}
                    {!somenteLeitura && (<div style={{ position:'relative' }}>
                      <button onClick={() => { setMenuRegistrosAberto(v=>!v); setMenuRelatoriosAberto(false); }}
                        style={{ padding:'0.45rem 0.9rem',borderRadius:'var(--radius-md)',border:'1px solid var(--color-border)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',background: menuRegistrosAberto ? '#16a34a' : 'var(--color-surface)',color: menuRegistrosAberto ? '#fff' : 'var(--color-text)',display:'flex',alignItems:'center',gap:'0.35rem' }}>
                        📋 Registros <span style={{ fontSize:'0.65rem' }}>{menuRegistrosAberto ? '▲' : '▼'}</span>
                      </button>
                      {menuRegistrosAberto && (
                        <div style={{ position:'absolute', top:'110%', right:0, zIndex:50, background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', boxShadow:'0 10px 30px rgba(0,0,0,0.35)', minWidth:'220px', overflow:'hidden' }}>
                          <button onClick={() => { setShowForm(v=>!v); setMenuRegistrosAberto(false); }}
                            style={{ display:'block', width:'100%', textAlign:'left', padding:'0.6rem 0.9rem', border:'none', background:'transparent', color:'var(--color-text)', fontSize:'0.85rem', cursor:'pointer' }}>
                            {showForm ? '✕ Cancelar Novo Lançamento' : '➕ Novo Lançamento'}
                          </button>
                          <button onClick={() => { setModalLoteAberto(true); setMenuRegistrosAberto(false); }}
                            style={{ display:'block', width:'100%', textAlign:'left', padding:'0.6rem 0.9rem', border:'none', borderTop:'1px solid var(--color-border)', background:'transparent', color:'var(--color-text)', fontSize:'0.85rem', cursor:'pointer' }}>
                            👥 Lançamento em Lote
                          </button>
                          <button onClick={() => { abrirSeletorAbatimento(); setMenuRegistrosAberto(false); }}
                            style={{ display:'block', width:'100%', textAlign:'left', padding:'0.6rem 0.9rem', border:'none', borderTop:'1px solid var(--color-border)', background:'transparent', color:'#8b5cf6', fontSize:'0.85rem', cursor:'pointer', fontWeight:600 }}>
                            ⚖️ Abatimento
                          </button>
                        </div>
                      )}
                    </div>)}

                    {/* Menu Relatórios */}
                    <div style={{ position:'relative' }}>
                      <button onClick={() => { setMenuRelatoriosAberto(v=>!v); setMenuRegistrosAberto(false); }}
                        style={{ padding:'0.45rem 0.9rem',borderRadius:'var(--radius-md)',border:'none',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',background:'#1e3a5f',color:'#fff',display:'flex',alignItems:'center',gap:'0.35rem' }}>
                        📄 Relatórios <span style={{ fontSize:'0.65rem' }}>{menuRelatoriosAberto ? '▲' : '▼'}</span>
                      </button>
                      {menuRelatoriosAberto && (
                        <div style={{ position:'absolute', top:'110%', right:0, zIndex:50, background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', boxShadow:'0 10px 30px rgba(0,0,0,0.35)', minWidth:'240px', overflow:'hidden' }}>
                          <button onClick={() => { setModalFechamentoAberto(true); setMenuRelatoriosAberto(false); }}
                            style={{ display:'block', width:'100%', textAlign:'left', padding:'0.6rem 0.9rem', border:'none', background:'transparent', color:'var(--color-text)', fontSize:'0.85rem', cursor:'pointer' }}>
                            📑 Fechamento (Mensal/Sem./Anual)
                          </button>
                          <button onClick={() => { setModalSituacaoAberto(true); setMenuRelatoriosAberto(false); }}
                            style={{ display:'block', width:'100%', textAlign:'left', padding:'0.6rem 0.9rem', border:'none', borderTop:'1px solid var(--color-border)', background:'transparent', color:'var(--color-text)', fontSize:'0.85rem', cursor:'pointer' }}>
                            📊 Situação dos Membros
                          </button>
                          <button onClick={() => { setSeletorExtratoAberto(true); setMenuRelatoriosAberto(false); }}
                            style={{ display:'block', width:'100%', textAlign:'left', padding:'0.6rem 0.9rem', border:'none', borderTop:'1px solid var(--color-border)', background:'transparent', color:'var(--color-text)', fontSize:'0.85rem', cursor:'pointer' }}>
                            📄 Relatório de Pendências (Individual)
                          </button>
                          <button onClick={() => { setSeletorExtratoLoteAberto(true); setMenuRelatoriosAberto(false); }}
                            style={{ display:'block', width:'100%', textAlign:'left', padding:'0.6rem 0.9rem', border:'none', borderTop:'1px solid var(--color-border)', background:'transparent', color:'var(--color-text)', fontSize:'0.85rem', cursor:'pointer' }}>
                            📄 Relatório de Pendências (Lote)
                          </button>
                          <button onClick={() => { gerarPDF(); setMenuRelatoriosAberto(false); }}
                            style={{ display:'block', width:'100%', textAlign:'left', padding:'0.6rem 0.9rem', border:'none', borderTop:'1px solid var(--color-border)', background:'transparent', color:'var(--color-text)', fontSize:'0.85rem', cursor:'pointer' }}>
                            📄 PDF (Período Atual)
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Modal de Fechamento — escolhe o tipo de período e gera o PDF */}
              {modalFechamentoAberto && (
                <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:10000, padding:'1rem' }}>
                  <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-xl)', padding:'1.5rem', maxWidth:'420px', width:'100%' }}>
                    <h3 style={{ fontSize:'1rem', fontWeight:700, color:'var(--color-text)', marginBottom:'1rem' }}>📑 Fechamento</h3>

                    <div style={{ marginBottom:'0.85rem' }}>
                      <label style={{ display:'block', fontSize:'0.72rem', fontWeight:700, color:'var(--color-text-muted)', textTransform:'uppercase', marginBottom:'0.3rem' }}>Tipo de Período</label>
                      <div style={{ display:'flex', gap:'0.4rem' }}>
                        {[['mensal','Mensal'],['semestral','Semestral'],['anual','Anual']].map(([id,label]) => (
                          <button key={id} onClick={() => setFechamentoForm(f => ({ ...f, tipo: id }))}
                            style={{ flex:1, padding:'0.45rem', borderRadius:'var(--radius-md)', border:'1px solid var(--color-border)', fontWeight:700, fontSize:'0.78rem', cursor:'pointer',
                              background: fechamentoForm.tipo === id ? 'var(--color-accent)' : 'var(--color-surface-2)',
                              color: fechamentoForm.tipo === id ? '#fff' : 'var(--color-text)' }}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display:'grid', gridTemplateColumns: fechamentoForm.tipo === 'anual' ? '1fr' : '1fr 1fr', gap:'0.75rem' }}>
                      {fechamentoForm.tipo === 'mensal' && (
                        <div>
                          <label style={{ display:'block', fontSize:'0.72rem', fontWeight:700, color:'var(--color-text-muted)', textTransform:'uppercase', marginBottom:'0.3rem' }}>Mês</label>
                          <select value={fechamentoForm.mes} onChange={e => setFechamentoForm(f => ({ ...f, mes: Number(e.target.value) }))} style={sInp}>
                            {MESES.map((m,i) => <option key={i} value={i+1}>{m}</option>)}
                          </select>
                        </div>
                      )}
                      {fechamentoForm.tipo === 'semestral' && (
                        <div>
                          <label style={{ display:'block', fontSize:'0.72rem', fontWeight:700, color:'var(--color-text-muted)', textTransform:'uppercase', marginBottom:'0.3rem' }}>Semestre</label>
                          <select value={fechamentoForm.semestre} onChange={e => setFechamentoForm(f => ({ ...f, semestre: Number(e.target.value) }))} style={sInp}>
                            <option value={1}>1º Semestre</option>
                            <option value={2}>2º Semestre</option>
                          </select>
                        </div>
                      )}
                      <div>
                        <label style={{ display:'block', fontSize:'0.72rem', fontWeight:700, color:'var(--color-text-muted)', textTransform:'uppercase', marginBottom:'0.3rem' }}>Ano</label>
                        <select value={fechamentoForm.ano} onChange={e => setFechamentoForm(f => ({ ...f, ano: Number(e.target.value) }))} style={sInp}>
                          {anosDisponiveis.map(a => <option key={a} value={a}>{a}</option>)}
                        </select>
                      </div>
                    </div>

                    <div style={{ display:'flex', gap:'0.5rem', marginTop:'1.5rem' }}>
                      <button onClick={() => setModalFechamentoAberto(false)}
                        style={{ flex:1, padding:'0.6rem', background:'var(--color-surface-2)', color:'var(--color-text)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-lg)', fontWeight:600, cursor:'pointer' }}>
                        Cancelar
                      </button>
                      <button
                        disabled={gerandoFechamento}
                        onClick={async () => {
                          setGerandoFechamento(true);
                          const valorPeriodo = fechamentoForm.tipo === 'mensal' ? fechamentoForm.mes : fechamentoForm.tipo === 'semestral' ? fechamentoForm.semestre : null;
                          await gerarFechamento(fechamentoForm.tipo, fechamentoForm.ano, valorPeriodo);
                          setGerandoFechamento(false);
                          setModalFechamentoAberto(false);
                        }}
                        style={{ flex:2, padding:'0.6rem', background:'#1e3a5f', color:'#fff', border:'none', borderRadius:'var(--radius-lg)', fontWeight:700, cursor: gerandoFechamento ? 'not-allowed' : 'pointer', opacity: gerandoFechamento ? 0.7 : 1 }}>
                        {gerandoFechamento ? '⏳ Gerando...' : '📑 Gerar Fechamento'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {modalSituacaoAberto && (
                <ModalSituacaoMembrosArcoReal onClose={() => setModalSituacaoAberto(false)} />
              )}

              {/* Resumo por Subcategoria — oculto por enquanto, a pedido do Mauro (2026-09).
                  Reativar: remover este comentário e o bloco abaixo volta a aparecer.
              {todasSubcategorias.length > 0 && (
                <div style={{ display:'flex',flexDirection:'column',gap:'0.75rem' }}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div style={{ background:'var(--color-surface-2)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-lg)',overflow:'hidden' }}>
                      <div style={{ padding:'0.5rem 0.85rem',background:'rgba(22,163,74,0.12)',borderBottom:'1px solid var(--color-border)' }}>
                        <span style={{ fontWeight:'700',color:'#16a34a',fontSize:'0.82rem' }}>Receitas por Subcategoria</span>
                      </div>
                      {receitasPorSub.length > 0 ? receitasPorSub.map((g,i) => (
                        <div key={g.nome} style={{ display:'flex',justifyContent:'space-between',alignItems:'center',padding:'0.5rem 0.85rem',background:i%2===0?'var(--color-surface)':'var(--color-surface-2)',borderBottom:'1px solid var(--color-border)',fontSize:'0.8rem' }}>
                          <span style={{ color:'var(--color-text)' }}>{g.nome} <span style={{ color:'var(--color-text-muted)',fontSize:'0.72rem' }}>({g.qtd})</span></span>
                          <span style={{ fontWeight:'700',color:'#16a34a' }}>{fmtR(g.valor)}</span>
                        </div>
                      )) : <p style={{ padding:'0.75rem',color:'var(--color-text-muted)',fontSize:'0.8rem',margin:0 }}>Nenhuma receita.</p>}
                    </div>

                    <div style={{ background:'var(--color-surface-2)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-lg)',overflow:'hidden' }}>
                      <div style={{ padding:'0.5rem 0.85rem',background:'rgba(220,38,38,0.12)',borderBottom:'1px solid var(--color-border)' }}>
                        <span style={{ fontWeight:'700',color:'#dc2626',fontSize:'0.82rem' }}>Despesas por Subcategoria</span>
                      </div>
                      {despesasPorSub.length > 0 ? despesasPorSub.map((g,i) => (
                        <div key={g.nome} style={{ display:'flex',justifyContent:'space-between',alignItems:'center',padding:'0.5rem 0.85rem',background:i%2===0?'var(--color-surface)':'var(--color-surface-2)',borderBottom:'1px solid var(--color-border)',fontSize:'0.8rem' }}>
                          <span style={{ color:'var(--color-text)' }}>{g.nome} <span style={{ color:'var(--color-text-muted)',fontSize:'0.72rem' }}>({g.qtd})</span></span>
                          <span style={{ fontWeight:'700',color:'#dc2626' }}>{fmtR(g.valor)}</span>
                        </div>
                      )) : <p style={{ padding:'0.75rem',color:'var(--color-text-muted)',fontSize:'0.8rem',margin:0 }}>Nenhuma despesa.</p>}
                    </div>
                  </div>
                </div>
              )}
              */}

              {/* Lançamentos — agrupado por origem (Arco Real / cada membro) ou detalhado, mesmo padrão da Loja */}
              {lancsFiltrados.length > 0 && (
                <div style={{ background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-xl)',overflow:'hidden' }}>
                  <div style={{ padding:'0.6rem 1rem',borderBottom:'1px solid var(--color-border)',display:'flex',justifyContent:'space-between',alignItems:'center',background:'var(--color-surface-2)',flexWrap:'wrap',gap:'0.5rem' }}>
                    <span style={{ fontWeight:'700',color:'var(--color-text)',fontSize:'0.9rem' }}>📋 Lançamentos ({lancsFiltrados.length})</span>
                    <div style={{ display:'flex',borderRadius:'var(--radius-md)',border:'1px solid var(--color-border)',overflow:'hidden',flexShrink:0 }}>
                      <button
                        onClick={() => { setViewAgrupado(true); try { localStorage.setItem('arco_real_view_agrupado','true'); } catch {} }}
                        style={{ padding:'0.3rem 0.7rem',fontSize:'0.72rem',fontWeight:'700',cursor:'pointer',border:'none',
                          background: viewAgrupado ? 'var(--color-accent)' : 'var(--color-surface)',
                          color: viewAgrupado ? '#fff' : 'var(--color-text-muted)' }}>
                        👤 Agrupado
                      </button>
                      <button
                        onClick={() => { setViewAgrupado(false); try { localStorage.setItem('arco_real_view_agrupado','false'); } catch {} }}
                        style={{ padding:'0.3rem 0.7rem',fontSize:'0.72rem',fontWeight:'700',cursor:'pointer',border:'none',borderLeft:'1px solid var(--color-border)',
                          background: !viewAgrupado ? 'var(--color-accent)' : 'var(--color-surface)',
                          color: !viewAgrupado ? '#fff' : 'var(--color-text-muted)' }}>
                        ☰ Detalhado
                      </button>
                    </div>
                  </div>

                  {viewAgrupado ? (() => {
                    // Nível 1: agrupar por origem — "Arco Real" (institucional, sem membro) ou cada membro
                    const origemMap = lancsFiltrados.reduce((acc, l) => {
                      const key = l.origem_membro_id || '__sem_membro__';
                      const label = l.origem_membro_id
                        ? (l.membro_manual?.nome || 'Membro não identificado')
                        : '🔲 Arco Real';
                      if (!acc[key]) acc[key] = { key, label, isInstitucional: !l.origem_membro_id, lancamentos: [] };
                      acc[key].lancamentos.push(l);
                      return acc;
                    }, {});

                    const origens = Object.values(origemMap).sort((a, b) => {
                      if (a.isInstitucional) return -1;
                      if (b.isInstitucional) return 1;
                      return a.label.localeCompare(b.label);
                    });

                    return origens.map(origem => {
                      const aberta = expandedOrigens.has(origem.key);
                      const toggle = () => setExpandedOrigens(prev => {
                        const novo = new Set(prev);
                        if (aberta) novo.delete(origem.key); else novo.add(origem.key);
                        return novo;
                      });
                      const totRecOrigem  = origem.lancamentos.filter(l => l.tipo === 'receita').reduce((s,l) => s + Number(l.valor||0), 0);
                      const totDespOrigem = origem.lancamentos.filter(l => l.tipo === 'despesa').reduce((s,l) => s + Number(l.valor||0), 0);
                      const pendOrigem    = origem.lancamentos.filter(l => l.status === 'pendente').length;
                      const ordenados = [...origem.lancamentos].sort((a,b) => {
                        const da = a.data_pagamento || a.data_vencimento || '';
                        const db = b.data_pagamento || b.data_vencimento || '';
                        return db.localeCompare(da);
                      });

                      return (
                        <div key={origem.key} style={{ borderTop:'1px solid var(--color-border)' }}>
                          <div onClick={toggle} style={{
                            display:'flex',alignItems:'center',gap:'0.75rem',padding:'0.6rem 1rem',cursor:'pointer',userSelect:'none',flexWrap:'wrap',
                            background: origem.isInstitucional ? 'rgba(99,102,241,0.12)' : 'rgba(139,92,246,0.1)',
                            borderLeft:`4px solid ${origem.isInstitucional ? '#6366f1' : '#8b5cf6'}` }}>
                            <span style={{ fontSize:'0.88rem',fontWeight:'800',color: origem.isInstitucional ? '#6366f1' : '#8b5cf6',flex:1 }}>
                              {origem.label}
                            </span>
                            <div style={{ display:'flex',gap:'0.85rem',alignItems:'center',flexWrap:'wrap' }}>
                              <span style={{ fontSize:'0.74rem',fontWeight:'700',color:'#10b981',whiteSpace:'nowrap' }}>TR {fmtR(totRecOrigem)}</span>
                              <span style={{ color:'var(--color-border)' }}>|</span>
                              <span style={{ fontSize:'0.74rem',fontWeight:'700',color:'#ef4444',whiteSpace:'nowrap' }}>TD {fmtR(totDespOrigem)}</span>
                              <span style={{ color:'var(--color-border)' }}>|</span>
                              <span style={{ fontSize:'0.74rem',fontWeight:'700',color:'#f59e0b',whiteSpace:'nowrap' }}>
                                TP {fmtR(origem.lancamentos.filter(l => l.status === 'pendente').reduce((s,l) => s + Number(l.valor||0), 0))}
                              </span>
                              <span style={{ fontSize:'0.66rem',color:'var(--color-text-muted)',transform: aberta ? 'rotate(180deg)' : 'none',transition:'transform 0.2s' }}>▾</span>
                              <span title={pendOrigem === 0 ? 'Quite' : `${pendOrigem} pendente(s)`} style={{ width:'9px',height:'9px',borderRadius:'50%',flexShrink:0,background: pendOrigem === 0 ? '#3b82f6' : '#ef4444' }} />
                            </div>
                          </div>
                          {aberta && (
                            <div style={{ overflowX:'auto' }}>
                              <div style={{ minWidth:'900px' }}>
                                {ordenados.map((l,i) => renderLinhaLancamento(l, i))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    });
                  })() : (
                    <div style={{ overflowX: 'auto' }}>
                      <div style={{ minWidth: '900px' }}>
                        <div style={{ display:'grid',gridTemplateColumns:'85px minmax(150px,1fr) 110px 75px 75px 170px 100px 65px 140px',gap:'0.6rem',padding:'0.5rem 1rem',borderBottom:'1px solid var(--color-border)',background:'var(--color-surface-2)',fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase' }}>
                          <span>Data</span><span>Descrição</span><span>Categoria</span><span>Origem</span><span>Tipo</span><span>Membro</span><span style={{textAlign:'right'}}>Valor</span><span style={{textAlign:'center'}}>Pagto</span><span style={{textAlign:'center'}}>Status / Ações</span>
                        </div>
                        {lancsFiltrados.map((l,i) => renderLinhaLancamento(l, i))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {lancsFiltrados.length === 0 && (
                <p style={{ textAlign:'center',color:'var(--color-text-muted)',padding:'1rem' }}>Nenhum lançamento no período.</p>
              )}
            </>
          )}
        </div>

        {/* Quitar lançamento */}
        {quitando && (
          <div style={{ position:'fixed',inset:0,background:'rgba(0,0,0,0.75)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:10000,padding:'1rem' }}>
            <div style={{ background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-xl)',padding:'1.5rem',maxWidth:'400px',width:'100%' }}>
              <h3 style={{ fontSize:'1rem',fontWeight:700,color:'var(--color-text)',marginBottom:'0.5rem' }}>✅ Quitar lançamento</h3>
              <p style={{ fontSize:'0.875rem',color:'var(--color-text-muted)',marginBottom:'1rem' }}>
                <strong style={{ color:'var(--color-text)' }}>{quitando.descricao}</strong> — {fmtR(quitando.valor)}
              </p>
              <div style={{ display:'flex',flexDirection:'column',gap:'0.65rem',marginBottom:'1.25rem' }}>
                <div>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Data de Pagamento *</label>
                  <input type="date" value={quitacaoForm.data_pagamento} onChange={e=>setQuitacaoForm(f=>({...f,data_pagamento:e.target.value}))} style={sInp} />
                </div>
                <div>
                  <label style={{ display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',marginBottom:'0.25rem' }}>Tipo de Pagamento</label>
                  <select value={quitacaoForm.tipo_pagamento} onChange={e=>setQuitacaoForm(f=>({...f,tipo_pagamento:e.target.value}))} style={sInp}>
                    {TIPOS_PAGAMENTO.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                {quitando.origem === 'manual' && (
                  <p style={{ fontSize:'0.75rem',color:'#6366f1',margin:0,background:'rgba(99,102,241,0.1)',border:'1px solid rgba(99,102,241,0.3)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.65rem' }}>
                    🔗 Ao quitar, este lançamento é sincronizado automaticamente com o Finanças da Loja.
                  </p>
                )}
              </div>
              <div style={{ display:'flex',gap:'0.75rem',justifyContent:'flex-end' }}>
                <button onClick={() => setQuitando(null)}
                  style={{ padding:'0.55rem 1.1rem',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',background:'transparent',color:'var(--color-text-muted)',cursor:'pointer' }}>
                  Cancelar
                </button>
                <button onClick={confirmarQuitacao} disabled={salvandoQuitacao}
                  style={{ padding:'0.55rem 1.25rem',borderRadius:'var(--radius-md)',background:'#16a34a',border:'none',color:'#fff',fontWeight:700,cursor:salvandoQuitacao?'not-allowed':'pointer',opacity:salvandoQuitacao?0.7:1 }}>
                  {salvandoQuitacao ? 'Quitando...' : 'Confirmar Quitação'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirmar exclusão */}
        {confirmExcluir && (
          <div style={{ position:'fixed',inset:0,background:'rgba(0,0,0,0.75)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:10000,padding:'1rem' }}>
            <div style={{ background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-xl)',padding:'1.5rem',maxWidth:'400px',width:'100%' }}>
              <h3 style={{ fontSize:'1rem',fontWeight:700,color:'var(--color-text)',marginBottom:'0.5rem' }}>Excluir lançamento?</h3>
              <p style={{ fontSize:'0.875rem',color:'var(--color-text-muted)',marginBottom:'0.4rem' }}>
                <strong style={{ color:'var(--color-text)' }}>{confirmExcluir.descricao}</strong>
              </p>
              <p style={{ fontSize:'0.82rem',color:'var(--color-text-muted)',marginBottom:'1.25rem' }}>
                {fmtD(confirmExcluir.data_vencimento)} · {fmtR(confirmExcluir.valor)}
                {confirmExcluir.origem === 'loja' && (
                  <span style={{ display:'block',marginTop:'0.5rem',color:'#f59e0b',fontWeight:600 }}>
                    ⚠️ Este registro veio da Loja. Excluir aqui não afeta o lançamento original.
                  </span>
                )}
                {confirmExcluir.origem === 'manual' && confirmExcluir.lancamento_loja_id && (
                  <span style={{ display:'block',marginTop:'0.5rem',color:'#f59e0b',fontWeight:600 }}>
                    🔗 Este lançamento já foi pago e sincronizado com o Finanças da Loja. Excluir aqui também remove o lançamento espelho na Loja.
                  </span>
                )}
              </p>
              <div style={{ display:'flex',gap:'0.75rem',justifyContent:'flex-end' }}>
                <button onClick={() => setConfirmExcluir(null)}
                  style={{ padding:'0.55rem 1.1rem',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',background:'transparent',color:'var(--color-text-muted)',cursor:'pointer' }}>
                  Cancelar
                </button>
                <button onClick={() => excluirLancamento(confirmExcluir.id)}
                  style={{ padding:'0.55rem 1.25rem',borderRadius:'var(--radius-md)',background:'rgba(239,68,68,0.15)',border:'1px solid rgba(239,68,68,0.4)',color:'#ef4444',fontWeight:600,cursor:'pointer' }}>
                  Confirmar Exclusão
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div style={{ padding:'0.75rem 1.5rem',borderTop:'1px solid var(--color-border)',display:'flex',justifyContent:'flex-end' }}>
          <button onClick={onClose} style={{ padding:'0.5rem 1.5rem',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-lg)',fontWeight:'600',cursor:'pointer' }}>Fechar</button>
        </div>
      </div>

      {/* Sangria do Tronco Arco Real — Espécie → Banco */}
      {modalSangriaTroncoAberto && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:10000, padding:'1rem' }}>
          <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-xl)', padding:'1.5rem', maxWidth:'400px', width:'100%' }}>
            <h3 style={{ fontSize:'1rem', fontWeight:700, color:'var(--color-text)', marginBottom:'0.25rem' }}>🔥 Sangria do Tronco</h3>
            <p style={{ fontSize:'0.8rem', color:'var(--color-text-muted)', marginBottom:'1rem' }}>Move dinheiro em espécie do Tronco para o banco.</p>

            <div style={{ background:'var(--color-surface-2)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.6rem 0.75rem', marginBottom:'1rem' }}>
              <p style={{ fontSize:'0.72rem', color:'var(--color-text-muted)', margin:0 }}>Disponível em espécie</p>
              <p style={{ fontSize:'1.3rem', fontWeight:800, color:'#f59e0b', margin:0 }}>{fmtR(troncoArcoReal.especie)}</p>
            </div>

            <div style={{ display:'flex', flexDirection:'column', gap:'0.65rem', marginBottom:'1.25rem' }}>
              <div>
                <label style={{ display:'block', fontSize:'0.72rem', fontWeight:700, color:'var(--color-text-muted)', marginBottom:'0.25rem' }}>Valor da Sangria *</label>
                <input type="number" step="0.01" max={troncoArcoReal.especie} value={valorSangriaTronco}
                  onChange={e => setValorSangriaTronco(e.target.value)} placeholder="0,00" style={sInp} />
              </div>
              <div>
                <label style={{ display:'block', fontSize:'0.72rem', fontWeight:700, color:'var(--color-text-muted)', marginBottom:'0.25rem' }}>Observação (opcional)</label>
                <input type="text" value={obsSangriaTronco} onChange={e => setObsSangriaTronco(e.target.value)} style={sInp} />
              </div>
            </div>

            <div style={{ display:'flex', gap:'0.5rem' }}>
              <button onClick={() => { setModalSangriaTroncoAberto(false); setValorSangriaTronco(''); setObsSangriaTronco(''); }}
                style={{ flex:1, padding:'0.6rem', background:'var(--color-surface-2)', color:'var(--color-text)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-lg)', fontWeight:600, cursor:'pointer' }}>
                Cancelar
              </button>
              <button
                onClick={fazerSangriaTroncoArcoReal}
                disabled={salvandoSangria || !valorSangriaTronco || parseFloat(valorSangriaTronco) <= 0 || parseFloat(valorSangriaTronco) > troncoArcoReal.especie}
                style={{ flex:2, padding:'0.6rem', background:'#f59e0b', color:'#111827', border:'none', borderRadius:'var(--radius-lg)', fontWeight:700,
                  cursor: (salvandoSangria || !valorSangriaTronco) ? 'not-allowed' : 'pointer',
                  opacity: (salvandoSangria || !valorSangriaTronco || parseFloat(valorSangriaTronco) <= 0 || parseFloat(valorSangriaTronco) > troncoArcoReal.especie) ? 0.5 : 1 }}>
                {salvandoSangria ? '⏳ Processando...' : '🔥 Confirmar Sangria'}
              </button>
            </div>
          </div>
        </div>
      )}

      <LancamentoLoteArcoReal
        isOpen={modalLoteAberto}
        showSuccess={showSuccess}
        showError={showError}
        onClose={(atualizar) => {
          setModalLoteAberto(false);
          if (atualizar) { carregar(); carregarTotaisGerais(); }
        }}
      />

      {/* Seletor de membro pro extrato individual */}
      {seletorExtratoAberto && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:10000, padding:'1rem' }}>
          <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-xl)', padding:'1.5rem', maxWidth:'420px', width:'100%' }}>
            <h3 style={{ fontSize:'1rem', fontWeight:700, color:'var(--color-text)', marginBottom:'0.25rem' }}>📄 Relatório de Pendências (Individual)</h3>
            <p style={{ fontSize:'0.8rem', color:'var(--color-text-muted)', marginBottom:'0.75rem' }}>Escolha o membro pra gerar o extrato financeiro dele.</p>
            <select
              defaultValue=""
              onChange={(e) => {
                const m = membros.find(x => String(x.id) === e.target.value);
                if (m) gerarExtratoIndividual(m);
              }}
              style={{ background:'var(--color-surface-2)', color:'var(--color-text)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.55rem 0.75rem', fontSize:'0.875rem', width:'100%' }}
            >
              <option value="">— Selecione o membro —</option>
              {[...membros].sort((a, b) => a.nome.localeCompare(b.nome)).map(m => (
                <option key={m.id} value={m.id}>{m.nome}</option>
              ))}
            </select>
            <div style={{ display:'flex', justifyContent:'flex-end', marginTop:'1.25rem' }}>
              <button onClick={() => setSeletorExtratoAberto(false)}
                style={{ padding:'0.55rem 1.1rem', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', background:'transparent', color:'var(--color-text-muted)', cursor:'pointer' }}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Seletor de membros pro extrato em lote */}
      {seletorExtratoLoteAberto && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:10000, padding:'1rem' }}>
          <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-xl)', padding:'1.5rem', maxWidth:'420px', width:'100%', maxHeight:'85vh', display:'flex', flexDirection:'column' }}>
            <h3 style={{ fontSize:'1rem', fontWeight:700, color:'var(--color-text)', marginBottom:'0.25rem' }}>📄 Relatório de Pendências (Lote)</h3>
            <p style={{ fontSize:'0.8rem', color:'var(--color-text-muted)', marginBottom:'0.75rem' }}>Selecione os membros — um PDF é baixado pra cada um.</p>
            <div style={{ display:'flex', gap:'0.5rem', marginBottom:'0.5rem' }}>
              <button onClick={() => setMembrosExtratoLote(membros.map(m => m.id))}
                style={{ fontSize:'0.75rem', padding:'0.3rem 0.6rem', borderRadius:'var(--radius-md)', border:'1px solid var(--color-border)', background:'var(--color-surface-2)', color:'var(--color-text)', cursor:'pointer' }}>
                Selecionar todos
              </button>
              <button onClick={() => setMembrosExtratoLote([])}
                style={{ fontSize:'0.75rem', padding:'0.3rem 0.6rem', borderRadius:'var(--radius-md)', border:'1px solid var(--color-border)', background:'var(--color-surface-2)', color:'var(--color-text)', cursor:'pointer' }}>
                Limpar
              </button>
            </div>
            <div style={{ flex:1, overflowY:'auto', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.5rem' }}>
              {[...membros].sort((a, b) => a.nome.localeCompare(b.nome)).map(m => (
                <label key={m.id} style={{ display:'flex', alignItems:'center', gap:'0.5rem', padding:'0.35rem 0.25rem', cursor:'pointer', fontSize:'0.85rem', color:'var(--color-text)' }}>
                  <input
                    type="checkbox"
                    checked={membrosExtratoLote.includes(m.id)}
                    onChange={(e) => {
                      setMembrosExtratoLote(prev => e.target.checked ? [...prev, m.id] : prev.filter(id => id !== m.id));
                    }}
                    style={{ width:'15px', height:'15px', cursor:'pointer' }}
                  />
                  {m.nome}
                </label>
              ))}
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginTop:'1rem' }}>
              <span style={{ fontSize:'0.78rem', color:'var(--color-text-muted)' }}>{membrosExtratoLote.length} selecionado(s)</span>
              <div style={{ display:'flex', gap:'0.5rem' }}>
                <button onClick={() => { setSeletorExtratoLoteAberto(false); setMembrosExtratoLote([]); }}
                  style={{ padding:'0.55rem 1.1rem', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', background:'transparent', color:'var(--color-text-muted)', cursor:'pointer' }}>
                  Cancelar
                </button>
                <button onClick={gerarExtratosEmLote} disabled={gerandoExtratoLote || membrosExtratoLote.length === 0}
                  style={{ padding:'0.55rem 1.1rem', border:'none', borderRadius:'var(--radius-md)', background:'#1e3a5f', color:'#fff', fontWeight:700, cursor: (gerandoExtratoLote || membrosExtratoLote.length === 0) ? 'not-allowed' : 'pointer', opacity: (gerandoExtratoLote || membrosExtratoLote.length === 0) ? 0.6 : 1 }}>
                  {gerandoExtratoLote ? '⏳ Gerando...' : '📄 Gerar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Seletor de membro pro abatimento */}
      {seletorMembroAbatimentoAberto && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:10000, padding:'1rem' }}>
          <div style={{ background:'var(--color-surface)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-xl)', padding:'1.5rem', maxWidth:'420px', width:'100%' }}>
            <h3 style={{ fontSize:'1rem', fontWeight:700, color:'var(--color-text)', marginBottom:'0.25rem' }}>⚖️ Abatimento — Escolher Membro</h3>
            <p style={{ fontSize:'0.8rem', color:'var(--color-text-muted)', marginBottom:'0.75rem' }}>Só aparecem membros com débito e crédito pendentes ao mesmo tempo.</p>
            <select
              defaultValue=""
              onChange={(e) => {
                const m = membros.find(x => String(x.id) === e.target.value);
                if (m) selecionarMembroAbatimento(m);
              }}
              style={{ background:'var(--color-surface-2)', color:'var(--color-text)', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', padding:'0.55rem 0.75rem', fontSize:'0.875rem', width:'100%' }}
            >
              <option value="">— Selecione o membro —</option>
              {[...membros].sort((a, b) => a.nome.localeCompare(b.nome)).map(m => (
                <option key={m.id} value={m.id}>{m.nome}</option>
              ))}
            </select>
            <div style={{ display:'flex', justifyContent:'flex-end', marginTop:'1.25rem' }}>
              <button onClick={() => setSeletorMembroAbatimentoAberto(false)}
                style={{ padding:'0.55rem 1.1rem', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)', background:'transparent', color:'var(--color-text-muted)', cursor:'pointer' }}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {modalAbatimentoAberto && (
        <ModalAbatimentoArcoReal
          membro={membroAbatimento}
          debitos={debitosAbatimento}
          creditos={creditosAbatimento}
          showSuccess={showSuccess}
          showError={showError}
          onClose={() => setModalAbatimentoAberto(false)}
          onSuccess={() => { carregar(); carregarTotaisGerais(); }}
        />
      )}
    </div>
  );
}
