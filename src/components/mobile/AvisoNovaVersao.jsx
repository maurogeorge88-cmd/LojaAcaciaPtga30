/**
 * AVISO DE VERSÃO NOVA (versão celular)
 * Ao abrir o app, ao voltar para ele e a cada 10 minutos, compara o arquivo principal que está
 * rodando no aparelho (/assets/index-XXXX.js) com o que a página publicada no Vercel usa agora.
 * Se for diferente, mostra "Nova versão disponível" com o botão Atualizar, que limpa o cache
 * e recarrega o endereço com uma marca nova (o iPhone, pelo atalho da tela de início,
 * às vezes reabre a página antiga sem baixar de novo).
 */
import { useState, useEffect } from 'react';
import { modoMobileAtivo, ehCelular } from './AppMobile';

// Vale para qualquer celular, na Loja e no Arco Real: mesmo critério da tela de botões do Arco Real
// (pega também iPhone/Android em "modo site para computador" e quem escolheu "Versão completa").
const aparelhoCelular = () => {
  try {
    if (modoMobileAtivo() || ehCelular()) return true;
    if (window.innerWidth <= 768) return true;
    const toque = (navigator.maxTouchPoints || 0) > 0;
    const ladoMenor = Math.min(window.screen?.width || 9999, window.screen?.height || 9999);
    return toque && ladoMenor <= 900;
  } catch (e) { return false; }
};

const PARAM = 'atualizado';
const INTERVALO = 10 * 60 * 1000;
const RX_JS = /\/assets\/index-[^"'\s>]+\.js/;

// Arquivo principal (com código de versão no nome) que está rodando neste aparelho
const jsAtual = () => {
  try {
    const el = Array.from(document.querySelectorAll('script[type="module"][src]')).find((s) => RX_JS.test(s.getAttribute('src') || ''));
    const m = el ? (el.getAttribute('src') || '').match(RX_JS) : null;
    return m ? m[0] : '';
  } catch (e) { return ''; }
};

// Baixa a página inicial publicada (sem cache) e vê qual arquivo principal ela usa hoje.
// Não depende de nenhum arquivo extra: cada deploy gera um nome novo para esse arquivo.
async function buscarJsPublicado() {
  try {
    const r = await fetch(`/?verificar_versao=${Date.now()}`, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
    if (!r.ok) return null;
    const html = await r.text();
    const m = html.match(RX_JS);
    return m ? m[0] : null;
  } catch (e) { return null; }
}

async function atualizarAgora(buildNovo) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    await reg?.update?.();
  } catch (e) { /* ignora */ }
  try {
    if (window.caches) {
      const nomes = await caches.keys();
      // 'arls-abrir' guarda o destino do toque na notificação: não apagar
      await Promise.all(nomes.filter((n) => n !== 'arls-abrir').map((n) => caches.delete(n)));
    }
  } catch (e) { /* ignora */ }
  try {
    const url = new URL(window.location.href);
    url.searchParams.set(PARAM, String(Date.now()));
    window.location.replace(url.toString());
  } catch (e) {
    window.location.reload();
  }
}

export default function AvisoNovaVersao() {
  const [ativo] = useState(() => aparelhoCelular());
  const [novo, setNovo] = useState(null);
  const [fechado, setFechado] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  useEffect(() => {
    // Tira a marca do endereço depois de atualizar (mantém os demais parâmetros, ex.: ?tela=)
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has(PARAM)) {
        url.searchParams.delete(PARAM);
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      }
    } catch (e) { /* ignora */ }

    const atual = jsAtual();
    if (!ativo || !atual) return undefined;   // em desenvolvimento (npm run dev) não há arquivo com versão
    let vivo = true;
    const conferir = async () => {
      const publicado = await buscarJsPublicado();
      if (vivo && publicado && publicado !== atual) setNovo(publicado);
    };
    conferir();
    const aoVoltar = () => { if (document.visibilityState === 'visible') conferir(); };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('pageshow', conferir);
    const t = setInterval(conferir, INTERVALO);
    return () => {
      vivo = false;
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('pageshow', conferir);
      clearInterval(t);
    };
  }, [ativo]);

  if (!ativo || !novo || fechado) return null;

  return (
    <div role="alert" style={{
      position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 10000,
      padding: '0.6rem 0.75rem calc(0.6rem + env(safe-area-inset-bottom)) 0.75rem',
      display: 'flex', justifyContent: 'center', pointerEvents: 'none',
    }}>
      <div style={{
        pointerEvents: 'auto', width: '100%', maxWidth: 480,
        background: '#14284f', color: '#fff', border: '1px solid #c9a84c', borderRadius: 14,
        boxShadow: '0 6px 24px rgba(0,0,0,0.45)', padding: '0.8rem 0.9rem',
        display: 'flex', alignItems: 'center', gap: '0.7rem', fontFamily: 'inherit',
      }}>
        <div style={{ fontSize: '1.6rem', lineHeight: 1 }}>🔄</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: '15px', color: '#e6c76a' }}>Nova versão disponível</div>
          <div style={{ fontSize: '13px', opacity: 0.9, marginTop: 2 }}>Toque em Atualizar para usar a versão mais recente.</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <button type="button" disabled={atualizando}
            onClick={() => { setAtualizando(true); atualizarAgora(novo); }}
            style={{ background: '#c9a84c', color: '#14284f', border: 'none', borderRadius: 10, padding: '0.55rem 0.9rem', fontWeight: 800, fontSize: '15px', cursor: 'pointer' }}>
            {atualizando ? 'Atualizando…' : 'Atualizar'}
          </button>
          <button type="button" onClick={() => setFechado(true)}
            style={{ background: 'transparent', color: '#cbd5e1', border: 'none', fontSize: '12px', padding: '0.1rem', cursor: 'pointer' }}>
            Agora não
          </button>
        </div>
      </div>
    </div>
  );
}
