import { useEffect, useRef, useState } from 'react';
import { toBlob } from 'html-to-image';
import { supabase } from '../../supabaseClient';

/**
 * Cartão de felicitações pelas Bodas (aniversário de casamento) do irmão e da cunhada.
 * Mesmo mecanismo do CartaoAniversario: o cartão vira imagem (copiar ou baixar PNG),
 * com cores fixas para sair igual em qualquer tema.
 */
const NOME_LOJA = 'A∴R∴L∴S∴ Acácia de Paranatinga nº 30';
const OURO = '#c9a84c';
const FUNDO = '#13244a';
const F = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Nomes tradicionais das Bodas (só existem para alguns números de anos)
const NOMES_BODAS = {
  1: 'Algodão', 2: 'Papel', 3: 'Couro', 4: 'Flores', 5: 'Madeira', 6: 'Açúcar', 7: 'Lã', 8: 'Barro',
  9: 'Cerâmica', 10: 'Estanho', 11: 'Aço', 12: 'Seda', 13: 'Linho', 14: 'Marfim', 15: 'Cristal',
  20: 'Porcelana', 25: 'Prata', 30: 'Pérola', 35: 'Coral', 40: 'Rubi', 45: 'Safira', 50: 'Ouro',
  55: 'Esmeralda', 60: 'Diamante', 65: 'Platina', 70: 'Vinho', 75: 'Brilhante',
};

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

const iniciais = (nome) => {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '';
  return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
};

function Medalhao({ foto, nome }) {
  return (
    <div style={{ width: '92px', height: '92px', borderRadius: '50%', border: `3px solid ${OURO}`, background: '#243a66', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {foto
        ? <img src={foto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <span style={{ fontSize: '30px', fontWeight: 700, color: OURO }}>{iniciais(nome)}</span>}
    </div>
  );
}

export default function CartaoBodas({ nomeIrmao, nomeEsposa, fotoIrmao, fotoEsposa, anos, dataBodas, onFechar }) {
  const cartaoRef = useRef(null);
  const [pronto, setPronto] = useState(false);
  const [foto, setFoto] = useState(null);
  const [fotoEsp, setFotoEsp] = useState(null);
  const [logo, setLogo] = useState(null);
  const [fotoFalhou, setFotoFalhou] = useState(false);
  const [processando, setProcessando] = useState(false);
  const [status, setStatus] = useState({ tipo: '', texto: '' });

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data: loja } = await supabase.from('dados_loja').select('logo_url').maybeSingle();
      const [f, fe, l] = await Promise.all([paraDataUrl(fotoIrmao), paraDataUrl(fotoEsposa), paraDataUrl(loja?.logo_url)]);
      if (!vivo) return;
      setFoto(f); setFotoEsp(fe); setLogo(l);
      setFotoFalhou((!!fotoIrmao && !f) || (!!fotoEsposa && !fe));
      setPronto(true);
    })();
    return () => { vivo = false; };
  }, [fotoIrmao, fotoEsposa]);

  const nomeTradicional = NOMES_BODAS[anos];
  const dataTxt = dataBodas instanceof Date && !isNaN(dataBodas)
    ? dataBodas.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' }) : '';
  const nomeArquivo = `bodas-${String(nomeIrmao || 'irmao').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')}.png`;
  // Garante que as fotos estão decodificadas e faz uma captura de aquecimento:
  // sem isso a primeira imagem gerada pode sair sem as fotos.
  const gerarBlob = async () => {
    const no = cartaoRef.current;
    await Promise.all([...no.querySelectorAll('img')].map(i => (i.decode ? i.decode().catch(() => {}) : Promise.resolve())));
    await toBlob(no, { pixelRatio: 2 }).catch(() => {});
    return toBlob(no, { pixelRatio: 2 });
  };

  const copiar = async () => {
    setProcessando(true); setStatus({ tipo: '', texto: '' });
    try {
      if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') throw new Error('sem-clipboard');
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': gerarBlob() })]);
      setStatus({ tipo: 'ok', texto: '✅ Imagem copiada! Cole no grupo.' });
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

  const caixa = { flex: 1, padding: '9px 4px', borderRadius: '10px', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(201,168,76,0.45)', display: 'flex', flexDirection: 'column', justifyContent: 'center' };
  const txt = { fontSize: '13px', lineHeight: 1.55, color: 'rgba(255,255,255,0.88)' };

  return (
    <div onClick={onFechar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3300, padding: '1rem', overflowY: 'auto' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '25rem', boxShadow: 'var(--shadow-xl)', overflow: 'hidden', margin: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)' }}>
          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--color-text)' }}>💑 Cartão de Bodas</span>
          <button onClick={onFechar} title="Fechar" style={{ background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', color: 'var(--color-text)', borderRadius: '50%', width: '1.75rem', height: '1.75rem', cursor: 'pointer' }}>×</button>
        </div>

        <div style={{ padding: '1rem', background: 'var(--color-surface-2)', display: 'flex', justifyContent: 'center', minHeight: '12rem', alignItems: 'center', overflowX: 'auto' }}>
          {!pronto ? <span style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Preparando cartão…</span> : (
            <div ref={cartaoRef} style={{ width: '340px', flexShrink: 0, boxSizing: 'border-box', padding: '20px 20px 18px', fontFamily: F, background: `linear-gradient(160deg, #0f1e3d 0%, ${FUNDO} 55%, #1b2f5c 100%)`, border: `1px solid ${OURO}`, borderRadius: '16px', color: '#fff', textAlign: 'center' }}>
              {logo && <img src={logo} alt="" style={{ height: '54px', maxWidth: '120px', objectFit: 'contain', display: 'block', margin: '0 auto 8px' }} />}
              <div style={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '1.2px', color: OURO, textTransform: 'uppercase' }}>{NOME_LOJA}</div>
              <div style={{ width: '40px', height: '2px', background: OURO, margin: '8px auto 16px', opacity: 0.7 }} />

              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                <Medalhao foto={foto} nome={nomeIrmao} />
                <div style={{ width: '34px', height: '34px', borderRadius: '50%', background: OURO, margin: '0 -10px', zIndex: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `3px solid ${FUNDO}`, flexShrink: 0 }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill={FUNDO}><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 5 6.3 5c2 0 3.5 1.1 4.2 2.4h3C14.2 6.1 15.700 5 17.700 5 21 5 23.100 8.300 21.600 11.800 19.500 16.400 12 21 12 21z" /></svg>
                </div>
                <Medalhao foto={fotoEsp} nome={nomeEsposa} />
              </div>

              <div style={{ marginTop: '16px', fontSize: '12px', letterSpacing: '1px', color: OURO, textTransform: 'uppercase', fontWeight: 600 }}>Parabéns pelas Bodas</div>
              <div style={{ fontSize: '19px', fontWeight: 800, marginTop: '5px', lineHeight: 1.25 }}>Ir∴ {nomeIrmao}</div>
              <div style={{ fontSize: '13px', color: OURO, margin: '1px 0' }}>&amp;</div>
              <div style={{ fontSize: '19px', fontWeight: 800, lineHeight: 1.25 }}>{nomeEsposa}</div>

              <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '14px' }}>
                <div style={caixa}>
                  <div style={{ fontSize: '26px', fontWeight: 800, color: OURO, lineHeight: 1 }}>{anos}</div>
                  <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.7)', marginTop: '4px' }}>{anos === 1 ? 'ano de união' : 'anos de união'}</div>
                </div>
                {nomeTradicional && (
                  <div style={caixa}>
                    <div style={{ fontSize: '15px', fontWeight: 800, color: OURO, lineHeight: 1.4 }}>Bodas de<br />{nomeTradicional}</div>
                  </div>
                )}
              </div>

              <div style={{ ...txt, marginTop: '16px' }}>Nesta data tão especial, os Irmãos elevam suas preces ao <b style={{ color: '#fff' }}>Grande Arquiteto do Universo</b> pela união de vocês.</div>
              <div style={{ ...txt, marginTop: '6px' }}>Que a <b style={{ color: '#fff' }}>Sabedoria</b> ilumine, a <b style={{ color: '#fff' }}>Força</b> sustente e a <b style={{ color: '#fff' }}>Beleza</b> adorne cada dia do lar de vocês.</div>
              <div style={{ marginTop: '8px', fontSize: '12px', fontStyle: 'italic', color: 'rgba(255,255,255,0.55)' }}>Saúde, Força e União</div>
              <div style={{ width: '60px', height: '2px', background: OURO, margin: '12px auto 10px', opacity: 0.6 }} />
              <div style={{ fontSize: '14px', fontWeight: 700, lineHeight: 1.4, color: OURO }}>Tríplice e Fraternal Abraço de seus Irmãos!</div>
              {dataTxt && <div style={{ marginTop: '12px', fontSize: '10px', color: 'rgba(255,255,255,0.45)' }}>{dataTxt}</div>}
            </div>
          )}
        </div>

        <div style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={copiar} disabled={processando || !pronto} style={{ flex: 1, padding: '0.7rem', background: 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: 700, fontSize: '0.85rem', cursor: processando ? 'wait' : 'pointer', opacity: (processando || !pronto) ? 0.7 : 1 }}>📋 Copiar imagem</button>
            <button onClick={baixar} disabled={processando || !pronto} style={{ flex: 1, padding: '0.7rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', fontWeight: 700, fontSize: '0.85rem', cursor: processando ? 'wait' : 'pointer', opacity: (processando || !pronto) ? 0.7 : 1 }}>⬇️ Baixar PNG</button>
          </div>
          {fotoFalhou && <div style={{ fontSize: '0.75rem', textAlign: 'center', color: '#f59e0b' }}>Não foi possível carregar alguma foto; o cartão sai com as iniciais.</div>}
          {status.texto && <div style={{ fontSize: '0.78rem', textAlign: 'center', color: status.tipo === 'ok' ? 'var(--color-success)' : 'var(--color-danger)' }}>{status.texto}</div>}
        </div>
      </div>
    </div>
  );
}
