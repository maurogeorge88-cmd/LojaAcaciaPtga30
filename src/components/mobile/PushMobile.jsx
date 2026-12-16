// Ativação das notificações push no celular (aviso de visita para confirmar, visita decidida,
// aniversariantes de hoje). No iPhone só funciona com o sistema aberto pelo ícone da tela de início.
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../supabaseClient';
import { appInstalado } from '../../utils/avisosArcoReal';

const VAPID_PUBLIC_KEY = 'BB_iDlTj5tTbKkw3ra_9jGVG13tVf6DgOTva124UfUZmkQajomR3bp60aWXBfzkf10N5hHZwr7H60xh6meyF2Hs';

const urlBase64ToUint8Array = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
};
const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const ehStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const suportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Mensagens informativas aparecem uma única vez (por aparelho) e somem sozinhas
const jaVisto = (k) => { try { return localStorage.getItem('push_visto_' + k) === '1'; } catch { return false; } };
const marcarVisto = (k) => { try { localStorage.setItem('push_visto_' + k, '1'); } catch { /* ignora */ } };

async function registrarNoBanco(sub) {
  const j = sub.toJSON();
  const { error } = await supabase.rpc('push_registrar', {
    p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_ua: navigator.userAgent.slice(0, 200),
  });
  if (error) throw error;
  // Marca de qual ícone veio o aparelho (Loja ou Arco Real), para cada aviso ir ao app certo.
  // Se o SQL da marcação ainda não foi rodado, segue normal.
  try { await supabase.rpc('push_marcar_app', { p_endpoint: j.endpoint, p_app: appInstalado() }); } catch (e) { /* ignora */ }
}

export default function PushMobile() {
  const [estado, setEstado] = useState('carregando'); // carregando | instalar | indisponivel | pedir | negado | ativo
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const verificar = useCallback(async () => {
    try {
      if (!suportado()) {
        if (ehIOS() && !ehStandalone() && !jaVisto('instalar')) { marcarVisto('instalar'); setEstado('instalar'); }
        else setEstado('indisponivel');
        return;
      }
      if (Notification.permission === 'denied') {
        if (!jaVisto('negado')) { marcarVisto('negado'); setEstado('negado'); } else setEstado('indisponivel');
        return;
      }
      if (Notification.permission === 'granted') {
        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
        await registrarNoBanco(sub);   // mantém o aparelho vinculado ao usuário que está logado
        setEstado('indisponivel');     // já ativo: nada fixo na tela
        return;
      }
      setEstado('pedir');
    } catch (e) { console.error('Push:', e); setEstado('pedir'); }
  }, []);
  useEffect(() => { verificar(); }, [verificar]);
  useEffect(() => {
    if (estado !== 'ativo' && estado !== 'instalar' && estado !== 'negado') return undefined;
    const t = setTimeout(() => setEstado('indisponivel'), estado === 'ativo' ? 4000 : 10000);
    return () => clearTimeout(t);
  }, [estado]);

  const ativar = async () => {
    setOcupado(true); setErro('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setEstado(perm === 'denied' ? 'negado' : 'pedir'); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
      await registrarNoBanco(sub);
      setEstado('ativo');   // confirmação rápida, some sozinha
    } catch (e) {
      console.error('Push:', e);
      setErro(e?.message?.includes('push_registrar') ? 'Falta executar o SQL das notificações no Supabase.' : 'Não foi possível ativar os avisos.');
    } finally { setOcupado(false); }
  };

  const caixa = { background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 12, padding: '0.6rem 0.8rem', marginBottom: '0.75rem', fontSize: '0.8rem', color: 'var(--color-text)' };
  if (estado === 'carregando' || estado === 'indisponivel') return null;

  if (estado === 'instalar') return (
    <div style={{ ...caixa, display: 'flex', gap: 8, alignItems: 'flex-start' }} onClick={() => setEstado('indisponivel')}>🔔 Para receber avisos no iPhone, abra o sistema pelo <b>ícone na tela de início</b> (Compartilhar → Adicionar à Tela de Início).</div>
  );
  if (estado === 'negado') return (
    <div style={caixa}>🔕 Avisos bloqueados neste aparelho. Libere em Ajustes → Notificações → ARLS Acácia.</div>
  );
  if (estado === 'ativo') return (
    <div style={caixa}>🔔 Avisos ativados neste aparelho.</div>
  );
  return (
    <div style={caixa}>
      <button onClick={ativar} disabled={ocupado} style={{ width: '100%', height: '2.6rem', background: 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: '0.9rem', opacity: ocupado ? 0.6 : 1 }}>
        🔔 Ativar avisos no celular
      </button>
      {erro && <div style={{ color: '#ef4444', marginTop: 6 }}>{erro}</div>}
    </div>
  );
}

