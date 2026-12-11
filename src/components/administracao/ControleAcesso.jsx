/**
 * COMPONENTE CONTROLE DE ACESSO E LOGS
 * Sistema A∴R∴L∴S∴ Acácia de Paranatinga nº 30
 * 
 * FUNCIONALIDADES:
 * - Visualizar histórico de acesso ao sistema
 * - Filtrar por usuário, ação, data
 * - Excluir logs individuais ou em massa
 * - Exportar relatórios
 */

import React, { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';
import EntePublicoAcessos from '../entepublico/EntePublicoAcessos';

// Dispositivo a partir do user_agent gravado no log (celular/tablet = 'celular')
const detectarDispositivo = (ua) => {
  if (!ua) return { tipo: null, navegador: '', sistema: '' };
  const celular = /Android|iPhone|iPod|iPad|Mobile|Windows Phone/i.test(ua);
  const navegador = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /FxiOS|Firefox/.test(ua) ? 'Firefox'
    : /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Outro';
  const sistema = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return { tipo: celular ? 'celular' : 'pc', navegador, sistema };
};

const CelulaDispositivo = ({ ua }) => {
  const d = detectarDispositivo(ua);
  if (!d.tipo) return <span title="Sem informação do navegador">—</span>;
  return (
    <div title={ua}>
      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${d.tipo === 'celular' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}`}>
        {d.tipo === 'celular' ? '📱 Celular' : '💻 PC'}
      </span>
      <div className="text-xs text-gray-500 mt-0.5">{d.navegador}{d.sistema ? ` · ${d.sistema}` : ''}</div>
    </div>
  );
};

export default function ControleAcesso({ userData, showSuccess, showError, embedded = false, escopo = null }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtros, setFiltros] = useState({
    usuario: '',
    acao: '',
    dataInicio: '',
    dataFim: '',
    busca: '',
    dispositivo: ''
  });
  const [logsSelecionados, setLogsSelecionados] = useState([]);
  const [todosLogs, setTodosLogs] = useState(false);
  const [usuarios, setUsuarios] = useState([]);
  const [modoVisualizacao, setModoVisualizacao] = useState('agrupado'); // 'lista' | 'agrupado'
  const [ocultarAcessosSimples, setOcultarAcessosSimples] = useState(true);
  const [usuariosExpandidos, setUsuariosExpandidos] = useState(new Set());
  const [estatisticas, setEstatisticas] = useState({
    totalAcessos: 0,
    usuariosAtivos: 0,
    acoesHoje: 0
  });

  // Carregar logs e usuários
  useEffect(() => {
    carregarDados();
  }, [filtros, escopo]);

  const carregarDados = async () => {
    setLoading(true);
    try {
      // Carregar usuários para o filtro
      const { data: usuariosData } = await supabase
        .from('usuarios')
        .select('id, nome, email')
        .order('nome');
      
      if (usuariosData) {
        setUsuarios(usuariosData);
      }

      // Construir query de logs (SEM JOIN para evitar erros)
      let query = supabase
        .from('logs_acesso')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000);

      // Aplicar filtros
      if (filtros.usuario) {
        query = query.eq('usuario_id', filtros.usuario);
      }
      if (filtros.acao) {
        query = query.eq('acao', filtros.acao);
      }
      if (filtros.dataInicio) {
        query = query.gte('created_at', `${filtros.dataInicio}T00:00:00`);
      }
      if (filtros.dataFim) {
        query = query.lte('created_at', `${filtros.dataFim}T23:59:59`);
      }
      if (filtros.busca) {
        query = query.or(`detalhes.ilike.%${filtros.busca}%,ip.ilike.%${filtros.busca}%`);
      }
      // Escopo fixo (ex: só logs do Arco Real) — não depende dos filtros
      // da tela, some com tudo que não é relacionado a esse módulo.
      if (escopo === 'arco_real') {
        query = query.ilike('detalhes', '%Arco Real%');
      }

      const { data: logsData, error } = await query;

      if (error) throw error;

      // Buscar nomes dos usuários separadamente
      let logsComNomes = logsData || [];
      
      if (logsComNomes.length > 0) {
        const usuarioIds = [...new Set(logsComNomes.map(log => log.usuario_id).filter(Boolean))];
        
        if (usuarioIds.length > 0) {
          try {
            const { data: usuariosData, error: usuariosError } = await supabase
              .from('usuarios')
              .select('id, nome, email')
              .in('id', usuarioIds);
            
            if (usuariosError) {
              console.error('Erro ao buscar usuários:', usuariosError);
            }
            
            // Mapear nomes aos logs
            logsComNomes = logsComNomes.map(log => ({
              ...log,
              usuario: usuariosData?.find(u => u.id === log.usuario_id) || { 
                nome: 'Usuário não encontrado',
                email: log.usuario_id 
              }
            }));
          } catch (err) {
            console.error('Erro ao mapear usuários:', err);
            // Continua com logs sem nomes de usuários
            logsComNomes = logsComNomes.map(log => ({
              ...log,
              usuario: { 
                nome: 'Erro ao carregar',
                email: log.usuario_id 
              }
            }));
          }
        }
      }

      setLogs(logsComNomes);

      // Calcular estatísticas
      calcularEstatisticas(logsComNomes);

    } catch (error) {
      console.error('Erro ao carregar logs:', error);
      showError?.('Erro ao carregar logs de acesso');
    } finally {
      setLoading(false);
    }
  };

  const calcularEstatisticas = (logsData) => {
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    
    const acoesHoje = logsData.filter(log => {
      const dataLog = new Date(log.created_at);
      dataLog.setHours(0, 0, 0, 0);
      return dataLog.getTime() === hoje.getTime();
    }).length;

    const usuariosUnicos = new Set(logsData.map(log => log.usuario_id)).size;

    setEstatisticas({
      totalAcessos: logsData.length,
      usuariosAtivos: usuariosUnicos,
      acoesHoje
    });
  };

  // Selecionar/desselecionar log
  const toggleSelecionarLog = (logId) => {
    setLogsSelecionados(prev => {
      if (prev.includes(logId)) {
        return prev.filter(id => id !== logId);
      } else {
        return [...prev, logId];
      }
    });
  };

  // Selecionar todos os logs (apenas os atualmente exibidos, respeitando filtros/ocultação)
  const toggleSelecionarTodos = () => {
    if (todosLogs) {
      setLogsSelecionados([]);
      setTodosLogs(false);
    } else {
      setLogsSelecionados(logsExibidos.map(log => log.id));
      setTodosLogs(true);
    }
  };

  // Excluir log individual
  const excluirLog = async (logId) => {
    if (!confirm('Tem certeza que deseja excluir este log?')) return;

    try {
      const { error } = await supabase
        .from('logs_acesso')
        .delete()
        .eq('id', logId);

      if (error) throw error;

      showSuccess?.('Log excluído com sucesso');
      carregarDados();
      setLogsSelecionados(prev => prev.filter(id => id !== logId));
    } catch (error) {
      console.error('Erro ao excluir log:', error);
      showError?.('Erro ao excluir log');
    }
  };

  // Excluir logs selecionados
  const excluirSelecionados = async () => {
    if (logsSelecionados.length === 0) {
      showError?.('Nenhum log selecionado');
      return;
    }

    if (!confirm(`Tem certeza que deseja excluir ${logsSelecionados.length} log(s)?`)) return;

    try {
      const { error } = await supabase
        .from('logs_acesso')
        .delete()
        .in('id', logsSelecionados);

      if (error) throw error;

      showSuccess?.(`${logsSelecionados.length} log(s) excluído(s) com sucesso`);
      setLogsSelecionados([]);
      setTodosLogs(false);
      carregarDados();
    } catch (error) {
      console.error('Erro ao excluir logs:', error);
      showError?.('Erro ao excluir logs selecionados');
    }
  };

  // Limpar todos os logs
  const limparTodosLogs = async () => {
    if (!confirm('⚠️ ATENÇÃO: Isso excluirá TODOS os logs do sistema. Esta ação não pode ser desfeita. Continuar?')) return;
    if (!confirm('Confirmação final: Você tem certeza absoluta que deseja excluir TODOS os logs?')) return;

    try {
      const { error } = await supabase
        .from('logs_acesso')
        .delete()
        .neq('id', 0); // Truque para deletar tudo

      if (error) throw error;

      showSuccess?.('Todos os logs foram excluídos');
      setLogsSelecionados([]);
      setTodosLogs(false);
      carregarDados();
    } catch (error) {
      console.error('Erro ao limpar logs:', error);
      showError?.('Erro ao limpar todos os logs');
    }
  };

  // Formatar data/hora
  const formatarDataHora = (dataISO) => {
    if (!dataISO) return '-';
    const data = new Date(dataISO);
    return data.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  // Obter cor da ação
  const getCorAcao = (acao) => {
    const cores = {
      'login': 'bg-green-100 text-green-800 border-green-300',
      'logout': 'bg-gray-100 text-gray-800 border-gray-300',
      'criar': 'bg-blue-100 text-blue-800 border-blue-300',
      'editar': 'bg-yellow-100 text-yellow-800 border-yellow-300',
      'excluir': 'bg-red-100 text-red-800 border-red-300',
      'visualizar': 'bg-purple-100 text-purple-800 border-purple-300',
      'exportar': 'bg-indigo-100 text-indigo-800 border-indigo-300',
      'acessar_tela': 'bg-cyan-100 text-cyan-800 border-cyan-300'
    };
    return cores[acao] || 'bg-gray-100 text-gray-800 border-gray-300';
  };

  // Obter ícone da ação
  const getIconeAcao = (acao) => {
    const icones = {
      'login': '🔓',
      'logout': '🔒',
      'criar': '➕',
      'editar': '✏️',
      'excluir': '🗑️',
      'visualizar': '👁️',
      'exportar': '📥',
      'acessar_tela': '🧭'
    };
    return icones[acao] || '📋';
  };

  // Ações consideradas "acesso simples" (sem alteração de dados) — inclui
  // "acessar_tela" (só navegação, sem criar/editar/excluir nada)
  const ACOES_SIMPLES = ['acesso_sistema', 'login', 'logout', 'acessar_tela'];

  // Logs efetivamente exibidos, respeitando o toggle "ocultar acessos simples"
  const logsExibidos = (ocultarAcessosSimples
    ? logs.filter(log => !ACOES_SIMPLES.includes(log.acao))
    : logs
  ).filter(log => !filtros.dispositivo || detectarDispositivo(log.user_agent).tipo === filtros.dispositivo);

  // Agrupar logs exibidos por usuário (mais recente primeiro)
  const gruposPorUsuario = (() => {
    const mapa = {};
    logsExibidos.forEach(log => {
      const chave = String(log.usuario_id || log.usuario?.email || 'desconhecido');
      if (!mapa[chave]) {
        mapa[chave] = {
          chave,
          usuario_id: log.usuario_id,
          nome: log.usuario?.nome || 'Usuário Desconhecido',
          email: log.usuario?.email || '-',
          entradas: [],
          contagem: { acesso_sistema: 0, login: 0, logout: 0, criar: 0, editar: 0, excluir: 0, visualizar: 0, exportar: 0, acessar_tela: 0, outro: 0 },
          ultimoAcesso: null
        };
      }
      mapa[chave].entradas.push(log);
      const acaoKey = mapa[chave].contagem.hasOwnProperty(log.acao) ? log.acao : 'outro';
      mapa[chave].contagem[acaoKey]++;
      if (!mapa[chave].ultimoAcesso || new Date(log.created_at) > new Date(mapa[chave].ultimoAcesso)) {
        mapa[chave].ultimoAcesso = log.created_at;
      }
    });
    return Object.values(mapa).sort((a, b) => new Date(b.ultimoAcesso) - new Date(a.ultimoAcesso));
  })();

  const toggleExpandirUsuario = (chave) => {
    setUsuariosExpandidos(prev => {
      const next = new Set(prev);
      if (next.has(chave)) next.delete(chave);
      else next.add(chave);
      return next;
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center">
          <div className="spinner" style={{ margin: '0 auto', marginBottom: '1rem' }}></div>
          <p style={{ color: 'var(--color-text-muted)' }}>Carregando logs...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto" style={{ background: 'transparent' }}>
      {!escopo && <EntePublicoAcessos />}
      {/* Cabeçalho - só mostra se não estiver embedded */}
      {!embedded && (
        <div className="mb-6">
          <h2 className="text-3xl font-bold mb-2" style={{ color: 'var(--color-text)' }}>
            {escopo === 'arco_real' ? '🔺 Controle de Acesso — Arco Real' : '🔐 Controle de Acesso'}
          </h2>
          <p style={{ color: 'var(--color-text-muted)' }}>
            {escopo === 'arco_real' ? 'Histórico de acesso às telas do Arco Real' : 'Visualize e gerencie o histórico de acesso ao sistema'}
          </p>
        </div>
      )}

      {/* Estatísticas */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div style={{
          background: 'linear-gradient(135deg, var(--color-accent), var(--color-accent-hover))',
          borderRadius: 'var(--radius-lg)',
          padding: '1rem',
          color: 'white',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)'
        }}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm" style={{ opacity: 0.9 }}>Total de Acessos</p>
              <p className="text-3xl font-bold">{estatisticas.totalAcessos}</p>
            </div>
            <div className="text-4xl" style={{ opacity: 0.8 }}>📊</div>
          </div>
        </div>

        <div style={{
          background: 'linear-gradient(135deg, var(--color-success), var(--color-success-hover))',
          borderRadius: 'var(--radius-lg)',
          padding: '1rem',
          color: 'white',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)'
        }}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm" style={{ opacity: 0.9 }}>Usuários Ativos</p>
              <p className="text-3xl font-bold">{estatisticas.usuariosAtivos}</p>
            </div>
            <div className="text-4xl" style={{ opacity: 0.8 }}>👥</div>
          </div>
        </div>

        <div style={{
          background: 'linear-gradient(135deg, var(--color-warning), var(--color-warning-hover))',
          borderRadius: 'var(--radius-lg)',
          padding: '1rem',
          color: 'white',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)'
        }}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm" style={{ opacity: 0.9 }}>Ações Hoje</p>
              <p className="text-3xl font-bold">{estatisticas.acoesHoje}</p>
            </div>
            <div className="text-4xl" style={{ opacity: 0.8 }}>⚡</div>
          </div>
        </div>
      </div>

      {/* Filtros */}
      <div className="card mb-6">
        <h3 className="text-lg font-semibold mb-4" style={{ color: 'var(--color-text)' }}>🔍 Filtros</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
          <div>
            <label className="form-label">Usuário</label>
            <select
              value={filtros.usuario}
              onChange={(e) => setFiltros({ ...filtros, usuario: e.target.value })}
              className="form-input"
              style={{ cursor: 'pointer' }}
            >
              <option value="">Todos os usuários</option>
              {usuarios.map(user => (
                <option key={user.id} value={user.id}>{user.nome}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="form-label">Ação</label>
            <select
              value={filtros.acao}
              onChange={(e) => setFiltros({ ...filtros, acao: e.target.value })}
              className="form-input"
              style={{ cursor: 'pointer' }}
            >
              <option value="">Todas as ações</option>
              <option value="login">Login</option>
              <option value="logout">Logout</option>
              <option value="criar">Criar</option>
              <option value="editar">Editar</option>
              <option value="excluir">Excluir</option>
              <option value="visualizar">Visualizar</option>
              <option value="exportar">Exportar</option>
              <option value="acessar_tela">Acessar Tela</option>
            </select>
          </div>

          <div>
            <label className="form-label">Dispositivo</label>
            <select
              value={filtros.dispositivo}
              onChange={(e) => setFiltros({ ...filtros, dispositivo: e.target.value })}
              className="form-input"
              style={{ cursor: 'pointer' }}
            >
              <option value="">Todos</option>
              <option value="pc">💻 PC</option>
              <option value="celular">📱 Celular</option>
            </select>
          </div>

          <div>
            <label className="form-label">Data Início</label>
            <input
              type="date"
              value={filtros.dataInicio}
              onChange={(e) => setFiltros({ ...filtros, dataInicio: e.target.value })}
              className="form-input"
            />
          </div>

          <div>
            <label className="form-label">Data Fim</label>
            <input
              type="date"
              value={filtros.dataFim}
              onChange={(e) => setFiltros({ ...filtros, dataFim: e.target.value })}
              className="form-input"
            />
          </div>

          <div>
            <label className="form-label">Buscar</label>
            <input
              type="text"
              value={filtros.busca}
              onChange={(e) => setFiltros({ ...filtros, busca: e.target.value })}
              placeholder="IP, detalhes..."
              className="form-input"
            />
          </div>
        </div>

        <div className="flex gap-2 mt-4">
          <button
            onClick={() => setFiltros({
              usuario: '',
              acao: '',
              dataInicio: '',
              dataFim: '',
              busca: '',
              dispositivo: ''
            })}
            className="px-4 py-2 bg-gray-500 hover:bg-gray-600 text-white rounded-lg transition"
          >
            🔄 Limpar Filtros
          </button>
        </div>
      </div>

      {/* Ações em massa */}
      {logsSelecionados.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
          <div className="flex items-center justify-between">
            <p className="text-blue-800 font-medium">
              {logsSelecionados.length} log(s) selecionado(s)
            </p>
            <div className="flex gap-2">
              <button
                onClick={excluirSelecionados}
                className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg transition flex items-center gap-2"
              >
                <span>🗑️</span>
                <span>Excluir Selecionados</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tabela de Logs */}
      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 p-4 bg-gray-50 border-b">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={todosLogs}
                onChange={toggleSelecionarTodos}
                className="w-5 h-5 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
              />
              <h3 className="text-lg font-semibold text-gray-700">
                Histórico de Acesso ({logsExibidos.length}{logsExibidos.length !== logs.length ? ` de ${logs.length}` : ''} registros)
              </h3>
            </div>
            <button
              onClick={limparTodosLogs}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition flex items-center gap-2 text-sm"
            >
              <span>⚠️</span>
              <span>Limpar Todos os Logs</span>
            </button>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-3">
            {/* Alternador Lista / Agrupado por Usuário */}
            <div className="inline-flex rounded-lg overflow-hidden border" style={{ borderColor: 'var(--color-border)' }}>
              <button
                onClick={() => setModoVisualizacao('agrupado')}
                className="px-3 py-1.5 text-sm font-semibold transition"
                style={{
                  background: modoVisualizacao === 'agrupado' ? 'var(--color-accent)' : 'var(--color-surface-2)',
                  color: modoVisualizacao === 'agrupado' ? '#fff' : 'var(--color-text-muted)'
                }}
              >
                👤 Agrupado por Usuário
              </button>
              <button
                onClick={() => setModoVisualizacao('lista')}
                className="px-3 py-1.5 text-sm font-semibold transition border-l"
                style={{
                  borderColor: 'var(--color-border)',
                  background: modoVisualizacao === 'lista' ? 'var(--color-accent)' : 'var(--color-surface-2)',
                  color: modoVisualizacao === 'lista' ? '#fff' : 'var(--color-text-muted)'
                }}
              >
                📋 Lista Completa
              </button>
            </div>

            {/* Ocultar acessos simples */}
            <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--color-text-muted)' }}>
              <input
                type="checkbox"
                checked={ocultarAcessosSimples}
                onChange={(e) => setOcultarAcessosSimples(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
              />
              Ocultar acessos simples (login)
            </label>
          </div>
        </div>

        {modoVisualizacao === 'lista' ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    <input
                      type="checkbox"
                      checked={todosLogs}
                      onChange={toggleSelecionarTodos}
                      className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                    />
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Data/Hora
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Usuário
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Ação
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Detalhes
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    IP
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Dispositivo
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {logsExibidos.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="px-4 py-8 text-center text-gray-500">
                      <div className="flex flex-col items-center">
                        <span className="text-4xl mb-2">📋</span>
                        <p>Nenhum log encontrado</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  logsExibidos.map((log) => (
                    <tr key={log.id} className="hover:bg-gray-50 transition">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={logsSelecionados.includes(log.id)}
                          onChange={() => toggleSelecionarLog(log.id)}
                          className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                        />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-xs text-gray-900">
                        {formatarDataHora(log.created_at)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="text-xs font-medium text-gray-900">
                          {log.usuario?.nome || 'Usuário Desconhecido'}
                        </div>
                        <div className="text-xs text-gray-500">
                          {log.usuario?.email || '-'}
                        </div>
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border ${getCorAcao(log.acao)}`}>
                          <span className="text-xs">{getIconeAcao(log.acao)}</span>
                          <span className="text-xs">{log.acao?.toUpperCase()}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs text-gray-900 max-w-md">
                        <div className="break-words line-clamp-2">
                          {log.detalhes || '-'}
                        </div>
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap text-xs text-gray-500 font-mono">
                        {log.ip || '-'}
                      </td>
                      <td className="px-2 py-3 text-xs text-gray-500 max-w-xs">
                        <CelulaDispositivo ua={log.user_agent} />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-sm">
                        <button
                          onClick={() => excluirLog(log.id)}
                          className="text-red-600 hover:text-red-800 font-medium"
                          title="Excluir log"
                        >
                          🗑️
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* ── MODO AGRUPADO POR USUÁRIO ─────────────────────────────────── */
          <div className="divide-y divide-gray-200">
            {gruposPorUsuario.length === 0 ? (
              <div className="px-4 py-8 text-center text-gray-500">
                <div className="flex flex-col items-center">
                  <span className="text-4xl mb-2">📋</span>
                  <p>Nenhum log encontrado</p>
                </div>
              </div>
            ) : (
              gruposPorUsuario.map((grupo) => {
                const expandido = usuariosExpandidos.has(grupo.chave);
                const c = grupo.contagem;
                return (
                  <div key={grupo.chave}>
                    <button
                      onClick={() => toggleExpandirUsuario(grupo.chave)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50 transition text-left"
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-lg">{expandido ? '▾' : '▸'}</span>
                        <div>
                          <div className="text-sm font-semibold text-gray-800">{grupo.nome}</div>
                          <div className="text-xs text-gray-500">{grupo.email}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap justify-end">
                        <span className="text-xs text-gray-500">
                          Último: {formatarDataHora(grupo.ultimoAcesso)}
                        </span>
                        <span className="px-2 py-1 rounded-full text-xs font-medium border bg-gray-100 text-gray-700 border-gray-300">
                          {grupo.entradas.length} {grupo.entradas.length === 1 ? 'ação' : 'ações'}
                        </span>
                        {c.editar > 0 && (
                          <span className={`px-2 py-1 rounded-full text-xs font-medium border ${getCorAcao('editar')}`}>
                            ✏️ {c.editar} edição{c.editar > 1 ? 'ões' : ''}
                          </span>
                        )}
                        {c.excluir > 0 && (
                          <span className={`px-2 py-1 rounded-full text-xs font-medium border ${getCorAcao('excluir')}`}>
                            🗑️ {c.excluir} exclusão{c.excluir > 1 ? 'ões' : ''}
                          </span>
                        )}
                        {c.criar > 0 && (
                          <span className={`px-2 py-1 rounded-full text-xs font-medium border ${getCorAcao('criar')}`}>
                            ➕ {c.criar} criação{c.criar > 1 ? 'ões' : ''}
                          </span>
                        )}
                        {c.acessar_tela > 0 && (
                          <span className={`px-2 py-1 rounded-full text-xs font-medium border ${getCorAcao('acessar_tela')}`}>
                            🧭 {c.acessar_tela} tela{c.acessar_tela > 1 ? 's' : ''} acessada{c.acessar_tela > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                    </button>

                    {expandido && (
                      <div className="overflow-x-auto bg-gray-50">
                        <table className="min-w-full divide-y divide-gray-200">
                          <thead>
                            <tr>
                              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                <input
                                  type="checkbox"
                                  checked={grupo.entradas.every(log => logsSelecionados.includes(log.id))}
                                  onChange={() => {
                                    const idsGrupo = grupo.entradas.map(log => log.id);
                                    const todosMarcados = idsGrupo.every(id => logsSelecionados.includes(id));
                                    setLogsSelecionados(prev => todosMarcados
                                      ? prev.filter(id => !idsGrupo.includes(id))
                                      : [...new Set([...prev, ...idsGrupo])]
                                    );
                                  }}
                                  className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                                />
                              </th>
                              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Data/Hora</th>
                              <th className="px-2 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Ação</th>
                              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Detalhes</th>
                              <th className="px-2 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">IP</th>
                              <th className="px-2 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Dispositivo</th>
                              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Ações</th>
                            </tr>
                          </thead>
                          <tbody className="bg-white divide-y divide-gray-200">
                            {grupo.entradas.map((log) => (
                              <tr key={log.id} className="hover:bg-gray-100 transition">
                                <td className="px-4 py-2 whitespace-nowrap">
                                  <input
                                    type="checkbox"
                                    checked={logsSelecionados.includes(log.id)}
                                    onChange={() => toggleSelecionarLog(log.id)}
                                    className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                                  />
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-900">
                                  {formatarDataHora(log.created_at)}
                                </td>
                                <td className="px-2 py-2 whitespace-nowrap">
                                  <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border ${getCorAcao(log.acao)}`}>
                                    <span className="text-xs">{getIconeAcao(log.acao)}</span>
                                    <span className="text-xs">{log.acao?.toUpperCase()}</span>
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-xs text-gray-900 max-w-md">
                                  <div className="break-words line-clamp-2">
                                    {log.detalhes || '-'}
                                  </div>
                                </td>
                                <td className="px-2 py-2 whitespace-nowrap text-xs text-gray-500 font-mono">
                                  {log.ip || '-'}
                                </td>
                                <td className="px-2 py-2 text-xs text-gray-500 max-w-xs">
                                  <CelulaDispositivo ua={log.user_agent} />
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap text-sm">
                                  <button
                                    onClick={() => excluirLog(log.id)}
                                    className="text-red-600 hover:text-red-800 font-medium"
                                    title="Excluir log"
                                  >
                                    🗑️
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Informações adicionais */}
      <div className="mt-6 p-4" style={{
        background: 'var(--color-accent-bg)',
        border: '1px solid var(--color-accent)',
        borderRadius: 'var(--radius-lg)'
      }}>
        <h4 className="font-semibold mb-2" style={{ color: 'var(--color-accent)' }}>ℹ️ Informações</h4>
        <ul className="text-sm space-y-1" style={{ color: 'var(--color-text)' }}>
          <li>• Os logs são registrados automaticamente para todas as ações no sistema</li>
          <li>• Use os filtros para encontrar logs específicos</li>
          <li>• Selecione múltiplos logs para excluí-los em massa</li>
          <li>• Use "Agrupado por Usuário" para ver o histórico completo de cada pessoa de forma organizada</li>
          <li>• "Ocultar acessos simples" esconde os logins (📋 acesso ao sistema) e mostra só o que foi criado/editado/excluído</li>
          <li>• A exclusão de logs é permanente e não pode ser desfeita</li>
          <li>• Logs mais recentes são exibidos primeiro (limite de 1000 registros)</li>
        </ul>
      </div>
    </div>
  );
}
