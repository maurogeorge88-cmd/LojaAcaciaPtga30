/**
 * AVISO DE VERSÃO NOVA (versão celular)
 * Ao abrir o app, ao voltar para ele e a cada 10 minutos, compara o build que está rodando no
 * aparelho com o publicado no Vercel (/version.json, gerado pelo vite.config.js).
 * Se for diferente, mostra "Nova versão disponível" com o botão Atualizar, que limpa o cache
 * e recarrega o endereço com uma marca nova (o iPhone, pelo atalho da tela de início,
 * às vezes reabre a página antiga sem baixar de novo).
 */
import { useState, useEffect } from 'react';
import { modoMobileAtivo } from './AppMobile';

const BUILD_ATUAL = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : '';
const PARAM = 'atualizado';
const INTERVALO = 10 * 60 * 1000;

async function buscarBuildPublicado() {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.build || null;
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
    url.searchParams.set(PARAM, String(buildNovo || Date.now()).replace(/\D/g, '').slice(0, 14));
    window.location.replace(url.toString());
  } catch (e) {
    window.location.reload();
  }
}

export default function AvisoNovaVersao() {
  const [ativo] = useState(() => { try { return modoMobileAtivo(); } catch (e) { return false; } });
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

    if (!ativo || !BUILD_ATUAL) return undefined;
    let vivo = true;
    const conferir = async () => {
      const publicado = await buscarBuildPublicado();
      if (vivo && publicado && publicado !== BUILD_ATUAL) setNovo(publicado);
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
