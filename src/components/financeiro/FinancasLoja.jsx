import React, { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';
import { formatarDataBR, formatarMoeda, corrigirTimezone } from './utils/formatadores';
import { gerarRelatorioPDF, gerarRelatorioResumido } from './utils/relatoriosPDF';
import RelatorioFinanceiroSaldo from './RelatorioFinanceiroSaldo';
import { 
  verificarVencido,
  filtrarIrmaosPorStatus,
  obterBadgeStatus,
  validarFormLancamento,
  calcularDiasAtraso
} from './utils/helpers';
import ModalLancamento from './components/ModalLancamento';
import ModalResumoIrmaos from './components/ModalResumoIrmaos';
import ArcoReal from './ArcoReal';
import ModalRenegociacao from './ModalRenegociacao';
import {
  gerarRelatorioMovimentacao,
  gerarRelatorioIndividual,
  gerarRelatorioDeTodos
} from './utils/pdfFinancas';
import ModalParcelamento from './ModalParcelamento';
import ModalPagamentoParcial from './ModalPagamentoParcial';
import ModalCompensacao from './ModalCompensacao';
import ModalBaixaAdiantamento from './ModalBaixaAdiantamento';
import ModalQuitacao from './ModalQuitacao';
import ModalQuitacaoLote from './ModalQuitacaoLote';
import { gerarReciboPagamentoPDF } from '../../utils/gerarReciboPagamentoPDF';
import ModalEdicaoLote from './components/ModalEdicaoLote';
import { ehAjusteInternoTronco } from './utils/ajusteTronco';
import { buscarAvisosObrigacoes } from './utils/obrigacoes';
import MarcoConferencia from './components/MarcoConferencia';
import { confirmar } from '../common/ConfirmDialog';

// 💰 COMPONENTE: Finanças da Loja
// Gerenciamento financeiro com regime de competência
// Lançamentos pagos: filtrados por data_pagamento | Pendentes: filtrados por data_vencimento

// ⚙️ Configuração de status permitidos
const STATUS_PERMITIDOS = ['regular', 'Regular', 'licenciado', 'Licenciado'];
const STATUS_BLOQUEADOS = ['irregular', 'Irregular', 'suspenso', 'Suspenso', 'desligado', 'Desligado', 'excluído', 'Excluído', 'falecido', 'Falecido', 'ex-ofício', 'Ex-Ofício'];

export default function FinancasLoja({ showSuccess, showError, userEmail, userData, permissoes, irParaAuditoria }) {
  // Somente leitura: verdadeiro pra quem NÃO tem permissão explícita de
  // editar financeiro (admin/cargo com acesso total continuam liberados,
  // já que canEditFinancial vem true pra eles desde o App.jsx).
  const somenteLeitura = permissoes && !permissoes.canEditFinancial;

  // Nome curto pros logs de acesso: primeiro nome + segundo nome. Se o
  // segundo "nome" for uma preposição (de/da/do/dos/das), pula pra pegar
  // o ÚLTIMO nome no lugar (evita "João Da" — vira "João Silva").
  const nomeCurtoLog = (nomeCompleto) => {
    if (!nomeCompleto) return '';
    const partes = nomeCompleto.trim().split(/\s+/);
    if (partes.length <= 2) return nomeCompleto;
    const preposicoes = ['de', 'da', 'do', 'dos', 'das'];
    if (preposicoes.includes(partes[1].toLowerCase())) {
      return `${partes[0]} ${partes[partes.length - 1]}`;
    }
    return `${partes[0]} ${partes[1]}`;
  };

  // Normaliza texto pra comparação: minúsculas + remove acentos (NFD).
  // Usado pra buscar categoria por nome sem depender de o cadastro ter sido
  // digitado com ou sem acento ("Saída"/"Saida", "Depósito"/"Deposito"...).
  const normalizarTexto = (texto) =>
    (texto || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

  // Busca o nome do irmão vinculado a um lançamento pra usar nos logs de
  // acesso (criar/editar/excluir). Cobre também irmãos desligados/fora da
  // lista ativa, usando irmaoEditando como fallback (mesmo padrão já usado
  // em editarLancamento).
  const nomeIrmaoParaLog = (origemIrmaoId) => {
    if (!origemIrmaoId) return null;
    const id = parseInt(origemIrmaoId);
    const doAtivos = irmaos?.find(i => i.id === id);
    if (doAtivos) return doAtivos.nome;
    if (irmaoEditando && parseInt(irmaoEditando.id) === id) return irmaoEditando.nome;
    return null;
  };

  // 🕐 FUNÇÃO PARA CORRIGIR TIMEZONE
  const [categorias, setCategorias] = useState([]);
  const [irmaos, setIrmaos] = useState([]);
  const [lancamentos, setLancamentos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalLancamentoAberto, setModalLancamentoAberto] = useState(false);
  const [eventosComemorativos, setEventosComemorativos] = useState([]);
  const [projetosAtivos, setProjetosAtivos] = useState([]);
  const [irmaoEditando, setIrmaoEditando]       = useState(null); // irmão extra para edição (ex: desligado)
  const [tipoLancamento, setTipoLancamento] = useState('receita');
  const [mostrarModalIrmaos, setMostrarModalIrmaos] = useState(false);
  const [mostrarModalQuitacao, setMostrarModalQuitacao] = useState(false);
  const [mostrarModalQuitacaoLote, setMostrarModalQuitacaoLote] = useState(false);
  const [mostrarModalEdicaoLote, setMostrarModalEdicaoLote] = useState(false);
  const [quitacaoForm, setQuitacaoForm] = useState({
    lancamento_id: null,
    data_pagamento: new Date().toISOString().split('T')[0],
    tipo_pagamento: 'dinheiro',
    observacoes: ''
  });
  const [modalResumoAberto, setModalResumoAberto] = useState(false);
  const [resumoIrmaos, setResumoIrmaos] = useState([]);
  const [editando, setEditando] = useState(null);
  const [viewMode, setViewMode] = useState('lancamentos');
  const [viewAgrupado, setViewAgrupado] = useState(() => {
    try { return localStorage.getItem('financas_view_agrupado') !== 'false'; } catch { return true; }
  });
  const [expandedGroups, setExpandedGroups] = useState(new Set());
  const [viewAgrupadoLista, setViewAgrupadoLista] = useState(() => {
    try { return localStorage.getItem('financas_view_agrupado_lista') !== 'false'; } catch { return true; }
  });
  const [expandedLista, setExpandedLista] = useState({ origens: new Set(), datas: new Set() });
  const [saldoAnterior, setSaldoAnterior] = useState(0);
  const [idsAlteradosConf, setIdsAlteradosConf] = useState(new Set()); // lançamentos alterados após a conferência
  // Parcelas de empréstimos a vencer (ou já vencidas): aviso para não passar batido
  const [parcelasAviso, setParcelasAviso] = useState([]);
  const [avisoFechado, setAvisoFechado] = useState(false);
  // Obrigações (água, energia, IPTU…): só lembrete, nada entra no financeiro
  const [obrigacoesAviso, setObrigacoesAviso] = useState([]);
  const [avisoObrigFechado, setAvisoObrigFechado] = useState(false);
  useEffect(() => {
    buscarAvisosObrigacoes().then(setObrigacoesAviso).catch(() => setObrigacoesAviso([]));
  }, []);
  useEffect(() => {
    const iso = (d) => d.toISOString().split('T')[0];
    const limite = new Date(); limite.setDate(limite.getDate() + 5);
    const hoje = iso(new Date());
    supabase.from('parcelas_operacoes')
      .select('id, numero_parcela, valor, data_vencimento, status, operacoes_credito_debito!inner(entidade_nome, tipo_operacao, numero_parcelas, status)')
      .neq('status', 'pago')
      .lte('data_vencimento', iso(limite))
      .eq('operacoes_credito_debito.tipo_operacao', 'debito')   // só empréstimos que a Loja tem a pagar
      .eq('operacoes_credito_debito.status', 'ativo')           // operações quitadas/canceladas ficam de fora
      .order('data_vencimento')
      .then(({ data }) => setParcelasAviso((data || []).map(p => ({ ...p, vencida: String(p.data_vencimento) < hoje }))));
  }, []);
  const [caixaFisicoTotal, setCaixaFisicoTotal] = useState(0);
  const [troncoTotalGlobal, setTroncoTotalGlobal] = useState({ banco: 0, especie: 0, total: 0 });
  const [arcoRealTotal, setArcoRealTotal] = useState({ receita: 0, despesa: 0, saldo: 0 });
  const [totalRegistros, setTotalRegistros] = useState(0);
  const [anosDisponiveis, setAnosDisponiveis] = useState([]);
  const [showValues, setShowValues] = useState(false); // Ocultar valores por padrão
  
  const [filtros, setFiltros] = useState({
    mes: new Date().getMonth() + 1, // Mês atual (1-12)
    ano: new Date().getFullYear(), // Ano atual
    tipo: '', // 'receita' ou 'despesa'
    categoria: '',
    status: '', // 'pago', 'pendente', 'vencido', 'cancelado'
    origem_tipo: '', // 'Loja' ou 'Irmao'
    origem_irmao_id: '' // ID do irmão
  });

  // Estado para Modal de Parcelamento
  const [modalParcelamentoAberto, setModalParcelamentoAberto] = useState(false);
  const [lancamentoParcelar, setLancamentoParcelar] = useState(null); // Lançamento para parcelar

  // Estados para Pagamento Parcial
  const [modalPagamentoParcialAberto, setModalPagamentoParcialAberto] = useState(false);
  const [lancamentoPagamentoParcial, setLancamentoPagamentoParcial] = useState(null);
  const [pagamentosDoLancamento, setPagamentosDoLancamento] = useState([]);

  // Estados para Compensação
  const [modalCompensacaoAberto, setModalCompensacaoAberto] = useState(false);
  const [irmaoCompensacao, setIrmaoCompensacao] = useState(null);
  const [irmaoBaixaAdiant, setIrmaoBaixaAdiant] = useState(null);   // baixa de débitos por adiantamentos já pagos
  const [debitosIrmao, setDebitosIrmao] = useState([]);
  const [creditosIrmao, setCreditosIrmao] = useState([]);

  const [modalSangriaAberto, setModalSangriaAberto] = useState(false);
  const [limiteRegistros, setLimiteRegistros] = useState(20); // Limite de registros exibidos
  const [modalSangriaTroncoAberto, setModalSangriaTroncoAberto] = useState(false);
  const [modalRelatorioAberto, setModalRelatorioAberto] = useState(false);
  const [modalDespesasPendentesAberto, setModalDespesasPendentesAberto] = useState(false);
  const [modalReceitasPagasAberto, setModalReceitasPagasAberto] = useState(false);
  const [detalhesReceitasPagas, setDetalhesReceitasPagas] = useState({ conta: 0, dinheiro: 0 });
  const [menuLancamentosAberto, setMenuLancamentosAberto] = useState(false);
  const [menuRelatoriosAberto, setMenuRelatoriosAberto] = useState(false);
  const [modalMovAberto, setModalMovAberto]     = useState(false);
  const [modalArcoRealAberto, setModalArcoRealAberto]   = useState(false);
  const [modalRenegocAberto, setModalRenegocAberto]     = useState(false);
  const [inclPresenca, setInclPresenca]     = useState(false); // padrão: sem presença
  const [movForm, setMovForm] = useState({ irmaoId: '', dataInicio: '', dataFim: '' });

  // Quais irmãos têm ALGUM lançamento (qualquer status) e quais têm
  // PENDÊNCIA em aberto — consulta própria, olhando o histórico completo
  // (não depende de nenhum filtro de data/tela ativo), pra decidir quem
  // aparece nos filtros de irmão irregular/desligado/excluído/etc.
  const [idsIrmaosComRegistro, setIdsIrmaosComRegistro] = useState(new Set());
  const [idsIrmaosComPendencia, setIdsIrmaosComPendencia] = useState(new Set());
  // Lista COMPLETA de irmãos, sem nenhum filtro de situação — alimenta o
  // botão "Inativos" em todos os lugares (Modal de Lançamento, filtro
  // principal e Modal de Movimentação)
  const [todosIrmaosCompleto, setTodosIrmaosCompleto] = useState([]);
  // Botão explícito na tela principal — controla se irregular/desligado/etc.
  // com pendência aparecem no filtro de Irmão (fica desmarcado por padrão)
  const [mostrarPendenciaFiltro, setMostrarPendenciaFiltro] = useState(false);
  // Modal "Movimentação do Irmão": quando marcado, também mostra quem não
  // tem NENHUM registro (pra emissão de Certidão Negativa de Débitos)
  const [mostrarSemRegistros, setMostrarSemRegistros] = useState(false);
  // Botão "Inativos" do modal de Movimentação (mesmo padrão do Modal de Lançamento)
  const [mostrarInativosMovimentacao, setMostrarInativosMovimentacao] = useState(false);

  // Controle de fechamento de mês
  const [mesesFechados, setMesesFechados] = useState([]);
  const [fechandoMes, setFechandoMes] = useState(false);
  const [formSangria, setFormSangria] = useState({
    valor: '',
    data: new Date().toISOString().split('T')[0],
    observacao: '',
    finalidade: 'deposito',   // 'deposito' | 'despesa'
    categoria_despesa_id: '',
    descricao_despesa: ''
  });

  const [formLancamento, setFormLancamento] = useState({
    tipo: 'receita',
    categoria_id: '',
    descricao: '',
    valor: '',
    data_lancamento: new Date().toISOString().split('T')[0],
    data_vencimento: new Date().toISOString().split('T')[0],
    tipo_pagamento: 'dinheiro',
    data_pagamento: '',
    status: 'pendente', // CORRIGIDO: usar 'pendente' ou 'pago'
    comprovante_url: '',
    observacoes: '',
    evento_comemorativo_id: null,
    projeto_id: null,
    origem_tipo: 'Loja', 
    origem_irmao_id: '' 
  });

  // Para lançamento em lote de irmãos
  const [lancamentoIrmaos, setLancamentoIrmaos] = useState({
    categoria_id: '',
    descricao: '',
    valor: '',
    data_lancamento: new Date().toISOString().split('T')[0],
    data_vencimento: new Date().toISOString().split('T')[0],
    tipo_pagamento: 'dinheiro',
    irmaos_selecionados: [],
    eh_mensalidade: false,
    evento_comemorativo_id: '',
    projeto_id: '',
    ja_pago: false,
    data_pagamento: new Date().toISOString().split('T')[0]
  });

  // Para quitação individual
  const tiposPagamento = [
    { value: 'dinheiro', label: '💵 Dinheiro' },
    { value: 'pix', label: '📱 PIX' },
    { value: 'transferencia', label: '🏦 Transferência' },
    { value: 'deposito', label: '🏧 Depósito' },
    { value: 'debito', label: '💳 Débito' },
    { value: 'credito', label: '💳 Crédito' },
    { value: 'cheque', label: '📝 Cheque' },
    { value: 'compensacao', label: '🔄 Compensação' }
  ];

  const meses = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  const formatarPeriodo = () => {
    const { mes, ano } = filtros;
    if (mes === 0 && ano === 0) return 'Período Total';
    if (mes === 0) return `${ano}`;
    return `${mes.toString().padStart(2, '0')}/${ano}`;
  };

  // Busca, no histórico COMPLETO (sem filtro de data/tela), quais irmãos têm
  // algum lançamento e quais têm pendência em aberto. Paginado em blocos de
  // 1000 (padrão do projeto), pra não truncar silenciosamente.
  const carregarSituacaoFinanceiraIrmaos = async () => {
    let todos = [];
    let inicio = 0;
    const tamanhoPagina = 1000;
    let continuar = true;
    while (continuar) {
      const { data: lote } = await supabase
        .from('lancamentos_loja')
        .select('origem_irmao_id, status')
        .eq('origem_tipo', 'Irmao')
        .not('origem_irmao_id', 'is', null)
        .range(inicio, inicio + tamanhoPagina - 1);
      if (lote && lote.length > 0) {
        todos = [...todos, ...lote];
        inicio += tamanhoPagina;
        if (lote.length < tamanhoPagina) continuar = false;
      } else {
        continuar = false;
      }
    }
    setIdsIrmaosComRegistro(new Set(todos.map(l => l.origem_irmao_id)));
    setIdsIrmaosComPendencia(new Set(todos.filter(l => l.status === 'pendente').map(l => l.origem_irmao_id)));
    console.log('🔍 DEBUG situação financeira irmãos:');
    console.log('  Total de lançamentos de irmãos encontrados:', todos.length);
    console.log('  IDs com algum registro:', [...new Set(todos.map(l => l.origem_irmao_id))]);
    console.log('  IDs com pendência:', [...new Set(todos.filter(l => l.status === 'pendente').map(l => l.origem_irmao_id))]);
  };

  useEffect(() => {
    carregarSituacaoFinanceiraIrmaos();
  }, []);

  useEffect(() => {
    // OTIMIZAÇÃO: rodar em paralelo em vez de sequencial
    Promise.all([
      carregarDados(),
      calcularSaldoAnterior(),
      calcularCaixaFisicoTotal(),
      calcularTroncoTotal(),
      calcularArcoRealTotal(),
      buscarTotalRegistros(),
      carregarMesesFechados(),
      carregarEventosComemorativos(),
    ]);
  }, [filtros.mes, filtros.ano]);

  // Fechar menus dropdown ao clicar fora
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!e.target.closest('.relative')) {
        setMenuLancamentosAberto(false);
        setMenuRelatoriosAberto(false);
      }
    };
    
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  // Recarregar lançamentos quando mudar filtros
  useEffect(() => {
    if (categorias.length > 0) {
      recarregarDados();
    }
  }, [filtros.tipo, filtros.categoria, filtros.status, filtros.origem_tipo, filtros.origem_irmao_id]); 

  const buscarAnosDisponiveis = async () => {
    try {
      const { data, error } = await supabase
        .from('lancamentos_loja')
        .select('data_pagamento, data_vencimento, status');

      if (error) throw error;

      const anosSet = new Set();
      
      data.forEach(lanc => {
        const dataRef = lanc.status === 'pago' ? lanc.data_pagamento : lanc.data_vencimento;
        if (dataRef) {
          const ano = new Date(dataRef + 'T00:00:00').getFullYear();
          anosSet.add(ano);
        }
      });

      const anosOrdenados = Array.from(anosSet).sort((a, b) => b - a);
      setAnosDisponiveis(anosOrdenados);
    } catch (error) {
      console.error('Erro ao buscar anos:', error);
    }
  };

  const abrirDetalhesReceitasPagas = async () => {
    try {
      const { mes, ano } = filtros;
      
      const { data, error } = await supabase
        .from('lancamentos_loja')
        .select('*, categorias_financeiras(tipo, nome)');

      if (error) throw error;

      // Filtrar receitas pagas do período
      const receitasPagas = data.filter(lanc => {
        if (lanc.categorias_financeiras?.tipo !== 'receita' || 
            lanc.status !== 'pago' ||
            lanc.tipo_pagamento === 'compensacao') return false;
        
        const dataPag = lanc.data_pagamento;
        if (!dataPag) return false;
        
        const d = new Date(dataPag + 'T12:00:00');
        if (mes > 0 && ano > 0) {
          return d.getMonth() === mes - 1 && d.getFullYear() === ano;
        } else if (ano > 0) {
          return d.getFullYear() === ano;
        }
        return true;
      });
      
      const conta = receitasPagas
        .filter(l =>
          l.tipo_pagamento !== 'dinheiro' &&
          l.tipo_pagamento !== 'compensacao' &&
          !l.eh_transferencia_interna
        )
        .reduce((sum, l) => sum + parseFloat(l.valor || 0), 0);
        
      const dinheiro = receitasPagas
        .filter(l =>
          l.tipo_pagamento === 'dinheiro' &&
          !l.eh_transferencia_interna
        )
        .reduce((sum, l) => sum + parseFloat(l.valor || 0), 0);
      
      setDetalhesReceitasPagas({ conta, dinheiro });
      setModalReceitasPagasAberto(true);
    } catch (error) {
      console.error('Erro ao buscar detalhes de receitas:', error);
      showError('Erro ao buscar detalhes de receitas');
    }
  };

  const carregarDados = async () => {
    setLoading(true);
    try {
      console.log('🔄 Iniciando carregamento de dados...');
      
      const { data: catData, error: catError } = await supabase
        .from('categorias_financeiras')
        .select('*')
        .eq('ativo', true)
        .order('tipo')
        .order('nivel')
        .order('ordem')
        .order('nome');

      if (catError) {
        console.error('❌ Erro ao carregar categorias:', catError);
        throw catError;
      }
      console.log('✅ Categorias carregadas:', catData?.length || 0);
      setCategorias(catData || []);

      console.log('🔍 Buscando irmãos...');
      
      const { data: todosIrmaos, error: irmaoError } = await supabase
        .from('irmaos')
        .select('id, nome, situacao, periodicidade_pagamento, eh_profano')
        .order('nome');

      if (irmaoError) {
        console.error('❌ Erro ao carregar irmãos:', irmaoError);
        throw irmaoError;
      }
      
      console.log('📋 Total de irmãos cadastrados:', todosIrmaos?.length || 0);
      
      // Verificar quais status existem no banco
      const statusUnicos = [...new Set(todosIrmaos?.map(i => i.situacao) || [])];
      console.log('🏷️ Status encontrados no banco:', statusUnicos);
      
      // Contagem por status
      const contagemStatus = {};
      todosIrmaos?.forEach(i => {
        const status = i.situacao || 'SEM STATUS';
        contagemStatus[status] = (contagemStatus[status] || 0) + 1;
      });
      console.log('📊 Distribuição por status:', contagemStatus);
      console.log('⚙️ Status permitidos (configuração):', STATUS_PERMITIDOS);
      
      // Filtrar irmãos com status permitidos (case-insensitive)
      const irmaosDisponiveis = filtrarIrmaosPorStatus(
        todosIrmaos || [], 
        STATUS_PERMITIDOS, 
        STATUS_BLOQUEADOS
      );
      
      console.log('✅ Irmãos disponíveis para lançamento:', irmaosDisponiveis.length);
      
      // Guarda TAMBÉM a lista completa, sem filtro nenhum — é o que alimenta
      // o botão "Inativos" (mesmo padrão já usado no Modal de Lançamento),
      // tanto ali quanto no filtro principal e no modal de Movimentação.
      setTodosIrmaosCompleto(todosIrmaos || []);
      
      if (irmaosDisponiveis.length === 0) {
        console.warn('⚠️ NENHUM IRMÃO DISPONÍVEL PARA LANÇAMENTO!');
        console.warn('');
        console.warn('🔍 DIAGNÓSTICO:');
        console.warn('  • Status encontrados no banco:', statusUnicos);
        console.warn('  • Status permitidos no código:', STATUS_PERMITIDOS);
        console.warn('  • Status bloqueados:', STATUS_BLOQUEADOS);
        console.warn('');
        console.warn('💡 SOLUÇÃO:');
        console.warn('  1. Verifique se os status do banco correspondem aos permitidos');
        console.warn('  2. Ajuste STATUS_PERMITIDOS no início do arquivo FinancasLoja.jsx');
        console.warn('  3. Adicione os status do seu banco na configuração');
        console.warn('');
        console.warn('📋 Primeiros 5 irmãos:', todosIrmaos?.slice(0, 5));
      } else {
        console.log('📝 Exemplo de irmãos carregados:', irmaosDisponiveis.slice(0, 3));
      }
      
      setIrmaos(irmaosDisponiveis);

      await buscarAnosDisponiveis();
      await recarregarDados();

    } catch (error) {
      console.error('❌ Erro ao carregar dados:', error);
      showError('Erro ao carregar dados: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  const carregarEventosComemorativos = async () => {
    const { data } = await supabase
      .from('eventos_comemorativos_fin')
      .select('id, nome, ano, status')
      .in('status', ['ativo', 'em_andamento', 'aberto'])
      .order('ano', { ascending: false })
      .order('nome');
    setEventosComemorativos(data || []);

    const { data: projData } = await supabase
      .from('projetos')
      .select('id, nome, status')
      .in('status', ['ativo', 'em_andamento'])
      .order('nome');
    setProjetosAtivos(projData || []);
  };

  // Categoria + todas as subcategorias (qualquer nível)
  const idsComDescendentes = (idRaiz) => {
    const ids = [idRaiz];
    for (let i = 0; i < ids.length; i++) {
      categorias.filter(c => c.categoria_pai_id === ids[i]).forEach(c => { if (!ids.includes(c.id)) ids.push(c.id); });
    }
    return ids;
  };

  // ── Extrato do Tronco de Solidariedade (todas as movimentações) ──
  const [modalExtratoTronco, setModalExtratoTronco] = useState(false);
  const [extratoTronco, setExtratoTronco] = useState({ linhas: [], carregando: false });
  const [anoExtratoTronco, setAnoExtratoTronco] = useState(new Date().getFullYear()); // 0 = todos os anos
  const [buscaExtratoTronco, setBuscaExtratoTronco] = useState('');
  const [dataDeExtratoTronco, setDataDeExtratoTronco] = useState('');
  const [dataAteExtratoTronco, setDataAteExtratoTronco] = useState('');

  // Filtro do extrato: período (datas têm prioridade sobre o ano) + pesquisa na descrição
  const filtrarExtratoTronco = () => {
    const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = norm(buscaExtratoTronco.trim());
    const todas = extratoTronco.linhas;
    const vis = todas.filter(l => {
      const d = String(l.data_pagamento || '').substring(0, 10);
      if (dataDeExtratoTronco || dataAteExtratoTronco) {
        if (dataDeExtratoTronco && d < dataDeExtratoTronco) return false;
        if (dataAteExtratoTronco && d > dataAteExtratoTronco) return false;
      } else if (anoExtratoTronco && !d.startsWith(String(anoExtratoTronco))) return false;
      if (q && !norm(l.descricao).includes(q)) return false;
      return true;
    });
    const fmt = (d) => d.split('-').reverse().join('/');
    const periodo = (dataDeExtratoTronco || dataAteExtratoTronco)
      ? `${dataDeExtratoTronco ? fmt(dataDeExtratoTronco) : 'início'} a ${dataAteExtratoTronco ? fmt(dataAteExtratoTronco) : 'hoje'}`
      : (anoExtratoTronco ? `Ano ${anoExtratoTronco}` : 'Todos os períodos');
    const primeiro = vis[0] ? todas.findIndex(l => l.id === vis[0].id) : -1;
    const saldoAnterior = (!q && primeiro > 0) ? todas[primeiro - 1].saldo : (!q && primeiro === 0 ? 0 : null);
    return { vis, periodo, saldoAnterior };
  };

  const gerarPdfExtratoTronco = async () => {
    try {
      const { gerarExtratoTroncoPDF } = await import('../../utils/gerarExtratoTroncoPDF');
      const { vis, periodo, saldoAnterior } = filtrarExtratoTronco();
      let dadosLoja = {}; let logo = null;
      try {
        const { data } = await supabase.from('dados_loja').select('*').single();
        dadosLoja = data || {};
        if (dadosLoja.logo_url) {
          const resp = await fetch(dadosLoja.logo_url);
          const blob = await resp.blob();
          logo = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
        }
      } catch (e) { /* segue sem logo */ }
      const ultimo = extratoTronco.linhas[extratoTronco.linhas.length - 1];
      gerarExtratoTroncoPDF({
        linhas: vis, periodo, filtroTexto: buscaExtratoTronco.trim(), saldoAnterior,
        saldos: { banco: ultimo?.saldoBanco || 0, especie: ultimo?.saldoEspecie || 0, total: ultimo?.saldo || 0 },
        dadosLoja, logo,
      });
    } catch (err) {
      console.error('Erro ao gerar extrato do Tronco:', err);
      showError('Erro ao gerar o PDF do extrato.');
    }
  };

  const carregarExtratoTronco = async () => {
    setExtratoTronco(e => ({ ...e, carregando: true }));
    try {
      const norm = (t) => String(t || '').trim().toLowerCase();
      const catReceita = categorias.find(c => norm(c.nome) === 'tronco de solidariedade');
      const catSaidaPai = categorias.find(c => norm(c.nome) === 'tronco saida' || norm(c.nome) === 'tronco saída');
      const ids = [
        ...(catReceita ? idsComDescendentes(catReceita.id) : []),
        ...(catSaidaPai ? idsComDescendentes(catSaidaPai.id) : []),
      ];
      if (ids.length === 0) { setExtratoTronco({ linhas: [], carregando: false }); return; }

      let todos = [];
      let ini = 0;
      for (;;) {
        const { data, error } = await supabase
          .from('lancamentos_loja')
          .select('id, valor, descricao, observacoes, tipo_pagamento, data_pagamento, eh_transferencia_interna, categorias_financeiras(nome, tipo)')
          .in('categoria_id', ids)
          .eq('status', 'pago')
          .order('data_pagamento', { ascending: true })
          .order('id', { ascending: true })
          .range(ini, ini + 999);
        if (error) throw error;
        todos = todos.concat(data || []);
        if (!data || data.length < 1000) break;
        ini += 1000;
      }

      // Mesma regra do saldo do Tronco (banco x espécie)
      let banco = 0; let especie = 0;
      const linhas = todos.map(l => {
        const v = parseFloat(l.valor) || 0;
        const rec = l.categorias_financeiras?.tipo === 'receita';
        const din = l.tipo_pagamento === 'dinheiro';
        let dBanco = 0; let dEsp = 0;
        if (rec) { if (!din) dBanco = v; else if (!l.eh_transferencia_interna) dEsp = v; }
        else { if (din) dEsp = -v; else if (!l.eh_transferencia_interna) dBanco = -v; }
        banco += dBanco; especie += dEsp;
        return { ...l, v, rec, dBanco, dEsp, saldo: banco + especie, saldoBanco: banco, saldoEspecie: especie };
      });
      setExtratoTronco({ linhas, carregando: false });
    } catch (err) {
      console.error('Erro no extrato do Tronco:', err);
      showError('Erro ao carregar o extrato do Tronco.');
      setExtratoTronco({ linhas: [], carregando: false });
    }
  };

  const carregarLancamentos = async () => {
    try {
      const { mes, ano, tipo, categoria, status, origem_tipo, origem_irmao_id } = filtros;

      let query = supabase
        .from('lancamentos_loja')
        .select(`
          id, tipo, valor, status, descricao, observacoes,
          tipo_pagamento, data_pagamento, data_vencimento, data_lancamento,
          origem_tipo, origem_irmao_id, categoria_id, projeto_id,
          evento_comemorativo_id, eh_transferencia_interna, eh_pagamento_parcial,
          lancamento_principal_id, comprovante_url,
          categorias_financeiras(nome, tipo),
          irmaos(nome, eh_profano)
        `);

      // - PAGOS: Filtrar por data_pagamento (quando foi efetivamente pago)
      // - PENDENTES: Filtrar por data_vencimento (quando deve ser pago)
      // - data_lancamento: NÃO É USADA para controle, apenas referência
      
      if (mes > 0 && ano > 0) {
        const primeiroDia = `${ano}-${mes.toString().padStart(2, '0')}-01`;
        const ultimoDia = new Date(ano, mes, 0).getDate();
        const ultimoDiaFormatado = `${ano}-${mes.toString().padStart(2, '0')}-${ultimoDia}`;
        
        // 1. Status PAGO e data_pagamento no período, OU
        // 2. Status PENDENTE e data_vencimento no período
        query = query.or(
          `and(status.eq.pago,data_pagamento.gte.${primeiroDia},data_pagamento.lte.${ultimoDiaFormatado}),` +
          `and(status.eq.pendente,data_vencimento.gte.${primeiroDia},data_vencimento.lte.${ultimoDiaFormatado})`
        );
        
      } else if (ano > 0) {
        query = query.or(
          `and(status.eq.pago,data_pagamento.gte.${ano}-01-01,data_pagamento.lte.${ano}-12-31),` +
          `and(status.eq.pendente,data_vencimento.gte.${ano}-01-01,data_vencimento.lte.${ano}-12-31)`
        );
      }

      // Filtro de TIPO (receita/despesa)
      if (tipo) {
        const categoriasDoTipo = categorias
          .filter(c => c.tipo === tipo)
          .map(c => c.id);
        if (categoriasDoTipo.length > 0) {
          query = query.in('categoria_id', categoriasDoTipo);
        }
      }

      // Filtro de CATEGORIA específica
      // (inclui as subcategorias: ao escolher "Tronco Saida" aparecem também as "Sangria Tronco", etc.)
      if (categoria) {
        const idsCat = idsComDescendentes(parseInt(categoria));
        query = idsCat.length > 1 ? query.in('categoria_id', idsCat) : query.eq('categoria_id', parseInt(categoria));
      }

      // Filtro de STATUS
      // IMPORTANTE: 'vencido' não existe no banco, é calculado dinamicamente!
      // Se filtrar por 'vencido', buscar 'pendente' e filtrar depois
      if (status) {
        if (status === 'vencido') {
          query = query.eq('status', 'pendente');
        } else {
          query = query.eq('status', status);
        }
      }

      // Filtro de ORIGEM (Loja ou Irmão)
      if (origem_tipo) {
        query = query.eq('origem_tipo', origem_tipo);
      }

      // Filtro de IRMÃO específico
      if (origem_irmao_id) {
        query = query.eq('origem_irmao_id', parseInt(origem_irmao_id));
      }

      // Paginação automática — buscar todos sem limite
      let allData = [];
      let pageStart = 0;
      const pageSize = 1000;
      let hasMore = true;
      while (hasMore) {
        const { data: pageData, error: pageError } = await query.range(pageStart, pageStart + pageSize - 1);
        if (pageError) throw pageError;
        if (!pageData || pageData.length === 0) break;
        allData = [...allData, ...pageData];
        hasMore = pageData.length === pageSize;
        pageStart += pageSize;
      }
      const data = allData;
      const error = null;

      if (error) throw error;

      // RECALCULAR valores considerando pagamentos parciais
      // OTIMIZAÇÃO: 1 única query para todos os pagamentos parciais (elimina N+1)
      const idsPrincipais = (data || [])
        .filter(l => !l.eh_pagamento_parcial)
        .map(l => l.id);

      let todosPagamentosParciais = [];
      if (idsPrincipais.length > 0) {
        const { data: pagParciaisData } = await supabase
          .from('lancamentos_loja')
          .select('lancamento_principal_id, valor, tipo_pagamento')
          .eq('eh_pagamento_parcial', true)
          .in('lancamento_principal_id', idsPrincipais);
        todosPagamentosParciais = pagParciaisData || [];
      }

      // Agrupar pagamentos parciais por lancamento_principal_id (join em memória)
      const pagPorLancamento = {};
      todosPagamentosParciais.forEach(p => {
        const pid = p.lancamento_principal_id;
        if (!pagPorLancamento[pid]) pagPorLancamento[pid] = [];
        pagPorLancamento[pid].push(p);
      });

      // Processar cada lançamento usando os dados já em memória
      const lancamentosProcessados = (data || []).map(lanc => {
        if (lanc.eh_pagamento_parcial) return lanc;

        const pagamentosParciais = pagPorLancamento[lanc.id];
        if (!pagamentosParciais || pagamentosParciais.length === 0) return lanc;

        const pagamentosReais = pagamentosParciais.filter(p => p.tipo_pagamento !== 'compensacao');
        const compensacoes    = pagamentosParciais.filter(p => p.tipo_pagamento === 'compensacao');

        const totalPago       = pagamentosReais.reduce((sum, p) => sum + parseFloat(p.valor), 0);
        const totalCompensado = compensacoes.reduce((sum, p) => sum + parseFloat(p.valor), 0);

        const valorOriginalCalculado = parseFloat(lanc.valor) + totalPago + totalCompensado;

        return {
          ...lanc,
          valor_original: valorOriginalCalculado,
          total_pago_parcial: totalPago,
          tem_pagamento_parcial: totalPago > 0 || totalCompensado > 0
        };
      });

      // Se o filtro é 'vencido', filtrar apenas os que estão realmente vencidos
      let lancamentosFiltrados = lancamentosProcessados;
      if (status === 'vencido') {
        lancamentosFiltrados = lancamentosProcessados.filter(lanc => verificarVencido(lanc));
      }

      lancamentosFiltrados.sort((a, b) => {
        const dataA = a.status === 'pago' ? a.data_pagamento : a.data_vencimento;
        const dataB = b.status === 'pago' ? b.data_pagamento : b.data_vencimento;
        // Ordenar por data (mais recente primeiro), depois por nome do irmão
        const dataCmp = new Date(dataB) - new Date(dataA);
        if (dataCmp !== 0) return dataCmp;
        const nomeA = (a.irmaos?.nome || '').toLowerCase();
        const nomeB = (b.irmaos?.nome || '').toLowerCase();
        return nomeA.localeCompare(nomeB);
      });

      setLancamentos(lancamentosFiltrados);
    } catch (error) {
      console.error('Erro ao carregar lançamentos:', error);
    }
  };

  // ============================================================
  // CONTROLE DE FECHAMENTO DE MÊS
  // ============================================================
  const carregarMesesFechados = async () => {
    const { data } = await supabase.from('meses_fechados').select('*');
    setMesesFechados(data || []);
  };

  const mesFechadoAtual = () => {
    if (!filtros.mes || !filtros.ano) return false;
    return mesesFechados.some(m => m.mes === filtros.mes && m.ano === filtros.ano);
  };

  const fecharMes = async () => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    if (!filtros.mes || !filtros.ano) {
      showError('Selecione um mês e ano para fechar.');
      return;
    }
    const nomeMes = meses[filtros.mes - 1];
    if (!(await confirmar({ titulo: 'Fechar mês', mensagem: `Fechar ${nomeMes}/${filtros.ano}? Novos lançamentos neste mês serão bloqueados.`, confirmarTexto: 'Fechar mês', perigo: false }))) return;

    setFechandoMes(true);
    try {
      // Primeiro tenta deletar se já existir, depois insere
      await supabase.from('meses_fechados').delete().eq('ano', filtros.ano).eq('mes', filtros.mes);
      
      const { error } = await supabase.from('meses_fechados').insert({
        ano: filtros.ano,
        mes: filtros.mes,
        fechado_em: new Date().toISOString(),
        fechado_por: userData?.email || userEmail || 'sistema'
      });

      if (error) throw error;
      await carregarMesesFechados();
      showSuccess(`✅ ${nomeMes}/${filtros.ano} fechado com sucesso!`);
    } catch (error) {
      showError('Erro ao fechar mês: ' + error.message);
    } finally {
      setFechandoMes(false);
    }
  };

  const reabrirMes = async () => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    if (!filtros.mes || !filtros.ano) return;
    const nomeMes = meses[filtros.mes - 1];
    if (!(await confirmar({ titulo: 'Reabrir mês', mensagem: `Reabrir ${nomeMes}/${filtros.ano}? Lançamentos voltarão a ser permitidos.`, confirmarTexto: 'Reabrir', perigo: false }))) return;

    setFechandoMes(true);
    try {
      const { error } = await supabase.from('meses_fechados')
        .delete()
        .eq('ano', filtros.ano)
        .eq('mes', filtros.mes);

      if (error) throw error;
      await carregarMesesFechados();
      showSuccess(`🔓 ${nomeMes}/${filtros.ano} reaberto com sucesso!`);
    } catch (error) {
      showError('Erro ao reabrir mês: ' + error.message);
    } finally {
      setFechandoMes(false);
    }
  };

  // Verifica se a data de um lançamento pertence a um mês fechado
  const verificarMesBloqueado = (dataLancamento) => {
    if (!dataLancamento) return false;
    const data = new Date(dataLancamento + 'T00:00:00');
    const mes = data.getMonth() + 1;
    const ano = data.getFullYear();
    return mesesFechados.some(m => m.mes === mes && m.ano === ano);
  };

  const handleSubmit = async (dados) => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    // Se receber um evento, prevenir default (mantém compatibilidade)
    if (dados && dados.preventDefault) {
      dados.preventDefault();
      // Neste caso, usar formLancamento ao invés de dados
      dados = formLancamento;
    }

    // Renovar sessão para evitar JWT expired
    await supabase.auth.refreshSession();

    // Verificar se o mês está fechado — bloqueia apenas lançamentos não-pendentes
    const dataRef = dados.data_pagamento || dados.data_lancamento || dados.data_vencimento;
    if (dataRef && verificarMesBloqueado(dataRef) && dados.status !== 'pendente') {
      const data = new Date(dataRef + 'T00:00:00');
      const nomeMes = meses[data.getMonth()];
      const ano = data.getFullYear();
      showError(`🔒 ${nomeMes}/${ano} está fechado. Apenas lançamentos pendentes podem ser alterados.`);
      return;
    }

    try {
      const dadosLancamento = {
        tipo: dados.tipo,
        categoria_id: parseInt(dados.categoria_id),
        descricao: dados.descricao,
        valor: parseFloat(dados.valor),
        data_lancamento: dados.data_lancamento,
        data_vencimento: dados.data_vencimento,
        tipo_pagamento: dados.tipo_pagamento,
        data_pagamento: dados.data_pagamento || null,
        status: dados.status,
        comprovante_url: dados.comprovante_url || null,
        observacoes: dados.observacoes || null,
        origem_tipo: dados.origem_tipo || 'Loja',
        origem_irmao_id: dados.origem_irmao_id ? parseInt(dados.origem_irmao_id) : null,
        evento_comemorativo_id: dados.evento_comemorativo_id || null,
        projeto_id: dados.projeto_id ? parseInt(dados.projeto_id) : null,
      };

      // Uma vez criada a linha do projeto (na criação do lançamento), edições
      // futuras no Finanças NÃO devem mais alterá-la. Correções manuais na
      // linha do projeto passam a ser feitas direto na tela de Projetos
      // (botão de editar), não automaticamente por aqui.

      if (editando) {
        const valorAnteriorEdicao = (() => { const v = lancamentos.find(l => l.id === editando)?.valor; return v == null ? null : Number(v); })();
        const { error } = await supabase
          .from('lancamentos_loja')
          .update(dadosLancamento)
          .eq('id', editando);

        if (error) throw error;

        // Registrar log de edição — inclui o nome do irmão vinculado, quando houver
        if (userData?.id) {
          try {
            const nomeIrmao = nomeIrmaoParaLog(dados.origem_irmao_id);
            const sufixoIrmao = nomeIrmao ? ` - ${nomeCurtoLog(nomeIrmao)}` : '';
            await supabase.from('logs_acesso').insert([{
              usuario_id: userData.id,
              acao: 'editar',
              detalhes: `Editou lançamento financeiro: ${dados.descricao} - R$ ${parseFloat(dados.valor).toFixed(2)}${sufixoIrmao}`,
              ip: 'Browser',
              user_agent: navigator.userAgent
            }]);
          } catch (logError) {
            console.error('Erro ao registrar log:', logError);
          }
        }

        // Vínculo com projeto na edição:
        //  • sem ponte ainda → cria (com os mesmos campos do lançamento novo);
        //  • ponte existente apontando para OUTRO projeto → move só o projeto_id
        //    (não mexe em valor/descrição, que podem ter sido corrigidos na tela de Projetos);
        //  • qualquer falha vira aviso — antes era silenciosa e o lançamento ficava fora do projeto.
        let erroPonte = null;
        if (dados.projeto_id) {
          const projetoAlvo = parseInt(dados.projeto_id);
          const tabelaPonte = dados.tipo === 'receita' ? 'receitas_projeto' : 'custos_projeto';
          const { data: pontesExistentes } = await supabase
            .from(tabelaPonte)
            .select('id, projeto_id')
            .eq('lancamento_id', editando)
            .limit(1);

          if (!pontesExistentes || pontesExistentes.length === 0) {
            const irmaoNome = dados.origem_irmao_id
              ? (irmaos?.find(i => i.id === parseInt(dados.origem_irmao_id))?.nome || '')
              : '';
            if (dados.tipo === 'receita') {
              ({ error: erroPonte } = await supabase.from('receitas_projeto').insert([{
                projeto_id: projetoAlvo,
                lancamento_id: editando,
                data_receita: dados.data_lancamento,
                descricao: dados.descricao,
                valor: parseFloat(dados.valor),
                origem: 'Finanças Loja',
                forma_pagamento: dados.tipo_pagamento || '',
                responsavel: irmaoNome,
              }]));
            } else {
              ({ error: erroPonte } = await supabase.from('custos_projeto').insert([{
                projeto_id: projetoAlvo,
                lancamento_id: editando,
                data_custo: dados.data_lancamento,
                descricao: dados.descricao,
                valor: parseFloat(dados.valor),
                categoria: 'Finanças Loja',
                forma_pagamento: dados.tipo_pagamento || '',
                responsavel: irmaoNome,
              }]));
            }
          } else if (pontesExistentes[0].projeto_id !== projetoAlvo) {
            const { data: movidas, error: errMover } = await supabase
              .from(tabelaPonte)
              .update({ projeto_id: projetoAlvo })
              .eq('lancamento_id', editando)
              .select('id');
            erroPonte = errMover || ((!movidas || movidas.length === 0) ? { message: 'sem permissão para atualizar o vínculo' } : null);
          }
          if (erroPonte) {
            showError('Lançamento salvo, mas não foi possível vincular ao projeto: ' + erroPonte.message + ' — use "Sincronizar" na tela do projeto.');
          }
        }

        // Valor corrigido num lançamento que JÁ está no projeto: pergunta se deve atualizar lá também.
        // (Compensações/abatimentos têm fluxo próprio e não passam por aqui.)
        try {
          const valorNovo = parseFloat(dados.valor);
          if (valorAnteriorEdicao != null && Math.abs(valorAnteriorEdicao - valorNovo) > 0.001) {
            const tabelaVal = dados.tipo === 'receita' ? 'receitas_projeto' : 'custos_projeto';
            const { data: pontesVal } = await supabase.from(tabelaVal).select('id, valor, projeto_id').eq('lancamento_id', editando);
            const ponteVal = pontesVal?.[0];
            if (ponteVal && Math.abs(Number(ponteVal.valor) - valorNovo) > 0.001) {
              const { data: projVal } = await supabase.from('projetos').select('nome').eq('id', ponteVal.projeto_id).maybeSingle();
              const moeda = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
              const alterar = await confirmar({
                titulo: 'Alterar o valor no projeto também?',
                mensagem: `Este lançamento já está registrado no projeto "${projVal?.nome || ''}" com o valor ${moeda(ponteVal.valor)}.\n\nDeseja alterar o valor lá para ${moeda(valorNovo)}?`,
                confirmarTexto: 'Sim, alterar no projeto',
                perigo: false,
              });
              if (alterar) {
                const { data: atualizada, error: errVal } = await supabase.from(tabelaVal).update({ valor: valorNovo }).eq('id', ponteVal.id).select('id');
                if (errVal || !atualizada || atualizada.length === 0) showError('Lançamento salvo, mas não foi possível alterar o valor no projeto: ' + (errVal?.message || 'sem permissão'));
              }
            }
          }
        } catch (e) { console.error('Erro ao conferir valor no projeto:', e); }

        if (!erroPonte) showSuccess(`${dados.tipo === 'receita' ? 'Receita' : 'Despesa'} atualizada com sucesso!`);
      } else {
        const { data: novoLanc, error } = await supabase
          .from('lancamentos_loja')
          .insert(dadosLancamento)
          .select('id')
          .single();

        if (error) throw error;

        // Registrar log de criação (inserção individual) — inclui o nome
        // do irmão vinculado ao lançamento, quando houver.
        if (userData?.id) {
          try {
            const nomeIrmao = nomeIrmaoParaLog(dados.origem_irmao_id);
            const sufixoIrmao = nomeIrmao ? ` - ${nomeCurtoLog(nomeIrmao)}` : '';
            await supabase.from('logs_acesso').insert([{
              usuario_id: userData.id,
              acao: 'criar',
              detalhes: `Criou lançamento financeiro: ${dados.descricao} - R$ ${parseFloat(dados.valor).toFixed(2)}${sufixoIrmao}`,
              ip: 'Browser',
              user_agent: navigator.userAgent
            }]);
          } catch (logError) {
            console.error('Erro ao registrar log:', logError);
          }
        }

        // Criar vínculo com projeto (novo lançamento) — falha deixa de ser silenciosa
        let erroPonteNovo = null;
        if (dados.projeto_id && novoLanc?.id) {
          const irmaoNome = dados.origem_irmao_id
            ? (irmaos?.find(i => i.id === parseInt(dados.origem_irmao_id))?.nome || '')
            : '';
          if (dados.tipo === 'receita') {
            ({ error: erroPonteNovo } = await supabase.from('receitas_projeto').insert([{
              projeto_id: parseInt(dados.projeto_id),
              lancamento_id: novoLanc.id,
              data_receita: dados.data_lancamento,
              descricao: dados.descricao,
              valor: parseFloat(dados.valor),
              origem: 'Finanças Loja',
              forma_pagamento: dados.tipo_pagamento || '',
              responsavel: irmaoNome,
            }]));
          } else {
            ({ error: erroPonteNovo } = await supabase.from('custos_projeto').insert([{
              projeto_id: parseInt(dados.projeto_id),
              lancamento_id: novoLanc.id,
              data_custo: dados.data_lancamento,
              descricao: dados.descricao,
              valor: parseFloat(dados.valor),
              categoria: 'Finanças Loja',
              forma_pagamento: dados.tipo_pagamento || '',
              responsavel: irmaoNome,
            }]));
          }
          if (erroPonteNovo) {
            showError('Lançamento salvo, mas não foi possível vincular ao projeto: ' + erroPonteNovo.message + ' — use "Sincronizar" na tela do projeto.');
          }
        }

        if (!erroPonteNovo) showSuccess(`${dados.tipo === 'receita' ? 'Receita' : 'Despesa'} criada com sucesso!`);
      }

      limparFormulario();
      await recarregarDados();

    } catch (error) {
      console.error('Erro ao salvar lançamento:', error);
      showError('Erro ao salvar lançamento: ' + error.message);
    }
  };

  const handleLancamentoIrmaos = async (e) => {
    e.preventDefault();
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }

    if (lancamentoIrmaos.irmaos_selecionados.length === 0) {
      showError('Selecione pelo menos um irmão!');
      return;
    }

    try {
      const lancamentosParaInserir = lancamentoIrmaos.irmaos_selecionados.map(irmaoId => {
        const irmao = irmaos.find(i => i.id === irmaoId);
        return {
          tipo: 'receita',
          categoria_id: parseInt(lancamentoIrmaos.categoria_id),
          descricao: lancamentoIrmaos.descricao,
          valor: parseFloat(lancamentoIrmaos.valor),
          data_lancamento: lancamentoIrmaos.data_lancamento,
          data_vencimento: lancamentoIrmaos.data_vencimento,
          tipo_pagamento: lancamentoIrmaos.tipo_pagamento,
          status: lancamentoIrmaos.ja_pago ? 'pago' : 'pendente',
          data_pagamento: lancamentoIrmaos.ja_pago ? lancamentoIrmaos.data_pagamento : null,
          origem_tipo: 'Irmao',
          origem_irmao_id: irmaoId,
          evento_comemorativo_id: lancamentoIrmaos.evento_comemorativo_id ? parseInt(lancamentoIrmaos.evento_comemorativo_id) : null,
          projeto_id: lancamentoIrmaos.projeto_id ? parseInt(lancamentoIrmaos.projeto_id) : null
        };
      });

      const { data: novosLancs, error } = await supabase
        .from('lancamentos_loja')
        .insert(lancamentosParaInserir)
        .select('id, origem_irmao_id');

      if (error) throw error;

      // Registrar log de criação — UMA linha só resumindo o lote inteiro
      // (nunca uma linha por irmão), conforme padrão pedido: descrição +
      // tipo (receita/despesa) + quantos irmãos foram contemplados.
      if (userData?.id) {
        try {
          const tipoLote = lancamentosParaInserir[0]?.tipo === 'despesa' ? 'despesa' : 'receita';
          await supabase.from('logs_acesso').insert([{
            usuario_id: userData.id,
            acao: 'criar',
            detalhes: `Criou lançamento financeiro em lote (${tipoLote}): ${lancamentoIrmaos.descricao} - R$ ${parseFloat(lancamentoIrmaos.valor).toFixed(2)} cada - ${lancamentosParaInserir.length} irmão(s) contemplado(s)`,
            ip: 'Browser',
            user_agent: navigator.userAgent
          }]);
        } catch (logError) {
          console.error('Erro ao registrar log:', logError);
        }
      }

      // Espelhar no projeto (receitas_projeto) — se o lote tiver projeto
      // vinculado, cada lançamento criado também vira uma linha no projeto,
      // igual já acontece na criação individual (handleSubmit). Isso é feito
      // SÓ na criação — nenhuma alteração futura no Finanças (edição,
      // compensação, quitação) deve tocar de novo nessas linhas.
      if (lancamentoIrmaos.projeto_id && novosLancs?.length > 0) {
        const espelhos = novosLancs.map(nl => {
          const irmao = irmaos.find(i => i.id === nl.origem_irmao_id);
          return {
            projeto_id: parseInt(lancamentoIrmaos.projeto_id),
            lancamento_id: nl.id,
            data_receita: lancamentoIrmaos.data_lancamento,
            descricao: lancamentoIrmaos.descricao,
            valor: parseFloat(lancamentoIrmaos.valor),
            origem: 'Finanças Loja',
            forma_pagamento: lancamentoIrmaos.tipo_pagamento || '',
            responsavel: irmao?.nome || '',
          };
        });
        const { error: errEspelho } = await supabase.from('receitas_projeto').insert(espelhos);
        if (errEspelho) {
          console.error('Erro ao espelhar lançamentos no projeto:', errEspelho);
          showError('Lançamentos criados, mas houve erro ao vincular ao projeto: ' + errEspelho.message);
        }
      }

      showSuccess(`${lancamentosParaInserir.length} lançamentos criados com sucesso!`);
      setMostrarModalIrmaos(false);
      limparLancamentoIrmaos();
      await recarregarDados();

    } catch (error) {
      console.error('Erro ao criar lançamentos:', error);
      showError('Erro ao criar lançamentos: ' + error.message);
    }
  };

  // NOVA FUNÇÃO: Quitação individual rápida
  // ── Recibo de pagamento de irmão ────────────────────────────────────────
  // Vale pra qualquer RECEITA PAGA vinculada a um irmão (mensalidade, pecúlio,
  // pagamento avulso...). Fica de fora: pendente, lançamento sem irmão,
  // compensação (não entrou dinheiro) e transferência interna.
  const podeEmitirRecibo = (lanc) =>
    lanc.status === 'pago' &&
    lanc.origem_tipo === 'Irmao' && !!lanc.origem_irmao_id &&
    (lanc.categorias_financeiras?.tipo || lanc.tipo) === 'receita' &&
    lanc.tipo_pagamento !== 'compensacao' &&
    !lanc.eh_transferencia_interna;

  const emitirRecibo = async (lanc) => {
    try {
      const [{ data: irmao, error: errIrmao }, { data: loja }, { data: corpo }] = await Promise.all([
        supabase.from('irmaos').select('nome, cpf, cim, eh_profano').eq('id', lanc.origem_irmao_id).maybeSingle(),
        supabase.from('dados_loja').select('*').limit(1).maybeSingle(),
        supabase.from('corpo_administrativo').select('cargo, ano_exercicio, irmaos(nome)').order('ano_exercicio', { ascending: false }),
      ]);
      if (errIrmao) throw errIrmao;
      if (!irmao) { showError('Não encontrei o cadastro do irmão deste lançamento.'); return; }

      // Tesoureiro da gestão mais recente; se não achar, o recibo sai com a linha em branco pra assinar
      const tes = (corpo || []).find(c => (c.cargo || '').toLowerCase().includes('tesoureiro'));

      gerarReciboPagamentoPDF({
        numero: lanc.id,
        irmao: { nome: irmao.nome, cpf: irmao.cpf, cim: irmao.cim, ehProfano: !!irmao.eh_profano },
        pagamento: {
          valor: lanc.valor,
          descricao: lanc.descricao || lanc.categorias_financeiras?.nome,
          dataPagamento: lanc.data_pagamento,
          tipoPagamento: lanc.tipo_pagamento,
        },
        dadosLoja: loja,
        tesoureiro: tes?.irmaos?.nome || '',
      });
    } catch (e) {
      showError('Erro ao emitir recibo: ' + e.message);
    }
  };

  const abrirModalQuitacao = async (lancamento) => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    try {
      const { data: pagamentos, error } = await supabase
        .from('lancamentos_loja')
        .select('*')
        .eq('lancamento_principal_id', lancamento.id)
        .eq('eh_pagamento_parcial', true);

      if (error) throw error;

      const totalPago = pagamentos ? pagamentos.reduce((sum, pag) => sum + parseFloat(pag.valor), 0) : 0;
      const valorRestante = lancamento.valor - totalPago;

      // Se tem pagamentos parciais, abrir modal de pagamento parcial ao invés de quitação
      if (pagamentos && pagamentos.length > 0) {
        setPagamentosDoLancamento(pagamentos);
        setLancamentoPagamentoParcial(lancamento);
        setModalPagamentoParcialAberto(true);
      } else {
        // Quitação normal
        setQuitacaoForm({
          lancamento_id: lancamento.id,
          data_pagamento: new Date().toISOString().split('T')[0],
          tipo_pagamento: lancamento.tipo_pagamento || 'dinheiro',
          observacoes: lancamento.observacoes || ''
        });
        setMostrarModalQuitacao(true);
      }
    } catch (error) {
      console.error('Erro:', error);
      showError('Erro ao abrir quitação: ' + error.message);
    }
  };


  const togglePago = async (id, statusAtual) => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    try {
      const novoStatus = statusAtual === 'pago' ? 'pendente' : 'pago';
      const dataAtual = new Date().toISOString().split('T')[0];

      const { error } = await supabase
        .from('lancamentos_loja')
        .update({
          status: novoStatus,
          data_pagamento: novoStatus === 'pago' ? dataAtual : null
        })
        .eq('id', id);

      if (error) throw error;

      showSuccess(`Status atualizado para ${novoStatus === 'pago' ? 'PAGO' : 'PENDENTE'}!`);
      await recarregarDados();

    } catch (error) {
      console.error('Erro ao atualizar status:', error);
      showError('Erro ao atualizar status: ' + error.message);
    }
  };

  const editarLancamento = (lancamento) => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    console.log('editarLancamento chamado:', lancamento.id, 'origem_irmao_id:', lancamento.origem_irmao_id);
    const dataRef = lancamento.data_pagamento || lancamento.data_lancamento || lancamento.data_vencimento;
    const bloqueado = dataRef && verificarMesBloqueado(dataRef);
    const ehPendente = lancamento.status === 'pendente';
    console.log('dataRef:', dataRef, 'bloqueado:', bloqueado, 'pendente:', ehPendente);
    // Verificar se irmão é inativo — se sim, ignorar bloqueio de mês para permitir gestão da dívida
    const irmaoInativo = lancamento.origem_irmao_id &&
      !irmaos.find(i => String(i.id) === String(lancamento.origem_irmao_id));
    // Bloquear apenas se mês fechado E lançamento não é pendente
    if (bloqueado && !irmaoInativo && !ehPendente) {
      const data = new Date(dataRef + 'T00:00:00');
      showError(`🔒 ${meses[data.getMonth()]}/${data.getFullYear()} está fechado. Apenas lançamentos pendentes podem ser editados.`);
      return;
    }
    // Se irmão não está na lista ativa (ex: desligado), usa dados já carregados no lançamento
    const irmaoNaLista = irmaos.find(i => String(i.id) === String(lancamento.origem_irmao_id));
    console.log('irmao na lista:', irmaoNaLista, 'origem_irmao_id:', lancamento.origem_irmao_id, 'irmaos.length:', irmaos.length);
    if (lancamento.origem_irmao_id && !irmaoNaLista) {
      const extra = {
        id: lancamento.origem_irmao_id,
        nome: lancamento.irmaos?.nome || 'Irmão ' + lancamento.origem_irmao_id,
        situacao: 'desligado',
        periodicidade_pagamento: null
      };
      console.log('setIrmaoEditando:', extra);
      setIrmaoEditando(extra);
    } else {
      setIrmaoEditando(null);
    }
    setTipoLancamento(lancamento.tipo); // Define o tipo para o modal
    setFormLancamento({
      tipo: lancamento.tipo,
      categoria_id: lancamento.categoria_id,
      descricao: lancamento.descricao,
      valor: lancamento.valor,
      data_lancamento: lancamento.data_lancamento,
      data_vencimento: lancamento.data_vencimento,
      tipo_pagamento: lancamento.tipo_pagamento,
      data_pagamento: lancamento.data_pagamento || '',
      status: lancamento.status,
      comprovante_url: lancamento.comprovante_url || '',
      observacoes: lancamento.observacoes || '',
      origem_tipo: lancamento.origem_tipo || 'Loja',
      origem_irmao_id: lancamento.origem_irmao_id || '',
      evento_comemorativo_id: lancamento.evento_comemorativo_id || null,
      projeto_id: lancamento.projeto_id || ''
    });
    setEditando(lancamento.id);
    setTimeout(() => setModalLancamentoAberto(true), 0); // garante que irmaoEditando já está no state
  };

  const recarregarDados = async () => {
    await carregarLancamentos();
    calcularCaixaFisicoTotal();
    calcularTroncoTotal();
  };

  const excluirLancamento = async (id) => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    const lancamento = lancamentos.find(l => l.id === id);
    const dataRef = lancamento?.data_pagamento || lancamento?.data_lancamento || lancamento?.data_vencimento;
    const ehPendente = lancamento?.status === 'pendente';
    if (dataRef && verificarMesBloqueado(dataRef) && !ehPendente) {
      const data = new Date(dataRef + 'T00:00:00');
      showError(`🔒 ${meses[data.getMonth()]}/${data.getFullYear()} está fechado. Apenas lançamentos pendentes podem ser excluídos.`);
      return;
    }
    // Este lançamento já foi registrado em algum projeto? Se sim, avisa que o registro de lá também será excluído.
    let pontesProjeto = [];
    try {
      const [{ data: pr }, { data: pc }] = await Promise.all([
        supabase.from('receitas_projeto').select('id, projeto_id, valor, descricao').eq('lancamento_id', id),
        supabase.from('custos_projeto').select('id, projeto_id, valor, descricao').eq('lancamento_id', id),
      ]);
      pontesProjeto = [
        ...(pr || []).map(x => ({ ...x, tabela: 'receitas_projeto' })),
        ...(pc || []).map(x => ({ ...x, tabela: 'custos_projeto' })),
      ];
      if (pontesProjeto.length > 0) {
        const { data: projs } = await supabase.from('projetos').select('id, nome').in('id', [...new Set(pontesProjeto.map(x => x.projeto_id))]);
        pontesProjeto.forEach(x => { x.projetoNome = projs?.find(p => p.id === x.projeto_id)?.nome || `#${x.projeto_id}`; });
      }
    } catch (e) { /* segue sem o aviso */ }
    const avisoProjeto = pontesProjeto.length > 0
      ? `\n\n⚠️ Este lançamento está registrado no projeto "${[...new Set(pontesProjeto.map(x => x.projetoNome))].join('", "')}" (R$ ${pontesProjeto.reduce((t, x) => t + Number(x.valor || 0), 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}). O registro do projeto também será excluído.`
      : '';
    if (!(await confirmar({ titulo: 'Excluir lançamento', mensagem: 'Excluir este lançamento permanentemente?' + avisoProjeto, detalhe: lancamento ? `${lancamento.descricao || 'Lançamento'} — R$ ${Number(lancamento.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : undefined }))) return;

    try {
      // Busca os dados atuais direto do banco (com o nome do irmão já
      // junto) ANTES de excluir — evita qualquer inconsistência com o
      // estado local (`lancamentos`) que possa estar desatualizado no
      // momento do clique, garantindo que o nome sempre apareça no log.
      const { data: lancAtual } = await supabase
        .from('lancamentos_loja')
        .select('descricao, valor, origem_irmao_id, irmaos(nome)')
        .eq('id', id)
        .maybeSingle();

      const { error } = await supabase
        .from('lancamentos_loja')
        .delete()
        .eq('id', id);

      if (error) throw error;

      // Usuário foi avisado: remove também o registro correspondente no projeto
      for (const ponte of pontesProjeto) {
        const { error: errPonte } = await supabase.from(ponte.tabela).delete().eq('id', ponte.id);
        if (errPonte) showError('Lançamento excluído, mas não foi possível excluir o registro do projeto: ' + errPonte.message);
      }

      // Registrar log de exclusão — inclui o nome do irmão vinculado, quando houver
      if (userData?.id) {
        try {
          const descricao = lancAtual?.descricao || lancamento?.descricao || 'Lançamento';
          const valor = lancAtual?.valor ?? lancamento?.valor ?? 0;
          const origemIrmaoId = lancAtual?.origem_irmao_id ?? lancamento?.origem_irmao_id;
          const nomeIrmao = lancAtual?.irmaos?.nome || nomeIrmaoParaLog(origemIrmaoId);
          const sufixoIrmao = nomeIrmao ? ` - ${nomeCurtoLog(nomeIrmao)}` : '';

          await supabase.from('logs_acesso').insert([{
            usuario_id: userData.id,
            acao: 'excluir',
            detalhes: `Excluiu lançamento financeiro: ${descricao} - R$ ${parseFloat(valor).toFixed(2)}${sufixoIrmao}`,
            ip: 'Browser',
            user_agent: navigator.userAgent
          }]);
        } catch (logError) {
          console.error('Erro ao registrar log:', logError);
        }
      }

      showSuccess('Lançamento excluído com sucesso!');
      await recarregarDados();
      calcularCaixaFisicoTotal();
      calcularTroncoTotal();

    } catch (error) {
      console.error('Erro ao excluir lançamento:', error);
      showError('Erro ao excluir lançamento: ' + error.message);
    }
  };

  const abrirModalPagamentoParcial = async (lancamento) => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    try {
      const { data: pagamentos, error } = await supabase
        .from('lancamentos_loja')
        .select('*')
        .eq('lancamento_principal_id', lancamento.id)
        .eq('eh_pagamento_parcial', true)
        .order('data_pagamento', { ascending: true });

      if (error) throw error;

      setPagamentosDoLancamento(pagamentos || []);
      setLancamentoPagamentoParcial(lancamento);
      setModalPagamentoParcialAberto(true);
    } catch (error) {
      console.error('Erro:', error);
      showError('Erro ao carregar pagamentos: ' + error.message);
    }
  };

  const limparFormulario = () => {
    setFormLancamento({
      tipo: 'receita',
      categoria_id: '',
      descricao: '',
      valor: '',
      data_lancamento: new Date().toISOString().split('T')[0],
      data_vencimento: new Date().toISOString().split('T')[0],
      tipo_pagamento: 'dinheiro',
      data_pagamento: '',
      status: 'pendente',
      comprovante_url: '',
      observacoes: '',
      origem_tipo: 'Loja',
      origem_irmao_id: '',
      evento_comemorativo_id: null
    });
    setEditando(null);
    setModalLancamentoAberto(false);
  };

  const abrirModalLancamento = (tipo) => {
    setTipoLancamento(tipo);
    setFormLancamento({
      tipo: tipo,
      categoria_id: '',
      descricao: '',
      valor: '',
      data_lancamento: new Date().toISOString().split('T')[0],
      data_vencimento: new Date().toISOString().split('T')[0],
      tipo_pagamento: 'dinheiro',
      data_pagamento: '',
      status: 'pendente',
      comprovante_url: '',
      observacoes: '',
      origem_tipo: 'Loja',
      origem_irmao_id: '',
      evento_comemorativo_id: null
    });
    setEditando(null);
    setModalLancamentoAberto(true);
  };

  // Função para abrir modal de compensação
  const abrirModalCompensacao = async (irmaoId) => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    try {
      const irmao = irmaos.find(i => i.id === irmaoId);
      if (!irmao) {
        showError('Irmão não encontrado');
        return;
      }

      const { data: lancamentosIrmao, error: errorLanc } = await supabase
        .from('lancamentos_loja')
        .select('*, categorias_financeiras(nome, tipo)')
        .eq('origem_irmao_id', irmaoId)
        .eq('status', 'pendente')
        .order('data_vencimento', { ascending: true });

      if (errorLanc) throw errorLanc;

      if (!lancamentosIrmao || lancamentosIrmao.length === 0) {
        showError('Não há lançamentos pendentes para compensar');
        return;
      }

      // Separar débitos (receitas - irmão deve) e créditos (despesas - loja deve)
      const debitos = lancamentosIrmao.filter(l => l.categorias_financeiras?.tipo === 'receita');
      const creditos = lancamentosIrmao.filter(l => l.categorias_financeiras?.tipo === 'despesa');

      if (debitos.length === 0 || creditos.length === 0) {
        showError('É necessário ter débitos E créditos pendentes para compensar');
        return;
      }

      setIrmaoCompensacao(irmao);
      setDebitosIrmao(debitos);
      setCreditosIrmao(creditos);
      setModalCompensacaoAberto(true);

    } catch (error) {
      console.error('Erro ao carregar compensação:', error);
      showError('Erro ao carregar dados de compensação: ' + error.message);
    }
  };

  const limparLancamentoIrmaos = () => {
    setLancamentoIrmaos({
      categoria_id: '',
      descricao: '',
      valor: '',
      data_lancamento: new Date().toISOString().split('T')[0],
      data_vencimento: new Date().toISOString().split('T')[0],
      tipo_pagamento: 'dinheiro',
      irmaos_selecionados: [],
      eh_mensalidade: false,
      evento_comemorativo_id: '',
      projeto_id: '',
      ja_pago: false,
      data_pagamento: new Date().toISOString().split('T')[0]
    });
  };

  // 🌳 HELPER: RENDERIZAR CATEGORIAS HIERÁRQUICAS
  const renderizarOpcoesCategoria = (tipo) => {
    const categoriasFiltradas = categorias.filter(c => c.tipo === tipo);
    const principais = categoriasFiltradas.filter(c => c.nivel === 1 || !c.categoria_pai_id);
    
    const opcoes = [];
    
    principais.forEach(principal => {
      // Adicionar categoria principal
      opcoes.push(
        <option key={principal.id} value={principal.id}>
          {principal.nome}
        </option>
      );
      
      // Adicionar subcategorias
      const subcategorias = categoriasFiltradas.filter(c => c.categoria_pai_id === principal.id);
      subcategorias.forEach(sub => {
        opcoes.push(
          <option key={sub.id} value={sub.id}>
            &nbsp;&nbsp;&nbsp;&nbsp;└─ {sub.nome}
          </option>
        );
        
        // Adicionar sub-subcategorias (nível 3)
        const subSub = categoriasFiltradas.filter(c => c.categoria_pai_id === sub.id);
        subSub.forEach(ss => {
          opcoes.push(
            <option key={ss.id} value={ss.id}>
              &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;└─ {ss.nome}
            </option>
          );
        });
      });
    });
    
    return opcoes;
  };

  const toggleIrmaoSelecionado = (irmaoId) => {
    setLancamentoIrmaos(prev => ({
      ...prev,
      irmaos_selecionados: prev.irmaos_selecionados.includes(irmaoId)
        ? prev.irmaos_selecionados.filter(id => id !== irmaoId)
        : [...prev.irmaos_selecionados, irmaoId]
    }));
  };

  const selecionarTodosIrmaos = () => {
    // Filtrar irmãos baseado se é mensalidade ou não
    const irmaosDisponiveis = irmaos.filter(irmao => {
      if (lancamentoIrmaos.eh_mensalidade) {
        return irmao.periodicidade_pagamento === 'Mensal' || !irmao.periodicidade_pagamento;
      }
      return true;
    });
    
    setLancamentoIrmaos(prev => ({
      ...prev,
      irmaos_selecionados: irmaosDisponiveis.map(i => i.id)
    }));
  };

  const limparSelecaoIrmaos = () => {
    setLancamentoIrmaos(prev => ({
      ...prev,
      irmaos_selecionados: []
    }));
  };

  const fazerSangria = async () => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    try {
      const { valor, data, observacao, finalidade, categoria_despesa_id, descricao_despesa } = formSangria;
      if (!valor || parseFloat(valor) <= 0) {
        showError('Informe um valor válido');
        return;
      }
      const valorSangria = parseFloat(valor);
      const resumoAtual = calcularResumo();
      if (valorSangria > resumoAtual.caixaFisico) {
        showError('Valor maior que o disponível');
        return;
      }
      setLoading(true);
      const formReset = { valor: '', data: new Date().toISOString().split('T')[0], observacao: '', finalidade: 'deposito', categoria_despesa_id: '', descricao_despesa: '' };

      if (finalidade === 'despesa') {
        // ── Saída por despesa paga em dinheiro — SEM depósito ──────────────
        if (!categoria_despesa_id) { showError('Selecione a categoria da despesa.'); setLoading(false); return; }
        if (!descricao_despesa?.trim()) { showError('Informe a descrição da despesa.'); setLoading(false); return; }
        const { error: errDesp } = await supabase.from('lancamentos_loja').insert([{
          tipo: 'despesa',
          categoria_id: parseInt(categoria_despesa_id),
          descricao: descricao_despesa.trim(),
          valor: valorSangria,
          data_lancamento: data,
          data_vencimento: data,
          data_pagamento: data,
          tipo_pagamento: 'dinheiro',
          status: 'pago',
          eh_transferencia_interna: false,
          origem_tipo: 'Loja',
          origem_irmao_id: null,
          observacoes: observacao || ''
        }]);
        if (errDesp) throw errDesp;

        // Registrar log de criação (saída de dinheiro / despesa)
        if (userData?.id) {
          try {
            await supabase.from('logs_acesso').insert([{
              usuario_id: userData.id,
              acao: 'criar',
              detalhes: `Criou lançamento financeiro: ${descricao_despesa.trim()} - R$ ${valorSangria.toFixed(2)}`,
              ip: 'Browser',
              user_agent: navigator.userAgent
            }]);
          } catch (logError) {
            console.error('Erro ao registrar log:', logError);
          }
        }

        showSuccess('✅ Saída de dinheiro registrada!');
        setFormSangria(formReset);
        setModalSangriaAberto(false);
        recarregarDados();
        calcularCaixaFisicoTotal();
        return;
      }

      // ── Sangria para depósito bancário ─────────────────────────────────
      const categoriaSangria = categorias.find(c => normalizarTexto(c.nome).includes('sangria') && c.tipo === 'despesa');
      if (!categoriaSangria) { showError('Categoria Sangria não encontrada.'); setLoading(false); return; }
      const categoriaDeposito = categorias.find(c => normalizarTexto(c.nome).includes('deposito') && c.tipo === 'receita');
      if (!categoriaDeposito) { showError('Categoria Depósito não encontrada.'); setLoading(false); return; }

      const { error: errorSangria } = await supabase.from('lancamentos_loja').insert([{
        tipo: 'despesa',
        categoria_id: categoriaSangria.id,
        descricao: `🔻 Sangria${observacao ? ` - ${observacao}` : ''}`,
        valor: valorSangria,
        data_lancamento: data,
        data_vencimento: data,
        data_pagamento: data,
        tipo_pagamento: 'dinheiro',
        status: 'pago',
        eh_transferencia_interna: true,
        origem_tipo: 'Loja',
        origem_irmao_id: null,
        comprovante_url: null,
        observacoes: `Sangria. ${observacao || ''}`
      }]);
      if (errorSangria) throw errorSangria;
      const { error: errorDeposito } = await supabase.from('lancamentos_loja').insert([{
        tipo: 'receita',
        categoria_id: categoriaDeposito.id,
        descricao: `🔺 Depósito${observacao ? ` - ${observacao}` : ''}`,
        valor: valorSangria,
        data_lancamento: data,
        data_vencimento: data,
        data_pagamento: data,
        tipo_pagamento: 'transferencia',
        status: 'pago',
        eh_transferencia_interna: true,
        origem_tipo: 'Loja',
        origem_irmao_id: null,
        comprovante_url: null,
        observacoes: `Depósito. ${observacao || ''}`
      }]);
      if (errorDeposito) throw errorDeposito;

      // Registrar log de criação (sangria + depósito são 2 lançamentos,
      // mas contam como 1 ação do usuário — registra em 1 linha só)
      if (userData?.id) {
        try {
          await supabase.from('logs_acesso').insert([{
            usuario_id: userData.id,
            acao: 'criar',
            detalhes: `Criou sangria financeira: R$ ${valorSangria.toFixed(2)}${observacao ? ` - ${observacao}` : ''}`,
            ip: 'Browser',
            user_agent: navigator.userAgent
          }]);
        } catch (logError) {
          console.error('Erro ao registrar log:', logError);
        }
      }

      showSuccess(`✅ Sangria de ${formatarMoeda(valorSangria)} realizada!`);
      setFormSangria(formReset);
      setModalSangriaAberto(false);
      recarregarDados();
      calcularCaixaFisicoTotal();
      calcularTroncoTotal();
    } catch (error) {
      console.error('Erro:', error);
      showError('Erro ao fazer sangria: ' + (error.message || ''));
    } finally {
      setLoading(false);
    }
  };

  const fazerSangriaTronco = async () => {
    if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; }
    try {
      const { valor, data, observacao } = formSangria;
      if (!valor || parseFloat(valor) <= 0) {
        showError('Informe um valor válido');
        return;
      }
      
      const valorSangria = parseFloat(valor);
      
      if (valorSangria > troncoTotalGlobal.especie) {
        showError(`Valor maior que o disponível no Tronco (Espécie): ${formatarMoeda(troncoTotalGlobal.especie)}`);
        return;
      }
      
      setLoading(true);
      
      // Buscar categoria Tronco Saída (despesa)
      // (nome exato primeiro — evita pegar "Tronco Saida Arco Real")
      const categoriaTroncoSaida = categorias.find(c => normalizarTexto(c.nome) === 'tronco saida') || categorias.find(c => 
        normalizarTexto(c.nome).includes('tronco') && 
        normalizarTexto(c.nome).includes('saida') &&
        !normalizarTexto(c.nome).includes('arco')
      );
      
      // Buscar categoria Tronco de Solidariedade (receita)
      const categoriaTroncoReceita = categorias.find(c => normalizarTexto(c.nome) === 'tronco de solidariedade') || categorias.find(c => 
        normalizarTexto(c.nome).includes('tronco') && 
        normalizarTexto(c.nome).includes('solidariedade') &&
        !normalizarTexto(c.nome).includes('arco')
      );
      
      if (!categoriaTroncoSaida || !categoriaTroncoReceita) {
        showError('Categorias "Tronco Saída" e "Tronco de Solidariedade" não encontradas!');
        setLoading(false);
        return;
      }
      
      // 1. Despesa (saída de dinheiro do Tronco)
      const { error: errorSaida } = await supabase.from('lancamentos_loja').insert([{
        tipo: 'despesa',
        categoria_id: categoriaTroncoSaida.id,
        descricao: `🔻 Sangria Tronco${observacao ? ` - ${observacao}` : ''}`,
        valor: valorSangria,
        data_lancamento: data,
        data_vencimento: data,
        data_pagamento: data,
        tipo_pagamento: 'dinheiro',
        status: 'pago',
        eh_transferencia_interna: true,
        origem_tipo: 'Loja',
        origem_irmao_id: null,
        comprovante_url: null,
        observacoes: `Sangria Tronco - Espécie → Banco. ${observacao || ''}`
      }]);
      
      if (errorSaida) throw errorSaida;
      
      // 2. Receita (entrada no banco do Tronco)
      const { error: errorEntrada } = await supabase.from('lancamentos_loja').insert([{
        tipo: 'receita',
        categoria_id: categoriaTroncoReceita.id,
        descricao: `🔺 Depósito Tronco${observacao ? ` - ${observacao}` : ''}`,
        valor: valorSangria,
        data_lancamento: data,
        data_vencimento: data,
        data_pagamento: data,
        tipo_pagamento: 'transferencia',
        status: 'pago',
        eh_transferencia_interna: true,
        origem_tipo: 'Loja',
        origem_irmao_id: null,
        comprovante_url: null,
        observacoes: `Depósito Tronco - Espécie → Banco. ${observacao || ''}`
      }]);
      
      if (errorEntrada) throw errorEntrada;

      // Registrar log de criação (sangria do Tronco + depósito = 1 ação)
      if (userData?.id) {
        try {
          await supabase.from('logs_acesso').insert([{
            usuario_id: userData.id,
            acao: 'criar',
            detalhes: `Criou sangria do Tronco de Solidariedade: R$ ${valorSangria.toFixed(2)}${observacao ? ` - ${observacao}` : ''}`,
            ip: 'Browser',
            user_agent: navigator.userAgent
          }]);
        } catch (logError) {
          console.error('Erro ao registrar log:', logError);
        }
      }

      showSuccess(`✅ Sangria Tronco de ${formatarMoeda(valorSangria)} realizada!`);
      setFormSangria({ valor: '', data: new Date().toISOString().split('T')[0], observacao: '' });
      setModalSangriaTroncoAberto(false);
      recarregarDados();
      calcularTroncoTotal();
      
    } catch (error) {
      console.error('Erro:', error);
      showError('Erro ao fazer sangria do Tronco: ' + (error.message || ''));
    } finally {
      setLoading(false);
    }
  };

  const calcularResumo = () => {
    const receitasBancarias = lancamentos
      .filter(l => {
        const isTroncoDeposito = l.categorias_financeiras?.nome?.toLowerCase().includes('tronco') && 
                                 l.eh_transferencia_interna === true && 
                                 l.categorias_financeiras?.tipo === 'receita';
        
        // DEPÓSITO TRONCO: conta como receita bancária
        if (isTroncoDeposito) return true;
        
        // Demais receitas bancárias normais
        return l.categorias_financeiras?.tipo === 'receita' && 
          l.status === 'pago' &&
          l.tipo_pagamento !== 'compensacao' &&
          l.tipo_pagamento !== 'dinheiro' &&
          !l.eh_transferencia_interna;
      })
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const receitasDinheiro = lancamentos
      .filter(l => 
        l.categorias_financeiras?.tipo === 'receita' && 
        l.status === 'pago' &&
        l.tipo_pagamento === 'dinheiro' &&
        !l.eh_transferencia_interna &&
        !l.categorias_financeiras?.nome?.toLowerCase().includes('tronco') // TRONCO DINHEIRO NÃO ENTRA (não conta no caixa físico)
      )
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const sangrias = lancamentos
      .filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pago' && l.eh_transferencia_interna === true)
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const depositos = lancamentos
      .filter(l => 
        l.categorias_financeiras?.tipo === 'receita' && 
        l.status === 'pago' && 
        l.eh_transferencia_interna === true &&
        !l.categorias_financeiras?.nome?.toLowerCase().includes('tronco') // Depósitos Tronco já estão em receitasBancarias
      )
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const receitas = receitasBancarias + receitasDinheiro;

    // Despesas bancárias (pix, transferência, cartão) — saem do saldo bancário
    const despesasBancarias = lancamentos
      .filter(l => {
        const isTronco = l.categorias_financeiras?.nome?.toLowerCase().includes('tronco');
        const isDinheiro = l.tipo_pagamento === 'dinheiro';
        if (isTronco && isDinheiro) return false;
        if (ehAjusteInternoTronco(l)) return false; // Ajuste Interno Tronco: só abate o Tronco, não o saldo da Loja
        return l.categorias_financeiras?.tipo === 'despesa' &&
          l.status === 'pago' &&
          l.tipo_pagamento !== 'compensacao' &&
          l.tipo_pagamento !== 'dinheiro' &&
          !l.eh_transferencia_interna;
      })
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    // Despesas em dinheiro — saem do caixa físico, NÃO do banco
    const despesasDinheiroResumo = lancamentos
      .filter(l => {
        const isTronco = l.categorias_financeiras?.nome?.toLowerCase().includes('tronco');
        return l.categorias_financeiras?.tipo === 'despesa' &&
          l.status === 'pago' &&
          l.tipo_pagamento === 'dinheiro' &&
          l.eh_transferencia_interna === false &&
          !isTronco;
      })
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const despesas = despesasBancarias + despesasDinheiroResumo;

    const receitasPendentes = lancamentos
      .filter(l => l.categorias_financeiras?.tipo === 'receita' && l.status === 'pendente' && !l.eh_transferencia_interna)
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const despesasPendentes = lancamentos
      .filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pendente' && !l.eh_transferencia_interna)
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);
    
    const saldoPeriodo = receitas - despesas;
    
    const saldoBancario = saldoAnterior + receitasBancarias + depositos - despesasBancarias;
    
    const caixaFisico = caixaFisicoTotal;
    
    const saldoTotal = saldoBancario + caixaFisico;

    // CÁLCULO TRONCO DE SOLIDARIEDADE
    // Lógica idêntica ao troncoTotalGlobal (buscarTroncoTotal):
    //   receitasBanco   = receita + !dinheiro (inclui depósitos/transferências internas)
    //   receitasEspecie = receita + dinheiro + !transferência interna
    //   despesasBanco   = despesa + !dinheiro + !transferência interna
    //   despesasEspecie = despesa + dinheiro (inclui sangrias — diminuem a espécie)
    const troncoReceitasBanco = lancamentos
      .filter(l =>
        l.categorias_financeiras?.nome?.toLowerCase().includes('tronco') &&
        l.categorias_financeiras?.tipo === 'receita' &&
        l.status === 'pago' &&
        l.tipo_pagamento !== 'dinheiro'
        // inclui transferências internas (depósitos entram no banco)
      )
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const troncoReceitasEspecie = lancamentos
      .filter(l =>
        l.categorias_financeiras?.nome?.toLowerCase().includes('tronco') &&
        l.categorias_financeiras?.tipo === 'receita' &&
        l.status === 'pago' &&
        l.tipo_pagamento === 'dinheiro' &&
        !l.eh_transferencia_interna  // exclui sangrias de dinheiro
      )
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const troncoDespesasBanco = lancamentos
      .filter(l =>
        l.categorias_financeiras?.nome?.toLowerCase().includes('tronco') &&
        l.categorias_financeiras?.tipo === 'despesa' &&
        l.status === 'pago' &&
        l.tipo_pagamento !== 'dinheiro' &&
        !l.eh_transferencia_interna
      )
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const troncoDespesasEspecie = lancamentos
      .filter(l =>
        l.categorias_financeiras?.nome?.toLowerCase().includes('tronco') &&
        l.categorias_financeiras?.tipo === 'despesa' &&
        l.status === 'pago' &&
        l.tipo_pagamento === 'dinheiro'
        // inclui sangrias (diminuem a espécie)
      )
      .reduce((sum, l) => sum + parseFloat(l.valor), 0);

    const troncoBanco   = troncoReceitasBanco  - troncoDespesasBanco;
    const troncoEspecie = troncoReceitasEspecie - troncoDespesasEspecie;
    const troncoTotal   = troncoBanco + troncoEspecie;

    return {
      receitas,            
      receitasBancarias,     
      receitasDinheiro,
      sangrias,
      depositos,
      despesas,            
      saldoPeriodo,
      saldoBancario,         
      caixaFisico,           
      saldoTotal,
      receitasPendentes,
      despesasPendentes,
      troncoBanco,
      troncoEspecie,
      troncoTotal
    };
  };

  // Calcular saldo anterior (todos os lançamentos pagos antes do período selecionado)
  const calcularSaldoAnterior = async () => {
    try {
      const { mes, ano } = filtros;

      if (mes === 0 && ano === 0) {
        setSaldoAnterior(0);
        return;
      }

      let dataLimite;
      if (mes > 0 && ano > 0) {
        dataLimite = `${ano}-${mes.toString().padStart(2, '0')}-01`;
      } else if (ano > 0) {
        dataLimite = `${ano}-01-01`;
      }

      const { data, error } = await (async () => {
        const query = supabase
          .from('lancamentos_loja')
          .select('*, categorias_financeiras(tipo, nome)')
          .eq('status', 'pago')
          .lt('data_pagamento', dataLimite);

        // Paginação automática — mesma lógica do carregarLancamentos, evita
        // que o limite de 1000 linhas do Supabase trunque o histórico e gere
        // diferença no saldo anterior quando a loja já tem muitos lançamentos.
        let allData = [];
        let pageStart = 0;
        const pageSize = 1000;
        let hasMore = true;
        while (hasMore) {
          const { data: pageData, error: pageError } = await query.range(pageStart, pageStart + pageSize - 1);
          if (pageError) return { data: null, error: pageError };
          if (!pageData || pageData.length === 0) break;
          allData = [...allData, ...pageData];
          hasMore = pageData.length === pageSize;
          pageStart += pageSize;
        }
        return { data: allData, error: null };
      })();

      if (error) throw error;

      const receitasBancariasAnt = (data || [])
        .filter(l => 
          l.categorias_financeiras?.tipo === 'receita' &&
          l.tipo_pagamento !== 'compensacao' &&
          l.tipo_pagamento !== 'dinheiro' &&
          !l.eh_transferencia_interna
        )
        .reduce((sum, l) => sum + parseFloat(l.valor), 0);

      const depositosAnt = (data || [])
        .filter(l => 
          l.categorias_financeiras?.tipo === 'receita' &&
          l.eh_transferencia_interna === true
        )
        .reduce((sum, l) => sum + parseFloat(l.valor), 0);

      const despesasAnteriores = (data || [])
        .filter(l => 
          !ehAjusteInternoTronco(l) && // Ajuste Interno Tronco não abate o saldo da Loja
          l.categorias_financeiras?.tipo === 'despesa' &&
          l.tipo_pagamento !== 'compensacao' &&
          l.tipo_pagamento !== 'dinheiro' &&
          !l.eh_transferencia_interna
        )
        .reduce((sum, l) => sum + parseFloat(l.valor), 0);

      const saldo = receitasBancariasAnt + depositosAnt - despesasAnteriores;
      setSaldoAnterior(saldo);

    } catch (error) {
      console.error('Erro ao calcular saldo anterior:', error);
      setSaldoAnterior(0);
    }
  };

  const calcularCaixaFisicoTotal = async () => {
    try {
      const { data, error } = await (async () => {
        const query = supabase
          .from('lancamentos_loja')
          .select('*, categorias_financeiras(tipo, nome)')
          .eq('status', 'pago');

        // Paginação automática — caixa físico usa histórico completo, então
        // precisa do mesmo tratamento contra o limite de 1000 linhas.
        let allData = [];
        let pageStart = 0;
        const pageSize = 1000;
        let hasMore = true;
        while (hasMore) {
          const { data: pageData, error: pageError } = await query.range(pageStart, pageStart + pageSize - 1);
          if (pageError) return { data: null, error: pageError };
          if (!pageData || pageData.length === 0) break;
          allData = [...allData, ...pageData];
          hasMore = pageData.length === pageSize;
          pageStart += pageSize;
        }
        return { data: allData, error: null };
      })();

      if (error) throw error;

      const dinheiroRecebido = (data || [])
        .filter(l => 
          l.categorias_financeiras?.tipo === 'receita' &&
          l.tipo_pagamento === 'dinheiro' &&
          !l.eh_transferencia_interna &&
          !l.categorias_financeiras?.nome?.toLowerCase().includes('tronco') // EXCLUIR TRONCO
        )
        .reduce((sum, l) => sum + parseFloat(l.valor), 0);

      // Sangrias de depósito (transferência interna)
      const sangriasFeitas = (data || [])
        .filter(l => 
          l.eh_transferencia_interna === true && 
          l.categorias_financeiras?.tipo === 'despesa' &&
          !l.categorias_financeiras?.nome?.toLowerCase().includes('tronco')
        )
        .reduce((sum, l) => sum + parseFloat(l.valor), 0);

      // Despesas pagas em dinheiro (saídas diretas do caixa físico)
      const despesasDinheiro = (data || [])
        .filter(l =>
          l.categorias_financeiras?.tipo === 'despesa' &&
          l.tipo_pagamento === 'dinheiro' &&
          l.eh_transferencia_interna === false &&
          !l.categorias_financeiras?.nome?.toLowerCase().includes('tronco')
        )
        .reduce((sum, l) => sum + parseFloat(l.valor), 0);

      setCaixaFisicoTotal(dinheiroRecebido - sangriasFeitas - despesasDinheiro);

    } catch (error) {
      console.error('Erro ao calcular caixa físico:', error);
      setCaixaFisicoTotal(0);
    }
  };

  const calcularTroncoTotal = async () => {
    try {
      // 1. Buscar as categorias EXATAS do Tronco da Loja pelo nome (só pra
      // achar o ID — a partir daqui tudo é filtrado por ID, não por texto,
      // então não tem como misturar com "Tronco Arco Real" nunca mais).
      const { data: catReceita } = await supabase
        .from('categorias_financeiras')
        .select('id')
        .ilike('nome', 'Tronco de Solidariedade')
        .maybeSingle();

      const { data: catDespesaPai } = await supabase
        .from('categorias_financeiras')
        .select('id')
        .ilike('nome', 'Tronco Saida')
        .maybeSingle();

      const idsCatTronco = [];
      if (catReceita?.id) idsCatTronco.push(catReceita.id);
      if (catDespesaPai?.id) {
        idsCatTronco.push(catDespesaPai.id);
        // Inclui também as subcategorias de despesa (ex: "Sangria Tronco"),
        // sem precisar saber o nome exato delas.
        const { data: filhas } = await supabase
          .from('categorias_financeiras')
          .select('id')
          .eq('categoria_pai_id', catDespesaPai.id);
        (filhas || []).forEach(f => idsCatTronco.push(f.id));
      }

      if (idsCatTronco.length === 0) {
        setTroncoTotalGlobal({ banco: 0, especie: 0, total: 0 });
        return;
      }

      // 2. Buscar só lançamentos das categorias de tronco, pagos
      const { data, error } = await supabase
        .from('lancamentos_loja')
        .select('valor, tipo_pagamento, eh_transferencia_interna, categorias_financeiras(tipo)')
        .in('categoria_id', idsCatTronco)
        .eq('status', 'pago');

      if (error) throw error;

      const lista = data || [];

      // BANCO: receitas não-dinheiro (entradas pix/transferência)
      //        menos despesas não-dinheiro sem transferência interna (saídas pix)
      // Nota: despesas em dinheiro NÃO afetam o banco — ficam só na espécie
      const receitasBanco = lista
        .filter(l => l.categorias_financeiras?.tipo === 'receita' && l.tipo_pagamento !== 'dinheiro')
        .reduce((s, l) => s + parseFloat(l.valor), 0);

      const despesasBanco = lista
        .filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.tipo_pagamento !== 'dinheiro' && !l.eh_transferencia_interna)
        .reduce((s, l) => s + parseFloat(l.valor), 0);

      // ESPÉCIE: receitas em dinheiro (não transferência interna)
      //          menos despesas em dinheiro (inclui sangrias — diminuem a espécie)
      // Nota: receitas/despesas pix NÃO afetam a espécie
      const receitasEspecie = lista
        .filter(l => l.categorias_financeiras?.tipo === 'receita' && l.tipo_pagamento === 'dinheiro' && !l.eh_transferencia_interna)
        .reduce((s, l) => s + parseFloat(l.valor), 0);

      const despesasEspecie = lista
        .filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.tipo_pagamento === 'dinheiro')
        .reduce((s, l) => s + parseFloat(l.valor), 0);

      const banco   = receitasBanco - despesasBanco;
      const especie = receitasEspecie - despesasEspecie;
      const total   = banco + especie;

      setTroncoTotalGlobal({ banco, especie, total });

    } catch (error) {
      console.error('Erro ao calcular Tronco total:', error);
      setTroncoTotalGlobal({ banco: 0, especie: 0, total: 0 });
    }
  };

  const calcularArcoRealTotal = async () => {
    try {
      const { data, error } = await supabase
        .from('arco_real_lancamentos')
        .select('tipo, valor, status');

      if (error) throw error;

      const lista = data || [];
      const receita = lista
        .filter(l => l.tipo === 'receita' && l.status === 'pago')
        .reduce((s, l) => s + Number(l.valor || 0), 0);
      const despesa = lista
        .filter(l => l.tipo === 'despesa')
        .reduce((s, l) => s + Number(l.valor || 0), 0);

      setArcoRealTotal({ receita, despesa, saldo: receita - despesa });
    } catch (error) {
      console.error('Erro ao calcular Arco Real total:', error);
      setArcoRealTotal({ receita: 0, despesa: 0, saldo: 0 });
    }
  };

  const buscarTotalRegistros = async () => {
    try {
      const { count, error } = await supabase
        .from('lancamentos_loja')
        .select('*', { count: 'exact', head: true })

      if (error) throw error;
      setTotalRegistros(count || 0);
    } catch (error) {
      console.error('Erro ao buscar total de registros:', error);
      setTotalRegistros(0);
    }
  };

  const gerarPDF = async () => {
    try {
      const resumo = calcularResumo();
      await gerarRelatorioPDF({
        lancamentos,
        categorias,
        filtros,
        resumo,
        saldoAnterior,
        meses
      });
    } catch (error) {
      console.error('Erro ao gerar PDF:', error);
      showError('Erro ao gerar relatório: ' + error.message);
    }
  };

  const gerarPDFResumido = async () => {
    try {
      await gerarRelatorioResumido({
        lancamentos,
        categorias,
        filtros,
        meses,
        supabase
      });
    } catch (error) {
      console.error('Erro ao gerar PDF resumido:', error);
      showError('Erro ao gerar relatório: ' + error.message);
    }
  };

  // 💰 RESUMO FINANCEIRO DOS IRMÃOS — dados carregados pelo próprio modal
  const calcularResumoIrmaos = () => {
    setModalResumoAberto(true);
  };

  // 📊 RELATÓRIO INDIVIDUAL DE IRMÃO

  // PDF — wrappers que passam estado para utils/pdfFinancas.js
  const gerarRelatorioMovimentacaoWrapper = async () => {
    setModalMovAberto(false);
    await gerarRelatorioMovimentacao({ movForm, irmaos, supabase, showSuccess, showError });
  };

  const gerarRelatorioIndividualWrapper = async (irmaoId, comPresenca = false) => {
    await gerarRelatorioIndividual(irmaoId, comPresenca, { meses, supabase, showSuccess, showError });
  };

  const gerarRelatorioDeTodosWrapper = async () => {
    await gerarRelatorioDeTodos({ lancamentos, inclPresenca, showSuccess, showError, meses, supabase });
  };


  const resumo = calcularResumo();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-lg">Carregando dados financeiros...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6 px-3 py-3" style={{background:"var(--color-bg)",minHeight:"100vh",overflowX:"hidden"}}>
      {/* CABEÇALHO COM BOTÕES - TODOS EM UMA LINHA */}
      <div style={{display:'flex',gap:'0.4rem',alignItems:'center',flexWrap:'nowrap',marginTop:'0.75rem'}}>

        {/* ── Grupo Navegação ─────────────────────────────────────── */}
        <button onClick={() => setViewMode('lancamentos')}
          style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',border:'none',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',
            background: viewMode==='lancamentos' ? 'var(--color-accent)' : 'var(--color-surface-2)',
            color: viewMode==='lancamentos' ? '#fff' : 'var(--color-text)'}}>
          📊 Lançam.
        </button>
        <button onClick={() => setViewMode('inadimplentes')}
          style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',border:'none',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',
            background: viewMode==='inadimplentes' ? '#dc2626' : 'var(--color-surface-2)',
            color: viewMode==='inadimplentes' ? '#fff' : 'var(--color-text)'}}>
          ⚠️ Inadimp.
        </button>

        {/* Divisor */}
        <div style={{width:'1px',height:'28px',background:'var(--color-border)',flexShrink:0,margin:'0 0.2rem'}}/>

        {/* ── Grupo Ações ──────────────────────────────────────────── */}
        {filtros.mes > 0 && filtros.ano > 0 && (
          mesFechadoAtual() ? (
            <button onClick={reabrirMes} disabled={fechandoMes}
              style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',border:'none',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',background:'#f59e0b',color:'#fff'}}>
              🔓 Reabrir Mês
            </button>
          ) : (
            <button onClick={fecharMes} disabled={fechandoMes}
              style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)'}}>
              🔒 Fechar Mês
            </button>
          )
        )}

        {/* Menu Lançamentos */}
        <div className="relative">
          <button onClick={() => setMenuLancamentosAberto(!menuLancamentosAberto)}
            style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',border:'none',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',background:'#8b5cf6',color:'#fff'}}>
            📝 Lançam. ▾
          </button>
          {menuLancamentosAberto && (
            <div className="absolute top-full left-0 mt-1 rounded-lg z-50 min-w-[160px]" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)",boxShadow:"var(--shadow-xl)"}}>
              <button onClick={() => { abrirModalLancamento('receita'); setMenuLancamentosAberto(false); }}
                style={{width:"100%",padding:"0.65rem 1rem",textAlign:"left",fontSize:"0.85rem",fontWeight:"600",background:"transparent",color:"var(--color-text)",border:"none",borderBottom:"1px solid var(--color-border)",cursor:"pointer",display:"flex",alignItems:"center",gap:"0.5rem"}}>
                💵 Nova Receita
              </button>
              <button onClick={() => { abrirModalLancamento('despesa'); setMenuLancamentosAberto(false); }}
                style={{width:"100%",padding:"0.65rem 1rem",textAlign:"left",fontSize:"0.85rem",fontWeight:"600",background:"transparent",color:"var(--color-text)",border:"none",borderBottom:"1px solid var(--color-border)",cursor:"pointer",display:"flex",alignItems:"center",gap:"0.5rem"}}>
                💳 Nova Despesa
              </button>
              <button onClick={() => { setLancamentoParcelar(null); setModalParcelamentoAberto(true); setMenuLancamentosAberto(false); }}
                style={{width:"100%",padding:"0.65rem 1rem",textAlign:"left",fontSize:"0.85rem",fontWeight:"600",background:"transparent",color:"var(--color-text)",border:"none",borderBottom:"1px solid var(--color-border)",cursor:"pointer",display:"flex",alignItems:"center",gap:"0.5rem"}}>
                🔀 Parcelar
              </button>
              <button onClick={() => { setMostrarModalIrmaos(true); setMenuLancamentosAberto(false); }}
                style={{width:"100%",padding:"0.65rem 1rem",textAlign:"left",fontSize:"0.85rem",fontWeight:"600",background:"transparent",color:"var(--color-text)",border:"none",cursor:"pointer",display:"flex",alignItems:"center",gap:"0.5rem"}}>
                👥 Lanç. em Lote
              </button>
            </div>
          )}
        </div>

        {/* Menu Relatórios */}
        <div className="relative">
          <button onClick={() => setMenuRelatoriosAberto(!menuRelatoriosAberto)}
            style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)'}}>
            📄 Relatórios ▾
          </button>
          {menuRelatoriosAberto && (
            <div className="absolute top-full left-0 mt-1 rounded-lg z-50 min-w-[200px]" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)",boxShadow:"var(--shadow-xl)"}}>
              <button onClick={() => { gerarPDF(); setMenuRelatoriosAberto(false); }}
                style={{width:"100%",padding:"0.65rem 1rem",textAlign:"left",fontSize:"0.85rem",fontWeight:"600",background:"transparent",color:"var(--color-text)",border:"none",borderBottom:"1px solid var(--color-border)",cursor:"pointer",display:"flex",alignItems:"center",gap:"0.5rem"}}>
                📊 Relatório Detalhado
              </button>
              <button onClick={() => { gerarPDFResumido(); setMenuRelatoriosAberto(false); }}
                style={{width:"100%",padding:"0.65rem 1rem",textAlign:"left",fontSize:"0.85rem",fontWeight:"600",background:"transparent",color:"var(--color-text)",border:"none",borderBottom:"1px solid var(--color-border)",cursor:"pointer",display:"flex",alignItems:"center",gap:"0.5rem"}}>
                📋 Fechamento Mensal
              </button>
              <button onClick={() => { setMenuRelatoriosAberto(false); setModalMovAberto(true); }}
                style={{width:"100%",padding:"0.65rem 1rem",textAlign:"left",fontSize:"0.85rem",fontWeight:"600",background:"transparent",color:"var(--color-text)",border:"none",cursor:"pointer",display:"flex",alignItems:"center",gap:"0.5rem"}}>
                📂 Movimentação do Irmão
              </button>
              <div style={{borderTop:"1px solid var(--color-border)",margin:"0.25rem 0"}}/>
              <button onClick={() => { setMenuRelatoriosAberto(false); setModalArcoRealAberto(true); }}
                style={{width:"100%",padding:"0.65rem 1rem",textAlign:"left",fontSize:"0.85rem",fontWeight:"600",background:"transparent",color:"#2d6a9f",border:"none",cursor:"pointer",display:"flex",alignItems:"center",gap:"0.5rem"}}>
                🔺 Arco Real
              </button>
            </div>
          )}
        </div>

        <button onClick={calcularResumoIrmaos}
          style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',border:'none',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',background:'#10b981',color:'#fff'}}>
          💰 Resumo Irmãos
        </button>

        <button onClick={() => setModalRelatorioAberto(true)}
          style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',border:'none',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',background:'#7c3aed',color:'#fff'}}>
          📋 Rel. Financeiro
        </button>

        {/* Divisor */}
        <div style={{width:'1px',height:'28px',background:'var(--color-border)',flexShrink:0,margin:'0 0.2rem'}}/>

        {/* ── Grupo Info ───────────────────────────────────────────── */}
        <button onClick={() => setShowValues(!showValues)}
          style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',fontWeight:'700',fontSize:'0.82rem',cursor:'pointer',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.35rem',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)'}}>
          {showValues ? '🙈 Ocultar' : '👁️ Mostrar'}
        </button>

        <div style={{height:'40px',padding:'0 0.9rem',borderRadius:'var(--radius-lg)',display:'flex',flexDirection:'column',justifyContent:'center',background:'var(--color-surface-2)',border:'1px solid var(--color-border)',whiteSpace:'nowrap',flexShrink:0}}>
          <span style={{fontSize:'0.58rem',color:'var(--color-text-muted)',fontWeight:'600',lineHeight:'1.2',textTransform:'uppercase',letterSpacing:'0.04em'}}>Registros</span>
          <span style={{fontSize:'1rem',fontWeight:'700',color:'var(--color-accent)',lineHeight:'1.2'}}>{totalRegistros}</span>
        </div>

      </div>

      {/* RESUMO FINANCEIRO - LAYOUT COM TRONCO AO LADO */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* COLUNA ESQUERDA: Cards principais (3/4 da largura) */}
        <div className="lg:col-span-3 space-y-3 flex flex-col">
          {/* LINHA 1: Resumo Geral */}
          <div style={{display:'grid',gridTemplateColumns:'1fr 3fr',gap:'0.5rem',flex:1}}>

            {/* Sub-grupo: Saldo Anterior */}
            <div style={{background:'var(--color-surface-2)',border:'1px solid rgba(139,92,246,0.35)',borderRadius:'var(--radius-lg)',padding:'0.6rem 0.75rem',borderTop:'3px solid #8b5cf6',display:'flex',flexDirection:'column',height:'100%'}}>
              <div style={{display:'flex',alignItems:'center',gap:'0.4rem',marginBottom:'0.5rem'}}>
                <div style={{width:'3px',height:'10px',background:'#8b5cf6',borderRadius:'2px'}}/>
                <span style={{fontSize:'0.62rem',fontWeight:'700',color:'#8b5cf6',textTransform:'uppercase',letterSpacing:'0.07em'}}>Saldo Anterior</span>
              </div>
            <div style={{flex:1,display:'flex'}}>
            <div className="border rounded-lg p-3 flex flex-col justify-center" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)",flex:1}}>
              <p style={{fontSize:"0.7rem",color:"#8b5cf6",fontWeight:"600"}}>💰 Saldo Anterior</p>
              <p style={{fontSize:"1.1rem",fontWeight:"800",color:saldoAnterior>=0?"#8b5cf6":"#ef4444"}}>
                {showValues ? formatarMoeda(saldoAnterior) : '••••••'}
              </p>
              <p className="text-[10px] mt-0.5">
                {filtros.mes > 0 && filtros.ano > 0 
                  ? `Antes de ${meses[filtros.mes - 1]}/${filtros.ano}`
                  : filtros.ano > 0 
                  ? `Antes de ${filtros.ano}`
                  : 'Período base'}
              </p>
            </div>
            </div>{/* fim card saldo anterior */}
            </div>{/* fim sub-grupo Saldo Anterior */}

            {/* Sub-grupo: Período */}
            <div style={{background:'var(--color-surface-2)',border:'1px solid rgba(6,182,212,0.35)',borderRadius:'var(--radius-lg)',padding:'0.6rem 0.75rem',borderTop:'3px solid #06b6d4',display:'flex',flexDirection:'column',height:'100%'}}>
              <div style={{display:'flex',alignItems:'center',gap:'0.4rem',marginBottom:'0.5rem'}}>
                <div style={{width:'3px',height:'10px',background:'#06b6d4',borderRadius:'2px'}}/>
                <span style={{fontSize:'0.62rem',fontWeight:'700',color:'#06b6d4',textTransform:'uppercase',letterSpacing:'0.07em'}}>Receitas · Despesas · Saldo</span>
              </div>
              <div className="grid grid-cols-3 gap-3" style={{flex:1}}>
            <div 
              className="rounded-lg p-3 relative flex flex-col justify-center cursor-pointer transition"
              onDoubleClick={abrirDetalhesReceitasPagas}
              title="Clique duplo para ver detalhes"
              style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <p style={{fontSize:"0.7rem",color:"#10b981",fontWeight:"600"}}>📈 Receitas Pagas 🖱️</p>
              <p style={{fontSize:"1.1rem",fontWeight:"800",color:"#10b981"}}>{showValues ? formatarMoeda(resumo.receitas) : '••••••'}</p>
              <p className="text-[10px] mt-0.5">Total recebido</p>
              <span className="absolute bottom-1 right-2 text-[9px] font-medium">{formatarPeriodo()}</span>
            </div>
            
            <div className="border rounded-lg p-3 relative flex flex-col justify-center" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <p style={{fontSize:"0.7rem",color:"#ef4444",fontWeight:"600"}}>📉 Despesas Pagas</p>
              <p style={{fontSize:"1.1rem",fontWeight:"800",color:"#ef4444"}}>{showValues ? formatarMoeda(resumo.despesas) : '••••••'}</p>
              <p className="text-[10px] mt-0.5">Total pago</p>
              <span className="absolute bottom-1 right-2 text-[9px] font-medium">{formatarPeriodo()}</span>
            </div>
            
            <div className="border rounded-lg p-3 relative flex flex-col justify-center" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <p style={{fontSize:"0.7rem",color:"#06b6d4",fontWeight:"600"}}>📊 Saldo do Período</p>
              <p style={{fontSize:"1.1rem",fontWeight:"800",color:resumo.saldoPeriodo>=0?"#06b6d4":"#ef4444"}}>
                {showValues ? formatarMoeda(resumo.saldoPeriodo) : '••••••'}
              </p>
              <p className="text-[10px] mt-0.5">Receitas - Despesas</p>
              <span className="absolute bottom-1 right-2 text-[9px] font-medium">{formatarPeriodo()}</span>
            </div>
              </div>{/* fim grid 3 cols */}
            </div>{/* fim sub-grupo Período */}
          </div>{/* fim container linha 1 */}

          {/* LINHA 2: Detalhamento */}
          <div style={{display:'grid',gridTemplateColumns:'3fr 2fr',gap:'0.5rem',flex:1}}>

            {/* Grupo Saldos Atuais */}
            <div style={{background:'var(--color-surface-2)',border:'1px solid rgba(14,165,233,0.35)',borderRadius:'var(--radius-lg)',padding:'0.6rem 0.75rem',borderTop:'3px solid #0ea5e9',display:'flex',flexDirection:'column',height:'100%'}}>
              <div style={{display:'flex',alignItems:'center',gap:'0.4rem',marginBottom:'0.5rem'}}>
                <div style={{width:'3px',height:'10px',background:'#0ea5e9',borderRadius:'2px'}}/>
                <span style={{fontSize:'0.62rem',fontWeight:'700',color:'#0ea5e9',textTransform:'uppercase',letterSpacing:'0.07em'}}>Saldos Atuais</span>
              </div>
              <div className="grid grid-cols-3 gap-3" style={{flex:1}}>
          <div className="border-2 rounded-lg p-3 flex flex-col justify-center" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            <p style={{fontSize:"0.7rem",color:"#0ea5e9",fontWeight:"600"}}>🏦 Saldo Bancário</p>
            <p style={{fontSize:"1.1rem",fontWeight:"800",color:resumo.saldoBancario>=0?"#0ea5e9":"#ef4444"}}>
              {showValues ? formatarMoeda(resumo.saldoBancario) : '••••••'}
            </p>
            <p className="text-[10px] mt-0.5">
              PIX, Transf., Cartão
            </p>
            <MarcoConferencia
              userData={userData}
              filtros={filtros}
              refreshKey={lancamentos}
              onAlterados={setIdsAlteradosConf}
              onIrAuditoria={irParaAuditoria}
              showSuccess={showSuccess}
              showError={showError}
            />
          </div>

          <div className="border-2 border-emerald-300 rounded-lg p-3 flex flex-col justify-center" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            <p className="text-xs text-emerald-600 font-medium">💵 Caixa Físico</p>
            <p className="text-lg font-bold text-emerald-700">
              {showValues ? formatarMoeda(resumo.caixaFisico) : '••••••'}
            </p>
            <p className="text-[10px] mt-0.5 mb-2">
              Dinheiro não depositado
            </p>
            {resumo.caixaFisico > 0 && (
              <button
                onClick={() => setModalSangriaAberto(true)}
                style={{width:"100%",padding:"0.2rem 0.5rem",background:"#10b981",color:"#fff",border:"none",borderRadius:"var(--radius-sm)",fontSize:"0.65rem",fontWeight:"600",cursor:"pointer"}}
              >
                💰 Fazer Sangria
              </button>
            )}
          </div>

          <div className="border-2 rounded-lg p-3 flex flex-col justify-center col-span-2 md:col-span-1" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            <p style={{fontSize:"0.7rem",color:"var(--color-accent)",fontWeight:"600"}}>💎 Saldo Total</p>
            <p style={{fontSize:"1.1rem",fontWeight:"800",color:resumo.saldoTotal>=0?"var(--color-accent)":"#ef4444"}}>
              {showValues ? formatarMoeda(resumo.saldoTotal) : "••••••"}
            </p>
            <p className="text-[10px] mt-0.5">
              Bancário + Caixa
            </p>
          </div>
              </div>{/* fim grid saldos */}
            </div>{/* fim grupo Saldos Atuais */}

            {/* Grupo Pendências */}
            <div style={{background:'var(--color-surface-2)',border:'1px solid rgba(245,158,11,0.35)',borderRadius:'var(--radius-lg)',padding:'0.6rem 0.75rem',borderTop:'3px solid #f59e0b',display:'flex',flexDirection:'column',height:'100%'}}>
              <div style={{display:'flex',alignItems:'center',gap:'0.4rem',marginBottom:'0.5rem'}}>
                <div style={{width:'3px',height:'10px',background:'#f59e0b',borderRadius:'2px'}}/>
                <span style={{fontSize:'0.62rem',fontWeight:'700',color:'#f59e0b',textTransform:'uppercase',letterSpacing:'0.07em'}}>Pendências</span>
              </div>
              <div className="grid grid-cols-2 gap-3" style={{flex:1}}>
          <div className="rounded-lg p-3 relative flex flex-col justify-center" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            <p style={{fontSize:"0.7rem",color:"#f59e0b",fontWeight:"600"}}>⏳ A Receber</p>
            <p style={{fontSize:"1.1rem",fontWeight:"800",color:"#f59e0b"}}>{showValues ? formatarMoeda(resumo.receitasPendentes) : "••••••"}</p>
            <p className="text-[10px] mt-0.5 mb-2">Pendentes</p>
            <div style={{visibility:"hidden",width:"100%",padding:"0.2rem 0.5rem",fontSize:"0.65rem",fontWeight:"600"}} aria-hidden="true">
              💰 Espaço
            </div>
            <span className="absolute bottom-1 right-2 text-[9px] font-medium">{formatarPeriodo()}</span>
          </div>
          <div 
            className="rounded-lg p-3 relative flex flex-col justify-center cursor-pointer transition" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}
            onDoubleClick={() => setModalDespesasPendentesAberto(true)}
            title="Clique duplo para ver detalhes"
          >
            <p className="text-xs font-medium">⏰ A Pagar 🖱️</p>
            <p className="text-lg font-bold">{showValues ? formatarMoeda(resumo.despesasPendentes) : "••••••"}</p>
            <p className="text-[10px] mt-0.5 mb-2">Pendentes</p>
            <div style={{visibility:"hidden",width:"100%",padding:"0.2rem 0.5rem",fontSize:"0.65rem",fontWeight:"600"}} aria-hidden="true">
              💰 Espaço
            </div>
            <span className="absolute bottom-1 right-2 text-[9px] font-medium">{formatarPeriodo()}</span>
          </div>
              </div>{/* fim grid pendências */}
            </div>{/* fim grupo Pendências */}

          </div>{/* fim linha 2 */}
        </div>{/* fim col-span-3 */}

        {/* COLUNA DIREITA: Tronco de Solidariedade (1/4 da largura) */}
        <div className="lg:col-span-1">
        <div style={{background:'var(--color-surface-2)',border:'1px solid rgba(245,158,11,0.35)',borderRadius:'var(--radius-lg)',padding:'0.6rem 0.75rem',borderTop:'3px solid #f59e0b',height:'100%',display:'flex',flexDirection:'column'}}>
          <div style={{display:'flex',alignItems:'center',gap:'0.4rem',marginBottom:'0.5rem'}}>
            <div style={{width:'3px',height:'10px',background:'#f59e0b',borderRadius:'2px'}}/>
            <span style={{fontSize:'0.62rem',fontWeight:'700',color:'#f59e0b',textTransform:'uppercase',letterSpacing:'0.07em'}}>Tronco de Solidariedade</span>
          </div>
        <div className="rounded-lg p-4 flex flex-col flex-1" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
          {/* Cabeçalho */}
          <div className="flex items-center gap-3 mb-4 pb-3 border-b">
            <span className="text-3xl">💰</span>
            <div className="flex-1 text-center">
              <p className="text-sm font-bold leading-tight">Tronco de Solidariedade</p>
              <p className="text-xs mt-0.5">Saldo acumulado</p>
              <p style={{fontSize:"1.1rem",fontWeight:"800",color:troncoTotalGlobal.total>=0?"var(--color-text)":"#ef4444",marginTop:"0.25rem"}}>
                {showValues ? formatarMoeda(troncoTotalGlobal.total) : '••••••'}
              </p>
            </div>
          </div>

          <button
            onClick={() => { setAnoExtratoTronco(new Date().getFullYear()); setBuscaExtratoTronco(''); setDataDeExtratoTronco(''); setDataAteExtratoTronco(''); setModalExtratoTronco(true); carregarExtratoTronco(); }}
            style={{width:'100%',marginBottom:'0.6rem',padding:'0.4rem',borderRadius:'var(--radius-md)',border:'1px solid rgba(245,158,11,0.4)',background:'rgba(245,158,11,0.12)',color:'#f59e0b',fontSize:'0.78rem',fontWeight:700,cursor:'pointer'}}
          >
            📒 Extrato do Tronco
          </button>

          <div className="space-y-3 flex-1 flex flex-col justify-center">
            {/* Card Banco */}
            <div className="/70 rounded-lg p-3 border" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <div className="flex items-start gap-2">
                <span className="text-xl">🏦</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">Banco</p>
                  <p className="text-[10px] leading-tight">PIX, Transf., Cartão</p>
                  <p style={{fontSize:"0.95rem",fontWeight:"800",color:troncoTotalGlobal.banco>=0?"var(--color-accent)":"#ef4444",marginTop:"0.3rem"}}>
                    {showValues ? formatarMoeda(troncoTotalGlobal.banco) : '••••••'}
                  </p>
                </div>
              </div>
            </div>

            {/* Card Espécie */}
            <div className="/70 rounded-lg p-3 border" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <div className="flex items-start gap-2 mb-2">
                <span className="text-xl">💵</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">Espécie</p>
                  <p className="text-[10px] leading-tight">Dinheiro físico</p>
                  <p style={{fontSize:"0.95rem",fontWeight:"800",color:troncoTotalGlobal.especie>=0?"#10b981":"#ef4444",marginTop:"0.3rem"}}>
                    {showValues ? formatarMoeda(troncoTotalGlobal.especie) : '••••••'}
                  </p>
                </div>
              </div>
              {troncoTotalGlobal.especie > 0 && (
                <button
                  onClick={() => setModalSangriaTroncoAberto(true)}
                  className="w-full px-2 py-1.5 text-white text-[11px] rounded hover: font-semibold transition-colors"
                >
                  🔥 Fazer Sangria
                </button>
              )}
            </div>
          </div>
        </div>
        </div>{/* fim container tronco */}
      </div>{/* fim col-span-1 Tronco */}

      {/* COLUNA: Arco Real (1/5 da largura) */}
      <div className="lg:col-span-1">
        <div style={{background:'var(--color-surface-2)',border:'1px solid rgba(37,99,235,0.35)',borderRadius:'var(--radius-lg)',padding:'0.6rem 0.75rem',borderTop:'3px solid #2563eb',height:'100%',display:'flex',flexDirection:'column'}}>
          <div style={{display:'flex',alignItems:'center',gap:'0.4rem',marginBottom:'0.5rem'}}>
            <div style={{width:'3px',height:'10px',background:'#2563eb',borderRadius:'2px'}}/>
            <span style={{fontSize:'0.62rem',fontWeight:'700',color:'#2563eb',textTransform:'uppercase',letterSpacing:'0.07em'}}>Arco Real</span>
          </div>
        <div className="rounded-lg p-4 flex flex-col flex-1" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
          {/* Cabeçalho — Saldo no topo */}
          <div className="flex items-center gap-3 mb-4 pb-3 border-b">
            <span className="text-3xl">💰</span>
            <div className="flex-1 text-center">
              <p className="text-sm font-bold leading-tight">Arco Real</p>
              <p className="text-xs mt-0.5">Saldo acumulado</p>
              <p style={{fontSize:"1.1rem",fontWeight:"800",color:arcoRealTotal.saldo>=0?"#2563eb":"#ef4444",marginTop:"0.25rem"}}>
                {showValues ? formatarMoeda(arcoRealTotal.saldo) : '••••••'}
              </p>
            </div>
          </div>

          <div className="space-y-3 flex-1 flex flex-col justify-center">
            {/* Card Receita */}
            <div className="/70 rounded-lg p-3 border" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <div className="flex items-start gap-2">
                <span className="text-xl">✅</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">Receita</p>
                  <p style={{fontSize:"0.95rem",fontWeight:"800",color:"#10b981",marginTop:"0.3rem"}}>
                    {showValues ? formatarMoeda(arcoRealTotal.receita) : '••••••'}
                  </p>
                </div>
              </div>
            </div>

            {/* Card Despesa */}
            <div className="/70 rounded-lg p-3 border" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <div className="flex items-start gap-2">
                <span className="text-xl">🔺</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">Despesa</p>
                  <p style={{fontSize:"0.95rem",fontWeight:"800",color:"#ef4444",marginTop:"0.3rem"}}>
                    {showValues ? formatarMoeda(arcoRealTotal.despesa) : '••••••'}
                  </p>
                </div>
              </div>
            </div>

            <button
              onClick={() => setModalArcoRealAberto(true)}
              className="w-full px-2 py-1.5 text-white text-[11px] rounded hover: font-semibold transition-colors"
              style={{background:'#2563eb'}}
            >
              🔺 Abrir Arco Real
            </button>
          </div>
        </div>
        </div>
      </div>{/* fim col-span-1 Arco Real */}
      </div>{/* fim grid 5 colunas */}

      {/* BANNER MÊS FECHADO */}
      {mesFechadoAtual() && (
        <div className="border-l-4 border-yellow-500 rounded-lg p-4 flex items-center justify-between" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
          <div className="flex items-center gap-3">
            <span className="text-2xl">🔒</span>
            <div>
              <p style={{fontWeight:"600",color:"var(--color-text)"}}>
                {meses[filtros.mes - 1]}/{filtros.ano} está fechado
              </p>
              <p style={{fontSize:"0.85rem",color:"var(--color-text-muted)"}}>
                Novos lançamentos neste mês estão bloqueados.
                {mesesFechados.find(m => m.mes === filtros.mes && m.ano === filtros.ano)?.fechado_por && (
                  <span> Fechado por: {mesesFechados.find(m => m.mes === filtros.mes && m.ano === filtros.ano).fechado_por}</span>
                )}
              </p>
            </div>
          </div>
          <button
            onClick={reabrirMes}
            className="px-4 py-2 text-white rounded-lg hover: text-sm font-medium"
          >
            🔓 Reabrir Mês
          </button>
        </div>
      )}

      {/* FILTROS */}
      <div className="rounded-lg shadow p-4" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
        <div className="grid grid-cols-1 md:grid-cols-7 gap-4">
          {/* Filtro Mês */}
          <div>
            <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>Mês</label>
            <div style={{display:'flex',alignItems:'center',gap:'4px'}}>
              {filtros.mes > 0 && (
                <button
                  onClick={() => {
                    if (filtros.mes === 1) {
                      setFiltros({ ...filtros, mes: 12, ano: filtros.ano > 0 ? filtros.ano - 1 : filtros.ano });
                    } else {
                      setFiltros({ ...filtros, mes: filtros.mes - 1 });
                    }
                  }}
                  style={{padding:'6px 8px',borderRadius:'6px',border:'1px solid var(--color-border)',background:'var(--color-surface-2)',color:'var(--color-text)',fontWeight:'700',cursor:'pointer',flexShrink:0}}
                  title="Mês anterior"
                >‹</button>
              )}
            <select
              value={filtros.mes}
              onChange={(e) => setFiltros({ ...filtros, mes: parseInt(e.target.value) })}
              className="px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",flex:1}}
            >
              <option value={0}>Todos</option>
              {meses.map((mes, idx) => (
                <option key={idx} value={idx + 1}>{mes}</option>
              ))}
            </select>
              {filtros.mes > 0 && (
                <button
                  onClick={() => {
                    if (filtros.mes === 12) {
                      setFiltros({ ...filtros, mes: 1, ano: filtros.ano > 0 ? filtros.ano + 1 : filtros.ano });
                    } else {
                      setFiltros({ ...filtros, mes: filtros.mes + 1 });
                    }
                  }}
                  style={{padding:'6px 8px',borderRadius:'6px',border:'1px solid var(--color-border)',background:'var(--color-surface-2)',color:'var(--color-text)',fontWeight:'700',cursor:'pointer',flexShrink:0}}
                  title="Próximo mês"
                >›</button>
              )}
            </div>

          </div>

          {/* Filtro Ano */}
          <div>
            <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>Ano</label>
            <div style={{display:'flex',alignItems:'center',gap:'4px'}}>
              {filtros.ano > 0 && (
                <button
                  onClick={() => setFiltros({ ...filtros, ano: filtros.ano - 1 })}
                  style={{padding:'6px 8px',borderRadius:'6px',border:'1px solid var(--color-border)',background:'var(--color-surface-2)',color:'var(--color-text)',fontWeight:'700',cursor:'pointer',flexShrink:0}}
                  title="Ano anterior"
                >‹</button>
              )}
              <select
                value={filtros.ano}
                onChange={(e) => setFiltros({ ...filtros, ano: parseInt(e.target.value) })}
                className="px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",flex:1}}
              >
                <option value={0}>Todos</option>
                {anosDisponiveis.map(ano => (
                  <option key={ano} value={ano}>{ano}</option>
                ))}
              </select>
              {filtros.ano > 0 && (
                <button
                  onClick={() => setFiltros({ ...filtros, ano: filtros.ano + 1 })}
                  style={{padding:'6px 8px',borderRadius:'6px',border:'1px solid var(--color-border)',background:'var(--color-surface-2)',color:'var(--color-text)',fontWeight:'700',cursor:'pointer',flexShrink:0}}
                  title="Próximo ano"
                >›</button>
              )}
            </div>
          </div>

          {/* Filtro Tipo */}
          <div>
            <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>Tipo</label>
            <select
              value={filtros.tipo}
              onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
            >
              <option value="">Todos</option>
              <option value="receita">Receitas</option>
              <option value="despesa">Despesas</option>
            </select>
          </div>

          {/* Filtro Categoria */}
          <div>
            <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>Categoria</label>
            <select
              value={filtros.categoria}
              onChange={(e) => setFiltros({ ...filtros, categoria: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
            >
              <option value="">Todas</option>
              {categorias.map(cat => (
                <option key={cat.id} value={cat.id}>{cat.nome}</option>
              ))}
            </select>
          </div>

          {/* Filtro Status */}
          <div>
            <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>Status</label>
            <select
              value={filtros.status}
              onChange={(e) => setFiltros({ ...filtros, status: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
            >
              <option value="">Todos</option>
              <option value="pago">Pagos</option>
              <option value="pendente">Pendentes</option>
              <option value="vencido">Vencidos</option>
              <option value="cancelado">Cancelados</option>
            </select>
          </div>

          {/* Filtro Origem */}
          <div>
            <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>Origem</label>
            <select
              value={filtros.origem_tipo}
              onChange={(e) => {
                setFiltros({ ...filtros, origem_tipo: e.target.value, origem_irmao_id: '' });
              }}
              className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
            >
              <option value="">Todas</option>
              <option value="Loja">🏛️ Loja</option>
              <option value="Irmao">👤 Irmãos</option>
            </select>
          </div>

          {/* Filtro por Irmão (só aparece se origem = Irmão) */}
          {filtros.origem_tipo === 'Irmao' && (
            <div>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'0.25rem'}}>
                <label className="block text-sm font-medium" style={{color:"var(--color-text-muted)"}}>Irmão</label>
                <button
                  type="button"
                  onClick={() => setMostrarPendenciaFiltro(v => !v)}
                  style={{
                    display:'flex',alignItems:'center',gap:'0.35rem',
                    padding:'0.2rem 0.6rem',borderRadius:'999px',fontSize:'0.7rem',fontWeight:'700',
                    cursor:'pointer',border:'1px solid',
                    background: mostrarPendenciaFiltro ? 'rgba(239,68,68,0.12)' : 'var(--color-surface-2)',
                    color: mostrarPendenciaFiltro ? '#ef4444' : 'var(--color-text-muted)',
                    borderColor: mostrarPendenciaFiltro ? 'rgba(239,68,68,0.4)' : 'var(--color-border)',
                  }}
                >
                  {mostrarPendenciaFiltro ? '🔴 Inativos' : '⚪ Só Ativos'}
                </button>
              </div>
              <select
                value={filtros.origem_irmao_id}
                onChange={(e) => setFiltros({ ...filtros, origem_irmao_id: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
              >
                <option value="">Todos</option>
                {!mostrarPendenciaFiltro ? (
                  irmaos
                    .sort((a,b)=>a.nome.localeCompare(b.nome))
                    .map(irmao => (
                      <option key={irmao.id} value={irmao.id}>{irmao.nome}{irmao.eh_profano ? ' (Profano)' : ''}</option>
                    ))
                ) : (
                  <>
                    <optgroup label="── Inativos com pendência ──">
                      {todosIrmaosCompleto
                        .filter(i => {
                          const situacaoNormal = i.situacao === 'regular' || i.situacao === 'licenciado';
                          if (situacaoNormal) return false; // já aparece no grupo de ativos
                          return idsIrmaosComPendencia.has(i.id);
                        })
                        .sort((a,b)=>a.nome.localeCompare(b.nome))
                        .map(irmao => (
                          <option key={irmao.id} value={irmao.id}>{irmao.nome} ({irmao.situacao})</option>
                        ))}
                    </optgroup>
                    <optgroup label="── Ativos / Licenciados ──">
                      {irmaos
                        .sort((a,b)=>a.nome.localeCompare(b.nome))
                        .map(irmao => (
                          <option key={irmao.id} value={irmao.id}>{irmao.nome}{irmao.eh_profano ? ' (Profano)' : ''}</option>
                        ))}
                    </optgroup>
                  </>
                )}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* FORMULÁRIO DE NOVO LANÇAMENTO */}
      {/* MODAL DE LANÇAMENTO */}
      <ModalLancamento
        aberto={modalLancamentoAberto}
        onFechar={() => {
          setModalLancamentoAberto(false);
          limparFormulario();
        }}
        onSalvar={handleSubmit}
        tipo={tipoLancamento}
        formData={formLancamento}
        setFormData={setFormLancamento}
        categorias={categorias}
        irmaos={irmaoEditando ? [...irmaos, irmaoEditando] : irmaos}
        todosIrmaos={todosIrmaosCompleto}
        editando={editando}
        eventosComemorativos={eventosComemorativos}
        projetos={projetosAtivos}
      />


      {/* MODAL LANÇAMENTO EM LOTE */}
      {mostrarModalIrmaos && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="rounded-lg max-w-4xl w-full max-h-[90vh] overflow-y-auto" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            <div className="sticky top-0 border-b px-6 py-4">
              <h3 className="text-xl font-bold" style={{color:"var(--color-text)"}}>👥 Lançamento em Lote para Irmãos</h3>
            </div>
            
            <form onSubmit={handleLancamentoIrmaos} className="p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                    Categoria (Receita) *
                  </label>
                  <select
                    value={lancamentoIrmaos.categoria_id}
                    onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, categoria_id: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                    required
                  >
                    <option value="">Selecione...</option>
                    {renderizarOpcoesCategoria('receita')}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <div className="border rounded-lg p-4" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
                    <label className="flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lancamentoIrmaos.eh_mensalidade}
                        onChange={(e) => {
                          setLancamentoIrmaos({ 
                            ...lancamentoIrmaos, 
                            eh_mensalidade: e.target.checked,
                            irmaos_selecionados: [] // Limpa seleção ao mudar tipo
                          });
                        }}
                        style={{width:"1.1rem",height:"1.1rem",accentColor:"var(--color-accent)"}}
                      />
                      <div className="ml-3">
                        <span style={{fontSize:"0.875rem",fontWeight:"600",color:"var(--color-text)"}}>
                          📅 Este lançamento é uma MENSALIDADE?
                        </span>
                        <p style={{fontSize:"0.72rem",color:"var(--color-text-muted)",marginTop:"0.25rem"}}>
                          {lancamentoIrmaos.eh_mensalidade 
                            ? '✅ Mostrando apenas irmãos com pagamento MENSAL' 
                            : '📋 Mostrando TODOS os irmãos (para outras cobranças)'}
                        </p>
                      </div>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                    Valor por Irmão (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={lancamentoIrmaos.valor}
                    onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, valor: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                    required
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                    Descrição Base *
                  </label>
                  <input
                    type="text"
                    value={lancamentoIrmaos.descricao}
                    onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, descricao: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                    placeholder="Ex: Mensalidade - Janeiro/2024"
                    required
                  />
                  <p className="text-xs mt-1">
                    O nome do irmão será adicionado automaticamente no final
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                    Data Lançamento *
                  </label>
                  <input
                    type="date"
                    value={lancamentoIrmaos.data_lancamento}
                    onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, data_lancamento: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                    Data Vencimento *
                  </label>
                  <input
                    type="date"
                    value={lancamentoIrmaos.data_vencimento}
                    onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, data_vencimento: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                    required
                  />
                </div>

                <div className="md:col-span-2">
                  <div className="border rounded-lg p-4" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
                    <label className="flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lancamentoIrmaos.ja_pago}
                        onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, ja_pago: e.target.checked })}
                        style={{width:"1.1rem",height:"1.1rem",accentColor:"var(--color-accent)"}}
                      />
                      <span className="ml-3" style={{fontSize:"0.875rem",fontWeight:"600",color:"var(--color-text)"}}>
                        ✅ Já registrar como pago (quitado)
                      </span>
                    </label>
                    {lancamentoIrmaos.ja_pago && (
                      <div className="mt-3">
                        <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                          Data do Pagamento *
                        </label>
                        <input
                          type="date"
                          value={lancamentoIrmaos.data_pagamento}
                          onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, data_pagamento: e.target.value })}
                          className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                          required
                        />
                        <p className="text-xs mt-1" style={{color:"var(--color-text-muted)"}}>
                          Usa a Forma de Pagamento selecionada abaixo.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                    Tipo de Pagamento
                  </label>
                  <select
                    value={lancamentoIrmaos.tipo_pagamento}
                    onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, tipo_pagamento: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                  >
                    {tiposPagamento.map(tipo => (
                      <option key={tipo.value} value={tipo.value}>{tipo.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                    🎉 Vincular a Evento (opcional)
                  </label>
                  <select
                    value={lancamentoIrmaos.evento_comemorativo_id}
                    onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, evento_comemorativo_id: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                  >
                    <option value="">— Nenhum —</option>
                    {eventosComemorativos.map(ev => (
                      <option key={ev.id} value={ev.id}>{ev.nome} ({ev.ano})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1" style={{color:"var(--color-text-muted)"}}>
                    📁 Vincular a Projeto (opcional)
                  </label>
                  <select
                    value={lancamentoIrmaos.projeto_id}
                    onChange={(e) => setLancamentoIrmaos({ ...lancamentoIrmaos, projeto_id: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                  >
                    <option value="">— Nenhum —</option>
                    {projetosAtivos.map(pj => (
                      <option key={pj.id} value={pj.id}>{pj.nome}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-2">
                  <label className="block text-sm font-medium" style={{color:"var(--color-text-muted)"}}>
                    Selecione os Irmãos * ({lancamentoIrmaos.irmaos_selecionados.length} selecionados
                    {lancamentoIrmaos.eh_mensalidade && (
                      <span style={{color:"var(--color-accent)"}}>
                        {' '}de {irmaos.filter(i => i.periodicidade_pagamento === 'Mensal' || !i.periodicidade_pagamento).length} mensais
                      </span>
                    )})
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={selecionarTodosIrmaos}
                      style={{fontSize:"0.875rem",color:"var(--color-accent)",background:"none",border:"none",cursor:"pointer",fontWeight:"600"}}
                    >
                      ✅ Selecionar Todos
                    </button>
                    <button
                      type="button"
                      onClick={limparSelecaoIrmaos}
                      style={{fontSize:"0.875rem",color:"#ef4444",background:"none",border:"none",cursor:"pointer",fontWeight:"600"}}
                    >
                      ❌ Limpar Seleção
                    </button>
                  </div>
                </div>
                <div className="border rounded-lg p-4 max-h-60 overflow-y-auto" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
                  {irmaos.length === 0 ? (
                    <div className="text-center py-8">
                      <p>⚠️ Nenhum irmão ativo encontrado</p>
                      <p className="text-xs mt-2">Verifique se existem irmãos com situação "Ativo" no cadastro</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      {irmaos
                        .filter(irmao => {
                          // Se é mensalidade, mostra apenas quem paga mensalmente
                          if (lancamentoIrmaos.eh_mensalidade) {
                            return irmao.periodicidade_pagamento === 'Mensal' || 
                                   !irmao.periodicidade_pagamento; // Se null, considera mensal
                          }
                          // Se não é mensalidade, mostra todos
                          return true;
                        })
                        .map(irmao => (
                        <label key={irmao.id} className="flex items-center cursor-pointer hover: p-2 rounded">
                          <input
                            type="checkbox"
                            checked={lancamentoIrmaos.irmaos_selecionados.includes(irmao.id)}
                            onChange={() => toggleIrmaoSelecionado(irmao.id)}
                            style={{width:"1rem",height:"1rem",accentColor:"#10b981"}}
                          />
                          <span className="ml-2 text-sm">
                            {irmao.nome}
                            {irmao.periodicidade_pagamento && irmao.periodicidade_pagamento !== 'Mensal' && (
                              <span style={{marginLeft:"0.25rem",fontSize:"0.72rem",color:"var(--color-accent)"}}>
                                ({irmao.periodicidade_pagamento})
                              </span>
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="border rounded-lg p-4" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
                <p style={{fontSize:"0.875rem",color:"var(--color-text)"}}>
                  <strong>Total a lançar:</strong> R$ {(parseFloat(lancamentoIrmaos.valor || 0) * lancamentoIrmaos.irmaos_selecionados.length).toFixed(2)}
                  {' '}({lancamentoIrmaos.irmaos_selecionados.length} irmãos × R$ {parseFloat(lancamentoIrmaos.valor || 0).toFixed(2)})
                </p>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="submit"
                  className="px-6 py-2 text-white rounded-lg hover: font-medium"
                >
                  ✅ Criar Lançamentos
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMostrarModalIrmaos(false);
                    limparLancamentoIrmaos();
                  }}
                  style={{padding:"0.5rem 1.5rem",background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-lg)",cursor:"pointer",fontWeight:"600"}}
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL QUITAÇÃO INDIVIDUAL */}
      <ModalQuitacao
        isOpen={mostrarModalQuitacao}
        quitacaoForm={quitacaoForm}
        setQuitacaoForm={setQuitacaoForm}
        onClose={() => setMostrarModalQuitacao(false)}
        onSuccess={recarregarDados}
        showSuccess={showSuccess}
        showError={showError}
      />

      {/* MODAL QUITAÇÃO EM LOTE */}
      <ModalQuitacaoLote
        isOpen={mostrarModalQuitacaoLote}
        onClose={() => setMostrarModalQuitacaoLote(false)}
        lancamentos={lancamentos}
        onSuccess={recarregarDados}
        showSuccess={showSuccess}
        showError={showError}
      />

      {/* MODAL EDIÇÃO/EXCLUSÃO EM LOTE */}
      <ModalEdicaoLote
        aberto={mostrarModalEdicaoLote}
        onFechar={() => setMostrarModalEdicaoLote(false)}
        categorias={categorias}
        verificarMesBloqueado={verificarMesBloqueado}
        onAtualizar={recarregarDados}
      />

      {/* VIEW INADIMPLENTES */}
      {viewMode === 'inadimplentes' && (
        <div className="rounded-lg shadow p-6" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
          <div className="flex justify-between items-center mb-4">
            <div>
              <h3 style={{fontSize:"1.25rem",fontWeight:"700",color:"var(--color-text)"}}>⚠️ Irmãos com Pendências Financeiras</h3>
              <p style={{fontSize:"0.875rem",color:"var(--color-text-muted)"}}>Receitas pendentes (irmão deve) e Despesas pendentes (loja deve)</p>
            </div>
            {lancamentos.filter(l => l.status === 'pendente' && l.origem_tipo === 'Irmao').length > 0 && (
              <div style={{display:'flex',gap:'0.5rem',alignItems:'center',flexWrap:'wrap'}}>
                {/* Toggle agrupado/detalhado */}
                <div style={{display:'flex',borderRadius:'var(--radius-md)',border:'1px solid var(--color-border)',overflow:'hidden',flexShrink:0}}>
                  <button
                    onClick={() => { setViewAgrupado(true); try { localStorage.setItem('financas_view_agrupado','true'); } catch {} }}
                    style={{padding:'0.35rem 0.75rem',fontSize:'0.78rem',fontWeight:'700',cursor:'pointer',border:'none',
                      background: viewAgrupado ? 'var(--color-accent)' : 'var(--color-surface-2)',
                      color: viewAgrupado ? '#fff' : 'var(--color-text-muted)'}}>
                    📅 Agrupado
                  </button>
                  <button
                    onClick={() => { setViewAgrupado(false); try { localStorage.setItem('financas_view_agrupado','false'); } catch {} }}
                    style={{padding:'0.35rem 0.75rem',fontSize:'0.78rem',fontWeight:'700',cursor:'pointer',border:'none',borderLeft:'1px solid var(--color-border)',
                      background: !viewAgrupado ? 'var(--color-accent)' : 'var(--color-surface-2)',
                      color: !viewAgrupado ? '#fff' : 'var(--color-text-muted)'}}>
                    ☰ Detalhado
                  </button>
                </div>
                <button
                  onClick={() => gerarRelatorioDeTodosWrapper()}
                  className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 font-medium"
                >
                  📄 Gerar PDFs de Todos
                </button>
                <label style={{display:'flex',alignItems:'center',gap:'0.4rem',fontSize:'0.82rem',color:'var(--color-text)',cursor:'pointer',padding:'0.4rem 0.75rem',background:'var(--color-surface-2)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)'}}>
                  <input type="checkbox" checked={inclPresenca} onChange={e=>setInclPresenca(e.target.checked)} style={{accentColor:'var(--color-accent)',width:'14px',height:'14px'}} />
                  Incluir presença
                </label>
                <button
                  onClick={() => setMostrarModalQuitacaoLote(true)}
                  className="px-4 py-2 text-white rounded-lg hover: font-medium"
                >
                  💰 Quitar em Lote
                </button>
                <button
                  onClick={() => setMostrarModalEdicaoLote(true)}
                  style={{padding:'0.5rem 1rem',background:'#7c3aed',color:'#fff',border:'none',borderRadius:'var(--radius-md)',fontWeight:'700',fontSize:'0.85rem',cursor:'pointer'}}
                >
                  ✏️ Editar/Excluir em Lote
                </button>
                <button
                  onClick={() => setModalRenegocAberto(true)}
                  style={{padding:'0.5rem 1rem',background:'#7c3aed',color:'#fff',border:'none',borderRadius:'var(--radius-md)',fontWeight:'700',fontSize:'0.85rem',cursor:'pointer'}}
                >
                  🔄 Renegociar Dívida
                </button>
              </div>
            )}
          </div>
          
          {lancamentos.filter(l => l.status === 'pendente' && l.origem_tipo === 'Irmao').length === 0 ? (
            <div className="text-center py-12">
              ✅ Nenhuma pendência financeira com irmãos neste período!
            </div>
          ) : (
            <div className="space-y-4">
              {(() => {
                // Agrupar lançamentos por irmão (incluindo receitas E despesas)
                const lancamentosPorIrmao = lancamentos
                  .filter(l => l.status === 'pendente' && l.origem_tipo === 'Irmao')
                  .reduce((acc, lanc) => {
                    const irmaoId = lanc.origem_irmao_id || 'sem_irmao';
                    const irmaoNome = lanc.irmaos?.nome || lanc.descricao || 'Não identificado';
                    
                    if (!acc[irmaoId]) {
                      acc[irmaoId] = {
                        irmaoId,
                        irmaoNome,
                        ehProfano: !!lanc.irmaos?.eh_profano,
                        lancamentos: []
                      };
                    }
                    
                    acc[irmaoId].lancamentos.push(lanc);
                    return acc;
                  }, {});

                // Converter para array e ordenar por nome
                const irmaosComLancamentos = Object.values(lancamentosPorIrmao)
                  .sort((a, b) => a.irmaoNome.localeCompare(b.irmaoNome));

                return irmaosComLancamentos.map((irmaoData) => {
                  // Calcular totais separados
                  const receitas = irmaoData.lancamentos.filter(l => l.categorias_financeiras?.tipo === 'receita');
                  const despesas = irmaoData.lancamentos.filter(l => l.categorias_financeiras?.tipo === 'despesa');
                  
                  const totalReceitas = receitas.reduce((sum, l) => sum + parseFloat(l.valor || 0), 0);
                  const totalDespesas = despesas.reduce((sum, l) => sum + parseFloat(l.valor || 0), 0);
                  const saldoLiquido = totalReceitas - totalDespesas;
                  
                  const quantidadeLancamentos = irmaoData.lancamentos.length;
                  
                  // Definir cor do cabeçalho baseado no saldo
                  const corCabecalho = saldoLiquido > 0 ? '' : saldoLiquido < 0 ? '' : 'bg-gray-500';

                  return (
                    <div key={irmaoData.irmaoId} style={{borderRadius:'var(--radius-xl)',overflow:'hidden',border: irmaoData.ehProfano ? '2px solid #f59e0b' : '1px solid var(--color-border)',background:'var(--color-surface)',marginBottom:'0.5rem'}}>
                      
                      {/* CABEÇALHO DO IRMÃO */}
                      <div style={{
                        background: saldoLiquido > 0 ? 'rgba(239,68,68,0.85)' : saldoLiquido < 0 ? 'rgba(59,130,246,0.85)' : 'var(--color-surface-2)',
                        padding:'1rem 1.25rem',
                        display:'flex', justifyContent:'space-between', alignItems:'center', gap:'1rem'
                      }}>
                        <div style={{flex:1}}>
                          <h4 style={{fontSize:'1.1rem',fontWeight:'700',color:'#fff',margin:0,display:'flex',alignItems:'center',gap:'0.5rem'}}>
                            👤 {irmaoData.irmaoNome}
                            {irmaoData.ehProfano && (
                              <span style={{fontSize:'0.68rem',fontWeight:'800',background:'#f59e0b',color:'#000',padding:'0.1rem 0.5rem',borderRadius:'999px'}}>
                                🟠 PROFANO
                              </span>
                            )}
                          </h4>
                          <p style={{color:'rgba(255,255,255,0.85)',fontSize:'0.8rem',margin:'0.2rem 0 0'}}>
                            {quantidadeLancamentos} {quantidadeLancamentos === 1 ? 'lançamento pendente' : 'lançamentos pendentes'}
                          </p>
                          {totalReceitas > 0 && totalDespesas > 0 && (
                            <button onClick={() => abrirModalCompensacao(irmaoData.irmaoId)}
                              style={{marginTop:'0.5rem',padding:'0.2rem 0.75rem',background:'rgba(255,255,255,0.2)',color:'#fff',border:'1px solid rgba(255,255,255,0.4)',borderRadius:'var(--radius-md)',fontSize:'0.78rem',fontWeight:'600',cursor:'pointer'}}>
                              🔄 Compensar Valores
                            </button>
                          )}
                          {receitas.some(l => l.status === 'pendente') && (
                            <button onClick={() => { if (somenteLeitura) { showError?.('Você tem acesso somente de visualização ao Financeiro.'); return; } const ir = irmaos.find(i => i.id === irmaoData.irmaoId); if (ir) setIrmaoBaixaAdiant(ir); else showError('Irmão não encontrado'); }}
                              style={{marginTop:'0.5rem',marginLeft:'0.4rem',padding:'0.2rem 0.75rem',background:'rgba(255,255,255,0.2)',color:'#fff',border:'1px solid rgba(255,255,255,0.4)',borderRadius:'var(--radius-md)',fontSize:'0.78rem',fontWeight:'600',cursor:'pointer'}}>
                              💳 Baixar por adiantamento
                            </button>
                          )}
                        </div>
                        <div style={{textAlign:'right'}}>
                          {totalReceitas > 0 && (
                            <div style={{marginBottom:'0.25rem'}}>
                              <p style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.8)',margin:0}}>Irmão deve:</p>
                              <p style={{fontSize:'1.3rem',fontWeight:'800',color:'#fff',margin:0}}>{formatarMoeda(totalReceitas)}</p>
                            </div>
                          )}
                          {totalDespesas > 0 && (
                            <div style={{marginBottom:'0.25rem'}}>
                              <p style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.8)',margin:0}}>Loja deve:</p>
                              <p style={{fontSize:'1.3rem',fontWeight:'800',color:'#fff',margin:0}}>{formatarMoeda(totalDespesas)}</p>
                            </div>
                          )}
                          {totalReceitas > 0 && totalDespesas > 0 && (
                            <div style={{marginTop:'0.5rem',paddingTop:'0.5rem',borderTop:'1px solid rgba(255,255,255,0.3)'}}>
                              <p style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.8)',margin:0}}>Saldo líquido:</p>
                              <p style={{fontSize:'1.5rem',fontWeight:'800',color:'#fff',margin:0}}>{formatarMoeda(Math.abs(saldoLiquido))}</p>
                              <p style={{fontSize:'0.7rem',color:'rgba(255,255,255,0.8)',margin:0}}>
                                {saldoLiquido > 0 ? '(Irmão deve)' : saldoLiquido < 0 ? '(Loja deve)' : '(Quitado)'}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* GRID DE LANÇAMENTOS */}
                      <div style={{padding:'0.75rem',display:'flex',flexDirection:'column',gap:'0.5rem'}}>
                        {viewAgrupado ? (() => {
                          // ── MODO AGRUPADO ─────────────────────────────────
                          const grupos = Object.values(
                            irmaoData.lancamentos.reduce((acc, lanc) => {
                              const chave = lanc.status === 'pago'
                                ? (lanc.data_pagamento || 'sem-data')
                                : (lanc.data_vencimento || 'sem-data');
                              if (!acc[chave]) acc[chave] = { chave, data: chave, lancamentos: [] };
                              acc[chave].lancamentos.push(lanc);
                              return acc;
                            }, {})
                          ).sort((a, b) => a.data.localeCompare(b.data));

                          return grupos.map(grupo => {
                            const groupKey = `${irmaoData.irmaoId}-${grupo.chave}`;
                            const isOpen = expandedGroups.has(groupKey);
                            const toggleGroup = () => setExpandedGroups(prev => {
                              const next = new Set(prev);
                              isOpen ? next.delete(groupKey) : next.add(groupKey);
                              return next;
                            });

                            const totalGrupo = grupo.lancamentos.reduce((s, l) => s + parseFloat(l.valor || 0), 0);
                            const temReceita = grupo.lancamentos.some(l => l.categorias_financeiras?.tipo === 'receita');
                            const temDespesa = grupo.lancamentos.some(l => l.categorias_financeiras?.tipo === 'despesa');
                            const misto = temReceita && temDespesa;
                            const corGrupo = misto ? '#f59e0b' : temReceita ? '#ef4444' : '#3b82f6';

                            const quitarGrupo = async () => {
                              const msg = misto
                                ? `Este grupo contém receitas e despesas. Deseja quitar todos os ${grupo.lancamentos.length} lançamentos?`
                                : `Quitar todos os ${grupo.lancamentos.length} lançamentos deste dia?`;
                              if (!(await confirmar({ titulo: 'Quitar lançamentos', mensagem: msg, confirmarTexto: 'Quitar', perigo: false }))) return;
                              grupo.lancamentos.forEach(l => abrirModalQuitacao(l));
                            };

                            return (
                              <div key={groupKey} style={{borderRadius:'var(--radius-lg)',border:`1px solid var(--color-border)`,overflow:'hidden'}}>
                                {/* Cabeçalho do grupo */}
                                <div
                                  onClick={toggleGroup}
                                  style={{display:'flex',alignItems:'center',gap:'0.6rem',padding:'0.5rem 0.75rem',
                                    background:'var(--color-surface-2)',cursor:'pointer',userSelect:'none',
                                    borderLeft:`3px solid ${corGrupo}`}}>
                                  <span style={{fontSize:'0.75rem',fontWeight:'700',color:corGrupo,flexShrink:0}}>
                                    📅 {grupo.data !== 'sem-data' ? new Date(grupo.data + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}
                                  </span>
                                  <span style={{fontSize:'0.7rem',color:'var(--color-text-muted)',flexShrink:0}}>
                                    • {grupo.lancamentos.length} {grupo.lancamentos.length === 1 ? 'lançamento' : 'lançamentos'}
                                  </span>
                                  <span style={{flex:1}}/>
                                  <span style={{fontSize:'0.82rem',fontWeight:'800',color:corGrupo,flexShrink:0}}>
                                    {formatarMoeda(totalGrupo)}
                                  </span>
                                  <button
                                    onClick={e => { e.stopPropagation(); quitarGrupo(); }}
                                    style={{padding:'0.2rem 0.55rem',fontSize:'0.7rem',fontWeight:'700',cursor:'pointer',flexShrink:0,
                                      background: misto ? 'rgba(245,158,11,0.15)' : temReceita ? 'rgba(239,68,68,0.12)' : 'rgba(59,130,246,0.12)',
                                      color: corGrupo, border:`1px solid ${corGrupo}40`,borderRadius:'var(--radius-md)'}}>
                                    ✅ Quitar todos
                                  </button>
                                  <span style={{fontSize:'0.7rem',color:'var(--color-text-muted)',flexShrink:0,transform: isOpen ? 'rotate(180deg)' : 'none',transition:'transform 0.2s'}}>▾</span>
                                </div>

                                {/* Lançamentos internos — minimalistas */}
                                {isOpen && (
                                  <div style={{display:'flex',flexDirection:'column'}}>
                                    {grupo.lancamentos.map((lanc, idx) => {
                                      const ehReceita = lanc.categorias_financeiras?.tipo === 'receita';
                                      const cor = ehReceita ? '#ef4444' : '#3b82f6';
                                      return (
                                        <div key={lanc.id} style={{
                                          display:'flex',alignItems:'center',gap:'0.6rem',
                                          padding:'0.4rem 0.75rem',
                                          background: idx % 2 === 0 ? 'var(--color-surface)' : 'var(--color-surface-2)',
                                          borderTop:'1px solid var(--color-border)',
                                          borderLeft:`3px solid ${cor}40`}}>
                                          <span style={{fontSize:'0.65rem',color:cor,fontWeight:'700',flexShrink:0}}>
                                            {ehReceita ? '📈' : '📉'}
                                          </span>
                                          <span style={{fontSize:'0.75rem',color:'var(--color-text)',flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                                            {lanc.descricao}
                                            {lanc.categorias_financeiras?.nome && (
                                              <span style={{fontSize:'0.65rem',color:'var(--color-text-muted)',marginLeft:'0.35rem'}}>
                                                · {lanc.categorias_financeiras.nome}
                                              </span>
                                            )}
                                            {lanc.eh_parcelado && (
                                              <span style={{fontSize:'0.63rem',color:'#8b5cf6',marginLeft:'0.35rem'}}>
                                                · Parcela {lanc.parcela_numero}/{lanc.parcela_total}
                                              </span>
                                            )}
                                            {lanc.evento_comemorativo_id && <span style={{marginLeft:'0.3rem',fontSize:'0.65rem'}}>🎉</span>}
                                            {lanc.projeto_id && <span style={{marginLeft:'0.3rem',fontSize:'0.65rem'}}>🏗️</span>}
                                          </span>
                                          <span style={{fontSize:'0.78rem',fontWeight:'700',color:cor,flexShrink:0}}>
                                            {formatarMoeda(parseFloat(lanc.valor))}
                                          </span>
                                          <div style={{display:'flex',gap:'0.25rem',flexShrink:0}}>
                                            <button onClick={() => abrirModalQuitacao(lanc)}
                                              style={{padding:'0.2rem 0.45rem',background:'rgba(16,185,129,0.12)',color:'#10b981',border:'1px solid rgba(16,185,129,0.35)',borderRadius:'var(--radius-md)',fontSize:'0.7rem',fontWeight:'700',cursor:'pointer'}}>
                                              💰
                                            </button>
                                            <button onClick={() => editarLancamento(lanc)}
                                              style={{padding:'0.2rem 0.45rem',background:'rgba(99,102,241,0.12)',color:'#6366f1',border:'1px solid rgba(99,102,241,0.35)',borderRadius:'var(--radius-md)',fontSize:'0.7rem',fontWeight:'700',cursor:'pointer'}}>
                                              ✏️
                                            </button>
                                            <button onClick={() => excluirLancamento(lanc.id)}
                                              style={{padding:'0.2rem 0.45rem',background:'rgba(239,68,68,0.12)',color:'#ef4444',border:'1px solid rgba(239,68,68,0.35)',borderRadius:'var(--radius-md)',fontSize:'0.7rem',fontWeight:'700',cursor:'pointer'}}>
                                              🗑
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          });
                        })() : (
                          // ── MODO DETALHADO (original) ──────────────────────
                          irmaoData.lancamentos.map((lanc, index) => {
                          const ehReceita = lanc.categorias_financeiras?.tipo === 'receita';
                          const corBorda = ehReceita ? '#ef4444' : '#3b82f6';
                          const bgCard = index % 2 === 0 ? 'var(--color-surface-2)' : 'var(--color-surface)';
                          
                          return (
                            <div key={lanc.id} style={{
                              borderRadius:'var(--radius-lg)',
                              borderLeft:`4px solid ${irmaoData.ehProfano ? '#f59e0b' : corBorda}`,
                              background: bgCard,
                              border: irmaoData.ehProfano ? '1px solid #f59e0b' : `1px solid var(--color-border)`,
                              borderLeftColor: irmaoData.ehProfano ? '#f59e0b' : corBorda,
                              padding:'0.75rem 1rem',
                              display:'flex', justifyContent:'space-between', alignItems:'center', gap:'1rem'
                            }}>
                              {/* Info do lançamento */}
                              <div style={{flex:1,minWidth:0}}>
                                {/* Badges */}
                                <div style={{display:'flex',gap:'0.35rem',flexWrap:'wrap',marginBottom:'0.4rem'}}>
                                  <span style={{fontSize:'0.7rem',padding:'0.15rem 0.5rem',borderRadius:'999px',fontWeight:'700',
                                    background: ehReceita ? 'rgba(239,68,68,0.15)' : 'rgba(59,130,246,0.15)',
                                    color: ehReceita ? '#ef4444' : '#3b82f6',
                                    border: `1px solid ${ehReceita ? 'rgba(239,68,68,0.3)' : 'rgba(59,130,246,0.3)'}`}}>
                                    {ehReceita ? '📈 Receita' : '📉 Despesa'}
                                  </span>
                                  {lanc.categorias_financeiras?.nome && (
                                    <span style={{fontSize:'0.7rem',padding:'0.15rem 0.5rem',borderRadius:'999px',fontWeight:'600',
                                      background:'var(--color-accent-bg)',color:'var(--color-accent)',border:'1px solid var(--color-accent)'}}>
                                      {lanc.categorias_financeiras.nome}
                                    </span>
                                  )}
                                  {lanc.eh_parcelado && (
                                    <span style={{fontSize:'0.7rem',padding:'0.15rem 0.5rem',borderRadius:'999px',fontWeight:'600',
                                      background:'rgba(139,92,246,0.15)',color:'#8b5cf6',border:'1px solid rgba(139,92,246,0.3)'}}>
                                      📋 Parcela {lanc.parcela_numero}/{lanc.parcela_total}
                                    </span>
                                  )}
                                  {lanc.eh_mensalidade && (
                                    <span style={{fontSize:'0.7rem',padding:'0.15rem 0.5rem',borderRadius:'999px',fontWeight:'600',
                                      background:'rgba(245,158,11,0.15)',color:'#f59e0b',border:'1px solid rgba(245,158,11,0.3)'}}>
                                      📅 Mensalidade
                                    </span>
                                  )}
                                </div>
                                {/* Descrição */}
                                <p style={{fontWeight:'600',color:'var(--color-text)',margin:'0 0 0.3rem',fontSize:'0.875rem',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.3rem'}}>
                                  <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{lanc.descricao}</span>
                      {idsAlteradosConf.has(String(lanc.id)) && (<span title="Alterado após a conferência — veja em Auditoria Financeira" style={{flexShrink:0,fontSize:'0.75rem'}}>⚠️</span>)}
                                  {lanc.evento_comemorativo_id && (
                                    <span title="Vinculado a Evento Comemorativo" style={{flexShrink:0,fontSize:'0.6rem',background:'rgba(201,168,76,0.15)',color:'#c9a84c',border:'1px solid rgba(201,168,76,0.35)',borderRadius:'999px',padding:'0 0.3rem',lineHeight:'1.5',fontWeight:700}}>🎉</span>
                                  )}
                                  {lanc.projeto_id && (
                                    <span title="Vinculado a Projeto" style={{flexShrink:0,fontSize:'0.6rem',background:'rgba(99,102,241,0.15)',color:'#6366f1',border:'1px solid rgba(99,102,241,0.35)',borderRadius:'999px',padding:'0 0.3rem',lineHeight:'1.5',fontWeight:700}}>🏗️</span>
                                  )}
                                </p>
                                {/* Datas */}
                                <p style={{fontSize:'0.75rem',color:'var(--color-text-muted)',margin:0}}>
                                  📅 {formatarDataBR(lanc.data_pagamento)}
                                  <span style={{margin:'0 0.4rem'}}>•</span>
                                  <span style={{color: ehReceita ? '#ef4444' : '#3b82f6', fontWeight:'600'}}>
                                    ⏰ Vence: {formatarDataBR(lanc.data_vencimento)}
                                  </span>
                                </p>
                              </div>
                              {/* Valor + botão */}
                              <div style={{textAlign:'right',flexShrink:0}}>
                                <p style={{fontSize:'1.25rem',fontWeight:'800',color: ehReceita ? '#ef4444' : '#3b82f6',margin:'0 0 0.4rem'}}>
                                  {formatarMoeda(parseFloat(lanc.valor))}
                                </p>
                                <div style={{display:'flex',gap:'0.35rem',flexWrap:'wrap',justifyContent:'flex-end'}}>
                                  <button onClick={() => abrirModalQuitacao(lanc)}
                                    style={{padding:'0.35rem 0.7rem',background:'rgba(16,185,129,0.15)',color:'#10b981',
                                      border:'1px solid rgba(16,185,129,0.4)',borderRadius:'var(--radius-md)',
                                      fontSize:'0.8rem',fontWeight:'700',cursor:'pointer'}}>
                                    💰 Quitar
                                  </button>
                                  <button onClick={() => editarLancamento(lanc)}
                                    style={{padding:'0.35rem 0.7rem',background:'rgba(99,102,241,0.15)',color:'#6366f1',
                                      border:'1px solid rgba(99,102,241,0.4)',borderRadius:'var(--radius-md)',
                                      fontSize:'0.8rem',fontWeight:'700',cursor:'pointer'}}>
                                    ✏️
                                  </button>
                                  <button onClick={() => excluirLancamento(lanc.id)}
                                    style={{padding:'0.35rem 0.7rem',background:'rgba(239,68,68,0.15)',color:'#ef4444',
                                      border:'1px solid rgba(239,68,68,0.4)',borderRadius:'var(--radius-md)',
                                      fontSize:'0.8rem',fontWeight:'700',cursor:'pointer'}}>
                                    🗑
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        }))}
                      </div>

                      {/* RODAPÉ */}
                      <div style={{padding:'0.75rem 1rem',borderTop:'1px solid var(--color-border)',display:'flex',justifyContent:'flex-end'}}>
                        <button onClick={() => gerarRelatorioIndividualWrapper(irmaoData.irmaoId, inclPresenca)}
                          style={{padding:'0.4rem 1rem',background:'var(--color-accent)',color:'#fff',
                            border:'none',borderRadius:'var(--radius-md)',fontSize:'0.82rem',fontWeight:'600',cursor:'pointer'}}>
                          📄 Gerar PDF Individual
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          )}
        </div>
      )}

      {/* LISTA DE LANÇAMENTOS */}
      {viewMode === 'lancamentos' && (
        <div className="rounded-lg shadow" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
          <div className="px-6 py-4 border-b flex justify-between items-center">
            <div className="flex items-center gap-4">
              <h3 className="text-lg font-semibold" style={{color:"var(--color-text)"}}>
                Lançamentos de {meses[filtros.mes - 1]}/{filtros.ano}
              </h3>
              {!viewAgrupadoLista && (
                <div className="flex items-center gap-2">
                  <label className="text-sm" style={{color:"var(--color-text-muted)"}}>Mostrar:</label>
                  <select
                    value={limiteRegistros}
                    onChange={(e) => setLimiteRegistros(Number(e.target.value))}
                    className="px-3 py-1 border rounded-lg text-sm" style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)"}}
                  >
                    <option value={20}>20</option>
                    <option value={30}>30</option>
                    <option value={40}>40</option>
                    <option value={50}>50</option>
                    <option value={9999}>Todos</option>
                  </select>
                  <span className="text-sm" style={{color:"var(--color-text-muted)"}}>registros</span>
                </div>
              )}
            </div>
            <div style={{display:'flex',gap:'0.5rem',alignItems:'center',flexWrap:'wrap'}}>
              {/* Toggle agrupado/detalhado */}
              <div style={{display:'flex',borderRadius:'var(--radius-md)',border:'1px solid var(--color-border)',overflow:'hidden',flexShrink:0}}>
                <button
                  onClick={() => { setViewAgrupadoLista(true); try { localStorage.setItem('financas_view_agrupado_lista','true'); } catch {} }}
                  style={{padding:'0.35rem 0.75rem',fontSize:'0.78rem',fontWeight:'700',cursor:'pointer',border:'none',
                    background: viewAgrupadoLista ? 'var(--color-accent)' : 'var(--color-surface-2)',
                    color: viewAgrupadoLista ? '#fff' : 'var(--color-text-muted)'}}>
                  📅 Agrupado
                </button>
                <button
                  onClick={() => { setViewAgrupadoLista(false); try { localStorage.setItem('financas_view_agrupado_lista','false'); } catch {} }}
                  style={{padding:'0.35rem 0.75rem',fontSize:'0.78rem',fontWeight:'700',cursor:'pointer',border:'none',borderLeft:'1px solid var(--color-border)',
                    background: !viewAgrupadoLista ? 'var(--color-accent)' : 'var(--color-surface-2)',
                    color: !viewAgrupadoLista ? '#fff' : 'var(--color-text-muted)'}}>
                  ☰ Detalhado
                </button>
              </div>
              {lancamentos.filter(l => l.status === 'pendente').length > 0 && (
                <button
                  onClick={() => setMostrarModalQuitacaoLote(true)}
                  className="px-4 py-2 text-white rounded-lg hover: font-medium text-sm"
                >
                  💰 Quitar em Lote
                </button>
              )}
              <button
                onClick={() => setMostrarModalEdicaoLote(true)}
                style={{padding:'0.5rem 1rem',background:'#7c3aed',color:'#fff',border:'none',borderRadius:'var(--radius-md)',fontWeight:'700',fontSize:'0.8rem',cursor:'pointer'}}
              >
                ✏️ Editar/Excluir em Lote
              </button>
            </div>
          </div>
          <div style={{display:'flex',flexDirection:'column',gap:'0.4rem',padding:'0.75rem'}}>
            {viewAgrupadoLista ? (() => {
              // ── MODO AGRUPADO ─────────────────────────────────────────────
              // Nível 1: agrupar por origem (Loja ou cada irmão)
              const origemMap = lancamentos.reduce((acc, lanc) => {
                const origemKey = lanc.origem_tipo === 'Loja'
                  ? '__loja__'
                  : (lanc.origem_irmao_id || '__sem_irmao__');
                const origemLabel = lanc.origem_tipo === 'Loja'
                  ? '🏛️ Loja'
                  : (lanc.irmaos?.nome || 'Não identificado');
                if (!acc[origemKey]) acc[origemKey] = { key: origemKey, label: origemLabel, isLoja: lanc.origem_tipo === 'Loja', lancamentos: [] };
                acc[origemKey].lancamentos.push(lanc);
                return acc;
              }, {});

              // Ordenar: Loja primeiro, depois irmãos alfabeticamente
              const origens = Object.values(origemMap).sort((a, b) => {
                if (a.isLoja) return -1;
                if (b.isLoja) return 1;
                return a.label.localeCompare(b.label);
              }).slice(0, 50);

              // Auto-expandir se filtrado por irmão específico
              const filtroIrmaoAtivo = !!filtros.origem_irmao_id;

              return origens.map(origem => {
                const origemAberta = filtroIrmaoAtivo || expandedLista.origens.has(origem.key);
                const toggleOrigem = () => setExpandedLista(prev => {
                  const novaOrigens = new Set(prev.origens);
                  if (origemAberta) {
                    novaOrigens.delete(origem.key);
                  } else {
                    novaOrigens.add(origem.key);
                  }
                  return { ...prev, origens: novaOrigens };
                });

                // Totais da origem
                const totalRec  = origem.lancamentos.filter(l => l.categorias_financeiras?.tipo === 'receita').reduce((s,l) => s + parseFloat(l.valor||0), 0);
                const totalDesp = origem.lancamentos.filter(l => l.categorias_financeiras?.tipo === 'despesa').reduce((s,l) => s + parseFloat(l.valor||0), 0);
                const pendentes = origem.lancamentos.filter(l => l.status === 'pendente').length;
                const vencidos  = origem.lancamentos.filter(l => l.status === 'pendente' && l.data_vencimento < new Date().toISOString().split('T')[0]).length;

                // Ordenar lançamentos por data (mais recente primeiro) — sem
                // mais agrupar por dia, pra evitar poluição visual quando há
                // muitos dias diferentes.
                const lancamentosOrdenados = [...origem.lancamentos].sort((a, b) => {
                  const dataA = a.status === 'pago' ? (a.data_pagamento || '') : (a.data_vencimento || '');
                  const dataB = b.status === 'pago' ? (b.data_pagamento || '') : (b.data_vencimento || '');
                  return dataB.localeCompare(dataA);
                });

                return (
                  <div key={origem.key} style={{borderRadius:'var(--radius-xl)',overflow:'hidden',border:'1px solid var(--color-border)',background:'var(--color-surface)',marginBottom:'0.5rem'}}>

                    {/* Cabeçalho de origem */}
                    <div onClick={toggleOrigem} style={{
                      display:'flex',alignItems:'center',gap:'0.75rem',padding:'0.75rem 1rem',cursor:'pointer',userSelect:'none',
                      background: origem.isLoja ? 'rgba(99,102,241,0.15)' : 'rgba(139,92,246,0.12)',
                      borderLeft:`4px solid ${origem.isLoja ? '#6366f1' : '#8b5cf6'}`}}>
                      <span style={{fontSize:'0.95rem',fontWeight:'800',color: origem.isLoja ? '#6366f1' : '#8b5cf6',flex:1}}>
                        {origem.label}
                      </span>
                      <div style={{display:'flex',gap:'1rem',alignItems:'center'}}>
                        <span style={{fontSize:'0.78rem',fontWeight:'700',color:'#10b981',whiteSpace:'nowrap'}}>
                          TR {formatarMoeda(totalRec)}
                        </span>
                        <span style={{color:'var(--color-border)'}}>|</span>
                        <span style={{fontSize:'0.78rem',fontWeight:'700',color:'#ef4444',whiteSpace:'nowrap'}}>
                          TD {formatarMoeda(totalDesp)}
                        </span>
                        <span style={{color:'var(--color-border)'}}>|</span>
                        <span style={{fontSize:'0.78rem',fontWeight:'700',color:'#f59e0b',whiteSpace:'nowrap'}}>
                          TP {formatarMoeda(origem.lancamentos.filter(l=>l.status==='pendente').reduce((s,l)=>s+parseFloat(l.valor||0),0))}
                        </span>
                        <span style={{fontSize:'0.68rem',color:'var(--color-text-muted)',transform: origemAberta ? 'rotate(180deg)' : 'none',transition:'transform 0.2s'}}>▾</span>
                        <span title={pendentes === 0 ? 'Quite' : 'Em débito'} style={{width:'10px',height:'10px',borderRadius:'50%',flexShrink:0,background: pendentes === 0 ? '#3b82f6' : '#ef4444',boxShadow:`0 0 5px ${pendentes === 0 ? 'rgba(59,130,246,0.6)' : 'rgba(239,68,68,0.6)'}`}}/>
                      </div>
                    </div>

                    {/* Lançamentos — tabela única, sem quebra por data */}
                    {origemAberta && (
                      <div style={{display:'flex',flexDirection:'column'}}>
                        {lancamentosOrdenados.map((lanc, idx) => {
                          const ehReceita = lanc.categorias_financeiras?.tipo === 'receita';
                          const cor = ehReceita ? '#10b981' : '#ef4444';
                          const badge = obterBadgeStatus(lanc);
                          const dataRef = lanc.status === 'pago' ? lanc.data_pagamento : lanc.data_vencimento;
                          const dataLabel = dataRef ? new Date(dataRef + 'T00:00:00').toLocaleDateString('pt-BR') : '—';
                          return (
                            <div key={lanc.id} style={{
                              display:'grid',
                              gridTemplateColumns:'85px 1fr 85px 90px 132px',
                              alignItems:'center',gap:'0.5rem',
                              padding:'0.38rem 0.75rem',
                              background: idx%2===0 ? 'var(--color-surface)' : 'var(--color-surface-2)',
                              borderTop:'1px solid var(--color-border)',
                              borderLeft:`3px solid ${cor}40`}}>
                              {/* Data */}
                              <span style={{fontSize:'0.68rem',color:'var(--color-text-muted)',flexShrink:0,whiteSpace:'nowrap'}}>
                                📅 {dataLabel}
                              </span>
                              {/* Info */}
                              <div style={{minWidth:0,display:'flex',alignItems:'center',gap:'0.4rem'}}>
                                <span style={{fontSize:'0.65rem',color:cor,flexShrink:0}}>{ehReceita?'📈':'📉'}</span>
                                <span style={{fontSize:'0.72rem',color:'var(--color-text-muted)',flexShrink:0,whiteSpace:'nowrap'}}>
                                  {lanc.categorias_financeiras?.nome}
                                </span>
                                <span style={{fontSize:'0.75rem',color:'var(--color-text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                                  · {lanc.descricao}
                                  {lanc.evento_comemorativo_id && <span style={{marginLeft:'0.25rem',fontSize:'0.65rem'}}>🎉</span>}
                                  {lanc.projeto_id && <span style={{marginLeft:'0.25rem',fontSize:'0.65rem'}}>🏗️</span>}
                                  {lanc.eh_parcelado && <span style={{marginLeft:'0.25rem',fontSize:'0.65rem',color:'#8b5cf6'}}> {lanc.parcela_numero}/{lanc.parcela_total}</span>}
                                </span>
                              </div>
                              {/* Status */}
                              <span style={{fontSize:'0.62rem',color:'var(--color-text-muted)',whiteSpace:'nowrap',flexShrink:0}}>
                                {badge.icone} {badge.texto}
                              </span>
                              {/* Valor */}
                              <span style={{fontSize:'0.8rem',fontWeight:'700',color:cor,flexShrink:0,whiteSpace:'nowrap',textAlign:'right'}}>
                                {formatarMoeda(parseFloat(lanc.valor))}
                              </span>
                              {/* Ações — largura fixa: o valor não se desloca entre 2 e 4 ícones */}
                              <div style={{display:'flex',gap:'0.2rem',flexShrink:0,justifyContent:'flex-end'}}>
                                {lanc.status === 'pendente' && !lanc.eh_pagamento_parcial && (
                                  <button onClick={() => abrirModalQuitacao(lanc)}
                                    style={{padding:'0.18rem 0.4rem',background:'rgba(16,185,129,0.12)',color:'#10b981',border:'1px solid rgba(16,185,129,0.35)',borderRadius:'var(--radius-md)',fontSize:'0.68rem',fontWeight:'700',cursor:'pointer'}}>
                                    ✅
                                  </button>
                                )}
                                {lanc.status === 'pendente' && !lanc.eh_parcelado && !lanc.eh_pagamento_parcial && (
                                  <button onClick={() => abrirModalPagamentoParcial(lanc)}
                                    style={{padding:'0.18rem 0.4rem',background:'none',border:'none',cursor:'pointer',fontSize:'0.75rem'}}
                                    title="Pagamento parcial">💰</button>
                                )}
                                {podeEmitirRecibo(lanc) && (
                                  <button onClick={() => emitirRecibo(lanc)} title="Emitir recibo"
                                    style={{padding:'0.18rem 0.4rem',background:'rgba(8,145,178,0.12)',color:'#0891b2',border:'1px solid rgba(8,145,178,0.35)',borderRadius:'var(--radius-md)',fontSize:'0.68rem',fontWeight:'700',cursor:'pointer'}}>
                                    🧾
                                  </button>
                                )}
                                <button onClick={() => editarLancamento(lanc)}
                                  style={{padding:'0.18rem 0.4rem',background:'rgba(99,102,241,0.12)',color:'#6366f1',border:'1px solid rgba(99,102,241,0.35)',borderRadius:'var(--radius-md)',fontSize:'0.68rem',fontWeight:'700',cursor:'pointer'}}>
                                  ✏️
                                </button>
                                <button onClick={() => excluirLancamento(lanc.id)}
                                  style={{padding:'0.18rem 0.4rem',background:'rgba(239,68,68,0.12)',color:'#ef4444',border:'1px solid rgba(239,68,68,0.35)',borderRadius:'var(--radius-md)',fontSize:'0.68rem',fontWeight:'700',cursor:'pointer'}}>
                                  🗑
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              });
            })() : (
              // ── MODO DETALHADO (original) ──────────────────────────────────
              <>
                {/* Cabeçalho das colunas */}
                <div style={{
                  display:'grid',
                  gridTemplateColumns:'90px 90px 80px 0.4fr 0.7fr 0.5fr 90px 65px 80px 100px',
                  gap:'0.5rem',
                  padding:'0.3rem 0.9rem 0.3rem 1.3rem',
                  borderBottom:'2px solid var(--color-border)',
                  marginBottom:'0.25rem',
                }}>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em'}}>Vencimento</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em'}}>Lançamento</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em'}}>Tipo</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em'}}>Categoria</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em'}}>Descrição</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em'}}>Irmão</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em',textAlign:'right'}}>Valor</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em',textAlign:'center'}}>Pagto</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em',textAlign:'center'}}>Status</div>
                  <div style={{fontSize:'0.68rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',letterSpacing:'0.04em',textAlign:'right'}}>Ações</div>
                </div>
                {lancamentos.slice(0, limiteRegistros).map((lanc, idx) => {
                  const ehReceita = lanc.categorias_financeiras?.tipo === 'receita';
                  const corBorda  = ehReceita ? '#10b981' : '#ef4444';
                  const badge     = obterBadgeStatus(lanc);
                  const nomeIrmao = (() => {
                    const n = lanc.irmaos?.nome || '';
                    const p = n.split(' ');
                    return p.length > 2 ? `${p[0]} ${p[1]}` : n;
                  })();
                  return (
                  <div key={lanc.id} style={{
                    borderRadius:'var(--radius-lg)',
                    borderLeft:`4px solid ${corBorda}`,
                    background: idx%2===0 ? 'var(--color-surface-2)' : 'var(--color-surface)',
                    border:'1px solid var(--color-border)',
                    borderLeftColor: corBorda,
                    padding:'0.35rem 0.9rem',
                    display:'grid',
                    gridTemplateColumns:'90px 90px 80px 0.4fr 0.7fr 0.5fr 90px 65px 80px 100px',
                    alignItems:'center',
                    gap:'0.5rem',
                    minWidth:0,
                  }}>
                    {/* Vencimento/Pagamento — sem o rótulo Venc/Pgto embaixo, só a data */}
                    <div style={{fontSize:'0.8rem',fontWeight:'600',color:lanc.status==='pago'?'#10b981':'var(--color-text)',whiteSpace:'nowrap'}}>
                      {formatarDataBR(lanc.status==='pago'?lanc.data_pagamento:lanc.data_vencimento)}
                    </div>
                    {/* Lançamento */}
                    <div style={{fontSize:'0.72rem',color:'var(--color-text-muted)',whiteSpace:'nowrap'}}>
                      {formatarDataBR(lanc.data_lancamento)}
                    </div>
                    {/* Tipo */}
                    <span style={{padding:'0.15rem 0.5rem',borderRadius:'999px',fontSize:'0.7rem',fontWeight:'700',
                      background:ehReceita?'rgba(16,185,129,0.15)':'rgba(239,68,68,0.15)',
                      color:ehReceita?'#10b981':'#ef4444',
                      border:`1px solid ${ehReceita?'rgba(16,185,129,0.3)':'rgba(239,68,68,0.3)'}`,
                      whiteSpace:'nowrap'}}>
                      {ehReceita?'📈 Receita':'📉 Despesa'}
                    </span>
                    {/* Categoria */}
                    <div style={{fontSize:'0.82rem',color:'var(--color-text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                      {lanc.categorias_financeiras?.nome}
                    </div>
                    {/* Descrição */}
                    <div style={{fontSize:'0.82rem',color:'var(--color-text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'0.3rem'}}>
                      <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{lanc.descricao}</span>
                      {idsAlteradosConf.has(String(lanc.id)) && (<span title="Alterado após a conferência — veja em Auditoria Financeira" style={{flexShrink:0,fontSize:'0.75rem'}}>⚠️</span>)}
                      {lanc.evento_comemorativo_id && (
                        <span title="Vinculado a Evento Comemorativo" style={{flexShrink:0,fontSize:'0.65rem',background:'rgba(201,168,76,0.15)',color:'#c9a84c',border:'1px solid rgba(201,168,76,0.35)',borderRadius:'999px',padding:'0 0.35rem',lineHeight:'1.4',fontWeight:700}}>🎉</span>
                      )}
                      {lanc.projeto_id && (
                        <span title="Vinculado a Projeto" style={{flexShrink:0,fontSize:'0.65rem',background:'rgba(99,102,241,0.15)',color:'#6366f1',border:'1px solid rgba(99,102,241,0.35)',borderRadius:'999px',padding:'0 0.35rem',lineHeight:'1.4',fontWeight:700}}>🏗️</span>
                      )}
                    </div>
                    {/* Origem */}
                    <div style={{display:'flex',alignItems:'center',gap:'0.25rem',fontSize:'0.82rem',color:'var(--color-text)',overflow:'hidden',minWidth:0}}>
                      {lanc.origem_tipo==='Loja'
                        ? <><span style={{color:'var(--color-accent)'}}>🏛️</span><span>Loja</span></>
                        : <><span style={{color:'#8b5cf6',flexShrink:0}}>👤</span><span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{(nomeIrmao||'').split(' ').slice(0,2).join(' ')}</span></>}
                    </div>
                    {/* Valor */}
                    <div style={{textAlign:'right',minWidth:'80px'}}>
                      <div style={{fontSize:'0.9rem',fontWeight:'700',color:ehReceita?'#10b981':'#ef4444',whiteSpace:'nowrap'}}>
                        {formatarMoeda(parseFloat(lanc.valor))}
                      </div>
                      {lanc.tem_pagamento_parcial && (
                        <div style={{fontSize:'0.68rem',color:'#10b981'}}>Pago: {formatarMoeda(lanc.total_pago_parcial)}</div>
                      )}
                    </div>
                    {/* Pagto — tipo de pagamento, agora na própria coluna em vez de embaixo do valor */}
                    <div style={{fontSize:'0.7rem',color:'var(--color-text-muted)',fontWeight:'600',textAlign:'center',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}} title={lanc.tipo_pagamento || ''}>
                      {lanc.tipo_pagamento || '—'}
                    </div>
                    {/* Status + Parcela empilhados */}
                    <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:'0.2rem'}}>
                      <span style={{fontSize:'0.62rem',color:'var(--color-text-muted)',fontWeight:'600',whiteSpace:'nowrap'}}>
                        {badge.icone} {badge.texto}
                      </span>
                      {lanc.eh_parcelado && (
                        <span style={{fontSize:'0.62rem',padding:'0.1rem 0.4rem',borderRadius:'999px',fontWeight:'700',background:'rgba(99,102,241,0.15)',color:'#6366f1',border:'1px solid rgba(99,102,241,0.3)',whiteSpace:'nowrap'}}>
                          {lanc.parcela_numero}/{lanc.parcela_total}
                        </span>
                      )}
                    </div>
                    {/* Ações — ícones menores e compactos */}
                    <div style={{display:'flex',gap:'0.2rem',alignItems:'center',justifyContent:'flex-end'}}>
                        {/* Botão Parcelar */}
                        {lanc.status === 'pendente' && !lanc.eh_parcelado && !lanc.eh_pagamento_parcial && (
                          <button
                            onClick={() => {
                              // Verificar se tem pagamentos parciais
                              const temFilhos = lancamentos.some(l => 
                                l.lancamento_principal_id === lanc.id && l.eh_pagamento_parcial
                              );
                              
                              if (temFilhos) {
                                showError('Este lançamento tem pagamentos parciais. Use "💰" para pagamento parcial.');
                                return;
                              }
                              
                              setLancamentoParcelar(lanc);
                              setModalParcelamentoAberto(true);
                            }}
                            disabled={lancamentos.some(l => l.lancamento_principal_id === lanc.id && l.eh_pagamento_parcial)}
                            style={{fontSize:'0.85rem'}} className={`${
                              lancamentos.some(l => l.lancamento_principal_id === lanc.id && l.eh_pagamento_parcial)
                                ? ' cursor-not-allowed'
                                : 'color-indigo-placeholder'
                            }`}
                            title={
                              lancamentos.some(l => l.lancamento_principal_id === lanc.id && l.eh_pagamento_parcial)
                                ? 'Lançamento com pagamento parcial - use 💰'
                                : 'Parcelar este lançamento'
                            }
                          >
                            🔀
                          </button>
                        )}
                        
                        {/* Botão Pagamento Parcial */}
                        {lanc.status === 'pendente' && !lanc.eh_parcelado && !lanc.eh_pagamento_parcial && (
                          <button
                            onClick={() => abrirModalPagamentoParcial(lanc)}
                            style={{fontSize:'0.85rem',background:'none',border:'none',cursor:'pointer'}}
                            title="Fazer pagamento parcial"
                          >
                            💰
                          </button>
                        )}
                        
                        {/* Botão Quitar Total (apenas se não tiver pagamento parcial) */}
                        {lanc.status === 'pendente' && !lanc.eh_pagamento_parcial && (
                          <button
                            onClick={() => abrirModalQuitacao(lanc)}
                            style={{color:"#10b981",background:"none",border:"none",cursor:"pointer",fontSize:"0.85rem"}}
                            title="Quitar"
                          >
                            ✅
                          </button>
                        )}
                        
                        {podeEmitirRecibo(lanc) && (
                          <button
                            onClick={() => emitirRecibo(lanc)}
                            style={{fontSize:'0.85rem',background:'none',border:'none',cursor:'pointer'}}
                            title="Emitir recibo"
                          >
                            🧾
                          </button>
                        )}
                        <button
                          onClick={() => editarLancamento(lanc)}
                          disabled={verificarMesBloqueado(lanc.data_pagamento || lanc.data_lancamento || lanc.data_vencimento) && lanc.status !== 'pendente'}
                          style={{color:(verificarMesBloqueado(lanc.data_pagamento||lanc.data_lancamento||lanc.data_vencimento)&&lanc.status!=='pendente')?'var(--color-text-muted)':"var(--color-accent)",background:"none",border:"none",cursor:(verificarMesBloqueado(lanc.data_pagamento||lanc.data_lancamento||lanc.data_vencimento)&&lanc.status!=='pendente')?"not-allowed":"pointer",fontSize:"0.85rem"}}
                          title={(verificarMesBloqueado(lanc.data_pagamento || lanc.data_lancamento || lanc.data_vencimento) && lanc.status !== 'pendente') ? 'Mês fechado' : 'Editar'}
                        >
                          ✏️
                        </button>
                        <button
                          onClick={() => excluirLancamento(lanc.id)}
                          disabled={verificarMesBloqueado(lanc.data_pagamento || lanc.data_lancamento || lanc.data_vencimento) && lanc.status !== 'pendente'}
                          style={{color:(verificarMesBloqueado(lanc.data_pagamento||lanc.data_lancamento||lanc.data_vencimento)&&lanc.status!=='pendente')?'var(--color-text-muted)':"#ef4444",background:"none",border:"none",cursor:(verificarMesBloqueado(lanc.data_pagamento||lanc.data_lancamento||lanc.data_vencimento)&&lanc.status!=='pendente')?"not-allowed":"pointer",fontSize:"0.85rem"}}
                          title={(verificarMesBloqueado(lanc.data_pagamento || lanc.data_lancamento || lanc.data_vencimento) && lanc.status !== 'pendente') ? 'Mês fechado' : 'Excluir'}
                        >
                          🗑️
                        </button>
                    </div>
                  </div>
                  );
                })}
            {lancamentos.length === 0 && (
              <div className="text-center py-12">
                Nenhum lançamento encontrado
              </div>
            )}
            {!viewAgrupadoLista && lancamentos.length > limiteRegistros && (
              <div className="text-center py-4 text-sm border-t">
                Exibindo {limiteRegistros} de {lancamentos.length} registros
              </div>
            )}
              </>
            )}
          </div>
        </div>
      )}

      {/* SEÇÃO: GERENCIAR CATEGORIAS */}
      {/* Modal de Parcelamento (componente separado) */}
      {modalParcelamentoAberto && (
        <ModalParcelamento
          categorias={categorias}
          irmaos={irmaos}
          lancamentoExistente={lancamentoParcelar}
          onClose={() => {
            setModalParcelamentoAberto(false);
            setLancamentoParcelar(null);
          }}
          onSuccess={carregarLancamentos}
          showSuccess={showSuccess}
          showError={showError}
        />
      )}

      {/* Modal de Pagamento Parcial */}
      {modalPagamentoParcialAberto && (
        <ModalPagamentoParcial
          lancamento={lancamentoPagamentoParcial}
          pagamentosExistentes={pagamentosDoLancamento}
          onClose={() => {
            setModalPagamentoParcialAberto(false);
            setLancamentoPagamentoParcial(null);
            setPagamentosDoLancamento([]);
          }}
          onSuccess={carregarLancamentos}
          showSuccess={showSuccess}
          showError={showError}
        />
      )}

      {/* Modal Despesas Pendentes */}
      {/* MODAL DETALHES RECEITAS PAGAS */}
      {modalReceitasPagasAberto && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4" style={{background:"rgba(0,0,0,0.7)"}}>
          <div className="rounded-lg max-w-2xl w-full" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            {/* Header */}
            <div className="px-6 py-4 rounded-t-lg" style={{background:"var(--color-surface-2)",borderBottom:"1px solid var(--color-border)"}}>
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-2xl font-bold" style={{color:"var(--color-text)"}}>💵 Receitas Pagas - Detalhamento</h3>
                  <p style={{fontSize:"0.875rem",color:"var(--color-text-muted)"}}>Distribuição por forma de pagamento</p>
                </div>
                <button
                  onClick={() => setModalReceitasPagasAberto(false)}
                  style={{background:"none",border:"none",cursor:"pointer",color:"var(--color-text-muted)",fontSize:"1.75rem",lineHeight:1}}
                >
                  ×
                </button>
              </div>
            </div>

            {/* Corpo */}
            <div className="p-6 space-y-4">
              <div className="p-6 rounded-xl" style={{background:"var(--color-surface-2)",border:"1px solid var(--color-border)"}}>
                <p style={{fontSize:"1.1rem",marginBottom:"0.5rem",color:"var(--color-text)"}}>🏦 Recebido em Conta</p>
                <p style={{fontSize:"2.25rem",fontWeight:"800",color:"var(--color-accent)"}}>{formatarMoeda(detalhesReceitasPagas.conta)}</p>
                <p style={{fontSize:"0.875rem",marginTop:"0.25rem",color:"var(--color-text-muted)"}}>PIX, Transferência, Depósito, Cartão</p>
              </div>

              <div className="p-6 rounded-xl" style={{background:"var(--color-surface-2)",border:"1px solid var(--color-border)"}}>
                <p style={{fontSize:"1.1rem",marginBottom:"0.5rem",color:"var(--color-text)"}}>💵 Recebido em Dinheiro</p>
                <p style={{fontSize:"2.25rem",fontWeight:"800",color:"#10b981"}}>{formatarMoeda(detalhesReceitasPagas.dinheiro)}</p>
                <p style={{fontSize:"0.875rem",marginTop:"0.25rem",color:"var(--color-text-muted)"}}>Dinheiro físico</p>
              </div>

              <div className="p-6 rounded-xl" style={{background:"var(--color-surface-2)",border:"1px solid var(--color-border)"}}>
                <p style={{fontSize:"1.1rem",marginBottom:"0.5rem",color:"var(--color-text)"}}>💰 Total Recebido</p>
                <p style={{fontSize:"2.25rem",fontWeight:"800",color:"#8b5cf6"}}>
                  {formatarMoeda(detalhesReceitasPagas.conta + detalhesReceitasPagas.dinheiro)}
                </p>
                <p style={{fontSize:"0.875rem",marginTop:"0.25rem",color:"var(--color-text-muted)"}}>Soma de todas as receitas pagas</p>
              </div>

              <button
                onClick={() => setModalReceitasPagasAberto(false)}
                style={{width:"100%",padding:"0.75rem",borderRadius:"var(--radius-md)",fontWeight:"600",fontSize:"1rem",background:"var(--color-surface-2)",border:"1px solid var(--color-border)",color:"var(--color-text-muted)",cursor:"pointer"}}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DESPESAS PENDENTES */}
      {modalDespesasPendentesAberto && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="rounded-lg max-w-6xl w-full my-8 max-h-[90vh] overflow-hidden flex flex-col" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            {/* Header */}
            <div className="text-white px-6 py-4">
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-2xl font-bold" style={{color:"var(--color-text)"}}>⏰ Despesas Pendentes</h3>
                  <p style={{fontSize:"0.875rem",color:"var(--color-text-muted)"}}>Valores a pagar e a compensar</p>
                </div>
                <button
                  onClick={() => setModalDespesasPendentesAberto(false)}
                  className="text-white hover:opacity-80 text-4xl leading-none"
                >
                  ×
                </button>
              </div>
            </div>

            {/* Corpo */}
            <div className="p-6 overflow-y-auto flex-1">
              {/* Resumo */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                <div className="border-2 border-orange-300 rounded-lg p-4" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
                  <p className="text-sm font-medium mb-1">⏰ Total a Pagar</p>
                  <p className="text-3xl font-bold">{showValues ? formatarMoeda(resumo.despesasPendentes) : "••••••"}</p>
                  <p className="text-xs mt-1">Despesas pendentes do período</p>
                </div>
                
                <div className="border-2 rounded-lg p-4" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
                  <p style={{fontSize:"0.875rem",color:"#8b5cf6",fontWeight:"600",marginBottom:"0.25rem"}}>🔄 A Compensar</p>
                  <p style={{fontSize:"1.875rem",fontWeight:"800",color:"#8b5cf6"}}>
                    {formatarMoeda(
                      lancamentos
                        .filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pendente' && l.origem_tipo === 'Irmao')
                        .reduce((sum, l) => sum + parseFloat(l.valor || 0), 0)
                    )}
                  </p>
                  <p className="text-xs mt-1">Débitos de irmãos pendentes</p>
                </div>
              </div>

              {/* Tabela de Despesas */}
              <div className="border-2 rounded-lg overflow-hidden" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="border-b-2" style={{background:"var(--color-surface-2)"}}>
                      <tr>
                        <th className="px-4 py-3 text-left text-sm font-bold" style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Data Venc.</th>
                        <th className="px-4 py-3 text-left text-sm font-bold" style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Descrição</th>
                        <th className="px-4 py-3 text-left text-sm font-bold" style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Categoria</th>
                        <th className="px-4 py-3 text-left text-sm font-bold" style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Origem</th>
                        <th className="px-4 py-3 text-right text-sm font-bold" style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Valor</th>
                        <th className="px-4 py-3 text-center text-sm font-bold" style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lancamentos
                        .filter(l => l.categorias_financeiras?.tipo === 'despesa' && l.status === 'pendente')
                        .sort((a, b) => new Date(a.data_vencimento) - new Date(b.data_vencimento))
                        .map((lanc, index) => {
                          const vencido = verificarVencido(lanc.data_vencimento);
                          const diasAtraso = calcularDiasAtraso(lanc.data_vencimento);
                          
                          return (
                            <tr key={lanc.id} style={{borderBottom:"1px solid var(--color-border)"}}className={index % 2 === 0 ? '' : ''}>
                              <td className="px-4 py-3 text-sm" style={{color:"var(--color-text)"}}>
                                {formatarDataBR(lanc.data_vencimento)}
                                {vencido && (
                                  <span style={{display:"block",fontSize:"0.7rem",color:"#ef4444",fontWeight:"600"}}>
                                    {diasAtraso} dia{diasAtraso !== 1 ? 's' : ''} atraso
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-sm" style={{color:"var(--color-text)"}}>
                                <p className="font-medium">{lanc.descricao}</p>
                                {lanc.observacoes && (
                                  <p className="text-xs mt-0.5">{lanc.observacoes}</p>
                                )}
                              </td>
                              <td className="px-4 py-3 text-sm" style={{color:"var(--color-text)"}}>
                                <span style={{padding:"0.15rem 0.5rem",borderRadius:"var(--radius-sm)",color:"#ef4444",fontSize:"0.7rem",fontWeight:"600",background:"rgba(239,68,68,0.1)"}}>
                                  {lanc.categorias_financeiras?.nome}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-sm" style={{color:"var(--color-text)"}}>
                                {lanc.origem_tipo === 'Irmao' ? (
                                  <div>
                                    <p style={{fontWeight:"600",color:"#8b5cf6"}}>
                                      {irmaos.find(i => i.id === lanc.origem_irmao_id)?.nome || 'Irmão'}
                                    </p>
                                    <span style={{fontSize:"0.7rem",padding:"0.15rem 0.5rem",color:"#8b5cf6",borderRadius:"var(--radius-sm)",background:"rgba(139,92,246,0.1)"}}>
                                      A Compensar
                                    </span>
                                  </div>
                                ) : (
                                  <span className="px-2 py-1 rounded text-xs font-medium">
                                    Loja
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right" style={{color:"var(--color-text)"}}>
                                <p style={{fontSize:"1.1rem",fontWeight:"800",color:"#ef4444"}}>
                                  {formatarMoeda(lanc.valor)}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-center" style={{color:"var(--color-text)"}}>
                                {vencido ? (
                                  <span style={{padding:"0.15rem 0.5rem",borderRadius:"var(--radius-sm)",color:"#ef4444",fontSize:"0.7rem",fontWeight:"700",background:"rgba(239,68,68,0.1)"}}>
                                    ⚠️ VENCIDO
                                  </span>
                                ) : (
                                  <span style={{padding:"0.15rem 0.5rem",borderRadius:"var(--radius-sm)",color:"#f59e0b",fontSize:"0.7rem",fontWeight:"700",background:"rgba(245,158,11,0.1)"}}>
                                    ⏳ PENDENTE
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                    <tfoot className="border-t-2">
                      <tr>
                        <td colSpan="4" className="px-4 py-3 text-right font-bold" style={{color:"var(--color-text)"}}>
                          TOTAL PENDENTE:
                        </td>
                        <td style={{padding:"0.75rem 1rem",textAlign:"right",fontWeight:"800",fontSize:"1.25rem",color:"var(--color-text)"}}>
                          {showValues ? formatarMoeda(resumo.despesasPendentes) : "••••••"}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Informações */}
              <div className="mt-6 border-l-4 p-4 rounded">
                <div className="flex">
                  <span className="text-2xl mr-3">💡</span>
                  <div>
                    <p style={{fontWeight:"700",color:"var(--color-text)",marginBottom:"0.25rem"}}>Informações</p>
                    <ul style={{fontSize:"0.875rem",color:"var(--color-text-muted)"}}>
                      <li>• <strong>Despesas da Loja:</strong> Valores que a loja deve pagar a fornecedores/terceiros</li>
                      <li>• <strong>A Compensar:</strong> Débitos de irmãos que podem ser compensados com créditos</li>
                      <li>• Para realizar compensação, acesse o módulo de Créditos e Débitos</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="border-t px-6 py-4">
              <button
                onClick={() => setModalDespesasPendentesAberto(false)}
                className="w-full px-6 py-3 bg-gray-600 text-white rounded-lg font-bold transition"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Sangria */}
      {modalSangriaAberto && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="rounded-xl max-w-md w-full p-6" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-2xl font-bold" style={{color:"var(--color-text)"}}>💰 Sangria</h3>
              <button onClick={() => { setModalSangriaAberto(false); setFormSangria({ valor: '', data: new Date().toISOString().split('T')[0], observacao: '', finalidade: 'deposito', categoria_despesa_id: '', descricao_despesa: '' }); }} className="hover: text-2xl font-bold">×</button>
            </div>
            <div className="border-2 border-emerald-300 rounded-lg p-4 mb-6" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <p className="text-sm text-emerald-700 font-semibold mb-1">💵 Disponível</p>
              <p className="text-3xl font-bold text-emerald-800">{formatarMoeda(resumo.caixaFisico)}</p>
            </div>
            <div className="space-y-4">

              {/* Finalidade */}
              <div>
                <label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Finalidade *</label>
                <div style={{display:'flex',gap:'0.5rem'}}>
                  {[['deposito','🏦 Depósito Bancário'],['despesa','💸 Despesa em Dinheiro']].map(([v,l]) => (
                    <button key={v} onClick={() => setFormSangria({...formSangria, finalidade: v})}
                      style={{flex:1,padding:'0.5rem',borderRadius:'var(--radius-md)',border:'1px solid',fontWeight:'600',fontSize:'0.82rem',cursor:'pointer',
                        background: formSangria.finalidade === v ? 'var(--color-accent)' : 'var(--color-surface-2)',
                        color: formSangria.finalidade === v ? '#fff' : 'var(--color-text)',
                        borderColor: formSangria.finalidade === v ? 'var(--color-accent)' : 'var(--color-border)'}}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              <div><label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Valor *</label><input type="number" step="0.01" value={formSangria.valor} onChange={(e) => setFormSangria({ ...formSangria, valor: e.target.value })} style={{width:'100%',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.75rem',fontSize:'0.875rem'}} placeholder="0.00" /></div>
              <div><label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Data *</label><input type="date" value={formSangria.data} onChange={(e) => setFormSangria({ ...formSangria, data: e.target.value })} style={{width:'100%',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.75rem',fontSize:'0.875rem'}} /></div>

              {/* Campos específicos de despesa */}
              {formSangria.finalidade === 'despesa' && (
                <>
                  <div>
                    <label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Categoria da Despesa *</label>
                    <select value={formSangria.categoria_despesa_id} onChange={e => setFormSangria({...formSangria, categoria_despesa_id: e.target.value})}
                      style={{width:'100%',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.75rem',fontSize:'0.875rem'}}>
                      <option value="">-- Selecionar categoria --</option>
                      {categorias.filter(c => c.tipo === 'despesa').map(c => (
                        <option key={c.id} value={c.id}>{c.nome}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Descrição *</label>
                    <input type="text" value={formSangria.descricao_despesa} onChange={e => setFormSangria({...formSangria, descricao_despesa: e.target.value})}
                      style={{width:'100%',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.75rem',fontSize:'0.875rem'}} placeholder="Ex: Compra de material de escritório" />
                  </div>
                </>
              )}

              <div><label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Obs</label><textarea value={formSangria.observacao} onChange={(e) => setFormSangria({ ...formSangria, observacao: e.target.value })} style={{width:'100%',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.75rem',fontSize:'0.875rem'}} rows="2" /></div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => { setModalSangriaAberto(false); setFormSangria({ valor: '', data: new Date().toISOString().split('T')[0], observacao: '', finalidade: 'deposito', categoria_despesa_id: '', descricao_despesa: '' }); }} className="flex-1 px-4 py-3 rounded-lg font-medium">Cancelar</button>
              <button onClick={fazerSangria} disabled={!formSangria.valor || parseFloat(formSangria.valor) <= 0} className="flex-1 px-4 py-3 bg-emerald-600 text-white rounded-lg font-medium disabled:opacity-50">Confirmar</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Sangria Tronco */}
      {modalExtratoTronco && (() => {
        const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const fmtD = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '—');
        const todas = extratoTronco.linhas;
        const anos = [...new Set([String(new Date().getFullYear()), ...todas.map(l => String(l.data_pagamento || '').substring(0, 4)).filter(Boolean)])].sort().reverse();
        const { vis } = filtrarExtratoTronco();
        const entradas = vis.filter(l => l.rec && !l.eh_transferencia_interna).reduce((t, l) => t + l.v, 0);
        const saidas = vis.filter(l => !l.rec && !l.eh_transferencia_interna).reduce((t, l) => t + l.v, 0);
        const ultimo = todas[todas.length - 1];
        return (
          <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:50,padding:'1rem'}}>
            <div style={{background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-xl)',width:'100%',maxWidth:'62rem',maxHeight:'90vh',display:'flex',flexDirection:'column',overflow:'hidden'}}>
              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'0.75rem',flexWrap:'wrap',padding:'0.7rem 1rem',borderBottom:'1px solid var(--color-border)',borderTop:'3px solid #f59e0b',background:'var(--color-surface-2)'}}>
                <h3 style={{fontSize:'1rem',fontWeight:700,color:'var(--color-text)'}}>📒 Extrato — Tronco de Solidariedade</h3>
                <button onClick={() => setModalExtratoTronco(false)} style={{fontSize:'1.4rem',lineHeight:1,color:'var(--color-text-muted)',cursor:'pointer',background:'none',border:'none'}}>×</button>
              </div>

              <div style={{display:'flex',alignItems:'flex-end',gap:'0.6rem',flexWrap:'wrap',padding:'0.6rem 1rem 0'}}>
                {(() => {
                  const campo = { background:'var(--color-bg)',color:'var(--color-text)',border:'1px solid var(--color-border-light)',borderRadius:'var(--radius-md)',padding:'0.25rem 0.5rem',fontSize:'0.82rem' };
                  const rot = { display:'block',fontSize:'0.66rem',color:'var(--color-text-muted)',fontWeight:700,textTransform:'uppercase',marginBottom:'0.15rem' };
                  const temData = !!(dataDeExtratoTronco || dataAteExtratoTronco);
                  return (<>
                    <div style={{flex:'1 1 200px'}}>
                      <label style={rot}>🔎 Pesquisar descrição</label>
                      <input type="text" value={buscaExtratoTronco} onChange={(e) => setBuscaExtratoTronco(e.target.value)} placeholder="Ex.: cesta, cadeira de rodas..." style={{...campo,width:'100%'}} />
                    </div>
                    <div>
                      <label style={rot}>Ano</label>
                      <select value={anoExtratoTronco} onChange={(e) => setAnoExtratoTronco(Number(e.target.value))} disabled={temData} style={{...campo,opacity:temData?0.5:1}}>
                        <option value={0}>Todos</option>
                        {anos.map(a => <option key={a} value={a}>{a}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={rot}>Data de</label>
                      <input type="date" value={dataDeExtratoTronco} onChange={(e) => setDataDeExtratoTronco(e.target.value)} style={campo} />
                    </div>
                    <div>
                      <label style={rot}>Data até</label>
                      <input type="date" value={dataAteExtratoTronco} onChange={(e) => setDataAteExtratoTronco(e.target.value)} style={campo} />
                    </div>
                    {(temData || buscaExtratoTronco) && (
                      <button onClick={() => { setDataDeExtratoTronco(''); setDataAteExtratoTronco(''); setBuscaExtratoTronco(''); setAnoExtratoTronco(new Date().getFullYear()); }}
                        style={{...campo,cursor:'pointer',fontWeight:600}}>Limpar</button>
                    )}
                    <button onClick={gerarPdfExtratoTronco} disabled={extratoTronco.carregando}
                      style={{padding:'0.3rem 0.8rem',borderRadius:'var(--radius-md)',border:'1px solid rgba(59,130,246,0.4)',background:'rgba(59,130,246,0.14)',color:'#3b82f6',fontSize:'0.82rem',fontWeight:700,cursor:'pointer'}}>📄 Gerar PDF</button>
                  </>);
                })()}
              </div>

              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:'0.5rem',padding:'0.6rem 1rem'}}>
                {[
                  { r: 'Entradas', v: brl(entradas), c: '#10b981' },
                  { r: 'Saídas', v: brl(saidas), c: '#ef4444' },
                  { r: 'Saldo atual (banco)', v: brl(ultimo?.saldoBanco), c: 'var(--color-accent)' },
                  { r: 'Saldo atual (espécie)', v: brl(ultimo?.saldoEspecie), c: '#10b981' },
                  { r: 'Saldo total', v: brl(ultimo?.saldo), c: 'var(--color-text)' },
                ].map(k => (
                  <div key={k.r} style={{background:'var(--color-surface-2)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.4rem 0.6rem'}}>
                    <div style={{fontSize:'0.66rem',color:'var(--color-text-muted)',textTransform:'uppercase',fontWeight:700}}>{k.r}</div>
                    <div style={{fontSize:'0.98rem',fontWeight:800,color:k.c}}>{k.v}</div>
                  </div>
                ))}
              </div>

              <div style={{overflow:'auto',flex:1,padding:'0 1rem 0.8rem'}}>
                {extratoTronco.carregando ? (
                  <p style={{textAlign:'center',padding:'1.5rem',color:'var(--color-text-muted)'}}>Carregando...</p>
                ) : vis.length === 0 ? (
                  <p style={{textAlign:'center',padding:'1.5rem',color:'var(--color-text-muted)'}}>Nenhuma movimentação no período.</p>
                ) : (
                  <table style={{width:'100%',borderCollapse:'collapse',fontSize:'0.78rem'}}>
                    <thead>
                      <tr style={{position:'sticky',top:0,background:'var(--color-surface-2)',color:'var(--color-text-muted)'}}>
                        <th style={{padding:'0.35rem 0.5rem',textAlign:'left'}}>Data</th>
                        <th style={{padding:'0.35rem 0.5rem',textAlign:'left'}}>Descrição</th>
                        <th style={{padding:'0.35rem 0.5rem',textAlign:'center'}}>Forma</th>
                        <th style={{padding:'0.35rem 0.5rem',textAlign:'right'}}>Entrada</th>
                        <th style={{padding:'0.35rem 0.5rem',textAlign:'right'}}>Saída</th>
                        <th style={{padding:'0.35rem 0.5rem',textAlign:'right'}}>Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vis.map(l => (
                        <tr key={l.id} style={{borderBottom:'1px solid var(--color-border)'}} title={l.observacoes || ''}>
                          <td style={{padding:'0.3rem 0.5rem',whiteSpace:'nowrap',color:'var(--color-text-muted)'}}>{fmtD(l.data_pagamento)}</td>
                          <td style={{padding:'0.3rem 0.5rem',color:'var(--color-text)'}}>
                            {l.descricao}
                            {l.eh_transferencia_interna && <span style={{marginLeft:'0.4rem',fontSize:'0.64rem',padding:'0 0.35rem',borderRadius:999,background:'rgba(99,102,241,0.15)',color:'#6366f1'}}>↔ interna</span>}
                          </td>
                          <td style={{padding:'0.3rem 0.5rem',textAlign:'center',color:'var(--color-text-muted)'}}>{l.tipo_pagamento === 'dinheiro' ? '💵' : '🏦'}</td>
                          <td style={{padding:'0.3rem 0.5rem',textAlign:'right',fontWeight:600,color:'#10b981'}}>{l.rec ? brl(l.v) : ''}</td>
                          <td style={{padding:'0.3rem 0.5rem',textAlign:'right',fontWeight:600,color:'#ef4444'}}>{!l.rec ? brl(l.v) : ''}</td>
                          <td style={{padding:'0.3rem 0.5rem',textAlign:'right',fontWeight:700,color:l.saldo >= 0 ? 'var(--color-text)' : '#ef4444'}}>{brl(l.saldo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div style={{padding:'0.4rem 1rem',borderTop:'1px solid var(--color-border)',fontSize:'0.7rem',color:'var(--color-text-muted)'}}>
                Só lançamentos pagos. Datas (de/até) substituem o ano. O PDF sai com o filtro aplicado; sem datas, usa o ano selecionado (padrão: ano atual). "↔ interna" = sangria/depósito entre espécie e banco.
              </div>
            </div>
          </div>
        );
      })()}

      {modalSangriaTroncoAberto && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="rounded-xl max-w-md w-full p-6" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-2xl font-bold" style={{color:"var(--color-text)"}}>💰 Sangria - Tronco</h3>
              <button 
                onClick={() => { 
                  setModalSangriaTroncoAberto(false); 
                  setFormSangria({ valor: '', data: new Date().toISOString().split('T')[0], observacao: '' }); 
                }} 
                className="hover: text-2xl font-bold"
              >
                ×
              </button>
            </div>
            
            <div className="border-2 rounded-lg p-4 mb-6" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
              <p className="text-sm font-semibold mb-1">💵 Espécie Disponível</p>
              <p className="text-3xl font-bold">{formatarMoeda(troncoTotalGlobal.especie)}</p>
              <p className="text-xs mt-2">Será transferido para conta bancária</p>
            </div>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Valor *</label>
                <input 
                  type="number" 
                  step="0.01" 
                  value={formSangria.valor} 
                  onChange={(e) => setFormSangria({ ...formSangria, valor: e.target.value })} 
                  className="w-full px-4 py-2 border rounded-lg" style={{background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border-light)',borderRadius:'var(--radius-md)'}} 
                  placeholder="0.00"
                  max={troncoTotalGlobal.especie}
                />
              </div>
              
              <div>
                <label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Data *</label>
                <input 
                  type="date" 
                  value={formSangria.data} 
                  onChange={(e) => setFormSangria({ ...formSangria, data: e.target.value })} 
                  className="w-full px-4 py-2 border rounded-lg" style={{background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border-light)',borderRadius:'var(--radius-md)'}} 
                />
              </div>
              
              <div>
                <label className="block text-sm font-medium mb-2" style={{color:"var(--color-text-muted)"}}>Observação</label>
                <textarea 
                  value={formSangria.observacao} 
                  onChange={(e) => setFormSangria({ ...formSangria, observacao: e.target.value })} 
                  className="w-full px-4 py-2 border rounded-lg" style={{background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border-light)',borderRadius:'var(--radius-md)'}} 
                  rows="2"
                  placeholder="Ex: Depósito em conta - Tronco"
                />
              </div>
            </div>
            
            <div className="flex gap-3 mt-6">
              <button 
                onClick={() => { 
                  setModalSangriaTroncoAberto(false); 
                  setFormSangria({ valor: '', data: new Date().toISOString().split('T')[0], observacao: '' }); 
                }} 
                className="flex-1 px-4 py-3 rounded-lg font-medium transition-colors"
              >
                Cancelar
              </button>
              <button 
                onClick={() => fazerSangriaTronco()} 
                disabled={!formSangria.valor || parseFloat(formSangria.valor) <= 0 || parseFloat(formSangria.valor) > troncoTotalGlobal.especie} 
                className="flex-1 px-4 py-3 bg-emerald-600 text-white rounded-lg font-medium disabled:opacity-50 transition-colors"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Baixa por Adiantamento */}
      {irmaoBaixaAdiant && (
        <ModalBaixaAdiantamento
          irmao={irmaoBaixaAdiant}
          onClose={() => setIrmaoBaixaAdiant(null)}
          onSuccess={carregarLancamentos}
          showSuccess={showSuccess}
          showError={showError}
        />
      )}

      {/* Modal de Compensação */}
      {modalCompensacaoAberto && (
        <ModalCompensacao
          irmao={irmaoCompensacao}
          debitos={debitosIrmao}
          creditos={creditosIrmao}
          onClose={() => {
            setModalCompensacaoAberto(false);
            setIrmaoCompensacao(null);
            setDebitosIrmao([]);
            setCreditosIrmao([]);
          }}
          onSuccess={carregarLancamentos}
          showSuccess={showSuccess}
          showError={showError}
        />
      )}

      {/* COMPONENTE MODAL DE ANÁLISE POR CATEGORIA */}
      <RelatorioFinanceiroSaldo
        isOpen={modalRelatorioAberto}
        onClose={() => setModalRelatorioAberto(false)}
        showError={showError}
        showSuccess={showSuccess}
      />

      {/* MODAL RESUMO FINANCEIRO DOS IRMÃOS */}
      <ModalResumoIrmaos
        isOpen={modalResumoAberto}
        onClose={() => setModalResumoAberto(false)}
      />

      {/* Modal Renegociação */}
      <ModalRenegociacao
        isOpen={modalRenegocAberto}
        onClose={() => setModalRenegocAberto(false)}
        irmaos={irmaos}
        showSuccess={showSuccess}
        showError={showError}
        onConcluido={() => carregarLancamentos()}
      />

      {/* Modal Arco Real */}
      <ArcoReal
        isOpen={modalArcoRealAberto}
        onClose={() => { setModalArcoRealAberto(false); calcularArcoRealTotal(); }}
        showSuccess={showSuccess}
        showError={showError}
      />

      {/* Modal Relatório Movimentação do Irmão */}
      {modalMovAberto && (
        <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:9999,padding:'1rem'}}>
          <div style={{background:'var(--color-surface)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-xl)',width:'100%',maxWidth:'480px',overflow:'hidden',boxShadow:'0 24px 64px rgba(0,0,0,0.3)'}}>
            <div style={{background:'var(--color-accent)',padding:'1rem 1.5rem',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
              <h3 style={{color:'#fff',fontWeight:'800',margin:0,fontSize:'1.05rem'}}>📂 Movimentação do Irmão</h3>
              <button onClick={()=>setModalMovAberto(false)} style={{background:'rgba(255,255,255,0.15)',border:'none',color:'#fff',borderRadius:'50%',width:'2rem',height:'2rem',cursor:'pointer',fontWeight:'700',fontSize:'1.1rem'}}>×</button>
            </div>
            <div style={{padding:'1.25rem',display:'flex',flexDirection:'column',gap:'0.75rem'}}>
              <div>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'0.3rem'}}>
                  <label style={{fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase'}}>Irmão *</label>
                  <button
                    type="button"
                    onClick={() => { setMostrarInativosMovimentacao(v => !v); setMovForm(f => ({ ...f, irmaoId: '' })); }}
                    style={{
                      display:'flex',alignItems:'center',gap:'0.35rem',
                      padding:'0.2rem 0.6rem',borderRadius:'999px',fontSize:'0.7rem',fontWeight:'700',
                      cursor:'pointer',border:'1px solid',
                      background: mostrarInativosMovimentacao ? 'rgba(239,68,68,0.12)' : 'var(--color-surface-2)',
                      color: mostrarInativosMovimentacao ? '#ef4444' : 'var(--color-text-muted)',
                      borderColor: mostrarInativosMovimentacao ? 'rgba(239,68,68,0.4)' : 'var(--color-border)',
                    }}
                  >
                    {mostrarInativosMovimentacao ? '🔴 Inativos' : '⚪ Só Ativos'}
                  </button>
                </div>
                <select value={movForm.irmaoId} onChange={e=>setMovForm(f=>({...f,irmaoId:e.target.value}))}
                  style={{background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.75rem',fontSize:'0.875rem',width:'100%'}}>
                  <option value="">-- Selecionar irmão --</option>
                  {!mostrarInativosMovimentacao ? (
                    irmaos
                      .sort((a,b)=>a.nome.localeCompare(b.nome))
                      .map(i => (
                        <option key={i.id} value={i.id}>{i.nome}{i.eh_profano ? ' (Profano)' : ''}</option>
                      ))
                  ) : (
                    <>
                      <optgroup label="── Inativos ──">
                        {todosIrmaosCompleto
                          .filter(i => {
                            const situacaoNormal = i.situacao === 'regular' || i.situacao === 'licenciado';
                            if (situacaoNormal) return false; // já aparece no grupo de ativos
                            const temRegistro = idsIrmaosComRegistro.has(i.id);
                            if (temRegistro) return true; // tem histórico com a Loja
                            // Sem nenhum registro: só entra se marcou Certidão Negativa
                            return mostrarSemRegistros;
                          })
                          .sort((a,b)=>a.nome.localeCompare(b.nome))
                          .map(i => (
                            <option key={i.id} value={i.id}>{i.nome} ({i.situacao})</option>
                          ))}
                      </optgroup>
                      <optgroup label="── Ativos / Licenciados ──">
                        {irmaos
                          .sort((a,b)=>a.nome.localeCompare(b.nome))
                          .map(i => (
                            <option key={i.id} value={i.id}>{i.nome}{i.eh_profano ? ' (Profano)' : ''}</option>
                          ))}
                      </optgroup>
                    </>
                  )}
                </select>
              </div>
              {mostrarInativosMovimentacao && (
                <label style={{display:'flex',alignItems:'center',gap:'0.5rem',fontSize:'0.78rem',color:'var(--color-text-muted)',cursor:'pointer'}}>
                  <input type="checkbox" checked={mostrarSemRegistros} onChange={e=>setMostrarSemRegistros(e.target.checked)} />
                  Mostrar também quem não tem nenhum registro (Certidão Negativa)
                </label>
              )}
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'0.75rem'}}>
                <div>
                  <label style={{display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',marginBottom:'0.3rem'}}>Data Início *</label>
                  <input type="date" value={movForm.dataInicio} onChange={e=>setMovForm(f=>({...f,dataInicio:e.target.value}))}
                    style={{background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.75rem',fontSize:'0.875rem',width:'100%'}} />
                </div>
                <div>
                  <label style={{display:'block',fontSize:'0.72rem',fontWeight:'700',color:'var(--color-text-muted)',textTransform:'uppercase',marginBottom:'0.3rem'}}>Data Fim *</label>
                  <input type="date" value={movForm.dataFim} onChange={e=>setMovForm(f=>({...f,dataFim:e.target.value}))}
                    style={{background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',padding:'0.5rem 0.75rem',fontSize:'0.875rem',width:'100%'}} />
                </div>
              </div>
            </div>
            <div style={{padding:'1rem 1.25rem',borderTop:'1px solid var(--color-border)',display:'flex',gap:'0.5rem'}}>
              <button onClick={()=>setModalMovAberto(false)}
                style={{flex:1,padding:'0.6rem',background:'var(--color-surface-2)',color:'var(--color-text)',border:'1px solid var(--color-border)',borderRadius:'var(--radius-lg)',fontWeight:'600',cursor:'pointer'}}>
                Cancelar
              </button>
              <button onClick={gerarRelatorioMovimentacaoWrapper}
                style={{flex:2,padding:'0.6rem',background:'var(--color-accent)',color:'#fff',border:'none',borderRadius:'var(--radius-lg)',fontWeight:'700',cursor:'pointer'}}>
                📂 Gerar Relatório
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Avisos no canto inferior direito — empilhados, nunca sobrepostos:
          Obrigações em cima, Parcelas de Empréstimo embaixo */}
      {obrigacoesAviso.length > 0 && !avisoObrigFechado && (
        <div style={{position:'fixed',right:'1rem',zIndex:41,width:'320px',maxWidth:'calc(100vw - 2rem)',
          bottom: (parcelasAviso.length > 0 && !avisoFechado) ? 'calc(1rem + 300px)' : '1rem',
          background:'var(--color-surface)',border:'1px solid rgba(14,165,233,0.5)',borderRadius:'var(--radius-lg)',
          boxShadow:'0 12px 32px rgba(0,0,0,0.35)',overflow:'hidden'}}>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'0.5rem',padding:'0.6rem 0.8rem',borderBottom:'1px solid var(--color-border)'}}>
            <strong style={{fontSize:'0.85rem',color:'#0ea5e9'}}>🧾 Obrigações ({obrigacoesAviso.length})</strong>
            <button type="button" onClick={() => setAvisoObrigFechado(true)}
              style={{background:'transparent',border:'none',color:'var(--color-text-muted)',fontSize:'1.1rem',cursor:'pointer',lineHeight:1}}>✕</button>
          </div>
          <div style={{maxHeight:'200px',overflowY:'auto',padding:'0.5rem 0.8rem'}}>
            {obrigacoesAviso.slice(0, 6).map(o => (
              <div key={`${o.id}-${o.competencia}`} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'0.5rem',padding:'0.4rem 0',borderBottom:'1px solid var(--color-border)'}}>
                <div style={{minWidth:0}}>
                  <p style={{margin:0,fontSize:'0.8rem',fontWeight:700,color:'var(--color-text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{o.nome}</p>
                  <p style={{margin:0,fontSize:'0.72rem',color:'var(--color-text-muted)'}}>
                    Vence: {String(o.vencimento).split('-').reverse().join('/')}
                  </p>
                </div>
                <span style={{flexShrink:0,fontSize:'0.68rem',fontWeight:700,padding:'0.1rem 0.5rem',borderRadius:'999px',
                  color: o.vencida ? '#ef4444' : '#0ea5e9', border:`1px solid ${o.vencida ? 'rgba(239,68,68,0.5)' : 'rgba(14,165,233,0.5)'}`}}>
                  {o.vencida ? `Atrasado ${Math.abs(o.dias)}d` : o.dias === 0 ? 'Vence hoje' : `Em ${o.dias}d`}
                </span>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setAvisoObrigFechado(true)}
            style={{width:'100%',padding:'0.55rem',background:'#0ea5e9',color:'#fff',border:'none',fontWeight:800,fontSize:'0.8rem',cursor:'pointer'}}>
            Ver Obrigações
          </button>
        </div>
      )}

      {parcelasAviso.length > 0 && !avisoFechado && (
        <div style={{position:'fixed',right:'1rem',bottom:'1rem',zIndex:40,width:'320px',maxWidth:'calc(100vw - 2rem)',
          background:'var(--color-surface)',border:'1px solid rgba(245,158,11,0.5)',borderRadius:'var(--radius-lg)',
          boxShadow:'0 12px 32px rgba(0,0,0,0.35)',overflow:'hidden'}}>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'0.5rem',padding:'0.6rem 0.8rem',borderBottom:'1px solid var(--color-border)'}}>
            <strong style={{fontSize:'0.85rem',color:'#f59e0b'}}>⏰ Parcelas de Empréstimo ({parcelasAviso.length})</strong>
            <button type="button" onClick={() => setAvisoFechado(true)}
              style={{background:'transparent',border:'none',color:'var(--color-text-muted)',fontSize:'1.1rem',cursor:'pointer',lineHeight:1}}>✕</button>
          </div>
          <div style={{maxHeight:'220px',overflowY:'auto',padding:'0.5rem 0.8rem'}}>
            {parcelasAviso.slice(0, 6).map(p => {
              const dias = Math.round((new Date(String(p.data_vencimento).substring(0,10)) - new Date(new Date().toISOString().split('T')[0])) / 86400000);
              return (
                <div key={p.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'0.5rem',padding:'0.4rem 0',borderBottom:'1px solid var(--color-border)'}}>
                  <div style={{minWidth:0}}>
                    <p style={{margin:0,fontSize:'0.8rem',fontWeight:700,color:'var(--color-text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                      {p.operacoes_credito_debito?.entidade_nome || 'Operação'}
                    </p>
                    <p style={{margin:0,fontSize:'0.72rem',color:'var(--color-text-muted)'}}>
                      Vence: {String(p.data_vencimento).substring(0,10).split('-').reverse().join('/')} · R$ {(p.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                  <span style={{flexShrink:0,fontSize:'0.68rem',fontWeight:700,padding:'0.1rem 0.5rem',borderRadius:'999px',
                    color: p.vencida ? '#ef4444' : '#f59e0b', border:`1px solid ${p.vencida ? 'rgba(239,68,68,0.5)' : 'rgba(245,158,11,0.5)'}`}}>
                    {p.vencida ? `Atrasado ${Math.abs(dias)}d` : dias === 0 ? 'Vence hoje' : `Em ${dias}d`}
                  </span>
                </div>
              );
            })}
          </div>
          <button type="button" onClick={() => { window.location.hash = ''; setAvisoFechado(true); }}
            style={{width:'100%',padding:'0.55rem',background:'#f59e0b',color:'#1f2937',border:'none',fontWeight:800,fontSize:'0.8rem',cursor:'pointer'}}>
            Ver Crédito/Débito
          </button>
        </div>
      )}
    </div>
  );
}
