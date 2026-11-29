// Regra única de quem é ELEGÍVEL a registrar presença numa sessão
// (cópia fiel da regra usada em RegistroPresenca.jsx — mantenha as duas iguais).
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

/**
 * @param {Object} sessaoData  sessão com graus_sessao.grau_minimo_requerido e data_sessao
 * @param {Array}  irmaosData  irmãos ativos (campos de datas e situação)
 * @param {Array}  historicoSituacoes  historico_situacoes (ativa/vencida)
 */
export const calcularElegiveis = (sessaoData, irmaosData, historicoSituacoes) => {
  const grauMinimoRaw = sessaoData.graus_sessao?.grau_minimo_requerido;
  const grauMinimo = grauMinimoRaw ? parseInt(grauMinimoRaw) : 1;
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


  return irmaosComIdade;
};
