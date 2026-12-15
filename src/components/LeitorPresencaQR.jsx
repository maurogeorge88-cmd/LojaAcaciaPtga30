import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { supabase } from '../supabaseClient';

// ════════════════════════════════════════════════════════════════════════
// REGISTRAR PRESENÇA LENDO O QR DENTRO DO SISTEMA (irmão já logado)
// Abre a câmera, lê o QR da sessão e registra — sem pedir login de novo.
// ════════════════════════════════════════════════════════════════════════

const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');

// aceita o link completo (…/?presenca=CODIGO) ou só o código
export const extrairCodigoPresenca = (texto) => {
  const t = String(texto || '').trim();
  try { const c = new URL(t).searchParams.get('presenca'); if (c) return c; } catch { /* não é URL */ }
  return /^[0-9a-f]{32}$/i.test(t) ? t : null;
};

export default function LeitorPresencaQR({ onVoltar, mobile = false }) {
  const video = useRef(null);
  const canvas = useRef(null);
  const stream = useRef(null);
  const raf = useRef(0);
  const lendo = useRef(false);
  const [fase, setFase] = useState('camera');      // camera | registrando | pronto | bloqueado | erro
  const [res, setRes] = useState(null);
  const [msg, setMsg] = useState('');
  const [avisoCam, setAvisoCam] = useState('');
  const [manual, setManual] = useState('');

  const parar = () => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
  };

  const registrar = async (codigo) => {
    parar();
    setFase('registrando');
    const { data, error } = await supabase.rpc('presenca_qr_registrar', { p_token: codigo });
    if (error) { setMsg('Não foi possível registrar agora. Tente novamente.'); setFase('erro'); return; }
    setRes(data);
    if (data?.ok) setFase('pronto');
    else if (data?.bloqueado) setFase('bloqueado');
    else { setMsg(data?.msg || 'Não foi possível registrar.'); setFase('erro'); }
  };

  const varrer = () => {
    const v = video.current, c = canvas.current;
    if (!v || !c || lendo.current) return;
    if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth) {
      const escala = Math.min(1, 640 / v.videoWidth);
      c.width = Math.round(v.videoWidth * escala);
      c.height = Math.round(v.videoHeight * escala);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const img = ctx.getImageData(0, 0, c.width, c.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (code?.data) {
        const cod = extrairCodigoPresenca(code.data);
        if (cod) { lendo.current = true; registrar(cod); return; }
        setAvisoCam('Este QR Code não é de presença da Loja.');
      }
    }
    raf.current = requestAnimationFrame(varrer);
  };

  const iniciar = async () => {
    lendo.current = false;
    setAvisoCam(''); setMsg(''); setRes(null); setFase('camera');
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      const v = video.current;
      v.srcObject = stream.current;
      v.setAttribute('playsinline', 'true');
      await v.play();
      raf.current = requestAnimationFrame(varrer);
    } catch {
      setAvisoCam('Não foi possível abrir a câmera. Libere a permissão de câmera para este site ou cole o link do QR abaixo.');
    }
  };

  useEffect(() => { iniciar(); return parar; }, []);

  const usarManual = () => {
    const cod = extrairCodigoPresenca(manual);
    if (!cod) { setAvisoCam('Link ou código inválido.'); return; }
    lendo.current = true; registrar(cod);
  };

  // No celular: cores do app (dourado) e botões grandes
  const OURO = mobile ? '#c9a84c' : '#d4a017';
  const cartao = { background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderTop: `3px solid ${OURO}`, borderRadius: 14, padding: '1.1rem', maxWidth: 520, margin: '0 auto', color: 'var(--color-text)' };
  const btn = (cor) => (mobile
    ? { width: '100%', height: 50, borderRadius: 12, border: 'none', background: OURO, color: '#1e293b', fontWeight: 800, fontSize: 17, cursor: 'pointer' }
    : { padding: '0.8rem 1.1rem', borderRadius: 10, border: 'none', background: cor, color: '#fff', fontWeight: 800, fontSize: '1rem', cursor: 'pointer' });

  if (fase === 'pronto') return (
    <div style={{ ...cartao, textAlign: 'center' }}>
      <div style={{ fontSize: '3rem' }}>✅</div>
      <h2 style={{ margin: '0.3rem 0', color: '#10b981' }}>{res?.ja ? 'Presença já registrada' : 'Presença registrada!'}</h2>
      <p style={{ margin: '0 0 0.2rem', fontWeight: 700, fontSize: '1.1rem' }}>{res?.nome}</p>
      {res?.data_sessao && <p style={{ margin: '0 0 1rem', color: 'var(--color-text-muted)' }}>Sessão de {fmtData(res.data_sessao)}</p>}
      {onVoltar && <button type="button" onClick={onVoltar} style={btn('var(--color-accent)')}>Concluir</button>}
    </div>
  );

  if (fase === 'bloqueado') return (
    <div style={{ ...cartao, borderTopColor: '#ef4444', textAlign: 'center' }}>
      <div style={{ fontSize: '3rem' }}>🚫</div>
      <h2 style={{ margin: '0.3rem 0', color: '#ef4444' }}>Presença não permitida</h2>
      <p style={{ margin: '0 0 0.6rem', fontWeight: 700 }}>{res?.nome}</p>
      <p style={{ margin: '0 0 1rem', color: 'var(--color-text-muted)' }}>{res?.msg}</p>
      <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>A recepção foi avisada desta tentativa.</p>
      {onVoltar && <button type="button" onClick={onVoltar} style={btn('var(--color-accent)')}>Voltar</button>}
    </div>
  );

  if (fase === 'erro') return (
    <div style={{ ...cartao, textAlign: 'center' }}>
      <div style={{ fontSize: '2.6rem' }}>⚠️</div>
      <p style={{ margin: '0.5rem 0 1rem', fontWeight: 600 }}>{msg}</p>
      <button type="button" onClick={iniciar} style={btn('var(--color-accent)')}>Tentar de novo</button>
    </div>
  );

  return (
    <div style={cartao}>
      <h2 style={{ margin: '0 0 0.2rem', fontSize: '1.2rem', fontWeight: 800 }}>📷 Registrar presença</h2>
      <p style={{ margin: '0 0 0.8rem', fontSize: '0.9rem', color: 'var(--color-text-muted)' }}>Aponte a câmera para o QR Code da sessão, no tablet da recepção.</p>
      <div style={{ position: 'relative', background: '#000', borderRadius: 12, overflow: 'hidden', aspectRatio: '1 / 1' }}>
        <video ref={video} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        <div style={{ position: 'absolute', inset: '14%', border: `3px solid ${mobile ? OURO : 'rgba(212,160,23,0.9)'}`, borderRadius: 16, pointerEvents: 'none' }} />
        {fase === 'registrando' && <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.65)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>Registrando…</div>}
      </div>
      <canvas ref={canvas} style={{ display: 'none' }} />
      {avisoCam && <p style={{ margin: '0.7rem 0 0', color: '#f59e0b', fontSize: '0.88rem', fontWeight: 600 }}>{avisoCam}</p>}
      <details style={{ marginTop: '0.9rem' }}>
        <summary style={{ cursor: 'pointer', fontSize: '0.88rem', color: 'var(--color-text-muted)' }}>Não consegue usar a câmera? Cole o link</summary>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input value={manual} onChange={e => setManual(e.target.value)} placeholder="Link do QR de presença"
            style={{ flex: 1, minWidth: 0, padding: '0.7rem', fontSize: 16, borderRadius: 10, border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)' }} />
          <button type="button" onClick={usarManual} style={{ ...btn('var(--color-accent)'), ...(mobile ? { width: 'auto', padding: '0 1.1rem', flexShrink: 0 } : {}) }}>Enviar</button>
        </div>
      </details>
    </div>
  );
}
