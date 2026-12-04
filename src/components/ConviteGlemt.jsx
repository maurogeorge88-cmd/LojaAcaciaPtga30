import { useEffect, useRef, useState } from 'react';
import { toBlob } from 'html-to-image';
import { supabase } from '../supabaseClient';
import { AUTORIDADES_GLEMT } from './sistema/GestaoGlemt';

/**
 * Convite individual para as autoridades da GLEMT (nome, cargo e foto vêm de Dados da Loja).
 * Mesmo mecanismo do cartão de aniversário: vira imagem (copiar ou baixar PNG).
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

const iniciais = (n) => String(n || '').split(/\s+/).filter(p => p.length > 2).slice(0, 2).map(p => p[0].toUpperCase()).join('');

export default function ConviteGlemt({ sessao, url: urlBase, onFechar }) {
  const cartaoRef = useRef(null);
  const [dados, setDados] = useState(null);
  const [logo, setLogo] = useState(null);
  const [campo, setCampo] = useState('');
  const [foto, setFoto] = useState(null);
  const [processando, setProcessando] = useState(false);
  const [status, setStatus] = useState({ tipo: '', texto: '' });
  // Convite individual só para o Grão-Mestre e o Adjunto; as demais autoridades usam o link único
  const INDIVIDUAIS = AUTORIDADES_GLEMT.slice(0, 2);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const cols = ['logo_url', ...AUTORIDADES_GLEMT.flatMap(a => [a.campo, a.campo + '_foto'])].join(', ');
      const { data } = await supabase.from('dados_loja').select(cols).limit(1).maybeSingle();
      const l = await paraDataUrl(data?.logo_url);
      if (!vivo) return;
      setDados(data || {}); setLogo(l);
      const primeira = INDIVIDUAIS.find(a => data?.[a.campo]);
      setCampo(primeira?.campo || '');
    })();
    return () => { vivo = false; };
  }, []);

  const aut = AUTORIDADES_GLEMT.find(a => a.campo === campo);
  // Link próprio da autoridade: abre direto a página de confirmação da GLEMT
  const url = urlBase && campo ? `${urlBase}&glemt=${campo}` : '';
  const nome = aut ? dados?.[aut.campo] : '';
  const fotoOrig = aut ? dados?.[aut.campo + '_foto'] : '';
  useEffect(() => {
    let vivo = true;
    paraDataUrl(fotoOrig).then(f => { if (vivo) setFoto(f); });
    return () => { vivo = false; };
  }, [fotoOrig]);

  // Data / horário / grau da sessão
  const dataSess = sessao?.data_sessao ? new Date(String(sessao.data_sessao).substring(0, 10) + 'T00:00:00') : null;
  const dataTxt = dataSess && !isNaN(dataSess)
    ? dataSess.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) : '';
  const horaTxt = sessao?.horario ? String(sessao.horario).substring(0, 5).replace(':', 'h') : '';
  const grauTxt = sessao?.graus_sessao?.nome || '';
  const classNome = (Array.isArray(sessao?.classificacoes_sessao) ? sessao.classificacoes_sessao[0] : sessao?.classificacoes_sessao)?.nome || '';
  const classTxt = classNome ? (/^sess/i.test(classNome) ? classNome : `Sessão ${classNome}`) : '';
  const pronto = !!dados && !!nome;

  // Link único das demais autoridades (escolhem o cargo na própria página)
  const urlAut = urlBase ? `${urlBase}&glemt=autoridades` : '';
  const mensagemAut = () => `Prezadas Autoridades da GLEMT,\n\nTemos a honra de convidá-las para abrilhantar a sessão em nossa Oficina, ${NOME_LOJA}${dataTxt ? `, em ${dataTxt}` : ''}${horaTxt ? `, às ${horaTxt}` : ''}!\n\nEscolha o seu cargo e confirme sua visita: ${urlAut}\n\nTríplice e Fraternal Abraço de seus Irmãos!`;

  const gerarBlob = () => toBlob(cartaoRef.current, { pixelRatio: 2, cacheBust: true });
  const nomeArquivo = `convite-glemt-${String(nome || 'autoridade').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')}.png`;

  const copiar = async () => {
    setProcessando(true); setStatus({ tipo: '', texto: '' });
    try {
      if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') throw new Error('sem-clipboard');
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': gerarBlob() })]);
      setStatus({ tipo: 'ok', texto: '✅ Imagem copiada! Cole na conversa (Ctrl+V).' });
    } catch (e) {
      console.error(e);
      setStatus({ tipo: 'erro', texto: 'Seu navegador não permitiu copiar. Use "Baixar PNG".' });
    } finally { setProcessando(false); }
  };
  const copiarTexto = async (txt, ok) => {
    try { await navigator.clipboard.writeText(txt); setStatus({ tipo: 'ok', texto: ok }); }
    catch { setStatus({ tipo: 'erro', texto: 'Seu navegador não permitiu copiar.' }); }
  };
  const mensagem = () => `Ir∴ ${nome},\n\nTemos a honra de convidá-lo para abrilhantar a sessão em nossa Oficina, ${NOME_LOJA}${dataTxt ? `, em ${dataTxt}` : ''}${horaTxt ? `, às ${horaTxt}` : ''}!\n\nConfirme sua visita: ${url}\n\nTríplice e Fraternal Abraço de seus Irmãos!`;
  const baixar = async () => {
    setProcessando(true); setStatus({ tipo: '', texto: '' });
    try {
      const blob = await gerarBlob();
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = u; a.download = nomeArquivo;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 1000);
      setStatus({ tipo: 'ok', texto: '✅ Imagem baixada.' });
    } catch (e) {
      console.error(e);
      setStatus({ tipo: 'erro', texto: '❌ Não foi possível gerar a imagem.' });
    } finally { setProcessando(false); }
  };

  const btnBase = { flex: 1, padding: '0.6rem', borderRadius: 'var(--radius-lg)', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' };

  return (
    <div onClick={onFechar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 80, padding: '1rem', overflowY: 'auto' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '25rem', margin: '1rem 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)' }}>
          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--color-text)' }}>🎖️ Convite GLEMT</span>
          <button onClick={onFechar} title="Fechar" style={{ background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', color: 'var(--color-text)', borderRadius: '50%', width: '1.75rem', height: '1.75rem', cursor: 'pointer' }}>✕</button>
        </div>

        <div style={{ padding: '0.8rem 1rem 0' }}>
          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', display: 'block', marginBottom: '0.2rem' }}>Autoridade convidada</label>
          <select value={campo} onChange={e => { setCampo(e.target.value); setStatus({ tipo: '', texto: '' }); }}
            style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: 'var(--radius-md)', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', fontSize: '0.9rem' }}>
            {INDIVIDUAIS.map(a => <option key={a.campo} value={a.campo} disabled={!dados?.[a.campo]}>{a.rotulo}{dados?.[a.campo] ? ` — ${dados[a.campo]}` : ' (não informado)'}</option>)}
          </select>
          {dados && !url && <div style={{ fontSize: '0.78rem', color: '#f59e0b', marginTop: '0.5rem' }}>Gere antes o link de visitantes (botão "Gerar link de visitantes" nesta tela) para poder copiar a mensagem com o link.</div>}
        </div>

        <div style={{ padding: '1rem', background: 'var(--color-surface-2)', margin: '0.8rem 0 0', display: 'flex', justifyContent: 'center', minHeight: '10rem', alignItems: 'center' }}>
          {!dados ? <span style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Preparando convite…</span> : !nome ? <span style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Cadastre as autoridades em Dados da Loja.</span> : (
            <div ref={cartaoRef} style={{ width: '340px', boxSizing: 'border-box', padding: '20px 20px 18px', fontFamily: F, background: 'linear-gradient(160deg, #0f1e3d 0%, #162a52 55%, #1b2f5c 100%)', border: `1px solid ${OURO}`, borderRadius: '16px', textAlign: 'center', color: '#fff' }}>
              {logo && <img src={logo} alt="" style={{ height: '54px', maxWidth: '120px', objectFit: 'contain', display: 'block', margin: '0 auto 8px' }} />}
              <div style={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '1.2px', color: OURO, textTransform: 'uppercase' }}>{NOME_LOJA}</div>
              <div style={{ width: '40px', height: '2px', background: OURO, margin: '8px auto 12px', opacity: 0.7 }} />
              <div style={{ fontSize: '11px', letterSpacing: '2px', color: OURO, fontWeight: 600 }}>CONVITE ESPECIAL</div>

              <div style={{ width: '150px', height: '150px', borderRadius: '50%', margin: '12px auto 0', border: `3px solid ${OURO}`, background: '#243a66', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {foto ? <img src={foto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 25%' }} /> : <span style={{ fontSize: '48px', fontWeight: 800, color: OURO }}>{iniciais(nome)}</span>}
              </div>
              <div style={{ fontSize: '19px', fontWeight: 800, marginTop: '10px', lineHeight: 1.2 }}>Ir∴ {nome}</div>
              <div style={{ fontSize: '12px', color: OURO, marginTop: '3px', fontWeight: 600 }}>{aut?.rotulo} da GLEMT</div>

              <div style={{ fontSize: '13px', lineHeight: 1.5, margin: '14px 4px 10px', color: 'rgba(255,255,255,0.9)' }}>Temos a honra de convidá-lo para abrilhantar a sessão em nossa Oficina!</div>

              <div style={{ background: 'rgba(201,168,76,0.14)', border: '1px solid rgba(201,168,76,0.5)', borderRadius: '10px', padding: '9px 10px', fontSize: '13px', lineHeight: 1.5 }}>
                {dataTxt && <div style={{ fontWeight: 700 }}>{dataTxt.charAt(0).toUpperCase() + dataTxt.slice(1)}{horaTxt ? ` · ${horaTxt}` : ''}</div>}
                {grauTxt && <div>{/^sess/i.test(grauTxt) ? grauTxt : `Sessão de ${grauTxt}`}</div>}
                {classTxt && <div style={{ fontWeight: 700, color: OURO }}>{classTxt}</div>}
                {sessao?.observacoes && <div style={{ fontSize: '11.5px', color: OURO, marginTop: '2px' }}>{sessao.observacoes}</div>}
              </div>

              <div style={{ width: '40px', height: '1px', background: OURO, margin: '12px auto 8px', opacity: 0.6 }} />
              <div style={{ fontSize: '14px', fontWeight: 700, lineHeight: 1.4, color: OURO }}>Tríplice e Fraternal Abraço de seus Irmãos!</div>
            </div>
          )}
        </div>

        <div style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={copiar} disabled={processando || !pronto} style={{ ...btnBase, background: 'var(--color-accent)', color: '#fff', border: 'none', opacity: pronto ? 1 : 0.5 }}>📋 Copiar imagem</button>
            <button onClick={baixar} disabled={processando || !pronto} style={{ ...btnBase, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', opacity: pronto ? 1 : 0.5 }}>⬇️ Baixar PNG</button>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button onClick={() => copiarTexto(url, '✅ Link copiado.')} disabled={!url} style={{ ...btnBase, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', opacity: url ? 1 : 0.5 }}>🔗 Copiar link</button>
            <button onClick={() => copiarTexto(mensagem(), '✅ Mensagem copiada. Cole junto com a imagem.')} disabled={!pronto || !url} style={{ ...btnBase, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', opacity: (pronto && url) ? 1 : 0.5 }}>💬 Copiar mensagem</button>
          </div>
          <div style={{ fontSize: '0.72rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>Envie a imagem e, junto, a mensagem com o link (ele é clicável na mensagem).</div>
          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.7rem' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--color-text)', marginBottom: '0.4rem' }}>👥 Demais autoridades (link único)</div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button onClick={() => copiarTexto(urlAut, '✅ Link único copiado.')} disabled={!urlAut} style={{ ...btnBase, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', opacity: urlAut ? 1 : 0.5 }}>🔗 Copiar link</button>
              <button onClick={() => copiarTexto(mensagemAut(), '✅ Mensagem copiada.')} disabled={!urlAut} style={{ ...btnBase, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', opacity: urlAut ? 1 : 0.5 }}>💬 Copiar mensagem</button>
            </div>
            <div style={{ fontSize: '0.72rem', textAlign: 'center', color: 'var(--color-text-muted)', marginTop: '0.4rem' }}>Cada autoridade escolhe o próprio cargo; o cargo escolhido some da lista.</div>
          </div>
          {status.texto && <div style={{ fontSize: '0.78rem', textAlign: 'center', color: status.tipo === 'ok' ? 'var(--color-success)' : 'var(--color-danger)' }}>{status.texto}</div>}
        </div>
      </div>
    </div>
  );
}
