import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toBlob } from 'html-to-image';
import { supabase } from '../supabaseClient';
import { dadosConvite } from '../utils/convitesSessao';

/**
 * Convite da sessão para as demais autoridades da GLEMT (imagem + texto com o link único).
 * Mesmo método da Composição da Loja: fundo sólido (evita "figurinha" no WhatsApp) e captura de aquecimento.
 */
const NOME_LOJA = 'A∴R∴L∴S∴ Acácia de Paranatinga nº 30';
const OURO = '#c9a84c';
const F = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const paraDataUrl = async (url) => {
  if (!url) return null;
  if (String(url).startsWith('data:')) return url;
  try {
    const resp = await fetch(url, { mode: 'cors', cache: 'force-cache' });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  } catch { return null; }
};
const cap = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '');

export default function ConviteAutoridades({ sessao, url, onFechar }) {
  const cartaoRef = useRef(null);
  const [logo, setLogo] = useState(null);
  const [processando, setProcessando] = useState(false);
  const [status, setStatus] = useState({ tipo: '', texto: '' });

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await supabase.from('dados_loja').select('logo_url').limit(1).maybeSingle();
      const l = await paraDataUrl(data?.logo_url);
      if (vivo) setLogo(l);
    })();
    return () => { vivo = false; };
  }, []);

  const chave = sessao?.data_sessao ? String(sessao.data_sessao).substring(0, 10) : '';
  const dt = chave ? new Date(chave + 'T00:00:00') : null;
  const valida = dt && !isNaN(dt);
  const ehHoje = valida && chave === new Date().toLocaleDateString('en-CA');
  const diaSemana = valida ? dt.toLocaleDateString('pt-BR', { weekday: 'long' }) : '';
  const dataNum = valida ? dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
  const dataLonga = valida ? dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) : '';
  const hora = sessao?.horario ? String(sessao.horario).substring(0, 5).replace(':', 'h') : '';
  const grauNome = sessao?.graus_sessao?.nome || '';
  const { nomeEsp, titulo, grauLinha } = dadosConvite(sessao);
  const grauTxt = grauNome ? (/^sess/i.test(grauNome) ? grauNome : `Sessão de ${grauNome}`) : 'Sessão';
  const classNome = (Array.isArray(sessao?.classificacoes_sessao) ? sessao.classificacoes_sessao[0] : sessao?.classificacoes_sessao)?.nome || '';
  const classTxt = classNome.replace(/^sess[aã]o\s+/i, '');
  const obs = String(sessao?.observacoes || '').trim();

  const dataTxt = valida ? dt.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) : '';
  const mensagem = () => `Prezadas Autoridades da GLEMT,\n\n${titulo}${grauLinha ? ` — ${grauLinha}` : ''}\n\nTemos a honra de convidá-las para abrilhantar a sessão em nossa Oficina, ${NOME_LOJA}${dataTxt ? `, em ${dataTxt}` : ''}${hora ? `, às ${hora}` : ''}.\n\nEscolha o seu cargo e confirme sua visita: ${url}\n\nTríplice e Fraternal Abraço de seus Irmãos!`;

  const gerarBlob = async () => {
    const no = cartaoRef.current;
    const opcoes = { pixelRatio: 2, backgroundColor: '#0f1e3d' };
    await toBlob(no, opcoes).catch(() => {});
    return toBlob(no, opcoes);
  };
  const nomeArquivo = `convite-autoridades-glemt-${chave || 'loja'}.png`;
  const ok = (t) => setStatus({ tipo: 'ok', texto: t });
  const erro = (t) => setStatus({ tipo: 'erro', texto: t });

  // Copia imagem + texto juntos (um único Ctrl+V). Alguns aplicativos colam só a imagem: use Compartilhar.
  const copiarTudo = async () => {
    setProcessando(true); setStatus({ tipo: '', texto: '' });
    try {
      if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') throw new Error('sem-clipboard');
      await navigator.clipboard.write([new window.ClipboardItem({
        'image/png': gerarBlob(),
        'text/plain': new Blob([mensagem()], { type: 'text/plain' }),
      })]);
      ok('✅ Imagem e texto copiados! Cole na conversa (Ctrl+V).');
    } catch (e) { console.error(e); erro('Seu navegador não permitiu copiar. Use "Compartilhar" ou "Baixar PNG".'); }
    finally { setProcessando(false); }
  };
  // Compartilhar: envia imagem + texto juntos pelo menu do aparelho (WhatsApp etc.)
  const compartilhar = async () => {
    setProcessando(true); setStatus({ tipo: '', texto: '' });
    try {
      const blob = await gerarBlob();
      const arq = new File([blob], nomeArquivo, { type: 'image/png' });
      if (!navigator.canShare || !navigator.canShare({ files: [arq] })) throw new Error('sem-share');
      await navigator.share({ files: [arq], text: mensagem() });
    } catch (e) {
      if (e?.name === 'AbortError') { /* cancelou */ }
      else { console.error(e); erro('Este aparelho não compartilha imagem com texto. Use "Copiar imagem + texto".'); }
    } finally { setProcessando(false); }
  };
  const copiarTexto = async (txt, msg) => {
    try { await navigator.clipboard.writeText(txt); ok(msg); } catch { erro('Seu navegador não permitiu copiar.'); }
  };
  const baixar = async () => {
    setProcessando(true); setStatus({ tipo: '', texto: '' });
    try {
      const blob = await gerarBlob();
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = u; a.download = nomeArquivo;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 1000);
      ok('✅ Imagem baixada.');
    } catch (e) { console.error(e); erro('❌ Não foi possível gerar a imagem.'); }
    finally { setProcessando(false); }
  };

  const btnBase = { flex: 1, padding: '0.6rem', borderRadius: 'var(--radius-lg)', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' };
  const suave = { ...btnBase, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)' };

  return createPortal(
    <div onClick={onFechar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 90, padding: '1rem', overflowY: 'auto' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '25rem', margin: '1rem 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)' }}>
          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--color-text)' }}>🖼️ Convite — Autoridades GLEMT</span>
          <button onClick={onFechar} title="Fechar" style={{ background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', color: 'var(--color-text)', borderRadius: '50%', width: '1.75rem', height: '1.75rem', cursor: 'pointer' }}>✕</button>
        </div>

        <div style={{ padding: '1rem', background: 'var(--color-surface-2)', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <div ref={cartaoRef} style={{ width: '340px', boxSizing: 'border-box', padding: '20px 20px 18px', fontFamily: F, background: 'linear-gradient(160deg, #0f1e3d 0%, #162a52 55%, #1b2f5c 100%)', border: `1px solid ${OURO}`, borderRadius: '16px', textAlign: 'center', color: '#fff' }}>
            {logo && <img src={logo} alt="" style={{ height: '54px', maxWidth: '120px', objectFit: 'contain', display: 'block', margin: '0 auto 8px' }} />}
            <div style={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '1.2px', color: OURO, textTransform: 'uppercase' }}>{NOME_LOJA}</div>
            <div style={{ width: '40px', height: '2px', background: OURO, margin: '8px auto 12px', opacity: 0.7 }} />
            <div style={{ fontSize: '11px', letterSpacing: '2px', color: OURO, fontWeight: 600 }}>CONVITE</div>
            <div style={{ fontSize: '21px', fontWeight: 800, marginTop: '10px', lineHeight: 1.2, textTransform: 'uppercase' }}>{titulo}</div>
            {grauLinha && <div style={{ fontSize: '13px', color: OURO, marginTop: '4px', fontWeight: 600 }}>{grauLinha}</div>}
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.8)', marginTop: '4px' }}>Autoridades da GLEMT</div>
            {classTxt && !nomeEsp && <div style={{ fontSize: '13px', color: OURO, marginTop: '3px', fontWeight: 600 }}>Sessão {classTxt}</div>}

            <div style={{ fontSize: '13px', lineHeight: 1.5, margin: '14px 4px 10px', color: 'rgba(255,255,255,0.9)' }}>Temos a honra de convidar as Autoridades da GLEMT para abrilhantar a nossa sessão. Sua presença será uma honra para nós!</div>

            <div style={{ background: 'rgba(201,168,76,0.14)', border: '1px solid rgba(201,168,76,0.5)', borderRadius: '10px', padding: '9px 10px', fontSize: '13px', lineHeight: 1.5 }}>
              {valida && <div style={{ fontWeight: 700 }}>{cap(diaSemana)}, {dataLonga}</div>}
              {hora && <div style={{ fontWeight: 700 }}>às {hora}</div>}
              {obs && <div style={{ fontSize: '11.5px', color: OURO, marginTop: '2px', whiteSpace: 'pre-line' }}>{obs}</div>}
            </div>

            <div style={{ width: '40px', height: '1px', background: OURO, margin: '12px auto 8px', opacity: 0.6 }} />
            <div style={{ fontSize: '14px', fontWeight: 700, lineHeight: 1.4, color: OURO }}>Tríplice e Fraternal Abraço!</div>
          </div>
        </div>

        <div style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={copiarTudo} disabled={processando} style={{ ...btnBase, background: 'var(--color-accent)', color: '#fff', border: 'none' }}>📋 Copiar imagem + texto</button>
            <button onClick={compartilhar} disabled={processando} style={suave}>📤 Compartilhar</button>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={baixar} disabled={processando} style={suave}>⬇️ Baixar PNG</button>
            <button onClick={() => copiarTexto(mensagem(), '✅ Texto copiado.')} style={suave}>💬 Só o texto</button>
            <button onClick={() => copiarTexto(url, '✅ Link copiado.')} disabled={!url} style={{ ...suave, opacity: url ? 1 : 0.5 }}>🔗 Copiar link</button>
          </div>
          {!url && <div style={{ border: '1px solid #f59e0b', borderRadius: 'var(--radius-lg)', padding: '0.6rem', textAlign: 'center', fontSize: '0.78rem', color: '#f59e0b' }}>Gere antes o link de visitantes: o texto está sem o link.</div>}
          <div style={{ fontSize: '0.72rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>Use "Copiar imagem + texto" e cole; se o aplicativo colar só a imagem, use "Compartilhar".</div>
          {status.texto && <div style={{ fontSize: '0.78rem', textAlign: 'center', color: status.tipo === 'ok' ? 'var(--color-success)' : 'var(--color-danger)' }}>{status.texto}</div>}
        </div>
      </div>
    </div>, document.body
  );
}
