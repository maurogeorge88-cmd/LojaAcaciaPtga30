import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient';
import CampoNomeVisitante from './irmaos/CampoNomeVisitante';
import { nomeCurto } from '../utils/calcularAptidaoVoto';

// Função auxiliar para calcular idade
const calcularIdade = (dataNascimento) => {
  if (!dataNascimento) return null;
  const hoje = new Date();
  const nascimento = new Date(dataNascimento);
  let idade = hoje.getFullYear() - nascimento.getFullYear();
  const mes = hoje.getMonth() - nascimento.getMonth();
  if (mes < 0 || (mes === 0 && hoje.getDate() < nascimento.getDate())) {
    idade--;
  }
  return idade;
};

export default function RegistroPresenca({ sessaoId, onVoltar, mobile = false }) {
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [sessao, setSessao] = useState(null);
  const [irmaosElegiveis, setIrmaosElegiveis] = useState([]);
  const [presencas, setPresencas] = useState({});
  const [justificativas, setJustificativas] = useState({});
  const [mensagem, setMensagem] = useState({ tipo: '', texto: '' });
  const [busca, setBusca] = useState('');
  const [visitantes, setVisitantes] = useState([]);
  const [visitanteForm, setVisitanteForm] = useState({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '' });
  const [visitanteEditandoId, setVisitanteEditandoId] = useState(null);
  // Celular: filtro da lista, janela de motivo, janelas de visitante e confirmação do "Todos"
  const [filtroM, setFiltroM] = useState('todos');
  const [motivoDe, setMotivoDe] = useState(null);
  const [visitanteSheet, setVisitanteSheet] = useState(false);
  const [visitanteAcoes, setVisitanteAcoes] = useState(null);
  const [confirmarExcluirVis, setConfirmarExcluirVis] = useState(false);
  const [confirmarTodos, setConfirmarTodos] = useState(false);
  // Lojas cadastradas (evita a mesma Loja gravada de várias formas)
  const [lojasVisitantes, setLojasVisitantes] = useState([]);
  useEffect(() => {
    supabase.from('lojas_visitantes').select('*').eq('ativa', true)
      .order('eh_potencia', { ascending: false }).order('nome')
      .then(({ data }) => setLojasVisitantes(data || []));
  }, []);
  // Irmãos cadastrados nas outras Lojas (sugestão ao lançar visitante)
  const [irmaosLojas, setIrmaosLojas] = useState([]);
  const carregarIrmaosLojas = () => supabase.from('irmaos_lojas').select('*').eq('ativo', true).order('nome')
    .then(({ data }) => setIrmaosLojas(data || []));
  useEffect(() => { carregarIrmaosLojas(); }, []);

  // Irmãos que a pessoa marcou/desmarcou (ou justificou) NESTA tela e ainda não salvou.
  // Só esses são gravados no Salvar; os demais ficam como estão no banco
  // (ex.: presença confirmada pelo link/QR enquanto a tela estava aberta).
  const alterados = useRef(new Set());
  const salvandoRef = useRef(false);

  // Aplica as presenças vindas do banco, sem perder o que foi alterado na tela
  const aplicarPresencasDoBanco = (linhas) => {
    const pres = {};
    const just = {};
    (linhas || []).forEach(p => {
      pres[p.membro_id] = p.presente;
      if (p.justificativa) just[p.membro_id] = p.justificativa;
    });
    setPresencas(prev => {
      const novo = { ...pres };
      alterados.current.forEach(id => { if (id in prev) novo[id] = prev[id]; else delete novo[id]; });
      return novo;
    });
    setJustificativas(prev => {
      const novo = { ...just };
      alterados.current.forEach(id => { if (id in prev) novo[id] = prev[id]; else delete novo[id]; });
      return novo;
    });
  };

  // Atualiza as presenças sozinha (quem confirma pelo link/QR aparece marcado)
  const sincronizarPresencas = async () => {
    if (salvandoRef.current) return;
    const { data, error } = await supabase
      .from('registros_presenca')
      .select('membro_id, presente, justificativa')
      .eq('sessao_id', sessaoId);
    if (error || salvandoRef.current) return;
    aplicarPresencasDoBanco(data);
  };

  useEffect(() => {
    if (sessaoId) {
      alterados.current = new Set();
      carregarDados();
    }
  }, [sessaoId]);

  useEffect(() => {
    if (!sessaoId) return undefined;
    const t = setInterval(() => { if (!document.hidden) sincronizarPresencas(); }, 6000);
    return () => clearInterval(t);
  }, [sessaoId]);

  const carregarDados = async () => {
    try {
      setLoading(true);

      // Buscar dados da sessão
      const { data: sessaoData, error: sessaoError } = await supabase
        .from('sessoes_presenca')
        .select(`
          *,
          graus_sessao:grau_sessao_id (
            id,
            nome,
            grau_minimo_requerido
          ),
          classificacoes_sessao:classificacao_id (
            nome
          )
        `)
        .eq('id', sessaoId)
        .single();

      if (sessaoError) throw sessaoError;
      setSessao(sessaoData);

      // Buscar histórico de situações (licenças, desligamentos, etc)
      const { data: historicoSituacoes } = await supabase
        .from('historico_situacoes')
        .select('*')
        .in('status', ['ativa', 'vencida']);

      // Buscar irmãos elegíveis DIRETO da tabela (sem usar função RPC)
      const grauMinimoRaw = sessaoData.graus_sessao?.grau_minimo_requerido;
      const grauMinimo = grauMinimoRaw ? parseInt(grauMinimoRaw) : 1;
      
      console.log('  - grau_minimo_requerido (raw):', grauMinimoRaw, typeof grauMinimoRaw);
      console.log('  - grauMinimo (convertido):', grauMinimo, typeof grauMinimo);
      console.log('  - sessaoData:', sessaoData);
      
      // Buscar todos os irmãos ativos (SEM filtro de grau na query)
      const { data: irmaosData, error: irmaosError } = await supabase
        .from('irmaos')
        .select('id, nome, cim, foto_url, situacao, data_nascimento, data_iniciacao, data_elevacao, data_exaltacao, mestre_instalado, data_instalacao, data_licenca, data_desligamento, data_falecimento, data_ingresso_loja')
        .eq('status', 'ativo')
        .order('nome');

      console.log('DEBUG - Sessão:', sessaoData);
      console.log('DEBUG - Irmãos retornados:', irmaosData);
      console.log('DEBUG - Erro ao buscar irmãos:', irmaosError);

      if (irmaosError) {
        console.error('Erro ao buscar irmãos:', irmaosError);
        throw irmaosError;
      }

      // Aplicar lógica de filtro por datas (ingresso/falecimento/desligamento)
      const dataSessao = new Date(sessaoData.data_sessao + 'T00:00:00');
      const hoje = new Date();
      hoje.setHours(0, 0, 0, 0);
      const sessaoPassada = dataSessao < hoje;
      
      const irmaosFiltrados = irmaosData?.filter(i => {
        // FILTRO 0: SITUAÇÕES QUE NÃO PODEM REGISTRAR PRESENÇA
        // Para sessões FUTURAS ou HOJE: excluir situações problemáticas
        // Para sessões PASSADAS: permitir todos (histórico), exceto falecidos antes da sessão
        if (!sessaoPassada) {
          const situacoesExcluidas = ['irregular', 'suspenso', 'ex-ofício', 'ex-oficio', 'desligado', 'excluído', 'excluido'];
          if (i.situacao && situacoesExcluidas.includes(i.situacao.toLowerCase())) {
            return false; // Não aparece para registro de presença futura
          }
        }
        
        // FILTRO 1: INGRESSO NA LOJA - só aparece se sessão for DEPOIS do ingresso
        // Prioridade: data_ingresso_loja > data_iniciacao
        const dataIngresso = i.data_ingresso_loja ? new Date(i.data_ingresso_loja + 'T00:00:00') : null;
        const dataIniciacao = i.data_iniciacao ? new Date(i.data_iniciacao + 'T00:00:00') : null;
        const dataInicio = dataIngresso || dataIniciacao;
        
        if (dataInicio && dataSessao < dataInicio) {
          return false; // Sessão antes do ingresso na loja
        }
        
        // FILTRO: Situações bloqueadoras na data da sessão
        // APENAS: desligamento, irregular, suspenso, excluído (NÃO licença)
        const situacaoBloqueadora = historicoSituacoes?.find(sit => {
          if (sit.membro_id !== i.id) return false;
          
          // Verificar se é situação bloqueadora (licença NÃO bloqueia)
          const tipoSituacao = sit.tipo_situacao?.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const situacoesQueExcluem = ['desligado', 'desligamento', 'irregular', 'suspenso', 'excluido', 'ex-oficio'];
          
          if (!situacoesQueExcluem.includes(tipoSituacao)) return false;
          
          const dataInicio = new Date(sit.data_inicio + 'T00:00:00');
          
          // Sessão antes da situação começar - está OK
          if (dataSessao < dataInicio) return false;
          
          // Se tem data_fim, verificar se sessão está dentro do período
          if (sit.data_fim) {
            const dataFim = new Date(sit.data_fim + 'T00:00:00');
            return dataSessao >= dataInicio && dataSessao <= dataFim;
          }
          
          // Sem data_fim (indefinida) - se já começou, bloqueia
          return dataSessao >= dataInicio;
        });
        
        if (situacaoBloqueadora) {
          return false; // Situação bloqueadora ativa na data da sessão
        }
        
        // FILTRO: FALECIDO - só aparece se sessão foi ANTES OU NO DIA do falecimento
        if (i.data_falecimento) {
          const dataFalecimento = new Date(i.data_falecimento + 'T00:00:00');
          return dataSessao <= dataFalecimento; // <= para incluir o dia do falecimento
        }
        
        // FILTRO: Grau mínimo NA DATA DA SESSÃO
        if (grauMinimo === 2) {
          // Sessão de Companheiro: já era Companheiro na data?
          if (!i.data_elevacao) return false;
          const dataElevacao = new Date(i.data_elevacao + 'T00:00:00');
          return dataSessao >= dataElevacao;
        } else if (grauMinimo === 3) {
          // Sessão de Mestre: já era Mestre na data?
          if (!i.data_exaltacao) return false;
          const dataExaltacao = new Date(i.data_exaltacao + 'T00:00:00');
          return dataSessao >= dataExaltacao;
        }
        
        // Outros aparecem (incluindo licenças/desligamentos TEMPORÁRIOS com data_fim)
        return true;
      }) || [];

      // Mapear para formato esperado com grau calculado NA DATA DA SESSÃO
      const irmaos = irmaosFiltrados.map(i => {
        let grau_atual = 'Não Iniciado';
        
        // Calcular grau que o irmão tinha NA DATA DA SESSÃO
        if (i.data_iniciacao && dataSessao >= new Date(i.data_iniciacao + 'T00:00:00')) {
          grau_atual = 'Aprendiz';
          
          if (i.data_elevacao && dataSessao >= new Date(i.data_elevacao + 'T00:00:00')) {
            grau_atual = 'Companheiro';
            
            if (i.data_exaltacao && dataSessao >= new Date(i.data_exaltacao + 'T00:00:00')) {
              grau_atual = 'Mestre';
              
              if (i.mestre_instalado) {
                // Se tem data de instalação, verifica se já era instalado na data
                if (i.data_instalacao) {
                  if (dataSessao >= new Date(i.data_instalacao + 'T00:00:00')) {
                    grau_atual = 'Mestre Instalado';
                  }
                } else {
                  // Sem data de instalação, considera Mestre Instalado
                  grau_atual = 'Mestre Instalado';
                }
              }
            }
          }
        }
        
        return {
          membro_id: i.id,
          nome_completo: i.nome,
          cim: i.cim,
          grau_atual,
          foto_url: i.foto_url,
          situacao: i.situacao,
          data_nascimento: i.data_nascimento,
          data_licenca: i.data_licenca
        };
      });

      // Adicionar idade e verificar situação na data da sessão
      const irmaosComIdade = irmaos.map(irmao => {
        const idade = irmao.data_nascimento ? calcularIdade(irmao.data_nascimento) : null;
        
        // Verificar se tem situação ativa na data da sessão (licença, desligamento, etc)
        const situacaoNaData = historicoSituacoes?.find(sit => 
          sit.membro_id === irmao.membro_id &&
          dataSessao >= new Date(sit.data_inicio + 'T00:00:00') &&
          (sit.data_fim === null || dataSessao <= new Date(sit.data_fim + 'T00:00:00'))
        );
        
        return {
          ...irmao,
          idade,
          tem_prerrogativa: idade >= 70,
          esta_licenciado_efetivo: situacaoNaData?.tipo_situacao === 'licenca',
          situacao_na_data: situacaoNaData // guardar para usar depois
        };
      });

      setIrmaosElegiveis(irmaosComIdade);

      // Buscar presenças já registradas (se houver)
      const { data: presencasExistentes, error: presencasError } = await supabase
        .from('registros_presenca')
        .select('*')
        .eq('sessao_id', sessaoId);

      if (presencasError) throw presencasError;

      // Preencher estado de presenças e justificativas (mantém o que foi alterado na tela)
      aplicarPresencasDoBanco(presencasExistentes);

      // Carregar visitantes
      const { data: visitantesData } = await supabase
        .from('visitantes_sessao')
        .select('*')
        .eq('sessao_id', sessaoId)
        .order('created_at', { ascending: false });
      setVisitantes(visitantesData || []);

    } catch (error) {
      console.error('Erro ao carregar dados:', error);
      setMensagem({
        tipo: 'erro',
        texto: 'Erro ao carregar dados da sessão.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handlePresencaChange = (membroId, presente) => {
    alterados.current.add(String(membroId));
    setPresencas(prev => ({
      ...prev,
      [membroId]: presente
    }));

    // Se marcar como presente, limpar justificativa
    if (presente && justificativas[membroId]) {
      const novasJustificativas = { ...justificativas };
      delete novasJustificativas[membroId];
      setJustificativas(novasJustificativas);
    }
  };

  const handleJustificativaChange = (membroId, texto) => {
    alterados.current.add(String(membroId));
    setJustificativas(prev => ({
      ...prev,
      [membroId]: texto
    }));
  };

  const marcarTodosPresentes = () => {
    const todasPresencas = {};
    irmaosElegiveis.forEach(irmao => {
      todasPresencas[irmao.membro_id] = true;
      alterados.current.add(String(irmao.membro_id));
    });
    setPresencas(todasPresencas);
    setJustificativas({});
  };

  const desmarcarTodos = () => {
    irmaosElegiveis.forEach(irmao => alterados.current.add(String(irmao.membro_id)));
    setPresencas({});
    setJustificativas({});
  };

  // Nome da Loja: usa o cadastro atual quando houver vínculo, senão o texto gravado.
  // Assim, corrigir a Loja em "Lojas Visitantes" reflete em todas as visitas.
  const nomeLojaDe = (v) => {
    const l = lojasVisitantes.find(x => String(x.id) === String(v.loja_id));
    return l ? `${l.eh_potencia ? '' : `${l.prefixo || 'ARLS'} `}${l.nome}` : (v.nome_loja || '');
  };
  const cidadeDe = (v) => {
    const l = lojasVisitantes.find(x => String(x.id) === String(v.loja_id));
    return l ? l.oriente : (v.cidade || '');
  };

  const adicionarVisitante = async () => {
    // Antes saía em silêncio quando faltava algum campo (parecia que "não salvava")
    const faltando = [];
    if (!String(visitanteForm.nome_visitante || '').trim()) faltando.push('nome do visitante');
    if (!String(visitanteForm.nome_loja || '').trim()) faltando.push('Loja (selecione na lista)');
    if (!String(visitanteForm.cidade || '').trim()) faltando.push('cidade');
    if (faltando.length) {
      setMensagem({ tipo: 'erro', texto: `⚠️ Preencha: ${faltando.join(', ')}.` });
      return;
    }

    const payloadVisitante = {
      nome_visitante: visitanteForm.nome_visitante,
      nome_loja: visitanteForm.nome_loja,
      cidade: visitanteForm.cidade,
      loja_id: visitanteForm.loja_id || null,
      eh_autoridade: visitanteForm.eh_autoridade,
      cargo_autoridade: visitanteForm.eh_autoridade ? (visitanteForm.cargo_autoridade || '').trim() : null,
    };

    if (visitanteEditandoId) {
      // Modo edição: atualiza o registro existente.
      // IMPORTANTE: .select() no final força o Supabase a devolver a(s)
      // linha(s) alterada(s). Sem isso, um UPDATE bloqueado por RLS
      // "funciona" (sem erro) mas altera 0 linhas — e passaria despercebido.
      const { data, error } = await supabase
        .from('visitantes_sessao')
        .update(payloadVisitante)
        .eq('id', visitanteEditandoId)
        .select();

      if (error) {
        console.error('Erro ao atualizar visitante:', error);
        setMensagem({ tipo: 'erro', texto: `❌ Erro ao atualizar visitante: ${error.message || error.details || 'erro desconhecido'}` });
        return;
      }

      if (!data || data.length === 0) {
        console.error('Update de visitante retornou 0 linhas — provável bloqueio de RLS.', { visitanteEditandoId });
        setMensagem({ tipo: 'erro', texto: '❌ A edição não foi salva: nenhuma linha foi alterada no banco (provável falta de permissão/RLS na tabela visitantes_sessao para UPDATE). Fale com o administrador do sistema.' });
        return;
      }

      // Atualiza a lista na hora com a linha que o banco devolveu (não espera o recarregamento)
      setVisitantes(prev => prev.map(v => (String(v.id) === String(visitanteEditandoId) ? { ...v, ...data[0] } : v)));
      carregarDados();
      setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '', loja_id: null });
      setVisitanteEditandoId(null);
      setMensagem({ tipo: 'sucesso', texto: '✅ Visitante atualizado com sucesso!' });
      return true;
    }

    const { data, error } = await supabase
      .from('visitantes_sessao')
      .insert([{ sessao_id: sessaoId, ...payloadVisitante }])
      .select();

    if (error) {
      console.error('Erro ao adicionar visitante:', error);
      setMensagem({ tipo: 'erro', texto: `❌ Erro ao adicionar visitante: ${error.message || error.details || 'erro desconhecido'}` });
      return;
    }

    if (!data || data.length === 0) {
      setMensagem({ tipo: 'erro', texto: '❌ O visitante não foi gravado: nenhuma linha inserida (provável falta de permissão/RLS).' });
      return;
    }

    // Irmão novo de uma Loja → entra no cadastro da Loja (nas próximas visitas já aparece sozinho)
    try {
      const lojaSel = lojasVisitantes.find(l => String(l.id) === String(payloadVisitante.loja_id));
      const nomeLimpo = String(payloadVisitante.nome_visitante || '').trim();
      if (lojaSel && !lojaSel.eh_potencia && !payloadVisitante.eh_autoridade && nomeLimpo) {
        const jaTem = irmaosLojas.some(i => String(i.loja_id) === String(lojaSel.id) && i.nome.trim().toLowerCase() === nomeLimpo.toLowerCase());
        if (!jaTem) { await supabase.from('irmaos_lojas').insert([{ loja_id: lojaSel.id, nome: nomeLimpo }]); carregarIrmaosLojas(); }
      }
    } catch (e) { /* cadastro do irmão é opcional; a visita já foi gravada */ }

    setMensagem({ tipo: 'sucesso', texto: '✅ Visitante adicionado!' });
    setVisitantes(prev => [data[0], ...prev]);   // aparece na hora
    carregarDados();
    setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '', loja_id: null });
    return true;
  };

  const editarVisitante = (v) => {
    setVisitanteForm({
      nome_visitante: v.nome_visitante,
      nome_loja: nomeLojaDe(v),
      cidade: cidadeDe(v),
      loja_id: v.loja_id || null,
      eh_autoridade: v.eh_autoridade || false,
      cargo_autoridade: v.cargo_autoridade || '',
    });
    setVisitanteEditandoId(v.id);
  };

  const cancelarEdicaoVisitante = () => {
    setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '', loja_id: null });
    setVisitanteEditandoId(null);
  };

  const excluirVisitante = async (id) => {
    const { data, error } = await supabase
      .from('visitantes_sessao')
      .delete()
      .eq('id', id)
      .select();
    
    if (error) {
      console.error('Erro ao excluir visitante:', error);
      setMensagem({ tipo: 'erro', texto: `❌ Erro ao excluir visitante: ${error.message || error.details || 'erro desconhecido'}` });
      return;
    }

    if (!data || data.length === 0) {
      setMensagem({ tipo: 'erro', texto: '❌ A exclusão não foi aplicada: nenhuma linha foi removida (provável falta de permissão/RLS).' });
      return;
    }

    carregarDados();
    if (visitanteEditandoId === id) {
      setVisitanteForm({ nome_visitante: '', nome_loja: '', cidade: '', eh_autoridade: false, cargo_autoridade: '', loja_id: null });
      setVisitanteEditandoId(null);
    }
  };

  const handleSalvar = async () => {
    try {
      setSalvando(true);
      salvandoRef.current = true;
      setMensagem({ tipo: '', texto: '' });

      // Buscar ID do usuário logado (só para verificar permissão)
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Usuário não autenticado');

      // Reler o banco logo antes de salvar: quem já tem registro e NÃO foi
      // alterado nesta tela fica como está (não sobrescreve presença do link/QR)
      const { data: atuais, error: atuaisError } = await supabase
        .from('registros_presenca')
        .select('membro_id')
        .eq('sessao_id', sessaoId);
      if (atuaisError) throw atuaisError;
      const jaNoBanco = new Set((atuais || []).map(r => String(r.membro_id)));

      // Preparar registros de presença (SEM registrado_por): só os alterados
      // nesta tela + os que ainda não têm registro nenhum nesta sessão
      const montar = (irmaoElegivel) => ({
        sessao_id: sessaoId,
        membro_id: irmaoElegivel.membro_id,
        presente: presencas[irmaoElegivel.membro_id] || false,
        justificativa: (!presencas[irmaoElegivel.membro_id] && justificativas[irmaoElegivel.membro_id]) 
          ? justificativas[irmaoElegivel.membro_id] 
          : null
      });
      const alteradosNaTela = irmaosElegiveis
        .filter(i => alterados.current.has(String(i.membro_id)))
        .map(montar);
      const semRegistro = irmaosElegiveis
        .filter(i => !alterados.current.has(String(i.membro_id)) && !jaNoBanco.has(String(i.membro_id)))
        .map(montar);

      // Alterados na tela: UPSERT (inserir ou atualizar) — a decisão da pessoa vale
      if (alteradosNaTela.length) {
        const { error: upsertError } = await supabase
          .from('registros_presenca')
          .upsert(alteradosNaTela, {
            onConflict: 'sessao_id,membro_id',
            ignoreDuplicates: false
          });

        if (upsertError) throw upsertError;
      }

      // Sem registro ainda: só INSERE; se o irmão confirmou pelo link nesse
      // meio-tempo, a linha dele já existe e é mantida (ignoreDuplicates)
      if (semRegistro.length) {
        const { error: insertError } = await supabase
          .from('registros_presenca')
          .upsert(semRegistro, {
            onConflict: 'sessao_id,membro_id',
            ignoreDuplicates: true
          });

        if (insertError) throw insertError;
      }

      // Gravado: a partir daqui, vale o que está no banco
      alterados.current = new Set();

      setMensagem({
        tipo: 'sucesso',
        texto: 'Presenças salvas com sucesso!'
      });

      // Recarregar dados
      setTimeout(() => {
        carregarDados();
      }, 1500);

    } catch (error) {
      console.error('Erro ao salvar presenças:', error);
      setMensagem({
        tipo: 'erro',
        texto: error.message || 'Erro ao salvar presenças. Tente novamente.'
      });
    } finally {
      salvandoRef.current = false;
      setSalvando(false);
    }
  };

  // Filtrar irmãos pela busca
  const irmaosFiltrados = irmaosElegiveis.filter(irmao =>
    irmao.nome_completo?.toLowerCase().includes(busca.toLowerCase())
  );

  // Estatísticas
  const totalIrmaos = irmaosElegiveis.length;
  const totalPresentes = Object.values(presencas).filter(p => p === true).length;
  const totalAusentes = totalIrmaos - totalPresentes;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 mx-auto" style={{borderColor:"var(--color-accent)"}}></div>
          <p style={{marginTop:"1rem",color:"var(--color-text-muted)"}}>Carregando dados da sessão...</p>
        </div>
      </div>
    );
  }

  if (!sessao) {
    return (
      <div style={{background:"rgba(239,68,68,0.08)",border:"1px solid rgba(239,68,68,0.3)",borderRadius:"var(--radius-lg)",padding:"1.5rem",textAlign:"center"}}>
        <p style={{color:"#ef4444"}}>Sessão não encontrada.</p>
        <button
          onClick={onVoltar}
          style={{marginTop:"1rem",padding:"0.5rem 1rem",background:"var(--color-accent)",color:"#fff",border:"none",borderRadius:"var(--radius-md)",cursor:"pointer",fontWeight:"600"}}
        >
          Voltar
        </button>
      </div>
    );
  }

  // ═══════════════ Versão celular (Opção A: lista limpa + visitantes em cartões) ═══════════════
  if (mobile) {
    const OURO = '#c9a84c';
    const COR_GRAU = { 'Mestre Instalado': OURO, 'Mestre': '#3b82f6', 'Companheiro': '#8b5cf6', 'Aprendiz': '#10b981' };
    const MOTIVOS = [['🤒', 'Saúde'], ['✈️', 'Viagem'], ['💼', 'Trabalho'], ['👪', 'Família']];
    const iniciais = (n) => { const p = String(n || '').trim().split(/\s+/); return ((p[0] || '')[0] || '') + (p.length > 1 ? p[p.length - 1][0] : ''); };
    const temMotivo = (id) => String(justificativas[id] || '').trim() !== '';
    const semMotivo = irmaosElegiveis.filter(i => !presencas[i.membro_id] && !temMotivo(i.membro_id)).length;
    const listaM = irmaosFiltrados.filter(i => {
      const p = !!presencas[i.membro_id];
      if (filtroM === 'presentes') return p;
      if (filtroM === 'ausentes') return !p;
      if (filtroM === 'semmotivo') return !p && !temMotivo(i.membro_id);
      return true;
    });
    const pct = totalIrmaos ? Math.round((totalPresentes / totalIrmaos) * 100) : 0;
    const dataS = new Date(sessao.data_sessao + 'T00:00:00');
    const diaSem = dataS.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const dataCurta = `${diaSem.charAt(0).toUpperCase()}${diaSem.slice(1)} ${dataS.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
    const irmaoMotivo = motivoDe != null ? irmaosElegiveis.find(i => String(i.membro_id) === String(motivoDe)) : null;

    // Campos de 16px: o iPhone não dá zoom ao tocar
    const campo = { width: '100%', height: '3rem', padding: '0 0.9rem', borderRadius: 12, background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border-light)', fontSize: 16, outline: 'none', boxSizing: 'border-box' };
    const overlay = { position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'flex-end' };
    const sheet = { width: '100%', maxHeight: '88vh', overflowY: 'auto', background: 'var(--color-surface)', borderRadius: '22px 22px 0 0', padding: '0.6rem 1.1rem', paddingBottom: 'calc(1.2rem + env(safe-area-inset-bottom, 0px))', boxShadow: '0 -6px 24px rgba(0,0,0,0.4)', boxSizing: 'border-box' };
    const alca = <div style={{ width: 40, height: 5, borderRadius: 3, background: 'var(--color-surface-3)', margin: '0 auto 0.9rem' }} />;
    const btnOuro = { flex: 1, height: '3.1rem', borderRadius: 12, border: 'none', background: OURO, color: '#1e293b', fontWeight: 800, fontSize: 16, cursor: 'pointer' };
    const btnLinha = { flex: 1, height: '3.1rem', borderRadius: 12, background: 'transparent', border: '1px solid var(--color-border-light)', color: 'var(--color-text)', fontWeight: 600, fontSize: 16, cursor: 'pointer' };

    const avatar = (irmao, ativo) => {
      const c = COR_GRAU[irmao.grau_atual] || '#64748b';
      return irmao.foto_url
        ? <img src={irmao.foto_url} alt="" style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: `2px solid ${c}`, opacity: ativo ? 1 : 0.6 }} />
        : <div style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 15, color: c, background: `${c}${ativo ? '33' : '1f'}`, border: `2px solid ${c}${ativo ? '' : '66'}` }}>{iniciais(irmao.nome_completo).toUpperCase()}</div>;
    };

    const clicarTodos = () => {
      if (!confirmarTodos) { setConfirmarTodos(true); setTimeout(() => setConfirmarTodos(false), 3000); return; }
      setConfirmarTodos(false);
      marcarTodosPresentes();
    };

    const abrirNovoVisitante = () => { cancelarEdicaoVisitante(); setVisitanteSheet(true); };
    const fecharVisitanteSheet = () => { cancelarEdicaoVisitante(); setVisitanteSheet(false); };
    const gravarVisitante = async () => { const ok = await adicionarVisitante(); if (ok) setVisitanteSheet(false); };

    return (
      <div style={{ padding: '0.25rem 0 calc(6.5rem + env(safe-area-inset-bottom, 0px))', background: 'var(--color-bg)', overflowX: 'hidden' }}>
        <button type="button" onClick={onVoltar} style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', fontSize: 15, fontWeight: 600, padding: '0.3rem 0.1rem 0.6rem', cursor: 'pointer' }}>‹ Voltar às sessões</button>

        {/* Cartão-resumo */}
        <div style={{ background: 'linear-gradient(135deg, #1e3a8a, #172554)', border: `1px solid ${OURO}55`, borderTop: `3px solid ${OURO}`, borderRadius: 16, padding: '0.9rem 1rem', marginBottom: '0.75rem', color: '#fff' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, letterSpacing: '0.08em', color: OURO, fontWeight: 700, textTransform: 'uppercase' }}>Sessão {sessao.classificacoes_sessao?.nome || ''}</div>
              <div style={{ fontSize: 19, fontWeight: 800, marginTop: 2 }}>{sessao.graus_sessao?.nome || 'Sessão'} · {dataCurta}</div>
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1 }}>{totalPresentes}<span style={{ fontSize: 15, color: '#cbd5e1' }}>/{totalIrmaos}</span></div>
              <div style={{ fontSize: 12, color: '#cbd5e1' }}>presentes</div>
            </div>
          </div>
          <div style={{ height: 8, background: 'rgba(255,255,255,0.15)', borderRadius: 4, margin: '0.75rem 0 0.55rem', overflow: 'hidden' }}>
            <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #10b981, #34d399)', transition: 'width 0.2s' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#e2e8f0' }}>
            <span>🟢 {totalPresentes} presentes</span><span>🔴 {totalAusentes} ausentes</span><span>👥 {visitantes.length} visitantes</span>
          </div>
        </div>

        {mensagem.texto && (
          <div style={{ marginBottom: '0.75rem', padding: '0.7rem 0.9rem', borderRadius: 12, fontSize: 14, fontWeight: 600, background: mensagem.tipo === 'sucesso' ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)', color: mensagem.tipo === 'sucesso' ? '#10b981' : '#ef4444', border: `1px solid ${mensagem.tipo === 'sucesso' ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}` }}>
            {mensagem.texto}
          </div>
        )}

        {/* Busca + filtros (4 por linha) */}
        <input type="search" placeholder="🔍 Buscar irmão" value={busca} onChange={(e) => setBusca(e.target.value)}
          style={{ ...campo, background: 'var(--color-surface)', border: '1px solid var(--color-border)', marginBottom: '0.6rem' }} />
        <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: '0.75rem' }}>
          {[['todos', 'Todos', totalIrmaos], ['presentes', 'Presentes', totalPresentes], ['ausentes', 'Ausentes', totalAusentes], ['semmotivo', 'Sem motivo', semMotivo]].map(([k, rot, n]) => {
            const on = filtroM === k;
            return (
              <button key={k} type="button" onClick={() => setFiltroM(k)}
                style={{ padding: '0.4rem 0.1rem', borderRadius: 14, fontSize: 13, fontWeight: 700, lineHeight: 1.25, cursor: 'pointer', background: on ? OURO : 'var(--color-surface)', color: on ? '#1e293b' : 'var(--color-text)', border: `1px solid ${on ? OURO : 'var(--color-border)'}` }}>
                {rot}<br /><span style={{ opacity: 0.7, fontSize: 12 }}>{n}</span>
              </button>
            );
          })}
        </div>

        {/* Lista de irmãos: a linha inteira alterna presente/ausente */}
        <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 14, overflow: 'hidden' }}>
          {listaM.map((irmao) => {
            const id = irmao.membro_id;
            const pres = !!presencas[id];
            const extra = [irmao.esta_licenciado_efetivo && 'Licenciado', irmao.tem_prerrogativa && 'Prerrogativa'].filter(Boolean).join(' · ');
            return (
              <div key={id} role="button" onClick={() => handlePresencaChange(id, !pres)}
                style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0.9rem', minHeight: 64, borderBottom: '1px solid var(--color-border)', cursor: 'pointer', WebkitTapHighlightColor: 'transparent', background: pres ? 'rgba(16,185,129,0.06)' : 'transparent' }}>
                {avatar(irmao, pres)}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--color-text)', opacity: pres ? 1 : 0.85, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nomeCurto(irmao.nome_completo)}</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-muted)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {irmao.grau_atual}{extra ? ` · ${extra}` : ''}
                    {!pres && (temMotivo(id)
                      ? <span style={{ color: '#f59e0b' }}> · ✎ {justificativas[id]}</span>
                      : <span style={{ color: '#ef4444' }}> · sem motivo</span>)}
                  </div>
                </div>
                {!pres && (
                  <button type="button" aria-label="Motivo da ausência" onClick={(e) => { e.stopPropagation(); setMotivoDe(id); }}
                    style={{ width: 40, height: 40, flexShrink: 0, background: 'none', border: 'none', color: 'var(--color-text-muted)', fontSize: 19, cursor: 'pointer' }}>✎</button>
                )}
                <div style={{ width: 34, height: 34, flexShrink: 0, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 18, color: '#fff', background: pres ? '#10b981' : 'transparent', border: pres ? 'none' : '2px solid var(--color-surface-3)' }}>{pres ? '✓' : ''}</div>
              </div>
            );
          })}
          {listaM.length === 0 && (
            <div style={{ textAlign: 'center', padding: '1.5rem 1rem', color: 'var(--color-text-muted)', fontSize: 15 }}>
              {busca ? 'Nenhum irmão encontrado com esse nome.' : irmaosElegiveis.length ? 'Ninguém neste filtro.' : 'Nenhum irmão elegível para esta sessão.'}
            </div>
          )}
        </div>

        {/* Visitantes em cartões (formulário só abre no botão) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '1.2rem 0.1rem 0.7rem' }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)' }}>👥 Visitantes <span style={{ color: 'var(--color-text-muted)', fontWeight: 600 }}>{visitantes.length}</span></div>
          <button type="button" onClick={abrirNovoVisitante} style={{ height: 42, padding: '0 1rem', borderRadius: 12, background: OURO, color: '#1e293b', border: 'none', fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>＋ Visitante</button>
        </div>
        {visitantes.length === 0 && <p style={{ fontSize: 14, textAlign: 'center', padding: '0.5rem', color: 'var(--color-text-muted)' }}>Nenhum visitante registrado</p>}
        {visitantes.map((v) => (
          <div key={v.id} role="button" onClick={() => { setConfirmarExcluirVis(false); setVisitanteAcoes(v); }}
            style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'var(--color-surface)', border: `1px solid ${v.eh_autoridade ? OURO : 'var(--color-border)'}`, borderRadius: 14, padding: '0.75rem 0.9rem', marginBottom: '0.5rem', cursor: 'pointer' }}>
            <div style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0, background: v.eh_autoridade ? `${OURO}33` : 'var(--color-surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>{v.eh_autoridade ? '🎖️' : '🤝'}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-text)', wordBreak: 'break-word' }}>{v.nome_visitante}</div>
              <div style={{ fontSize: 13, color: v.eh_autoridade ? OURO : 'var(--color-text-muted)', wordBreak: 'break-word' }}>{v.eh_autoridade && v.cargo_autoridade ? `${v.cargo_autoridade} · ` : ''}{nomeLojaDe(v)}</div>
              {cidadeDe(v) && <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>{cidadeDe(v)}</div>}
            </div>
            <span style={{ color: 'var(--color-text-muted)', fontSize: 22 }}>›</span>
          </div>
        ))}

        {/* Barra fixa de baixo, com espaço para a barra do iPhone */}
        <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 40, display: 'flex', gap: '0.6rem', padding: '0.7rem 0.9rem', paddingBottom: 'calc(0.7rem + env(safe-area-inset-bottom, 0px))', background: 'var(--color-surface)', borderTop: '1px solid var(--color-border)' }}>
          <button type="button" onClick={clicarTodos} style={{ ...btnLinha, ...(confirmarTodos ? { borderColor: '#10b981', color: '#10b981', fontWeight: 700 } : {}) }}>
            {confirmarTodos ? 'Confirmar?' : '✓ Todos'}
          </button>
          <button type="button" onClick={handleSalvar} disabled={salvando} style={{ ...btnOuro, flex: 2, opacity: salvando ? 0.6 : 1, cursor: salvando ? 'not-allowed' : 'pointer' }}>
            {salvando ? 'Salvando...' : 'Salvar presenças'}
          </button>
        </div>

        {/* Janela: motivo da ausência */}
        {irmaoMotivo && (
          <div style={overlay} onClick={() => setMotivoDe(null)}>
            <div style={sheet} onClick={(e) => e.stopPropagation()}>
              {alca}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                {avatar(irmaoMotivo, true)}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)' }}>{nomeCurto(irmaoMotivo.nome_completo)}</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>{irmaoMotivo.grau_atual} · ausente nesta sessão</div>
                </div>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Motivo da ausência</div>
              <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 7, marginBottom: '0.75rem' }}>
                {MOTIVOS.map(([ic, m]) => {
                  const on = String(justificativas[irmaoMotivo.membro_id] || '').trim().toLowerCase() === m.toLowerCase();
                  return (
                    <button key={m} type="button" onClick={() => handleJustificativaChange(irmaoMotivo.membro_id, m)}
                      style={{ padding: '0.55rem 0.1rem', borderRadius: 12, fontSize: 13, fontWeight: 700, lineHeight: 1.35, cursor: 'pointer', color: 'var(--color-text)', background: on ? `${OURO}33` : 'var(--color-surface-2)', border: `1px solid ${on ? OURO : 'var(--color-surface-2)'}` }}>
                      {ic}<br />{m}
                    </button>
                  );
                })}
              </div>
              <input type="text" placeholder="Ou escreva o motivo..." value={justificativas[irmaoMotivo.membro_id] || ''}
                onChange={(e) => handleJustificativaChange(irmaoMotivo.membro_id, e.target.value)} style={{ ...campo, marginBottom: '1rem' }} />
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <button type="button" onClick={() => { handlePresencaChange(irmaoMotivo.membro_id, true); setMotivoDe(null); }}
                  style={{ ...btnLinha, border: '1px solid #10b981', color: '#10b981', fontWeight: 700, fontSize: 15 }}>✓ Veio, marcar presente</button>
                <button type="button" onClick={() => setMotivoDe(null)} style={btnOuro}>Pronto</button>
              </div>
            </div>
          </div>
        )}

        {/* Janela: ações de um visitante */}
        {visitanteAcoes && (
          <div style={overlay} onClick={() => setVisitanteAcoes(null)}>
            <div style={sheet} onClick={(e) => e.stopPropagation()}>
              {alca}
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)' }}>{visitanteAcoes.nome_visitante}</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: '1rem' }}>{nomeLojaDe(visitanteAcoes)}{cidadeDe(visitanteAcoes) ? ` · ${cidadeDe(visitanteAcoes)}` : ''}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <button type="button" onClick={() => { editarVisitante(visitanteAcoes); setVisitanteAcoes(null); setVisitanteSheet(true); }} style={btnLinha}>✏️ Editar</button>
                <button type="button" onClick={async () => {
                    if (!confirmarExcluirVis) { setConfirmarExcluirVis(true); return; }
                    await excluirVisitante(visitanteAcoes.id); setConfirmarExcluirVis(false); setVisitanteAcoes(null);
                  }}
                  style={{ ...btnLinha, border: '1px solid #ef4444', color: '#ef4444', fontWeight: 700, ...(confirmarExcluirVis ? { background: '#ef4444', color: '#fff' } : {}) }}>
                  {confirmarExcluirVis ? 'Toque de novo para excluir' : '🗑️ Excluir'}
                </button>
                <button type="button" onClick={() => setVisitanteAcoes(null)} style={{ ...btnLinha, border: 'none', color: 'var(--color-text-muted)' }}>Fechar</button>
              </div>
            </div>
          </div>
        )}

        {/* Janela: novo visitante / editar visitante */}
        {visitanteSheet && (
          <div style={overlay} onClick={fecharVisitanteSheet}>
            <div style={sheet} onClick={(e) => e.stopPropagation()}>
              {alca}
              <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--color-text)', marginBottom: '0.8rem' }}>{visitanteEditandoId ? 'Editar visitante' : 'Novo visitante'}</div>
              {mensagem.tipo === 'erro' && mensagem.texto && (
                <div style={{ marginBottom: '0.7rem', padding: '0.6rem 0.8rem', borderRadius: 10, fontSize: 14, background: 'rgba(239,68,68,0.15)', color: '#ef4444' }}>{mensagem.texto}</div>
              )}
              <div style={{ display: 'grid', gap: '0.6rem', marginBottom: '0.8rem' }}>
                <CampoNomeVisitante
                  value={visitanteForm.nome_visitante}
                  onChangeText={(v) => setVisitanteForm({ ...visitanteForm, nome_visitante: v })}
                  lojaId={visitanteForm.loja_id}
                  irmaosLojas={irmaosLojas}
                  lojas={lojasVisitantes}
                  onPick={(irmao, loja) => setVisitanteForm({
                    ...visitanteForm,
                    nome_visitante: irmao.nome,
                    loja_id: loja ? loja.id : visitanteForm.loja_id,
                    nome_loja: loja ? `${loja.eh_potencia ? '' : `${loja.prefixo || 'ARLS'} `}${loja.nome}` : visitanteForm.nome_loja,
                    cidade: loja ? loja.oriente : visitanteForm.cidade,
                  })}
                  style={campo}
                />
                <select
                  value={visitanteForm.loja_id || ''}
                  onChange={(e) => {
                    const loja = lojasVisitantes.find(l => String(l.id) === e.target.value);
                    setVisitanteForm({
                      ...visitanteForm,
                      loja_id: loja ? loja.id : null,
                      nome_loja: loja ? `${loja.eh_potencia ? '' : `${loja.prefixo || 'ARLS'} `}${loja.nome}` : '',
                      cidade: loja ? loja.oriente : visitanteForm.cidade,
                    });
                  }}
                  style={campo}
                >
                  <option value="">Loja (selecione)</option>
                  {!visitanteForm.loja_id && visitanteForm.nome_loja && (
                    <option value="" disabled>{`${visitanteForm.nome_loja} (cadastro antigo — escolha a Loja)`}</option>
                  )}
                  {lojasVisitantes.some(l => l.eh_potencia) && (
                    <optgroup label="Potências">
                      {lojasVisitantes.filter(l => l.eh_potencia).map(l => <option key={l.id} value={l.id}>{`${l.nome} – ${l.oriente}`}</option>)}
                    </optgroup>
                  )}
                  <optgroup label="Lojas">
                    {lojasVisitantes.filter(l => !l.eh_potencia).map(l => (
                      <option key={l.id} value={l.id}>{`${l.prefixo || 'ARLS'} ${l.nome} – ${l.oriente}${l.potencia ? ` (${l.potencia})` : ''}`}</option>
                    ))}
                  </optgroup>
                </select>
                <input type="text" placeholder="Cidade" value={visitanteForm.cidade}
                  onChange={(e) => setVisitanteForm({ ...visitanteForm, cidade: e.target.value })} style={campo} />
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: 15, color: 'var(--color-text)', padding: '0.3rem 0', cursor: 'pointer' }}>
                  <input type="checkbox" checked={visitanteForm.eh_autoridade}
                    onChange={(e) => setVisitanteForm({ ...visitanteForm, eh_autoridade: e.target.checked, cargo_autoridade: e.target.checked ? visitanteForm.cargo_autoridade : '' })}
                    style={{ width: 22, height: 22, accentColor: OURO, flexShrink: 0 }} />
                  🎖️ Autoridade da Potência
                </label>
                {visitanteForm.eh_autoridade && (
                  <input type="text" placeholder="Cargo (ex: Sereníssimo Grão-Mestre)" value={visitanteForm.cargo_autoridade}
                    onChange={(e) => setVisitanteForm({ ...visitanteForm, cargo_autoridade: e.target.value })} style={{ ...campo, border: `1px solid ${OURO}` }} />
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <button type="button" onClick={fecharVisitanteSheet} style={btnLinha}>Cancelar</button>
                <button type="button" onClick={gravarVisitante} style={{ ...btnOuro, flex: 2 }}>{visitanteEditandoId ? 'Salvar' : 'Adicionar'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{maxWidth:"72rem",margin:"0 auto",padding:mobile?"0.25rem 0 5rem":"1.5rem",background:"var(--color-bg)",minHeight:mobile?"auto":"100vh",overflowX:"hidden"}}>
      {/* Cabeçalho */}
      <div className="rounded-lg p-6 mb-6" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)",...(mobile?{padding:"0.8rem",marginBottom:"0.7rem"}:{})}}>
        <div className="flex items-center justify-between mb-4" style={mobile?{marginBottom:"0.6rem",gap:"0.5rem"}:undefined}>
          <div>
            <h2 className="text-2xl font-bold" style={{color:"var(--color-text)",...(mobile?{fontSize:"1.05rem"}:{})}}>
              Registro de Presença
            </h2>
            <p style={{color:"var(--color-text-muted)",marginTop:"0.25rem"}}>
              {sessao.graus_sessao?.nome}
              {sessao.classificacoes_sessao && ` - ${sessao.classificacoes_sessao.nome}`}
            </p>
            <p style={{fontSize:"0.875rem",color:"var(--color-text-muted)"}}>
              Data: {new Date(sessao.data_sessao + 'T00:00:00').toLocaleDateString('pt-BR')}
            </p>
          </div>
          <button
            onClick={onVoltar}
            style={{padding:"0.5rem 1rem",background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",cursor:"pointer",fontWeight:"600"}}
          >
            ← Voltar
          </button>
        </div>

        {/* Estatísticas */}
        <div className="grid grid-cols-3 gap-4 mt-4 m-keep" style={mobile?{gridTemplateColumns:"repeat(3,1fr)",gap:"0.4rem",marginTop:"0.4rem"}:undefined}>
          <div style={{background:"rgba(59,130,246,0.1)",border:"1px solid rgba(59,130,246,0.3)",borderLeft:"4px solid #3b82f6",borderRadius:"var(--radius-lg)",padding:mobile?"0.4rem":"1rem",textAlign:"center"}}>
            <p style={{fontSize:mobile?"0.68rem":"0.82rem",fontWeight:"600",color:"#3b82f6",marginBottom:"0.25rem"}}>Total de Irmãos</p>
            <p style={{fontSize:mobile?"1.3rem":"1.875rem",fontWeight:"800",color:"var(--color-text)"}}>{totalIrmaos}</p>
          </div>
          <div style={{background:"rgba(16,185,129,0.1)",border:"1px solid rgba(16,185,129,0.3)",borderLeft:"4px solid #10b981",borderRadius:"var(--radius-lg)",padding:mobile?"0.4rem":"1rem",textAlign:"center"}}>
            <p style={{fontSize:mobile?"0.68rem":"0.82rem",fontWeight:"600",color:"#10b981",marginBottom:"0.25rem"}}>Presentes</p>
            <p style={{fontSize:mobile?"1.3rem":"1.875rem",fontWeight:"800",color:"#10b981"}}>{totalPresentes}</p>
          </div>
          <div style={{background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.3)",borderLeft:"4px solid #ef4444",borderRadius:"var(--radius-lg)",padding:mobile?"0.4rem":"1rem",textAlign:"center"}}>
            <p style={{fontSize:mobile?"0.68rem":"0.82rem",fontWeight:"600",color:"#ef4444",marginBottom:"0.25rem"}}>Ausentes</p>
            <p style={{fontSize:mobile?"1.3rem":"1.875rem",fontWeight:"800",color:"#ef4444"}}>{totalAusentes}</p>
          </div>
        </div>
      </div>

      {/* Mensagens */}
      {mensagem.texto && (
        <div style={{marginBottom:"1rem",padding:"1rem",borderRadius:"var(--radius-lg)",background:mensagem.tipo==='sucesso'?'rgba(16,185,129,0.15)':'rgba(239,68,68,0.15)',color:mensagem.tipo==='sucesso'?'#10b981':'#ef4444',border:`1px solid ${mensagem.tipo==='sucesso'?'rgba(16,185,129,0.3)':'rgba(239,68,68,0.3)'}`}}>
          {mensagem.texto}
        </div>
      )}

      {/* Ferramentas */}
      <div className="rounded-lg p-4 mb-6" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)",...(mobile?{padding:"0.6rem",marginBottom:"0.7rem"}:{})}}>
        <div className="flex gap-4 items-center" style={mobile?{flexWrap:"wrap",gap:"0.5rem"}:undefined}>
          <input
            type="text"
            placeholder="🔍 Buscar irmão..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            style={{flex:mobile?"1 1 100%":1,minWidth:0,background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",padding:"0.5rem 1rem",outline:"none"}}
          />
          <button
            onClick={marcarTodosPresentes}
            style={{padding:"0.5rem 0.6rem",flex:mobile?1:undefined,fontSize:mobile?"0.78rem":undefined,background:"#10b981",color:"#fff",border:"none",borderRadius:"var(--radius-md)",cursor:"pointer",fontWeight:"700"}}
          >
            ✓ Marcar Todos Presentes
          </button>
          <button
            onClick={desmarcarTodos}
            style={{padding:"0.5rem 0.6rem",flex:mobile?1:undefined,fontSize:mobile?"0.78rem":undefined,background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",cursor:"pointer",fontWeight:"600"}}
          >
            ✗ Desmarcar Todos
          </button>
        </div>
      </div>

      {/* Lista de Irmãos */}
      <div className="rounded-lg overflow-hidden" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)"}}>
        {mobile ? (
          <div>
            {irmaosFiltrados.map((irmao) => {
              const pres = presencas[irmao.membro_id] || false;
              return (
                <div key={irmao.membro_id} style={{padding:"0.55rem 0.7rem",borderBottom:"1px solid var(--color-border)",background:pres?"rgba(16,185,129,0.06)":"transparent"}}>
                  <div style={{display:"flex",alignItems:"center",gap:"0.5rem"}}>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontSize:"0.85rem",fontWeight:600,color:"var(--color-text)",wordBreak:"break-word"}}>{irmao.nome_completo}</div>
                      <div style={{display:"flex",flexWrap:"wrap",gap:"0.25rem",marginTop:"0.2rem"}}>
                        <span style={{padding:"0.05rem 0.45rem",fontSize:"0.65rem",fontWeight:700,borderRadius:"999px",background:"rgba(59,130,246,0.15)",color:"#3b82f6",border:"1px solid rgba(59,130,246,0.3)"}}>{irmao.grau_atual}</span>
                        {irmao.esta_licenciado_efetivo && <span style={{padding:"0.05rem 0.45rem",fontSize:"0.65rem",fontWeight:700,borderRadius:"999px",background:"rgba(245,158,11,0.15)",color:"#f59e0b",border:"1px solid rgba(245,158,11,0.3)"}}>Licenciado</span>}
                        {irmao.tem_prerrogativa && <span style={{padding:"0.05rem 0.45rem",fontSize:"0.65rem",fontWeight:700,borderRadius:"999px",background:"rgba(139,92,246,0.15)",color:"#8b5cf6",border:"1px solid rgba(139,92,246,0.3)"}}>Prerrogativa</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePresencaChange(irmao.membro_id, !pres)}
                      style={{flexShrink:0,minWidth:"5.2rem",height:"2.3rem",borderRadius:"var(--radius-md)",border:"none",fontWeight:700,fontSize:"0.78rem",cursor:"pointer",background:pres?"#10b981":"var(--color-surface-2)",color:pres?"#fff":"#ef4444",boxShadow:pres?"none":"inset 0 0 0 1px rgba(239,68,68,0.4)"}}
                    >
                      {pres ? "✓ Presente" : "✗ Ausente"}
                    </button>
                  </div>
                  {!pres && (
                    <input
                      type="text"
                      placeholder="Motivo da ausência..."
                      value={justificativas[irmao.membro_id] || ''}
                      onChange={(e) => handleJustificativaChange(irmao.membro_id, e.target.value)}
                      style={{width:"100%",marginTop:"0.4rem",padding:"0.35rem 0.6rem",background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",fontSize:"0.8rem",outline:"none",boxSizing:"border-box"}}
                    />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y">
            <thead style={{background:"var(--color-surface-2)"}}>
              <tr>
                <th style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>
                  Irmão
                </th>
                <th style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>
                  Grau
                </th>
                <th style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>
                  Presença
                </th>
                <th style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>
                  Justificativa (se ausente)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {irmaosFiltrados.map((irmao) => (
                <tr key={irmao.membro_id} style={{borderBottom:"1px solid var(--color-border)",transition:"background 0.1s"}}>
                  <td style={{color:"var(--color-text)"}}>
                    <div className="flex items-center gap-2">
                      {irmao.foto_url && (
                        <img
                          src={irmao.foto_url}
                          alt={irmao.nome_completo}
                          className="h-10 w-10 rounded-full object-cover"
                        />
                      )}
                      <div>
                        <div style={{fontSize:"0.875rem",fontWeight:"600",color:"var(--color-text)"}}>
                          {irmao.nome_completo}
                        </div>
                        {irmao.esta_licenciado_efetivo && (
                          <span style={{display:"inline-block",marginTop:"0.25rem",padding:"0.1rem 0.5rem",fontSize:"0.7rem",fontWeight:"700",borderRadius:"999px",background:"rgba(245,158,11,0.15)",color:"#f59e0b",border:"1px solid rgba(245,158,11,0.3)"}}>
                            Licenciado
                          </span>
                        )}
                        {irmao.tem_prerrogativa && (
                          <span style={{display:"inline-block",marginTop:"0.25rem",padding:"0.1rem 0.5rem",fontSize:"0.7rem",fontWeight:"700",borderRadius:"999px",background:"rgba(139,92,246,0.15)",color:"#8b5cf6",border:"1px solid rgba(139,92,246,0.3)"}}>
                            Com Prerrogativa
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td style={{color:"var(--color-text)"}}>
                    <span style={{padding:"0.15rem 0.55rem",fontSize:"0.7rem",fontWeight:"700",borderRadius:"999px",background:"rgba(59,130,246,0.15)",color:"#3b82f6",border:"1px solid rgba(59,130,246,0.3)"}}>
                      {irmao.grau_atual}
                    </span>
                  </td>
                  <td style={{color:"var(--color-text)"}}>
                    <label className="inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={presencas[irmao.membro_id] || false}
                        onChange={(e) => handlePresencaChange(irmao.membro_id, e.target.checked)}
                        style={{width:"1.25rem",height:"1.25rem",accentColor:"#10b981",cursor:"pointer"}}
                      />
                      <span style={{marginLeft:"0.5rem",fontSize:"0.875rem",fontWeight:"600",color:"var(--color-text)"}}>
                        {presencas[irmao.membro_id] ? 'Presente' : 'Ausente'}
                      </span>
                    </label>
                  </td>
                  <td style={{color:"var(--color-text)"}}>
                    {!presencas[irmao.membro_id] && (
                      <input
                        type="text"
                        placeholder="Motivo da ausência..."
                        value={justificativas[irmao.membro_id] || ''}
                        onChange={(e) => handleJustificativaChange(irmao.membro_id, e.target.value)}
                        style={{width:"100%",padding:"0.35rem 0.6rem",background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",fontSize:"0.875rem",outline:"none"}}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
        {irmaosFiltrados.length === 0 && (
          <div className="text-center py-8">
  <span style={{color:"var(--color-text-muted)"}}>{busca ? 'Nenhum irmão encontrado com esse nome.' : 'Nenhum irmão elegível para esta sessão.'}</span>
          </div>
        )}
      </div>

      {/* Seção de Visitantes */}
      <div className="rounded-lg p-6 mt-6" style={{background:"var(--color-surface)",border:"1px solid var(--color-border)",...(mobile?{padding:"0.7rem",marginTop:"0.7rem"}:{})}}>
        <h3 className="text-lg font-bold mb-4" style={{color:"var(--color-text)"}}>👥 Visitantes</h3>
        
        {/* Formulário */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4" style={mobile?{gridTemplateColumns:"1fr",gap:"0.5rem"}:undefined}>
          <CampoNomeVisitante
            value={visitanteForm.nome_visitante}
            onChangeText={(v) => setVisitanteForm({...visitanteForm, nome_visitante: v})}
            lojaId={visitanteForm.loja_id}
            irmaosLojas={irmaosLojas}
            lojas={lojasVisitantes}
            onPick={(irmao, loja) => setVisitanteForm({
              ...visitanteForm,
              nome_visitante: irmao.nome,
              loja_id: loja ? loja.id : visitanteForm.loja_id,
              nome_loja: loja ? `${loja.eh_potencia ? '' : `${loja.prefixo || 'ARLS'} `}${loja.nome}` : visitanteForm.nome_loja,
              cidade: loja ? loja.oriente : visitanteForm.cidade,
            })}
            style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",padding:"0.5rem 0.75rem",outline:"none",width:"100%"}}
          />
          <select
            value={visitanteForm.loja_id || ''}
            onChange={(e) => {
              const loja = lojasVisitantes.find(l => String(l.id) === e.target.value);
              setVisitanteForm({
                ...visitanteForm,
                loja_id: loja ? loja.id : null,
                nome_loja: loja ? `${loja.eh_potencia ? '' : `${loja.prefixo || 'ARLS'} `}${loja.nome}` : '',
                cidade: loja ? loja.oriente : visitanteForm.cidade,
              });
            }}
            style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",padding:"0.5rem 0.75rem",outline:"none",width:"100%"}}
          >
            <option value="">Loja (selecione)</option>
            {!visitanteForm.loja_id && visitanteForm.nome_loja && (
              <option value="" disabled>{`${visitanteForm.nome_loja} (cadastro antigo — escolha a Loja)`}</option>
            )}
            {lojasVisitantes.some(l => l.eh_potencia) && (
              <optgroup label="Potências">
                {lojasVisitantes.filter(l => l.eh_potencia).map(l => (
                  <option key={l.id} value={l.id}>{`${l.nome} – ${l.oriente}`}</option>
                ))}
              </optgroup>
            )}
            <optgroup label="Lojas">
              {lojasVisitantes.filter(l => !l.eh_potencia).map(l => (
                <option key={l.id} value={l.id}>{`${l.prefixo || 'ARLS'} ${l.nome} – ${l.oriente}${l.potencia ? ` (${l.potencia})` : ''}`}</option>
              ))}
            </optgroup>
          </select>
          <input
            type="text"
            placeholder="Cidade"
            value={visitanteForm.cidade}
            onChange={(e) => setVisitanteForm({...visitanteForm, cidade: e.target.value})}
            style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",padding:"0.5rem 0.75rem",outline:"none",width:"100%"}}
          />
          <button
            onClick={adicionarVisitante}
            style={{padding:"0.5rem 1rem",background:visitanteEditandoId?"#10b981":"var(--color-accent)",color:"#fff",border:"none",borderRadius:"var(--radius-md)",cursor:"pointer",fontWeight:"600"}}
          >
            {visitanteEditandoId ? '💾 Salvar' : '➕ Adicionar'}
          </button>
          {visitanteEditandoId && (
            <button
              onClick={cancelarEdicaoVisitante}
              style={{padding:"0.5rem 1rem",background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",cursor:"pointer",fontWeight:"600"}}
            >
              ✖️ Cancelar
            </button>
          )}
        </div>

        {/* Autoridade da Potência */}
        <div className="mb-4" style={{display:"flex",flexDirection:"column",gap:"0.5rem"}}>
          <label style={{display:"flex",alignItems:"center",gap:"0.5rem",cursor:"pointer",fontSize:"0.85rem",color:"var(--color-text)"}}>
            <input
              type="checkbox"
              checked={visitanteForm.eh_autoridade}
              onChange={(e) => setVisitanteForm({...visitanteForm, eh_autoridade: e.target.checked, cargo_autoridade: e.target.checked ? visitanteForm.cargo_autoridade : ''})}
              style={{width:"16px",height:"16px",cursor:"pointer"}}
            />
            🎖️ É autoridade da Potência (Grão-Mestre, corpo administrativo, etc.)
          </label>
          {visitanteForm.eh_autoridade && (
            <input
              type="text"
              placeholder="Cargo (ex: Sereníssimo Grão-Mestre)"
              value={visitanteForm.cargo_autoridade}
              onChange={(e) => setVisitanteForm({...visitanteForm, cargo_autoridade: e.target.value})}
              style={{background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid #c9a84c",borderRadius:"var(--radius-md)",padding:"0.5rem 0.75rem",outline:"none",width:"100%",maxWidth:"420px"}}
            />
          )}
        </div>

        {/* Tabela */}
        {visitantes.length > 0 ? (mobile ? (
          <div>
            {visitantes.map((v) => (
              <div key={v.id} style={{display:"flex",alignItems:"center",gap:"0.5rem",padding:"0.5rem 0.2rem",borderBottom:"1px solid var(--color-border)",background:visitanteEditandoId===v.id?"var(--color-accent-bg)":"transparent"}}>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:"0.85rem",fontWeight:600,color:"var(--color-text)",wordBreak:"break-word"}}>{v.eh_autoridade && <span style={{marginRight:"0.3rem"}}>🎖️</span>}{v.nome_visitante}</div>
                  <div style={{fontSize:"0.72rem",color:"var(--color-text-muted)",wordBreak:"break-word"}}>{nomeLojaDe(v)}{cidadeDe(v) ? ` · ${cidadeDe(v)}` : ''}</div>
                </div>
                <button onClick={() => editarVisitante(v)} style={{background:"none",border:"none",cursor:"pointer",fontSize:"1.05rem"}}>✏️</button>
                <button onClick={() => excluirVisitante(v.id)} style={{background:"none",border:"none",cursor:"pointer",fontSize:"1.05rem"}}>🗑️</button>
              </div>
            ))}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead style={{background:"var(--color-surface-2)"}}>
              <tr style={{borderBottom:"1px solid var(--color-border)"}}>
                <th style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Nome</th>
                <th style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Loja</th>
                <th style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Cidade</th>
                <th style={{color:"var(--color-text-muted)",background:"var(--color-surface-2)"}}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {visitantes.map((v) => (
                <tr key={v.id} style={{borderBottom:"1px solid var(--color-border)",transition:"background 0.1s",background:visitanteEditandoId===v.id?"var(--color-accent-bg)":"transparent"}}>
                  <td style={{color:"var(--color-text)"}}>
                    {v.eh_autoridade && (
                      <span title={v.cargo_autoridade || 'Autoridade da Potência'} style={{marginRight:"0.35rem"}}>🎖️</span>
                    )}
                    {v.nome_visitante}
                  </td>
                  <td style={{color:"var(--color-text)"}}>{nomeLojaDe(v)}</td>
                  <td style={{color:"var(--color-text)"}}>{cidadeDe(v)}</td>
                  <td style={{color:"var(--color-text)"}}>
                    <button
                      onClick={() => editarVisitante(v)}
                      style={{color:"var(--color-accent)",background:"none",border:"none",cursor:"pointer",fontSize:"1rem",marginRight:"0.5rem"}}
                      title="Editar visitante"
                    >
                      ✏️
                    </button>
                    <button
                      onClick={() => excluirVisitante(v.id)}
                      style={{color:"#ef4444",background:"none",border:"none",cursor:"pointer",fontSize:"1rem"}}
                      title="Excluir visitante"
                    >
                      🗑️
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )        ) : (
          <p style={{fontSize:"0.875rem",textAlign:"center",padding:"0.75rem",color:"var(--color-text-muted)"}}>Nenhum visitante registrado</p>
        )}
      </div>

      {/* Botão Salvar */}
      <div className="mt-6 flex justify-end gap-4" style={mobile?{position:"fixed",left:0,right:0,bottom:0,zIndex:40,padding:"0.6rem 0.8rem",background:"var(--color-surface)",borderTop:"1px solid var(--color-border)",marginTop:0,gap:"0.6rem"}:undefined}>
        <button
          onClick={onVoltar}
          style={{padding:mobile?"0.7rem 1rem":"0.75rem 1.5rem",flex:mobile?1:undefined,background:"var(--color-surface-2)",color:"var(--color-text)",border:"1px solid var(--color-border)",borderRadius:"var(--radius-md)",cursor:"pointer",fontWeight:"600"}}
        >
          Cancelar
        </button>
        <button
          onClick={handleSalvar}
          disabled={salvando}
          style={{padding:mobile?'0.7rem 1rem':'0.75rem 1.5rem',flex:mobile?2:undefined,background:salvando?'var(--color-surface-3)':'var(--color-accent)',color:'#fff',border:'none',borderRadius:'var(--radius-md)',cursor:salvando?'not-allowed':'pointer',fontWeight:'700',opacity:salvando?0.6:1}}
        >
          {salvando ? 'Salvando...' : 'Salvar Presenças'}
        </button>
      </div>
    </div>
  );
}
