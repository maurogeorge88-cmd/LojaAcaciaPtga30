// Avisos e Notificações do Arco Real — regras compartilhadas.
// Por enquanto a tela é só do Administrador e do 1º Principal (gestão atual).
// Para liberar a outro cargo depois, basta incluir em CARGOS_GERENCIAM_AVISOS
// (e no SQL: função ar_pode_gerir_avisos).
import { supabase } from '../supabaseClient';

export const CARGOS_GERENCIAM_AVISOS = ['1º Principal'];

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

// Só a conta com cargo "Administrador" no Gerenciar Usuários. O nível 'admin' da Loja (ex.: Venerável)
// NÃO vale no Arco Real: lá a pessoa segue o cargo que tem no Corpo Administrativo do Arco Real.
export const ehAdministradorSistema = (u) => !!u && norm(u.cargo) === 'administrador';

// Ano da gestão atual do Arco Real: o maior ano de exercício até o ano corrente
// (se só houver anos futuros cadastrados, usa o mais recente).
export const anoGestaoAtual = (anos = []) => {
  const atual = String(new Date().getFullYear());
  const lista = [...new Set(anos.map(String))].sort((a, b) => b.localeCompare(a));
  return lista.find((a) => a <= atual) || lista[0] || atual;
};

// Corpo administrativo da gestão atual -> [{ cargo, membro_id }]
export async function carregarCargosGestaoAtual() {
  const { data, error } = await supabase.from('arco_real_corpo_administrativo').select('cargo, ano_exercicio, membro_id');
  if (error) return [];
  const ano = anoGestaoAtual((data || []).map((r) => r.ano_exercicio));
  return (data || []).filter((r) => String(r.ano_exercicio) === ano);
}

// Pode abrir a tela Avisos e Notificações?
export async function podeGerirAvisosArcoReal(usuario, meuMembroId) {
  if (ehAdministradorSistema(usuario)) return true;
  if (!meuMembroId) return false;
  const cargos = await carregarCargosGestaoAtual();
  return cargos.some((r) => CARGOS_GERENCIAM_AVISOS.includes(r.cargo) && String(r.membro_id) === String(meuMembroId));
}

// Telas que um aviso (push) pode abrir no Arco Real: valor de ?tela= -> página do menu
export const TELAS_PUSH_ARCO_REAL = {
  'ar-dashboard': 'dashboard',
  'ar-licencas': 'licencas',
  'ar-cronograma': 'cronograma',
  'ar-sessoes': 'lista-sessoes',
  'ar-inadimplentes': 'inadimplentes',
  'ar-avisos': 'notificacoes',
};

// Lê (sem apagar) o recado deixado pelo service worker, se for do Arco Real e recente
export async function recadoArcoReal({ apagar = false } = {}) {
  try {
    if (!('caches' in window)) return null;
    const c = await caches.open('arls-abrir');
    const r = await c.match('/__abrir');
    if (!r) return null;
    let rec = {};
    const txt = await r.text();
    try { rec = JSON.parse(txt); } catch (e) { rec = { tela: txt, t: Date.now() }; }
    if (!String(rec.tela || '').startsWith('ar-')) return null;
    if (Date.now() - (rec.t || 0) > 15 * 60 * 1000) return null;
    if (apagar) await c.delete('/__abrir');
    return rec.tela;
  } catch (e) { return null; }
}

// ── Ícone próprio "Arco Real" na tela de início (iPhone/Android) ──
// O ícone é instalado a partir de  https://SEU-SITE/?app=arcoreal  (Compartilhar → Adicionar à Tela de Início).
// Dentro desse ícone o app abre direto no Arco Real e cadastra o aparelho como 'arcoreal',
// para os avisos do Arco Real chegarem com a logo do Arco Real (o iPhone usa o ícone do app instalado).
export const LOGO_ARCO_REAL_URL = 'https://ypnvzjctyfdrkkrhskzs.supabase.co/storage/v1/object/public/arcoreal/logo.png';
const emModoApp = () => {
  try { return window.navigator.standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches; } catch (e) { return false; }
};
export function appInstalado() {
  try {
    if (!emModoApp()) return 'loja';
    return localStorage.getItem('app_instalado') === 'arcoreal' ? 'arcoreal' : 'loja';
  } catch (e) { return 'loja'; }
}

