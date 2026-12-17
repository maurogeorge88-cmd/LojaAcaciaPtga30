import { useState, useEffect, useRef, useMemo } from 'react';
import { acessoArcoReal, TELA_DA_PAGINA } from '../../config/permissoesArcoReal';
import { supabase } from '../../supabaseClient';
import DashboardArcoReal from './DashboardArcoReal';
import ArcoReal from '../financeiro/ArcoReal';
import DashboardPresencaArcoReal from './DashboardPresencaArcoReal';
import RegistroPresencaArcoReal from './RegistroPresencaArcoReal';
import CadastroSessaoArcoReal from './CadastroSessaoArcoReal';
import ListaSessoesArcoReal from './ListaSessoesArcoReal';
import ModalVisualizarPresencaArcoReal from './ModalVisualizarPresencaArcoReal';
import ControleAcesso from '../administracao/ControleAcesso';
import LinhaDoTempoAcessos from '../mobile/LinhaDoTempoAcessos';
import CorpoAdministrativoArcoReal from './CorpoAdministrativoArcoReal';
import InadimplentesArcoReal from './InadimplentesArcoReal';
import EmailArcoReal from './EmailArcoReal';
import EstatisticasArcoReal from './EstatisticasArcoReal';
import VisualizarMembrosArcoReal from './VisualizarMembrosArcoReal';
import QuadroMembrosArcoReal from './QuadroMembrosArcoReal';
import LicencasSituacoesArcoReal from './LicencasSituacoesArcoReal';
import DadosArcoReal from './DadosArcoReal';
import ArquivosArcoReal from './ArquivosArcoReal';
import CronogramaArcoReal from './CronogramaArcoReal';
import ErroBoundaryArcoReal from './ErroBoundaryArcoReal';
import NotificacoesArcoReal from './NotificacoesArcoReal';
import PerfilPessoalArcoReal from './PerfilPessoalArcoReal';
import PushMobile from '../mobile/PushMobile';
import { ehCelular } from '../mobile/AppMobile';
import { podeGerirAvisosArcoReal, TELAS_PUSH_ARCO_REAL, recadoArcoReal } from '../../utils/avisosArcoReal';

// Logo do Arco Real — bucket público "arcoreal" no Supabase Storage
const LOGO_ARCO_REAL = supabase.storage.from('arcoreal').getPublicUrl('logo.png').data.publicUrl;

const ITENS_MENU = [
  { id: 'dashboard', label: 'Dashboard', icone: '📊', pronto: true },
  { id: 'visualizar-membros', label: 'Membros', icone: '🔎', pronto: true },
  { id: 'quadro-membros', label: 'Quadro de Membros', icone: '📋', pronto: true },
  { id: 'licencas', label: 'Licenças e Situações', icone: '🗓️', pronto: true },
  { tipo: 'grupo', id: 'presenca', label: 'Presença Irmãos', icone: '✅', requer: 'presenca', itens: [
    { id: 'dashboard-presenca', label: 'Dashboard', icone: '📊' },
    { id: 'cadastro-sessao', label: 'Cadastrar Sessão', icone: '📋' },
    { id: 'lista-sessoes', label: 'Sessões Realizadas', icone: '📑' },
  ] },
  { id: 'financeiro', label: 'Finanças', icone: '💰', pronto: true, requer: 'financeiro' },
  { id: 'inadimplentes', label: 'Inadimplentes', icone: '⚠️', pronto: true, requer: 'financeiro' },
  { id: 'email-financeiro', label: 'E-mails', icone: '✉️', pronto: true, requer: 'email' },
  { id: 'estatisticas', label: 'Estatísticas', icone: '📈', pronto: true },
  { id: 'cronograma', label: 'Cronograma', icone: '📅', pronto: true },
  { id: 'corpo-admin', label: 'Corpo Administrativo', icone: '🏛️', pronto: true },
  { id: 'dados-arco-real', label: 'Dados do Arco Real', icone: '🔺', pronto: true },
  { id: 'arquivos', label: 'Arquivos', icone: '📁', pronto: true },
  // Avisos e Notificações: por enquanto só Administrador e 1º Principal (fora da grade de permissões)
  { id: 'notificacoes', label: 'Avisos e Notificações', icone: '🔔', pronto: true, especial: 'avisos' },
  { id: 'controle-acesso', label: 'Controle de Acesso', icone: '🔐', pronto: true, requer: 'usuarios' },
];

// ── Celular: tela inicial com botões em grupos (mesmo jeito do AppMobile da Loja) ──
// E-mails fica só na versão completa.
const TELAS_CELULAR = {
  'dashboard': { icone: '🔺', titulo: 'Painel do Capítulo' },
  'meu-perfil': { icone: '🙋', titulo: 'Meu perfil' },
  'visualizar-membros': { icone: '🔎', titulo: 'Membros' },
  'quadro-membros': { icone: '📋', titulo: 'Quadro de Membros' },
  'licencas': { icone: '🗓️', titulo: 'Licenças e Situações' },
  'lista-sessoes': { icone: '📑', titulo: 'Sessões' },
  'dashboard-presenca': { icone: '📊', titulo: 'Dashboard de Presença' },
  'cadastro-sessao': { icone: '➕', titulo: 'Cadastrar Sessão' },
  'cronograma': { icone: '📅', titulo: 'Agenda' },
  'corpo-admin': { icone: '🏛️', titulo: 'Corpo Administrativo' },
  'dados-arco-real': { icone: '🔺', titulo: 'Dados do Arco Real' },
  'arquivos': { icone: '📁', titulo: 'Arquivos' },
  'estatisticas': { icone: '📈', titulo: 'Estatísticas' },
  'financeiro': { icone: '💰', titulo: 'Finanças' },
  'inadimplentes': { icone: '⚠️', titulo: 'Inadimplentes' },
  'notificacoes': { icone: '🔔', titulo: 'Avisos e Notificações' },
  'controle-acesso': { icone: '🔐', titulo: 'Controle de Acesso' },
};
const GRUPOS_CELULAR = [
  { id: 'g-comp', icone: '👥', titulo: 'Companheiros', itens: ['visualizar-membros', 'quadro-membros', 'licencas'] },
  { id: 'g-pres', icone: '🗓️', titulo: 'Sessões e Presença', itens: ['lista-sessoes', 'dashboard-presenca', 'cadastro-sessao'] },
  { id: 'g-agenda', icone: '📅', titulo: 'Agenda', itens: ['cronograma'] },
  { id: 'g-cap', icone: '🏛️', titulo: 'Capítulo', itens: ['corpo-admin', 'dados-arco-real', 'arquivos', 'estatisticas'] },
  { id: 'g-fin', icone: '💰', titulo: 'Finanças', itens: ['financeiro', 'inadimplentes'] },
];

// Nome bonito de cada tela do Arco Real pro Controle de Acesso — mesmo
// texto do menu lateral. 'dashboard' e 'controle-acesso' ficam de fora de
// propósito (a própria tela de controle de acesso não precisa se auto-logar).
const PAGINAS_PRESENCA = ['dashboard-presenca', 'cadastro-sessao', 'lista-sessoes'];

const NOMES_TELAS_ARCO_REAL = {
  'cronograma': '📅 Arco Real / Cronograma',
  'visualizar-membros': '🔎 Arco Real / Membros',
  'quadro-membros': '📋 Arco Real / Quadro de Membros',
  'licencas': '🗓️ Arco Real / Licenças e Situações',
  'dashboard-presenca': '📊 Arco Real / Presença / Dashboard',
  'cadastro-sessao': '📋 Arco Real / Presença / Cadastrar Sessão',
  'lista-sessoes': '📑 Arco Real / Presença / Sessões Realizadas',
  'financeiro': '💰 Arco Real / Finanças',
  'inadimplentes': '⚠️ Arco Real / Inadimplentes',
  'email-financeiro': '✉️ Arco Real / E-mails',
  'estatisticas': '📈 Arco Real / Estatísticas',
  'corpo-admin': '🏛️ Arco Real / Corpo Administrativo',
  'dados-arco-real': '🔺 Arco Real / Dados do Arco Real',
  'arquivos': '📁 Arco Real / Arquivos',
  'notificacoes': '🔔 Arco Real / Avisos e Notificações',
};

// Presença no celular: além do navegador de celular, pega o celular em "modo site para computador"
// (iPhone/Android que se apresentam como PC) e a janela estreita.
const telaDeCelular = () => {
  try {
    if (ehCelular()) return true;
    if (window.innerWidth <= 768) return true;
    const toque = (navigator.maxTouchPoints || 0) > 0;
    const ladoMenor = Math.min(window.screen?.width || 9999, window.screen?.height || 9999);
    return toque && ladoMenor <= 900;
  } catch (e) { return false; }
};

export default function ArcoRealApp({ userData, permissoes = {}, meuMembroId = null, podeVoltarLoja, onTrocarSistema, onSair, showSuccess, showError, successMessage, errorMessage }) {
  // Celular: abre na tela de botões; "Abrir versão completa" volta ao menu ☰ de antes
  const [celular] = useState(() => telaDeCelular());
  const [versaoCompleta, setVersaoCompleta] = useState(false);
  const modoBotoes = celular && !versaoCompleta;
  const [grupoCelular, setGrupoCelular] = useState(null);
  const [pagina, setPagina] = useState(() => (telaDeCelular() ? 'inicio' : 'dashboard'));
  const [sessaoPresencaId, setSessaoPresencaId] = useState(null); // sessão aberta na tela de Registro de Presença
  const [sessaoVisualizarId, setSessaoVisualizarId] = useState(null); // modal de visualizar presença
  const [grupoPresencaAberto, setGrupoPresencaAberto] = useState(false);
  const [menuAberto, setMenuAberto] = useState(() => !telaDeCelular()); // sidebar aberta/recolhida (desktop) ou dentro/fora (mobile)

  // ── Acesso por tela ─────────────────────────────────────────────────────
  // Sem grade personalizada (usuarios.permissoes_arco_real vazio), vale a regra
  // de sempre, derivada das permissões atuais — nada muda para quem não foi
  // configurado. Com grade, cada tela tem Nenhum / Ver / Editar só no Arco Real
  // (as permissões da Loja não são tocadas). Admin/Venerável: tudo liberado.
  const acesso = useMemo(() => acessoArcoReal(userData, permissoes), [userData, permissoes]);
  const pers = acesso.personalizado;
  const nivel = (tela) => acesso.mapa[tela] || 'nenhum';
  const telaDaPagina = TELA_DA_PAGINA[pagina];
  const bloqueada = !!telaDaPagina && nivel(telaDaPagina) === 'nenhum';

  const podeEditarPresenca = nivel('presenca') === 'editar';
  const podeEditarFinanceiro = nivel('financeiro') === 'editar';
  const editar = (tela, legado) => (pers ? nivel(tela) === 'editar' : legado);
  // Objetos de permissão repassados às telas (na grade personalizada, sobrescrevem o que a tela lê)
  const permMembros = pers ? { ...permissoes, canEdit: editar('membros'), canEditMembers: editar('membros') } : permissoes;
  const permCorpo   = pers ? { ...permissoes, canEditMembers: editar('corpo_admin') } : permissoes;
  const permEmail   = pers ? { ...permissoes, canViewFinancial: editar('email'), canEditMembers: editar('email') } : permissoes;
  const permCrono   = pers ? { canEdit: editar('cronograma'), canEditMembers: editar('cronograma') } : { canEdit: !!permissoes?.canEditMembers, canEditMembers: !!permissoes?.canEditMembers };

  const emPresenca = PAGINAS_PRESENCA.includes(pagina);
  const telaDoItem = (item) => (item.tipo === 'grupo' ? 'presenca' : TELA_DA_PAGINA[item.id]);
  // Tela de Avisos e Notificações: só Administrador e 1º Principal da gestão atual
  const [podeAvisos, setPodeAvisos] = useState(false);
  useEffect(() => {
    let vivo = true;
    podeGerirAvisosArcoReal(userData, meuMembroId).then((ok) => { if (vivo) setPodeAvisos(!!ok); });
    return () => { vivo = false; };
  }, [userData?.id, userData?.nivel_acesso, userData?.cargo, meuMembroId]);

  const itensMenuVisiveis = ITENS_MENU.filter(item => (item.especial === 'avisos' ? podeAvisos : nivel(telaDoItem(item)) !== 'nenhum'));

  // Se a tela inicial (Dashboard) estiver bloqueada, abre a primeira liberada
  useEffect(() => {
    if (!bloqueada) return;
    const prim = ITENS_MENU.find(i => nivel(telaDoItem(i)) !== 'nenhum');
    if (prim) setPagina(prim.tipo === 'grupo' ? prim.itens[0].id : prim.id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Guarda quais telas do Arco Real já foram registradas nesta passagem
  // pelo módulo (zera se ele sair e entrar de novo, o que é aceitável).
  const telasJaAcessadasRef = useRef(new Set());

  // Registra "acessou a tela X" do Arco Real — só uma vez, mesma lógica
  // já usada nas telas da Loja (App.jsx).
  useEffect(() => {
    if (!userData?.id) return;
    if (!NOMES_TELAS_ARCO_REAL[pagina]) return;
    if (telasJaAcessadasRef.current.has(pagina)) return;

    telasJaAcessadasRef.current.add(pagina);
    supabase.from('logs_acesso').insert({
      usuario_id: userData.id,
      acao: 'acessar_tela',
      detalhes: `Acessou: ${NOMES_TELAS_ARCO_REAL[pagina]}`,
      user_agent: navigator.userAgent,
      created_at: new Date().toISOString()
    }).then(({ error }) => {
      if (error) console.error('Erro ao registrar acesso à tela (Arco Real):', error);
    });
  }, [pagina, userData?.id]);

  // Aviso (push) do Arco Real: abre a tela indicada em ?tela=ar-... ou no recado
  // deixado pelo service worker (iPhone às vezes abre o app sem a URL do aviso).
  useEffect(() => {
    const abrirTela = (t) => {
      const destino = TELAS_PUSH_ARCO_REAL[t];
      if (!destino) return;
      setPagina(destino);
      if (PAGINAS_PRESENCA.includes(destino)) setGrupoPresencaAberto(true);
      if (window.innerWidth < 768) setMenuAberto(false);
    };
    try {
      const url = new URL(window.location.href);
      const t = url.searchParams.get('tela');
      if (t && t.startsWith('ar-')) {
        abrirTela(t);
        url.searchParams.delete('tela'); url.searchParams.delete('area');
        window.history.replaceState({}, '', url.pathname + (url.search || '') + url.hash);
      }
    } catch (e) { /* ignora */ }
    const lerRecado = () => { recadoArcoReal({ apagar: true }).then((t) => { if (t) abrirTela(t); }); };
    lerRecado();
    const aoMensagem = (ev) => { if (ev?.data?.tipo === 'abrir' && String(ev.data.tela || '').startsWith('ar-')) abrirTela(ev.data.tela); };
    const aoVoltar = () => { if (document.visibilityState === 'visible') lerRecado(); };
    try { navigator.serviceWorker?.addEventListener('message', aoMensagem); } catch (e) { /* ignora */ }
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      try { navigator.serviceWorker?.removeEventListener('message', aoMensagem); } catch (e) { /* ignora */ }
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, []);

  // No celular o menu some da tela (off-canvas) ao navegar, pra liberar
  // espaço pro conteúdo — no desktop ele continua aberto normalmente.
  const selecionarPagina = (id) => {
    setPagina(id);
    if (PAGINAS_PRESENCA.includes(id)) setGrupoPresencaAberto(true);
    setSessaoPresencaId(null);
    setSessaoVisualizarId(null);
    if (window.innerWidth < 768) setMenuAberto(false);
  };

  const renderConteudo = () => (
    <>
        {/* Mensagens de sucesso/erro — o App.jsx já dispara showSuccess/showError,
            mas o banner que ele mesmo desenha só existe na árvore da Loja; sem
            este bloco aqui, nada aparece enquanto o usuário está no Arco Real.
            Fixo e com z-index alto pra aparecer mesmo com um modal aberto por cima. */}
        {errorMessage && (
          <div style={{ position: 'fixed', top: '1rem', left: '50%', transform: 'translateX(-50%)', zIndex: 20000, maxWidth: '90vw', width: '32rem' }}>
            <div style={{ background: '#1f1315', border: '1px solid #ef4444', borderLeft: '4px solid #ef4444', color: '#fca5a5', padding: '0.85rem 1rem', borderRadius: 'var(--radius-md)', fontWeight: 600, fontSize: '0.85rem', boxShadow: '0 10px 30px rgba(0,0,0,0.4)' }}>
              {errorMessage}
            </div>
          </div>
        )}
        {successMessage && (
          <div style={{ position: 'fixed', top: '1rem', left: '50%', transform: 'translateX(-50%)', zIndex: 20000, maxWidth: '90vw', width: '32rem' }}>
            <div style={{ background: '#0f1f19', border: '1px solid #10b981', borderLeft: '4px solid #10b981', color: '#6ee7b7', padding: '0.85rem 1rem', borderRadius: 'var(--radius-md)', fontWeight: 600, fontSize: '0.85rem', boxShadow: '0 10px 30px rgba(0,0,0,0.4)' }}>
              {successMessage}
            </div>
          </div>
        )}
        {/* Celular na versão completa: botão para ativar os avisos (push) — o mesmo da Loja */}
        {ehCelular() && !modoBotoes && (
          <div style={{ padding: '0.75rem 1rem 0' }}>
            <PushMobile />
          </div>
        )}
        <ErroBoundaryArcoReal chave={pagina}>
        {!bloqueada && (<>
        {pagina === 'dashboard' && <DashboardArcoReal mobile={telaDeCelular()} />}
        {pagina === 'meu-perfil' && meuMembroId && (
          <PerfilPessoalArcoReal meuMembroId={meuMembroId} membroId={meuMembroId} permissoes={permMembros} showError={showError} showSuccess={showSuccess} mobile />
        )}
        {pagina === 'cronograma' && (
          <CronogramaArcoReal showSuccess={showSuccess} showError={showError} userEmail={userData?.email} permissoes={permCrono} mobile={telaDeCelular()} />
        )}
        {pagina === 'visualizar-membros' && (
          <VisualizarMembrosArcoReal permissoes={permMembros} meuMembroId={meuMembroId} showSuccess={showSuccess} showError={showError} mobile={telaDeCelular()} />
        )}
        {pagina === 'quadro-membros' && (
          <QuadroMembrosArcoReal showError={showError} showSuccess={showSuccess} mobile={telaDeCelular()} meuMembroId={meuMembroId} permissoes={permMembros} />
        )}
        {pagina === 'licencas' && (
          <LicencasSituacoesArcoReal podeEditar={editar('licencas', !!permissoes?.canEditMembers)} showSuccess={showSuccess} showError={showError} mobile={telaDeCelular()} />
        )}
        {pagina === 'dados-arco-real' && (
          <DadosArcoReal podeEditar={editar('dados_arco', !!permissoes?.canEditMembers)} showSuccess={showSuccess} showError={showError} />
        )}
        {pagina === 'arquivos' && (
          <ArquivosArcoReal podeEditar={editar('arquivos', !!permissoes?.canEditMembers)} userData={userData} showSuccess={showSuccess} showError={showError} />
        )}
        {pagina === 'financeiro' && (
          <ArcoReal
            isOpen={true}
            modoPagina={true}
            somenteLeitura={pers && !podeEditarFinanceiro}
            mobile={telaDeCelular()}
            showSuccess={showSuccess}
            showError={showError}
          />
        )}
        {emPresenca && podeEditarPresenca && sessaoPresencaId !== null && (
          <RegistroPresencaArcoReal
            sessaoId={sessaoPresencaId}
            onVoltar={() => setSessaoPresencaId(null)}
            showSuccess={showSuccess}
            showError={showError}
            mobile={telaDeCelular()}
          />
        )}
        {emPresenca && (sessaoPresencaId === null || !podeEditarPresenca) && (
          <>
            {pagina === 'dashboard-presenca' && (
              <DashboardPresencaArcoReal
                onCadastrarSessao={podeEditarPresenca ? () => selecionarPagina('cadastro-sessao') : undefined}
                showError={showError}
                mobile={telaDeCelular()}
              />
            )}
            {pagina === 'cadastro-sessao' && podeEditarPresenca && (
              <CadastroSessaoArcoReal onSuccess={() => {}} onRegistrarPresenca={(id) => setSessaoPresencaId(id)} mobile={telaDeCelular()} />
            )}
            {pagina === 'lista-sessoes' && (
              <ListaSessoesArcoReal
                podeEditar={podeEditarPresenca}
                onVisualizar={(id) => setSessaoVisualizarId(id)}
                onEditarPresenca={(id) => setSessaoPresencaId(id)}
                onNovaSessao={() => selecionarPagina('cadastro-sessao')}
                mobile={telaDeCelular()}
                showSuccess={showSuccess}
                showError={showError}
              />
            )}
          </>
        )}
        {sessaoVisualizarId !== null && (
          <ModalVisualizarPresencaArcoReal
            sessaoId={sessaoVisualizarId}
            onFechar={() => setSessaoVisualizarId(null)}
            onEditar={podeEditarPresenca ? (id) => { setSessaoVisualizarId(null); setSessaoPresencaId(id); } : undefined}
            mobile={telaDeCelular()}
          />
        )}
        {pagina === 'controle-acesso' && (telaDeCelular() ? (
          <LinhaDoTempoAcessos escopo="arco_real" showError={showError} />
        ) : (
          <div className="p-6">
            <ControleAcesso userData={userData} showSuccess={showSuccess} showError={showError} escopo="arco_real" />
          </div>
        ))}
        {pagina === 'inadimplentes' && (
          <InadimplentesArcoReal podeGerenciar={nivel('inadimplentes') !== 'nenhum'} showSuccess={showSuccess} showError={showError} />
        )}
        {pagina === 'email-financeiro' && (
          <EmailArcoReal permissoes={permEmail} showSuccess={showSuccess} showError={showError} />
        )}
        {pagina === 'corpo-admin' && (
          <CorpoAdministrativoArcoReal permissoes={permCorpo} showSuccess={showSuccess} showError={showError} mobile={telaDeCelular()} />
        )}
        {pagina === 'notificacoes' && podeAvisos && (
          <NotificacoesArcoReal showSuccess={showSuccess} showError={showError} />
        )}
        {pagina === 'notificacoes' && !podeAvisos && (
          <div className="p-10 text-center" style={{ color: 'var(--color-text-muted)' }}>
            <p style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🔒</p>
            <p>Somente o Administrador e o 1º Principal acessam Avisos e Notificações.</p>
          </div>
        )}
        {pagina === 'estatisticas' && (
          <EstatisticasArcoReal podeVerFinanceiro={nivel('financeiro') !== 'nenhum' || (!pers && !!permissoes?.canViewFinancial)} />
        )}
        </>)}
        </ErroBoundaryArcoReal>
        {bloqueada && (
          <div className="p-10 text-center" style={{ color: 'var(--color-text-muted)' }}>
            <p style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🔒</p>
            <p>Você não tem permissão para acessar esta tela.</p>
          </div>
        )}
        {pagina !== 'inicio' && pagina !== 'meu-perfil' && pagina !== 'dashboard' && pagina !== 'cronograma' && pagina !== 'visualizar-membros' && pagina !== 'quadro-membros' && pagina !== 'licencas' && pagina !== 'dados-arco-real' && pagina !== 'arquivos' && pagina !== 'financeiro' && !emPresenca && pagina !== 'controle-acesso' && pagina !== 'inadimplentes' && pagina !== 'corpo-admin' && pagina !== 'estatisticas' && pagina !== 'email-financeiro' && pagina !== 'notificacoes' && (
          <div className="p-10 text-center" style={{ color: 'var(--color-text-muted)' }}>
            <p style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🚧</p>
            <p>Essa etapa do módulo Arco Real ainda está sendo construída.</p>
          </div>
        )}
    </>
  );


  // ── Celular: tela de botões ──────────────────────────────────────────
  const liberadaCelular = (id) => {
    if (id === 'meu-perfil') return !!meuMembroId;
    if (id === 'cadastro-sessao') return podeEditarPresenca;
    if (id === 'notificacoes') return podeAvisos; // só Administrador e 1º Principal
    const tela = TELA_DA_PAGINA[id];
    return !!tela && nivel(tela) !== 'nenhum';
  };
  const gruposCelular = GRUPOS_CELULAR
    .map(g => ({ ...g, telas: g.itens.filter(liberadaCelular) }))
    .filter(g => g.telas.length);
  const grupoAtualCelular = pagina === 'inicio' ? gruposCelular.find(g => g.id === grupoCelular) : null;
  const abrirCelular = (id) => { setSessaoPresencaId(null); setSessaoVisualizarId(null); setPagina(id); window.scrollTo(0, 0); };
  const abrirGrupoCelular = (g) => (g.telas.length === 1 ? abrirCelular(g.telas[0]) : setGrupoCelular(g.id));
  const voltarCelular = () => {
    if (sessaoPresencaId !== null) { setSessaoPresencaId(null); return; }
    if (pagina !== 'inicio') { setPagina('inicio'); setSessaoVisualizarId(null); return; }
    setGrupoCelular(null);
  };
  const abrirVersaoCompleta = () => { setVersaoCompleta(true); setPagina('dashboard'); setMenuAberto(true); };
  const telaAtualCelular = TELAS_CELULAR[pagina];

  if (modoBotoes) {
    const btnTopo = { background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', borderRadius: 8, padding: '0.35rem 0.7rem', fontSize: '0.8rem', cursor: 'pointer', whiteSpace: 'nowrap' };
    const naInicial = pagina === 'inicio' && !grupoAtualCelular;
    return (
      <div className="ar-shell" style={{ minHeight: '100vh', background: 'var(--color-bg)', color: 'var(--color-text)', maxWidth: '100vw', overflowX: 'hidden' }}>
        <style>{`
          .ar-shell .ar-btn { transition: transform .08s; }
          .ar-shell .ar-btn:active { transform: scale(0.97); }
          .ar-shell .ar-grupo-n { position: absolute; top: 5px; right: 6px; min-width: 1.15rem; padding: 0 0.3rem; border-radius: 999px; background: #2d6a9f; color: #fff; font-size: 0.65rem; line-height: 1.15rem; text-align: center; font-weight: 700; }
        `}</style>
        {/* Barra superior */}
        <div style={{ position: 'sticky', top: 0, zIndex: 40, display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.65rem 0.9rem', paddingTop: 'calc(0.65rem + env(safe-area-inset-top, 0px))', background: 'linear-gradient(135deg,#1e3a5f,#2d6a9f)', color: '#fff', boxShadow: '0 2px 6px rgba(0,0,0,0.25)' }}>
          {!naInicial && (
            <button onClick={voltarCelular} aria-label="Voltar" style={{ ...btnTopo, fontSize: '1rem' }}>←</button>
          )}
          {naInicial && <img src={LOGO_ARCO_REAL} alt="" style={{ width: '2.1rem', height: '2.1rem', objectFit: 'contain' }} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {telaAtualCelular ? `${telaAtualCelular.icone} ${telaAtualCelular.titulo}` : grupoAtualCelular ? `${grupoAtualCelular.icone} ${grupoAtualCelular.titulo}` : 'Arco Real'}
            </div>
            {naInicial && <div style={{ fontSize: '0.72rem', opacity: 0.85, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Capítulo Guardiões da Aliança nº 04</div>}
          </div>
          {naInicial && podeVoltarLoja && <button onClick={onTrocarSistema} style={btnTopo}>🔁 Loja</button>}
          {naInicial && <button onClick={onSair} style={btnTopo}>Sair</button>}
        </div>

        {pagina === 'inicio' ? (
          <div style={{ padding: '0.6rem' }}>
            {!grupoAtualCelular && (<>
              <p style={{ margin: '0.2rem 0 0.8rem', fontSize: '0.9rem', color: 'var(--color-text-muted)' }}>
                Olá, {String(userData?.nome || '').split(' ')[0] || 'Companheiro'}! Escolha uma tela:
              </p>
              <PushMobile />
            </>)}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
              {!grupoAtualCelular && liberadaCelular('dashboard') && (
                <button className="ar-btn" onClick={() => abrirCelular('dashboard')}
                  style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', padding: '0.9rem', background: 'linear-gradient(135deg,#1e3a5f,#2d6a9f)', color: '#fff', border: '1px solid #c9a84c', borderRadius: 14, boxShadow: '0 2px 8px rgba(30,58,95,0.45)', cursor: 'pointer', fontSize: '1rem', fontWeight: 700 }}>
                  <img src={LOGO_ARCO_REAL} alt="" style={{ width: '1.6rem', height: '1.6rem', objectFit: 'contain' }} />
                  Painel do Capítulo
                </button>
              )}
              {(grupoAtualCelular
                ? grupoAtualCelular.telas.map(id => ({ id, ...TELAS_CELULAR[id] }))
                : [
                    ...(liberadaCelular('meu-perfil') ? [{ id: 'meu-perfil', ...TELAS_CELULAR['meu-perfil'] }] : []),
                    ...gruposCelular.map(g => ({ ...g, ehGrupo: true })),
                    // Avisos e Controle de Acesso: botões soltos, só para quem tem acesso
                    ...['notificacoes', 'controle-acesso'].filter(liberadaCelular).map(id => ({ id, ...TELAS_CELULAR[id] })),
                  ]
              ).map(t => (
                <button key={t.id} className="ar-btn" onClick={() => (t.ehGrupo ? abrirGrupoCelular(t) : abrirCelular(t.id))}
                  style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', minHeight: 92, padding: '0.6rem 0.25rem', fontSize: '0.72rem', lineHeight: 1.2, textAlign: 'center', wordBreak: 'break-word', background: t.ehGrupo && t.telas.length > 1 ? 'rgba(45,106,159,0.14)' : 'var(--color-surface)', color: 'var(--color-text)', border: `1px solid ${t.ehGrupo && t.telas.length > 1 ? 'rgba(45,106,159,0.55)' : 'var(--color-border)'}`, borderRadius: 14, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', cursor: 'pointer', fontWeight: 600 }}>
                  {t.ehGrupo && t.telas.length > 1 && <span className="ar-grupo-n">{t.telas.length}</span>}
                  <span style={{ fontSize: '1.7rem', lineHeight: 1 }}>{t.icone}</span>
                  {t.titulo}
                </button>
              ))}
            </div>
            {!grupoAtualCelular && (
              <button onClick={abrirVersaoCompleta} style={{ marginTop: '1.4rem', width: '100%', padding: '0.7rem', background: 'transparent', color: 'var(--color-text-muted)', border: '1px dashed var(--color-border)', borderRadius: 10, fontSize: '0.85rem', cursor: 'pointer' }}>
                🖥️ Abrir versão completa (menu ☰)
              </button>
            )}
          </div>
        ) : (
          <div style={{ minWidth: 0 }}>{renderConteudo()}</div>
        )}
      </div>
    );
  }
  return (
    <div className="flex min-h-screen" style={{ background: 'var(--color-bg)' }}>
      {/* Barra superior — visível só no celular, com botão para abrir o menu */}
      <div
        className="md:hidden fixed top-0 left-0 right-0 z-30 flex items-center gap-3 px-4"
        style={{ height: '3.25rem', background: 'linear-gradient(135deg,#1e3a5f,#2d6a9f)' }}
      >
        <button
          onClick={() => setMenuAberto(true)}
          aria-label="Abrir menu"
          style={{ color: '#fff', fontSize: '1.4rem', background: 'transparent', border: 'none', cursor: 'pointer', lineHeight: 1 }}
        >
          ☰
        </button>
        <span style={{ color: '#fff', fontWeight: '800', fontSize: '0.85rem' }}>Arco Real</span>
      </div>

      {/* Fundo escuro atrás do menu — só aparece no celular quando o menu está aberto */}
      {menuAberto && (
        <div
          onClick={() => setMenuAberto(false)}
          className="md:hidden fixed inset-0 z-40"
          style={{ background: 'rgba(0,0,0,0.55)' }}
        />
      )}

      {/* Botão para reabrir o menu no desktop, quando ele está recolhido */}
      {!menuAberto && (
        <button
          onClick={() => setMenuAberto(true)}
          aria-label="Abrir menu"
          title="Abrir menu"
          className="hidden md:flex"
          style={{ position: 'fixed', top: '1rem', left: '1rem', zIndex: 30, width: '2.4rem', height: '2.4rem', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg,#1e3a5f,#2d6a9f)', border: 'none', borderRadius: '50%', color: '#fff', fontSize: '1.2rem', cursor: 'pointer', boxShadow: '0 4px 12px rgba(0,0,0,0.35)' }}
        >
          ☰
        </button>
      )}

      {/* SIDEBAR — 100% dedicada ao Arco Real, sem nenhum item da Loja */}
      <aside
        className={`w-64 fixed h-screen shadow-2xl flex flex-col z-50 transform transition-transform duration-300 ${menuAberto ? 'translate-x-0' : '-translate-x-full'}`}
        style={{ background: 'linear-gradient(180deg, #111827 0%, #1f2937 100%)', borderRight: '2px solid #2d6a9f' }}
      >
        <div style={{ padding: '1.25rem 1rem', background: 'linear-gradient(135deg,#1e3a5f,#2d6a9f)', textAlign: 'center', position: 'relative' }}>
          {/* Botão X — recolhe o menu (funciona no celular e no desktop) */}
          <button
            onClick={() => setMenuAberto(false)}
            aria-label="Fechar menu"
            title="Fechar menu"
            style={{ position: 'absolute', top: '0.6rem', right: '0.6rem', width: '1.9rem', height: '1.9rem', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: '50%', color: '#fff', fontSize: '1rem', cursor: 'pointer', lineHeight: 1 }}
          >
            ✕
          </button>
          <img src={LOGO_ARCO_REAL} alt="Arco Real" style={{ width: '4rem', height: '4rem', objectFit: 'contain', margin: '0 auto 0.6rem' }} />
          <p style={{ color: '#fff', fontWeight: '800', fontSize: '0.9rem', lineHeight: 1.2 }}>Capítulo Guardiões da Aliança nº 04</p>
          <p style={{ color: 'rgba(255,255,255,0.75)', fontSize: '0.68rem', marginTop: '0.3rem' }}>{userData?.nome}</p>
        </div>

        <nav className="flex-1 overflow-y-auto py-2">
          {itensMenuVisiveis.map(item => item.tipo === 'grupo' ? (
            <div key={item.id}>
              <button
                onClick={() => setGrupoPresencaAberto(v => !v)}
                className="w-full px-4 py-2.5 flex items-center gap-2 text-sm transition"
                style={{
                  background: PAGINAS_PRESENCA.includes(pagina) ? 'rgba(45,106,159,0.18)' : 'transparent',
                  borderLeft: PAGINAS_PRESENCA.includes(pagina) ? '4px solid #2d6a9f' : '4px solid transparent',
                  color: '#fff', cursor: 'pointer',
                }}
              >
                <span>{item.icone}</span>
                <span className="font-semibold">{item.label}</span>
                <span style={{ marginLeft: 'auto', fontSize: '0.65rem', opacity: 0.7 }}>{grupoPresencaAberto ? '▼' : '▶'}</span>
              </button>
              {grupoPresencaAberto && item.itens.filter(sub => sub.id !== 'cadastro-sessao' || podeEditarPresenca).map(sub => (
                <button
                  key={sub.id}
                  onClick={() => selecionarPagina(sub.id)}
                  className="w-full flex items-center gap-2 text-sm transition"
                  style={{
                    padding: '0.5rem 1rem 0.5rem 2.25rem',
                    background: pagina === sub.id ? 'rgba(45,106,159,0.25)' : 'transparent',
                    borderLeft: pagina === sub.id ? '4px solid #2d6a9f' : '4px solid transparent',
                    color: pagina === sub.id ? '#fff' : 'rgba(255,255,255,0.8)', cursor: 'pointer',
                  }}
                >
                  <span>{sub.icone}</span>
                  <span className="font-semibold">{sub.label}</span>
                </button>
              ))}
            </div>
          ) : (
            <button
              key={item.id}
              disabled={!item.pronto}
              onClick={() => { if (item.pronto) selecionarPagina(item.id); }}
              className="w-full px-4 py-2.5 flex items-center gap-2 text-sm transition"
              style={{
                background: pagina === item.id && item.pronto ? 'rgba(45,106,159,0.25)' : 'transparent',
                borderLeft: pagina === item.id && item.pronto ? '4px solid #2d6a9f' : '4px solid transparent',
                color: item.pronto ? '#fff' : 'rgba(255,255,255,0.35)',
                cursor: item.pronto ? 'pointer' : 'not-allowed',
              }}
            >
              <span>{item.icone}</span>
              <span className="font-semibold">{item.label}</span>
              {!item.pronto && <span style={{ marginLeft: 'auto', fontSize: '0.62rem', fontWeight: '700', background: 'rgba(255,255,255,0.1)', padding: '0.1rem 0.4rem', borderRadius: '999px' }}>em breve</span>}
            </button>
          ))}
        </nav>

        <div style={{ padding: '0.75rem 1rem', borderTop: '1px solid rgba(45,106,159,0.4)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          {celular && (
            <button
              onClick={() => { setVersaoCompleta(false); setPagina('inicio'); setGrupoCelular(null); setMenuAberto(false); }}
              className="w-full px-3 py-2 flex items-center gap-2 text-xs rounded transition"
              style={{ background: 'rgba(201,168,76,0.18)', color: '#fff', cursor: 'pointer' }}
            >
              📱 Voltar para a tela de botões
            </button>
          )}
          {podeVoltarLoja && (
            <button
              onClick={onTrocarSistema}
              className="w-full px-3 py-2 flex items-center gap-2 text-xs rounded transition"
              style={{ background: 'rgba(255,255,255,0.08)', color: '#fff', cursor: 'pointer' }}
            >
              🔁 Trocar para Loja Acácia
            </button>
          )}
          <button
            onClick={onSair}
            className="w-full px-3 py-2 flex items-center gap-2 text-xs rounded transition"
            style={{ background: 'transparent', color: 'rgba(255,255,255,0.6)', cursor: 'pointer' }}
          >
            🚪 Sair
          </button>
        </div>
      </aside>

      {/* CONTEÚDO */}
      <main
        className={`flex-1 transition-all duration-300 pt-14 md:pt-0 ${menuAberto ? 'md:ml-64' : 'md:ml-0'}`}
        style={{ minWidth: 0 }} // sem isso, texto comprido numa tela faz o conteúdo passar da largura do celular
      >
        {renderConteudo()}
      </main>
    </div>
  );
}
