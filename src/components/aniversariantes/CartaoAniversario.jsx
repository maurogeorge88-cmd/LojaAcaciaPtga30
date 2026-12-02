import { useEffect, useRef, useState } from 'react';
import { toBlob } from 'html-to-image';
import { supabase } from '../../supabaseClient';

/**
 * Cartão de felicitações do irmão aniversariante: foto, nome, idade e tempo de
 * Maçonaria (data de iniciação). Mesmo mecanismo da Composição da Loja: o cartão
 * vira imagem (copiar para colar no grupo ou baixar PNG). Cores fixas, para a
 * imagem sair igual em qualquer tema.
 */
const NOME_LOJA = 'A∴R∴L∴S∴ Acácia de Paranatinga nº 30';
const OURO = '#c9a84c';
const F = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Converte a imagem em data URL (evita bloqueio de CORS ao gerar o PNG)
const paraDataUrl = async (url) => {
  if (!url) return null;
  try {
    const resp = await fetch(url, { mode: 'cors', cache: 'force-cache' });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
  } catch { return null; }
};

const anosEntre = (iso, hoje = new Date()) => {
  if (!iso) return null;
  const d = iso instanceof Date ? iso : new Date(String(iso).substring(0, 10) + 'T00:00:00');
  if (isNaN(d)) return null;
  let a = hoje.getFullYear() - d.getFullYear();
  if (hoje.getMonth() < d.getMonth() || (hoje.getMonth() === d.getMonth() && hoje.getDate() < d.getDate())) a--;
  return a;
};

export default function CartaoAniversario({ irmaoId, nome, dataNascimento, fotoUrl, onFechar }) {
  const cartaoRef = useRef(null);
  const [pronto, setPronto] = useState(false);
  const [foto, setFoto] = useState(null);
  const [logo, setLogo] = useState(null);
  const [anosMaconaria, setAnosMaconaria] = useState(null);
  const [fotoFalhou, setFotoFalhou] = useState(false);
  const [processando, setProcessando] = useState(false);
  const [status, setStatus] = useState({ tipo: '', texto: '' });

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [{ data: loja }, { data: irm }] = await Promise.all([
        supabase.from('dados_loja').select('logo_url').maybeSingle(),
        irmaoId ? supabase.from('irmaos').select('data_iniciacao').eq('id', irmaoId).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      const [f, l] = await Promise.all([paraDataUrl(fotoUrl), paraDataUrl(loja?.logo_url)]);
      if (!vivo) return;
      setFoto(f); setLogo(l); setFotoFalhou(!!fotoUrl && !f);
      const anos = anosEntre(irm?.data_iniciacao);
      setAnosMaconaria(anos != null && anos >= 1 ? anos : null);
      setPronto(true);
    })();
    return () => { vivo = false; };
  }, [irmaoId, fotoUrl]);

  const dn = dataNascimento ? new Date(dataNascimento instanceof Date ? dataNascimento : String(dataNascimento).substring(0, 10) + 'T00:00:00') : null;
  const hoje = new Date();
  const idade = dn && !isNaN(dn) ? anosEntre(dn, hoje) : null;
  // Data do cartão: o aniversário no ano corrente ("02 de dezembro")
  const dataTxt = dn && !isNaN(dn)
    ? new Date(hoje.getFullYear(), dn.getMonth(), dn.getDate()).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' })
    : '';
  const nomeArquivo = `aniversario-${String(nome || 'irmao').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')}.png`;

  const gerarBlob = () => toBlob(cartaoRef.current, { pixelRatio: 2, cacheBust: true });

  const copiar = async () => {
    setProcessando(true); setStatus({ tipo: '', texto: '' });
    try {
      if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') throw new Error('sem-clipboard');
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': gerarBlob() })]);
      setStatus({ tipo: 'ok', texto: '✅ Imagem copiada! Cole no grupo (Ctrl+V).' });
    } catch (e) {
      console.error('Erro ao copiar imagem:', e);
      setStatus({ tipo: 'erro', texto: 'Seu navegador não permitiu copiar. Use "Baixar PNG".' });
    } finally { setProcessando(false); }
  };

  const baixar = async () => {
    setProcessando(true); setStatus({ tipo: '', texto: '' });
    try {
      const blob = await gerarBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = nomeArquivo;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus({ tipo: 'ok', texto: '✅ Imagem baixada.' });
    } catch (e) {
      console.error('Erro ao gerar imagem:', e);
      setStatus({ tipo: 'erro', texto: '❌ Não foi possível gerar a imagem.' });
    } finally { setProcessando(false); }
  };

  const caixa = { flex: 1, padding: '9px 4px', borderRadius: '10px', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(201,168,76,0.45)' };

  return (
    <div onClick={onFechar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 70, padding: '1rem', overflowY: 'auto' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '25rem', boxShadow: 'var(--shadow-xl)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)' }}>
          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--color-text)' }}>🎂 Cartão de aniversário</span>
          <button onClick={onFechar} title="Fechar" style={{ background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', color: 'var(--color-text)', borderRadius: '50%', width: '1.75rem', height: '1.75rem', cursor: 'pointer' }}>×</button>
        </div>

        <div style={{ padding: '1rem', background: 'var(--color-surface-2)', display: 'flex', justifyContent: 'center', minHeight: '12rem', alignItems: 'center' }}>
          {!pronto ? <span style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Preparando cartão…</span> : (
            <div ref={cartaoRef} style={{ width: '340px', boxSizing: 'border-box', padding: '20px 20px 18px', fontFamily: F, background: 'linear-gradient(160deg, #0f1e3d 0%, #162a52 55%, #1b2f5c 100%)', border: `1px solid ${OURO}`, borderRadius: '16px', color: '#fff', textAlign: 'center' }}>
              {logo && <img src={logo} alt="" style={{ height: '54px', maxWidth: '120px', objectFit: 'contain', display: 'block', margin: '0 auto 8px' }} />}
              <div style={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '1.2px', color: OURO, textTransform: 'uppercase' }}>{NOME_LOJA}</div>
              <div style={{ width: '40px', height: '2px', background: OURO, margin: '8px auto 14px', opacity: 0.7 }} />

              <div style={{ width: '124px', height: '124px', borderRadius: '50%', margin: '0 auto', border: `3px solid ${OURO}`, background: '#243a66', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {foto ? <img src={foto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: '58px' }}>👤</span>}
              </div>

              <div style={{ marginTop: '14px', fontSize: '12px', letterSpacing: '1px', color: OURO, textTransform: 'uppercase', fontWeight: 600 }}>Feliz aniversário</div>
              <div style={{ fontSize: '21px', fontWeight: 800, marginTop: '4px', lineHeight: 1.2 }}>{nome}</div>

              <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '14px' }}>
                {idade != null && (
                  <div style={caixa}>
                    <div style={{ fontSize: '24px', fontWeight: 800, color: OURO, lineHeight: 1 }}>{idade}</div>
                    <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.7)', marginTop: '4px' }}>{idade === 1 ? 'ano de vida' : 'anos de vida'}</div>
                  </div>
                )}
                {anosMaconaria != null && (
                  <div style={caixa}>
                    <div style={{ fontSize: '24px', fontWeight: 800, color: OURO, lineHeight: 1 }}>{anosMaconaria}</div>
                    <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.7)', marginTop: '4px' }}>{anosMaconaria === 1 ? 'ano de Maçonaria' : 'anos de Maçonaria'}</div>
                  </div>
                )}
              </div>

              <div style={{ marginTop: '16px', fontSize: '13px', lineHeight: 1.5, color: 'rgba(255,255,255,0.88)' }}>Que o G∴A∴D∴U∴ continue iluminando seus passos.</div>
              <div style={{ marginTop: '4px', fontSize: '14px', fontWeight: 700, lineHeight: 1.4, color: OURO }}>Tríplice e Fraternal Abraço de seus Irmãos!</div>
              {dataTxt && <div style={{ marginTop: '12px', fontSize: '10px', color: 'rgba(255,255,255,0.45)' }}>{dataTxt}</div>}
            </div>
          )}
        </div>

        <div style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={copiar} disabled={processando || !pronto} style={{ flex: 1, padding: '0.6rem', background: 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: 700, fontSize: '0.85rem', cursor: processando ? 'wait' : 'pointer', opacity: (processando || !pronto) ? 0.7 : 1 }}>📋 Copiar imagem</button>
            <button onClick={baixar} disabled={processando || !pronto} style={{ flex: 1, padding: '0.6rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', fontWeight: 700, fontSize: '0.85rem', cursor: processando ? 'wait' : 'pointer', opacity: (processando || !pronto) ? 0.7 : 1 }}>⬇️ Baixar PNG</button>
          </div>
          {fotoFalhou && <div style={{ fontSize: '0.75rem', textAlign: 'center', color: '#f59e0b' }}>Não foi possível carregar a foto; o cartão sai sem ela.</div>}
          {status.texto && <div style={{ fontSize: '0.78rem', textAlign: 'center', color: status.tipo === 'ok' ? 'var(--color-success)' : 'var(--color-danger)' }}>{status.texto}</div>}
        </div>
      </div>
    </div>
  );
}
