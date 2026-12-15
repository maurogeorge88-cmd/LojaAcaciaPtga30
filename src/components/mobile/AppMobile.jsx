/**
 * VERSÃO CELULAR — "Centro de telas"
 * Acesso restrito ao Admin. Ativação: abrir o sistema com ?m=1 (desativa com ?m=0
 * ou pelo botão "Versão completa"). Reaproveita as telas existentes; nada do PC é alterado.
 * Para incluir uma tela nova: adicionar um item em TELAS e o case em renderTela().
 */
import { useState, useEffect } from 'react';
import MinhasFinancas from '../MinhasFinancas';
import AdministracaoMobile from './AdministracaoMobile';
import GerenciarAcessoMobile from './GerenciarAcessoMobile';
import FinancasMobile from './FinancasMobile';
import CreditosDebitosMobile from './CreditosDebitosMobile';
import MinhaPresenca from '../MinhaPresenca';
import MeuCadastroWrapper from '../MeuCadastroWrapper';
import PerfilCompletoIrmao from '../irmaos/PerfilCompletoIrmao';
import Cronograma from '../cronograma/Cronograma';
import Aniversariantes from '../aniversariantes/Aniversariantes';
import VisualizarIrmaos from '../irmaos/VisualizarIrmaos';
import Projetos from '../projetos/Projetos';
import Comissoes from '../comissoes/Comissoes';
import SessoesMobile from './SessoesMobile';
import ComodatosMobile from './ComodatosMobile';
import VisitasOutrasLojasMobile from './VisitasOutrasLojasMobile';
import Comunicados from '../Comunicados';
import LicencasSituacoes from '../irmaos/LicencasSituacoes';
import Comendas from '../irmaos/Comendas';
import AltosGrausMobile from './AltosGrausMobile';
import SobreMobile from './SobreMobile';
import LeitorPresencaQR from '../LeitorPresencaQR';
import Pranchas from '../pranchas/Pranchas';
import Editais from '../editais/Editais';
import Caridade from '../caridade/Caridade';
import Eventos from '../filantropia/Eventos';
import RecursosPublicos from '../recursospublicos/RecursosPublicos';
import EventosComemorativos from '../financeiro/EventosComemorativos';
import { supabase } from '../../supabaseClient';
import AlertasMobile, { useAlertasMobile } from './AlertasMobile';
import PushMobile from './PushMobile';
import QuadroIrmaos from '../irmaos/QuadroIrmaos';

const NOME_LOJA = 'A∴R∴L∴S∴ Acácia de Paranatinga nº 30';
import LojasVisitantes from '../irmaos/LojasVisitantes';

export const CHAVE_MOBILE = 'sysmacom_mobile';

// Aparelho com cara de celular (navegador móvel ou tela estreita com toque)
export const ehCelular = () => {
  try {
    if (/Android|iPhone|iPod|Mobile/i.test(navigator.userAgent || '')) return true;
    return window.innerWidth <= 768 && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  } catch (e) { return false; }
};

// Liga sozinho no celular. ?m=1 força ligar, ?m=0 força o modo PC (e fica lembrado neste aparelho).
export const modoMobileAtivo = () => {
  try {
    const q = new URLSearchParams(window.location.search).get('m');
    if (q === '1') localStorage.setItem(CHAVE_MOBILE, '1');
    if (q === '0') localStorage.setItem(CHAVE_MOBILE, '0');
    const salvo = localStorage.getItem(CHAVE_MOBILE);
    if (salvo === '1') return true;
    if (salvo === '0') return false;
    return ehCelular();
  } catch (e) { return false; }
};

const TELAS = [
  { id: 'painel',        icone: '🏛️', titulo: 'Painel da Loja', destaque: true },
  { id: 'meu-cadastro',   icone: '👤', titulo: 'Meu cadastro' },
  { id: 'meus-dados',     icone: '📋', titulo: 'Meus dados completos' },
  { id: 'balaustres',     icone: '📜', titulo: 'Balaustres' },
  { id: 'minhas-financas',icone: '💰', titulo: 'Minhas finanças' },
  { id: 'financas-loja', icone: '🏦', titulo: 'Finanças da Loja' },
  { id: 'eventos-comemorativos', icone: '🍽️', titulo: 'Ágape & Festas' },
  { id: 'creditos-debitos', icone: '💵', titulo: 'Créditos e Débitos' },
  { id: 'minhas-presencas',icone: '📊', titulo: 'Minhas presenças' },
  { id: 'cronograma',     icone: '📅', titulo: 'Agenda' },
  { id: 'aniversariantes',icone: '🎉', titulo: 'Aniversariantes' },
  { id: 'visualizar',    icone: '👥', titulo: 'Irmãos' },
  { id: 'quadro',        icone: '📋', titulo: 'Quadro de Irmãos' },
  { id: 'lojas',         icone: '🏛️', titulo: 'Lojas Maçônicas' },
  { id: 'projetos',      icone: '🎯', titulo: 'Projetos / Campanhas' },
  { id: 'comissoes',     icone: '🏛️', titulo: 'Comissões' },
  { id: 'pranchas',      icone: '📄', titulo: 'Pranchas' },
  { id: 'editais',       icone: '📢', titulo: 'Editais' },
  { id: 'licencas-situacoes', icone: '🗓️', titulo: 'Licenças e Situações' },
  { id: 'comendas',      icone: '🎖️', titulo: 'Comendas' },
  { id: 'altos-graus',   icone: '🔺', titulo: 'Altos Graus' },
  { id: 'ler-qr',        icone: '📷', titulo: 'Ler QR de presença' },
  { id: 'sessoes',       icone: '📝', titulo: 'Sessões e presença' },
  { id: 'visitas',       icone: '🧳', titulo: 'Visitas a outras Lojas' },
  { id: 'comodatos',     icone: '♿', titulo: 'Comodatos' },
  { id: 'caridade',      icone: '❤️', titulo: 'Caridade' },
  { id: 'recursos-publicos', icone: '🏛️', titulo: 'Recursos Públicos' },
  { id: 'eventos',       icone: '🎉', titulo: 'Eventos' },
  { id: 'comunicados',   icone: '📣', titulo: 'Comunicados' },
  { id: 'administracao', icone: '👔', titulo: 'Administração' },
  { id: 'gerenciar-acesso', icone: '🔐', titulo: 'Gerenciar Acesso' },
  { id: 'sobre',         icone: 'ℹ️', titulo: 'Sobre' },
];

// Grupos do menu inicial: botão que abre outros botões. Telas fora de grupo ficam soltas na tela inicial.
const GRUPOS = [
  { id: 'g-irmao',  icone: '🙋', titulo: 'Dados do Irmão',      itens: ['meu-cadastro', 'meus-dados', 'minhas-financas', 'minhas-presencas'] },
  { id: 'g-loja',   icone: '🏦', titulo: 'Dados da Loja',       itens: ['financas-loja', 'eventos-comemorativos', 'projetos', 'balaustres', 'pranchas', 'editais', 'comissoes', 'creditos-debitos'] },
  { id: 'g-pres',   icone: '🗓️', titulo: 'Presenças e Visitas', itens: ['sessoes', 'visitas', 'lojas', 'ler-qr'] },
  { id: 'g-irmaos', icone: '👥', titulo: 'Irmãos',              itens: ['visualizar', 'quadro', 'aniversariantes', 'licencas-situacoes', 'comendas', 'altos-graus'] },
  { id: 'g-filantropia', icone: '🤝', titulo: 'Filantropia', itens: ['comodatos', 'caridade', 'eventos', 'recursos-publicos'] },
];
const IDS_AGRUPADOS = new Set(GRUPOS.flatMap(g => g.itens));

export default function AppMobile({
  userData, irmaoLogadoId, permissoes, permissoesCronograma, telasPermitidas,
  irmaos, comissoes, onUpdateIrmaos, onUpdateComissoes, podeConfirmarVisitas,
  balaustresNode, painelNode, onAbrirTela, onSair,
  pranchas, onUpdatePranchas, editais, onUpdateEditais, grauUsuario, podeEditarLicencas, podeEditarComendas, eventosPermissoes,
  corpoAdmin, usuarios, onUpdateUsuarios,
  showSuccess, showError, successMessage, errorMessage, onRegistrarTela,
}) {
  // Aberto pelo toque numa notificação: ?tela=comunicados na URL (app fechado) ou mensagem do service worker (app aberto)
  const telaDaUrl = (() => { try { return new URLSearchParams(window.location.search).get('tela'); } catch (e) { return null; } })();
  const TELAS_PUSH = ['comunicados', 'sessoes', 'licencas-situacoes'];   // telas que um toque em notificação pode abrir
  const [tela, setTela] = useState(TELAS_PUSH.includes(telaDaUrl) ? telaDaUrl : null);
  const [viaPush, setViaPush] = useState(telaDaUrl === 'comunicados');
  useEffect(() => {
    try { if (telaDaUrl) window.history.replaceState(null, '', window.location.pathname); } catch (e) { /* ignora */ }
    const aoMensagem = (ev) => { if (ev?.data?.tipo === 'abrir' && TELAS_PUSH.includes(ev.data.tela)) { setViaPush(ev.data.tela === 'comunicados'); setTela(ev.data.tela); } };
    try { navigator.serviceWorker?.addEventListener('message', aoMensagem); } catch (e) { /* ignora */ }
    // Recado deixado pelo service worker ao tocar na notificação (garante abrir a tela certa no iPhone)
    const lerRecado = async () => {
      try {
        const c = await caches.open('arls-abrir');
        const r = await c.match('/__abrir');
        if (!r) return;
        const txt = await r.text();
        await c.delete('/__abrir');
        let rec = {};
        try { rec = JSON.parse(txt); } catch (e) { rec = { tela: txt, t: Date.now() }; }
        // recado vale 15 minutos (evita abrir comunicados numa abertura qualquer, dias depois)
        if (TELAS_PUSH.includes(rec.tela) && Date.now() - (rec.t || 0) < 15 * 60 * 1000) { setViaPush(rec.tela === 'comunicados'); setTela(rec.tela); }
      } catch (e) { /* ignora */ }
    };
    // Plano B, sem depender do celular: ao abrir (ou voltar ao app), se chegou um comunicado para mim
    // nos últimos 15 min e ainda não abri, vai direto para Comunicados → Recebidos.
    const conferirNovos = async () => {
      try {
        const meu = String(userData?.email || '').toLowerCase();
        if (!meu) return;
        const visto = localStorage.getItem('comunicados_aberto') || '';
        const desde = new Date(Date.now() - 15 * 60 * 1000).toISOString();
        const { data, error } = await supabase.from('comunicados').select('enviar_em').contains('destinatarios', [meu])
          .eq('cancelado', false).lte('enviar_em', new Date().toISOString()).gte('enviar_em', desde).order('enviar_em', { ascending: false }).limit(1);
        if (error || !data?.length) return;
        if (visto && data[0].enviar_em <= visto) return;
        localStorage.setItem('comunicados_aberto', new Date().toISOString());
        setViaPush(true); setTela('comunicados');
      } catch (e) { /* ignora */ }
    };
    lerRecado();
    conferirNovos();
    const aoVoltar = () => { if (document.visibilityState === 'visible') { lerRecado(); conferirNovos(); } };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', lerRecado);
    return () => {
      try { navigator.serviceWorker?.removeEventListener('message', aoMensagem); } catch (e) { /* ignora */ }
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', lerRecado);
    };
  }, []);
  const [irmaoAberto, setIrmaoAberto] = useState(null); // ficha completa aberta a partir da lista de irmãos
  const somenteLeitura = { ...(permissoes || {}), canEdit: false, pode_editar_irmaos: false, pode_editar_projetos: false, pode_editar_comissoes: false, pode_gerenciar_usuarios: false };

  // Escala geral das fontes menor no celular (tudo em rem acompanha); restaura ao sair.
  useEffect(() => {
    const raiz = document.documentElement;
    const antes = raiz.style.fontSize;
    raiz.style.fontSize = '14px';
    return () => { raiz.style.fontSize = antes; };
  }, []);

  // Controle de acesso: registra cada tela aberta no celular (uma vez por sessão)
  useEffect(() => {
    if (!tela) return;
    const t = TELAS.find((x) => x.id === tela);
    onRegistrarTela?.(tela, t ? `${t.icone} ${t.titulo}` : null);
  }, [tela]);

  const alertas = useAlertasMobile({ userData, irmaos, podeConfirmar: !!podeConfirmarVisitas });
  const abrir = (id) => { setTela(id); onAbrirTela?.(id); };
  const [grupo, setGrupo] = useState(null);
  const voltar = () => setTela(null);
  const versaoCompleta = () => {
    try { localStorage.setItem(CHAVE_MOBILE, '0'); } catch (e) { /* ignora */ }
    window.location.replace(window.location.pathname);
  };

  const renderTela = () => {
    switch (tela) {
      case 'meu-cadastro':
        return <MeuCadastroWrapper userEmail={userData?.email} userData={userData} permissoes={permissoes} showSuccess={showSuccess} showError={showError} mobile />;
      case 'meus-dados':
        return irmaoLogadoId
          ? <PerfilCompletoIrmao irmaoId={irmaoLogadoId} userData={userData} irmaoLogadoId={irmaoLogadoId} onClose={voltar} mobile />
          : <p style={{ color: 'var(--color-text-muted)' }}>Seu usuário não está vinculado a um cadastro de irmão.</p>;
      case 'balaustres':
        return balaustresNode;
      case 'financas-loja':
        return <FinancasMobile />;
      case 'creditos-debitos':
        return <CreditosDebitosMobile podeQuitar={!!permissoes?.canEditFinancial} showSuccess={showSuccess} showError={showError} />;
      case 'eventos-comemorativos':
        return <EventosComemorativos showSuccess={showSuccess} showError={showError} podeEditar={!!permissoes?.canEditFinancial} mobile />;
      case 'minhas-financas':
        return <MinhasFinancas userEmail={userData?.email} />;
      case 'minhas-presencas':
        return <MinhaPresenca userData={userData} />;
      case 'cronograma':
        return <Cronograma showSuccess={showSuccess} showError={showError} userEmail={userData?.email} permissoes={permissoesCronograma || permissoes} mobile />;
      case 'aniversariantes':
        return <Aniversariantes permissoes={permissoes} />;
      case 'visualizar':
        return (
          <>
            <VisualizarIrmaos irmaos={irmaos || []} onEdit={() => {}} onViewProfile={setIrmaoAberto} onViewPerfilCompleto={setIrmaoAberto}
              onUpdate={onUpdateIrmaos} showSuccess={showSuccess} showError={showError} permissoes={somenteLeitura} userEmail={userData?.email} userData={userData} mobile />
            {irmaoAberto && <PerfilCompletoIrmao irmaoId={irmaoAberto} userData={userData} irmaoLogadoId={irmaoLogadoId} podeVerDocumentos={!!permissoes?.pode_editar_irmaos} onClose={() => setIrmaoAberto(null)} mobile />}
          </>
        );
      case 'lojas':
        return <LojasVisitantes showSuccess={showSuccess} showError={showError} permissoes={permissoes} mobile />;
      case 'quadro':
        return (
          <>
            <QuadroIrmaos irmaos={irmaos || []} onViewPerfilCompleto={setIrmaoAberto} mobile />
            {irmaoAberto && <PerfilCompletoIrmao irmaoId={irmaoAberto} userData={userData} irmaoLogadoId={irmaoLogadoId} podeVerDocumentos={!!permissoes?.pode_editar_irmaos} onClose={() => setIrmaoAberto(null)} mobile />}
          </>
        );
      case 'projetos':
        return <Projetos showSuccess={showSuccess} showError={showError} permissoes={{ ...somenteLeitura, canEdit: false }} mobile />;
      case 'comissoes':
        return <Comissoes comissoes={comissoes || []} irmaos={irmaos || []} onUpdate={onUpdateComissoes} showSuccess={showSuccess} showError={showError} permissoes={somenteLeitura} userData={userData} mobile />;
      case 'sessoes':
        return <SessoesMobile />;
      case 'visitas':
        return <VisitasOutrasLojasMobile userData={userData} irmaoLogadoId={irmaoLogadoId} podeConfirmar={!!podeConfirmarVisitas} showSuccess={showSuccess} showError={showError} />;
      case 'comunicados':
        return <Comunicados key={viaPush ? 'push' : 'menu'} showSuccess={showSuccess} showError={showError} mobile podeEnviar={!!podeConfirmarVisitas} abaInicial={viaPush ? 'recebidos' : undefined} />;
      case 'comodatos':
        return <ComodatosMobile podeEditar={!!permissoes?.pode_editar_comodatos} showSuccess={showSuccess} showError={showError} />;
      case 'administracao':
        return <AdministracaoMobile corpoAdmin={corpoAdmin || []} irmaos={irmaos || []} showError={showError} />;
      case 'gerenciar-acesso':
        return <GerenciarAcessoMobile usuarios={usuarios || []} onUpdate={onUpdateUsuarios} showSuccess={showSuccess} showError={showError} />;
      case 'licencas-situacoes':
        return <LicencasSituacoes podeEditar={!!podeEditarLicencas} showSuccess={showSuccess} showError={showError} mobile />;
      case 'altos-graus':
        return <AltosGrausMobile showError={showError} />;
      case 'ler-qr':
        return <LeitorPresencaQR onVoltar={voltar} mobile />;
      case 'comendas':
        return <Comendas permissoes={{ ...permissoes, canEdit: !!podeEditarComendas }} userData={userData} showSuccess={showSuccess} showError={showError} mobile />;
      case 'pranchas':
        return <Pranchas pranchas={pranchas || []} onUpdate={onUpdatePranchas} showSuccess={showSuccess} showError={showError} permissoes={permissoes} grauUsuario={grauUsuario} mobile />;
      case 'editais':
        return <Editais editais={editais || []} onUpdate={onUpdateEditais} showSuccess={showSuccess} showError={showError} permissoes={permissoes} grauUsuario={grauUsuario} mobile />;
      case 'caridade':
        return <Caridade permissoes={permissoes} showSuccess={showSuccess} showError={showError} mobile />;
      case 'eventos':
        return <Eventos userPermissions={eventosPermissoes} userData={userData} mobile />;
      case 'recursos-publicos':
        return <RecursosPublicos podeEditar={false} showSuccess={showSuccess} showError={showError} mobile />;
      case 'sobre':
        return <SobreMobile />;
      case 'painel':
        return painelNode;
      default:
        return null;
    }
  };

  // Só aparecem as telas que o menu do PC também mostraria para este usuário
  const liberada = (id) => !telasPermitidas || telasPermitidas[id] !== false;
  const telasVisiveis = TELAS.filter(t => liberada(t.id));
  const atual = TELAS.find(t => t.id === tela);
  // grupos com os botões que o usuário pode ver (grupo vazio some; com um só botão abre a tela direto)
  const gruposVisiveis = GRUPOS.map(g => ({ ...g, ehGrupo: true, telas: g.itens.map(id => telasVisiveis.find(t => t.id === id)).filter(Boolean) })).filter(g => g.telas.length);
  const grupoAtual = !tela ? gruposVisiveis.find(g => g.id === grupo) : null;
  const soltas = telasVisiveis.filter(t => !IDS_AGRUPADOS.has(t.id));
  const listaHome = [...soltas.filter(t => t.destaque), ...gruposVisiveis, ...soltas.filter(t => !t.destaque)];
  const listaTela = grupoAtual ? grupoAtual.telas : listaHome;
  const abrirGrupo = (g) => { if (g.telas.length === 1) abrir(g.telas[0].id); else setGrupo(g.id); };
  const msg = successMessage || errorMessage;

  return (
    <div className="m-shell" style={{ minHeight: '100vh', background: 'var(--color-bg, #f1f5f9)', color: 'var(--color-text)' }}>
      <style>{`
        .m-shell { -webkit-text-size-adjust: 100%; max-width: 100vw; overflow-x: hidden; }
        .m-shell, .m-shell * { box-sizing: border-box; }
        .m-shell .m-conteudo { padding: 0.6rem; max-width: 100vw; overflow-x: hidden; }
        .m-shell .m-conteudo img, .m-shell .m-conteudo canvas, .m-shell .m-conteudo svg { max-width: 100%; height: auto; }
        .m-shell .m-conteudo input, .m-shell .m-conteudo select, .m-shell .m-conteudo textarea { max-width: 100%; }
        .m-shell .m-conteudo h1, .m-shell .m-conteudo h2 { font-size: 1.1rem !important; }
        .m-shell .m-conteudo .card { padding: 0.75rem !important; }
        .m-shell .m-conteudo table { display: block; max-width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; font-size: 0.78rem; }
        .m-shell .m-conteudo .px-8 { padding-left: 0.4rem; padding-right: 0.4rem; }
        .m-shell .m-conteudo .py-6 { padding-top: 0.4rem; padding-bottom: 0.4rem; }
        /* grades com colunas fixas passam a se adaptar à largura da tela (exceto calendário de 7 colunas) */
        .m-shell .m-conteudo [style*="grid-template-columns"]:not([style*="repeat(7"]):not([style*="repeat(12"]):not(.m-timeline):not(.pc-presenca):not(.m-keep) {
          grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)) !important;
        }
        .m-shell .m-conteudo [style*="display: grid"] > *, .m-shell .m-conteudo [style*="display: flex"] > * { min-width: 0; }
        /* linhas de botões: ocupam a largura toda, centralizados (nada colado à esquerda) */
        .m-shell .m-conteudo [style*="flex-wrap: wrap"], .m-shell .m-conteudo .flex-wrap { justify-content: center; }
        .m-shell .m-conteudo [style*="flex-wrap: wrap"] > button, .m-shell .m-conteudo .flex-wrap > button { flex: 1 1 auto; text-align: center; }
        .m-shell .m-conteudo [style*="position: fixed"] { padding: 0.4rem !important; }
        .m-shell .m-conteudo [style*="position: fixed"] > div { max-width: 100% !important; }
        .m-shell .m-conteudo .p-6 { padding: 0.75rem !important; }
        /* Linha do tempo: todas as etapas na mesma linha */
        .m-shell .m-timeline { display: grid !important; grid-auto-flow: column; grid-template-columns: none !important; grid-auto-columns: minmax(0, 1fr) !important; overflow: visible !important; }
        .m-shell .m-timeline > div > div:first-child > div:nth-child(2) { width: 34px !important; height: 34px !important; font-size: 0.9rem !important; border-width: 2px !important; }
        .m-shell .m-timeline > div > div:nth-child(2) { font-size: 0.68rem !important; margin-top: 0.3rem !important; }
        .m-shell .m-timeline > div > div:nth-child(3) { font-size: 0.64rem !important; }
        .m-shell .m-timeline > div > div:nth-child(4) { font-size: 0.58rem !important; }
        /* Meus dados completos */
        .m-shell .pc-presenca { display: flex !important; flex-wrap: wrap; justify-content: center; gap: 0.5rem !important; }
        .m-shell .pc-presenca > div { flex: 0 0 calc(33.333% - 0.34rem); min-width: 0; padding: 0.6rem 0.3rem !important; }
        .m-shell .pc-presenca > div > p:first-child { font-size: 1.2rem !important; }
        .m-shell .pc-grau-row { flex-direction: column; align-items: flex-start !important; gap: 0.1rem; padding: 0.4rem 0.55rem !important; }
        .m-shell .pc-grau-row p { font-size: 0.68rem !important; }
        .m-shell .pc-grau-row span { margin-left: 0 !important; font-size: 0.64rem !important; }
        .m-shell .pc-com-row { flex-direction: column; align-items: flex-start !important; gap: 0.3rem; padding: 0.5rem 0.7rem !important; }
        .m-shell .pc-com-nome { flex-wrap: wrap; min-width: 0; }
        .m-shell .pc-com-nome span { font-size: 0.8rem !important; overflow-wrap: anywhere; }
        /* Instruções e trabalhos */
        .m-shell .it-head { flex-direction: column; align-items: flex-start !important; gap: 0.5rem; }
        .m-shell .it-head h3 { font-size: 0.9rem !important; }
        .m-shell .it-head-acoes { flex-wrap: wrap; width: 100%; gap: 0.4rem !important; }
        /* Balaustres: lista */
        .m-shell .bal-linha { flex-wrap: wrap !important; gap: 0.25rem 0.6rem !important; padding: 0.5rem 0.6rem !important; }
        .m-shell .bal-num { width: auto !important; flex: 1 1 auto !important; }
        .m-shell .bal-data { width: auto !important; }
        .m-shell .bal-tipo { width: auto !important; max-width: 38%; }
        .m-shell .bal-acao { display: none !important; }
        .m-shell .bal-ordem { flex: 1 1 100% !important; width: 100% !important; order: 5; }
        /* Irmãos (lista), Projetos e Comissões */
        .m-shell .vi-sem { display: none !important; }
        .m-shell .pj-kpi { padding: 0.55rem 0.65rem !important; }
        .m-shell .pj-kpi > div:nth-child(1) { font-size: 0.58rem !important; }
        .m-shell .pj-kpi > div:nth-child(2) { font-size: 1.05rem !important; }
        .m-shell .pj-kpi > div:nth-child(3) { font-size: 0.58rem !important; }
        .m-shell .pj-abas { flex-wrap: nowrap !important; gap: 0.4rem !important; }
        .m-shell .pj-abas > button { flex: 1 1 0 !important; min-width: 0; padding: 0.5rem 0.2rem !important; font-size: 0.8rem !important; }
        .m-shell .co-titulo { display: none; }
        .m-shell .co-kpis { gap: 0.5rem !important; }
        .m-shell .co-kpis > div { padding: 0.55rem 0.65rem !important; }
        .m-shell .co-kpis > div > p:nth-child(1) { font-size: 0.58rem !important; }
        .m-shell .co-kpis > div > p:nth-child(2) { font-size: 1.3rem !important; }
        .m-shell .co-abas { display: flex !important; width: 100%; }
        .m-shell .co-abas > button { flex: 1 1 0; min-width: 0; padding: 0.5rem 0.2rem !important; font-size: 0.74rem !important; }
        /* Balaustres */
        .m-shell .bal-titulo { display: none; }
        .m-shell .bal-acoes { display: grid !important; grid-template-columns: 1fr 1fr; gap: 0.4rem !important; width: 100%; }
        .m-shell .bal-acoes button { width: 100%; height: auto !important; min-height: 40px; padding: 0.4rem 0.5rem !important; font-size: 0.78rem !important; white-space: normal; text-align: center; }
        .m-shell .bal-acoes button:last-child:nth-child(odd) { grid-column: 1 / -1; }
        .m-shell .bal-resumo { flex-wrap: nowrap !important; gap: 0.4rem !important; }
        .m-shell .bal-resumo-card { flex: 1 1 0 !important; min-width: 0; padding: 0.5rem 0.35rem !important; text-align: center; }
        .m-shell .bal-resumo-card > div:nth-child(1) { font-size: 0.56rem !important; line-height: 1.2; }
        .m-shell .bal-resumo-card > div:nth-child(2) { font-size: 1.05rem !important; }
        .m-shell .bal-resumo-card > div:nth-child(3) { font-size: 0.62rem !important; line-height: 1.2; }
        .m-shell .bal-graus { display: flex !important; gap: 0.35rem !important; }
        .m-shell .bal-graus > button { flex: 1 1 0 !important; min-width: 0; padding: 0.55rem 0.15rem !important; font-size: 0.74rem !important; white-space: nowrap; text-align: center; }
        .m-btn { transition: transform .08s; }
        .m-shell .m-grupo { position: relative; background: rgba(79,70,229,0.10) !important; border: 1px solid rgba(79,70,229,0.45) !important; font-weight: 600 !important; }
        .m-shell .m-grupo-n { position: absolute; top: 5px; right: 6px; min-width: 1.15rem; padding: 0 0.3rem; border-radius: 999px; background: #4338ca; color: #fff; font-size: 0.65rem; line-height: 1.15rem; text-align: center; font-weight: 700; }
        .m-btn:active { transform: scale(0.97); }
      `}</style>

      {/* Barra superior */}
      <div style={{ position: 'sticky', top: 0, zIndex: 40, display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.7rem 0.9rem', paddingTop: 'calc(0.7rem + env(safe-area-inset-top, 0px))', background: '#1e3a8a', color: '#fff', boxShadow: '0 2px 6px rgba(0,0,0,0.2)' }}>
        {(tela || grupoAtual) && (
          <button onClick={tela ? voltar : () => setGrupo(null)} aria-label="Voltar ao menu" style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', borderRadius: 8, padding: '0.35rem 0.7rem', fontSize: '1rem', cursor: 'pointer' }}>←</button>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: '1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {atual ? `${atual.icone} ${atual.titulo}` : grupoAtual ? `${grupoAtual.icone} ${grupoAtual.titulo}` : 'SysMaçom-MG'}
          </div>
          {!atual && !grupoAtual && <div style={{ fontSize: '0.72rem', opacity: 0.85, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{NOME_LOJA}</div>}
        </div>
        {!tela && !grupoAtual && (
          <button onClick={onSair} style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', borderRadius: 8, padding: '0.35rem 0.7rem', fontSize: '0.8rem', cursor: 'pointer' }}>Sair</button>
        )}
      </div>

      {msg && (
        <div style={{ margin: '0.6rem 0.75rem 0', padding: '0.6rem 0.8rem', borderRadius: 8, fontSize: '0.85rem', background: successMessage ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)', color: successMessage ? '#047857' : '#b91c1c', border: `1px solid ${successMessage ? '#10b981' : '#ef4444'}` }}>
          {msg}
        </div>
      )}

      {!tela ? (
        <div className="m-conteudo">
          {!grupoAtual && (<>
            <p style={{ margin: '0.2rem 0 0.8rem', fontSize: '0.9rem', color: 'var(--color-text-muted)' }}>
              Olá, {String(userData?.nome || '').split(' ')[0] || 'Irmão'}! Escolha uma tela:
            </p>
            <PushMobile />
            <AlertasMobile alertas={alertas} onAbrir={(id) => { if (liberada(id)) abrir(id); }} />
          </>)}
          <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
            {listaTela.map(t => t.destaque ? (
              <button key={t.id} className="m-btn" onClick={() => abrir(t.id)}
                style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', padding: '0.9rem', background: 'linear-gradient(135deg, #4f46e5 0%, #4338ca 100%)', color: '#fff', border: 'none', borderRadius: 14, boxShadow: '0 2px 8px rgba(67,56,202,0.35)', cursor: 'pointer', fontSize: '1rem', fontWeight: 700 }}>
                <span style={{ fontSize: '1.5rem', lineHeight: 1 }}>{t.icone}</span>
                {t.titulo}
              </button>
            ) : (
              <button key={t.id} className={`m-btn${t.ehGrupo ? ' m-grupo' : ''}`} onClick={() => (t.ehGrupo ? abrirGrupo(t) : abrir(t.id))}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', minHeight: 92, padding: '0.6rem 0.25rem', fontSize: '0.72rem', lineHeight: 1.2, textAlign: 'center', wordBreak: 'break-word', background: 'var(--color-surface, #fff)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 14, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', cursor: 'pointer', fontWeight: 600 }}>
                {t.ehGrupo && <span className="m-grupo-n">{t.telas.length}</span>}
                <span style={{ fontSize: '1.7rem', lineHeight: 1 }}>{t.icone}</span>
                {t.titulo}
              </button>
            ))}
          </div>
          {!grupoAtual && <button onClick={versaoCompleta} style={{ marginTop: '1.4rem', width: '100%', padding: '0.7rem', background: 'transparent', color: 'var(--color-text-muted)', border: '1px dashed var(--color-border)', borderRadius: 10, fontSize: '0.85rem', cursor: 'pointer' }}>
            🖥️ Abrir versão completa
          </button>}
        </div>
      ) : (
        <div className="m-conteudo">{liberada(tela) ? renderTela() : <p style={{ color: 'var(--color-text-muted)', textAlign: 'center', padding: '2rem 0' }}>🔒 Você não tem permissão para esta tela.</p>}</div>
      )}
    </div>
  );
}
