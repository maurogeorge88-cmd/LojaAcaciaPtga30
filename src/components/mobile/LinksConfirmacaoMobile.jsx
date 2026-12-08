// Presença — versão celular: links de presença (Loja, QR, visitantes, GLEMT) e confirmação
// de quem veio de fato (visitantes e registros pelo QR). Mesmas funções do banco da Recepção do PC.
import { useEffect, useRef, useState, useCallback } from 'react';
import QRCode from 'qrcode';
import { supabase } from '../../supabaseClient';
import { calcularElegiveis } from '../../utils/elegiveisSessao';
import ConviteGlemt from '../ConviteGlemt';
import ConviteAutoridades from '../ConviteAutoridades';
import ConviteVisitantes from '../ConviteVisitantes';
import ConviteSessao from '../ConviteSessao';

const TXT = 'var(--color-text)';
const MUT = 'var(--color-text-muted)';
const BRD = 'var(--color-border)';
const BRD2 = 'var(--color-border-light)';
const ACC = 'var(--color-accent)';
const POLL_MS = 3000;
const hora = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');

const st = {
  card: { background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 10, padding: '0.6rem 0.75rem', color: TXT },
  btn: { background: ACC, color: '#fff', border: 'none', borderRadius: 8, height: '2.6rem', fontWeight: 700, fontSize: '0.9rem', width: '100%' },
  sec: { background: 'transparent', color: TXT, border: `1px solid ${BRD2}`, borderRadius: 8, height: '2.4rem', fontWeight: 600, fontSize: '0.82rem', width: '100%' },
  perigo: { background: 'transparent', color: '#ef4444', border: '1px solid rgba(239,68,68,0.5)', borderRadius: 8, height: '2.4rem', fontWeight: 600, fontSize: '0.82rem', width: '100%' },
  ok: { background: '#10b981', color: '#fff', border: 'none', borderRadius: 8, height: '2.6rem', fontWeight: 700, fontSize: '0.9rem', width: '100%' },
  input: { width: '100%', height: '2.5rem', padding: '0 0.7rem', borderRadius: 8, background: 'var(--color-bg)', color: TXT, border: `1px solid ${BRD2}`, fontSize: '0.88rem', boxSizing: 'border-box' },
  mut: { fontSize: '0.75rem', color: MUT },
};

function Chip({ on, cor, children, onClick }) {
  return <button type="button" onClick={onClick} style={{ border: `1px solid ${on ? (cor || ACC) : BRD2}`, background: on ? (cor || ACC) : 'transparent', color: on ? '#fff' : TXT, borderRadius: 999, padding: '0.4rem 0.8rem', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap' }}>{children}</button>;
}
function Etiqueta({ cor, children }) {
  return <span style={{ background: `${cor}29`, color: cor, borderRadius: 99, padding: '2px 9px', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{children}</span>;
}
function Folha({ titulo, onFechar, children, voltar }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3000, display: 'flex', alignItems: 'flex-end' }} onClick={onFechar}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', color: TXT, width: '100%', maxHeight: '94vh', height: '94vh', borderRadius: '16px 16px 0 0', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '0.8rem 1rem', borderBottom: `1px solid ${BRD}`, display: 'flex', alignItems: 'center', gap: 8 }}>
          {voltar && <button onClick={voltar} aria-label="Voltar" style={{ background: 'none', border: 'none', fontSize: '1.4rem', color: MUT, lineHeight: 1, padding: 0 }}>‹</button>}
          <h3 style={{ margin: 0, fontSize: '1rem', color: TXT, flex: 1 }}>{titulo}</h3>
          <button onClick={onFechar} aria-label="Fechar" style={{ background: 'none', border: 'none', fontSize: '1.5rem', color: MUT, lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: '0.9rem 1rem', overflowY: 'auto', flex: 1 }}>{children}</div>
      </div>
    </div>
  );
}

// ───────────── Dados da Recepção (sessão, links, visitantes, registros por QR)
function useRecepcao(sessaoId, poll) {
  const [d, setD] = useState({ sessao: null, elegiveis: [], presentes: new Set(), qrPend: [], bloqueios: [], visitas: [], linkVis: null, linkPres: null, linkIrm: null, lojas: [], carregando: true });
  const voando = useRef(false);

  const dinamico = useCallback(async () => {
    if (voando.current) return;
    voando.current = true;
    try {
      const [reg, qp, vp, lv, lp, bq, li] = await Promise.all([
        supabase.from('registros_presenca').select('membro_id, presente').eq('sessao_id', sessaoId),
        supabase.from('presencas_qr').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: true }),
        supabase.from('visitas_pendentes').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: true }),
        supabase.from('sessao_link_visitas').select('*').eq('sessao_id', sessaoId).maybeSingle(),
        supabase.from('sessao_presenca_qr').select('*').eq('sessao_id', sessaoId).maybeSingle(),
        supabase.from('presencas_qr_bloqueios').select('*').eq('sessao_id', sessaoId).order('created_at', { ascending: false }),
        supabase.from('sessao_link_presenca_irm').select('*').eq('sessao_id', sessaoId).maybeSingle(),
      ]);
      setD(p => ({ ...p, presentes: new Set((reg.data || []).filter(r => r.presente).map(r => String(r.membro_id))), qrPend: qp.data || [], visitas: vp.data || [], linkVis: lv.data || null, linkPres: lp.data || null, bloqueios: bq.data || [], linkIrm: li?.data || null }));
    } finally { voando.current = false; }
  }, [sessaoId]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data: s } = await supabase.from('sessoes_presenca')
        .select('*, graus_sessao:grau_sessao_id (id, nome, grau_minimo_requerido), classificacoes_sessao:classificacao_id (nome)').eq('id', sessaoId).maybeSingle();
      let eleg = [];
      if (s) {
        const [{ data: hist }, { data: irm }] = await Promise.all([
          supabase.from('historico_situacoes').select('*').in('status', ['ativa', 'vencida']),
          supabase.from('irmaos')
            .select('id, nome, cim, foto_url, situacao, data_nascimento, data_iniciacao, data_elevacao, data_exaltacao, mestre_instalado, data_instalacao, data_licenca, data_desligamento, data_falecimento, data_ingresso_loja')
            .eq('status', 'ativo').order('nome'),
        ]);
        eleg = calcularElegiveis(s, irm || [], hist || []);
      }
      const { data: ls } = await supabase.from('lojas_visitantes').select('*').eq('ativa', true).order('nome');
      if (!vivo) return;
      setD(p => ({ ...p, sessao: s, elegiveis: eleg, lojas: (ls || []).filter(l => !l.eh_potencia) }));
      await dinamico();
      if (vivo) setD(p => ({ ...p, carregando: false }));
    })();
    return () => { vivo = false; };
  }, [sessaoId, dinamico]);

  useEffect(() => {
    if (!poll) return undefined;
    const t = setInterval(() => { if (!document.hidden) dinamico(); }, POLL_MS);
    return () => clearInterval(t);
  }, [poll, dinamico]);

  return { ...d, recarregar: dinamico, setLojas: (fn) => setD(p => ({ ...p, lojas: fn(p.lojas) })) };
}

function useAviso() {
  const [msg, setMsg] = useState('');
  const aviso = useCallback((t) => { setMsg(t); setTimeout(() => setMsg(''), 3500); }, []);
  const Toast = msg ? <div style={{ position: 'fixed', top: 10, left: 10, right: 10, zIndex: 3500, padding: '0.7rem 0.9rem', borderRadius: 10, background: 'var(--color-surface)', border: `1px solid ${ACC}`, color: TXT, fontWeight: 700, fontSize: '0.85rem', textAlign: 'center' }}>{msg}</div> : null;
  return { aviso, Toast };
}

// ═════════════ LINKS
export function LinksSessao({ sessaoId, onFechar }) {
  const R = useRecepcao(sessaoId, false);
  const { aviso, Toast } = useAviso();
  const [det, setDet] = useState(null); // irmaos | qr | visitantes | glemt
  const [qrImg, setQrImg] = useState({ pres: '', vis: '', irm: '' });
  const [conviteGlemt, setConviteGlemt] = useState(false);
  const [conviteVis, setConviteVis] = useState(false);
  const [conviteAut, setConviteAut] = useState(false);
  const [conviteSessao, setConviteSessao] = useState(false);
  const { sessao, elegiveis, linkIrm, linkPres, linkVis } = R;

  const urlPres = linkPres?.ativo && linkPres?.token ? `${window.location.origin}/?presenca=${linkPres.token}` : '';
  const urlIrm = linkIrm?.ativo && linkIrm?.token ? `${window.location.origin}/?irmaos=${linkIrm.token}` : '';
  const urlVis = linkVis?.ativo && linkVis?.token ? `${window.location.origin}/?visita=${linkVis.token}` : '';
  const urlAut = urlVis ? `${urlVis}&glemt=autoridades` : '';
  const dia = String(sessao?.data_sessao || '').substring(0, 10);

  useEffect(() => {
    const gerar = (u) => (u ? QRCode.toDataURL(u, { width: 640, margin: 1, errorCorrectionLevel: 'M' }).catch(() => '') : Promise.resolve(''));
    Promise.all([gerar(urlPres), gerar(urlVis), gerar(urlIrm)]).then(([pres, vis, irm]) => setQrImg({ pres, vis, irm }));
  }, [urlPres, urlVis, urlIrm]);

  const rpc = async (nome, args, ok) => {
    const { error } = await supabase.rpc(nome, args);
    if (error) { aviso('❌ ' + error.message); return false; }
    if (ok) aviso(ok);
    R.recarregar();
    return true;
  };
  const listaIrmaos = () => elegiveis.filter(e => e.grau_atual && e.grau_atual !== 'Não Iniciado')
    .map(e => ({ id: String(e.membro_id), grau: String(e.grau_atual).startsWith('Mestre') ? 'Mestre' : e.grau_atual }));

  const gerarIrm = () => { if (linkIrm?.ativo && !window.confirm('Gerar um NOVO link? O link/QR atual deixa de funcionar.')) return; rpc('presenca_link_irm_gerar', { p_sessao_id: String(sessaoId), p_lista: listaIrmaos(), p_novo: true }); };
  const atualizarIrm = () => rpc('presenca_link_irm_gerar', { p_sessao_id: String(sessaoId), p_lista: listaIrmaos(), p_novo: false }, '🔄 Lista do link atualizada');
  const desativarIrm = () => { if (window.confirm('Desativar o link de presença dos irmãos?')) rpc('presenca_link_irm_desativar', { p_sessao_id: String(sessaoId) }); };
  const gerarPres = () => { if (linkPres?.ativo && !window.confirm('Gerar um NOVO QR? O QR/link atual deixa de funcionar.')) return; rpc('presenca_qr_gerar', { p_sessao_id: String(sessaoId) }); };
  const desativarPres = () => { if (window.confirm('Desativar o QR de presença?')) rpc('presenca_qr_desativar', { p_sessao_id: String(sessaoId) }); };
  const gerarVis = () => { if (linkVis?.ativo && !window.confirm('Gerar um NOVO link? O link/QR atual deixa de funcionar.')) return; rpc('visita_link_gerar', { p_sessao_id: String(sessaoId) }); };
  const desativarVis = () => { if (window.confirm('Desativar o link de visitantes?')) rpc('visita_link_desativar', { p_sessao_id: String(sessaoId) }); };

  const copiar = async (u) => { try { await navigator.clipboard.writeText(u); aviso('🔗 Copiado!'); } catch { window.prompt('Copie:', u); } };
  const compartilhar = async (u, titulo) => {
    if (navigator.share) { try { await navigator.share({ title: titulo, text: titulo, url: u }); return; } catch { /* cancelou */ } }
    copiar(u);
  };
  const baixarQr = (img, nome) => { const a = document.createElement('a'); a.href = img; a.download = nome; a.click(); };

  const mensagemAut = () => {
    const d = dia ? new Date(dia + 'T00:00:00') : null;
    const dataTxt = d && !isNaN(d) ? d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) : '';
    const horaTxt = sessao?.horario ? String(sessao.horario).substring(0, 5).replace(':', 'h') : '';
    return `Prezadas Autoridades da GLEMT,\n\nTemos a honra de convidá-las para abrilhantar a sessão em nossa Oficina, A∴R∴L∴S∴ Acácia de Paranatinga nº 30${dataTxt ? `, em ${dataTxt}` : ''}${horaTxt ? `, às ${horaTxt}` : ''}!\n\nEscolha o seu cargo e confirme sua visita: ${urlAut}\n\nTríplice e Fraternal Abraço de seus Irmãos!`;
  };

  const Painel = ({ titulo, url, img, arq, link, onGerar, onDesativar, expira, extra, descricao }) => (
    <div>
      <p style={{ ...st.mut, margin: '0 0 0.8rem', textAlign: 'center', lineHeight: 1.4 }}>{descricao}</p>
      {!url ? (
        <>
          <p style={{ textAlign: 'center', color: MUT, fontSize: '0.85rem' }}>{link && !link.ativo ? 'Desativado.' : 'Ainda não foi gerado para esta sessão.'}</p>
          <button style={st.btn} onClick={onGerar}>➕ Gerar {titulo}</button>
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {img && <img src={img} alt={`QR Code — ${titulo}`} style={{ width: 'min(15rem, 80%)', margin: '0 auto', background: '#fff', borderRadius: 10, padding: 8 }} />}
          <div style={{ fontSize: '0.75rem', wordBreak: 'break-all', textAlign: 'center', padding: '0.45rem 0.6rem', background: 'var(--color-bg)', border: `1px solid ${BRD}`, borderRadius: 8, color: TXT }}>{url}</div>
          {expira && <div style={{ ...st.mut, textAlign: 'center' }}>Válido até {new Date(expira).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>}
          <button style={st.btn} onClick={() => compartilhar(url, titulo)}>📤 Compartilhar</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={st.sec} onClick={() => copiar(url)}>📋 Copiar</button>
            {img && <button style={st.sec} onClick={() => baixarQr(img, `qr-${arq}-${dia}.png`)}>🖼️ Salvar QR</button>}
          </div>
          {extra}
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={st.sec} onClick={onGerar}>🔄 Gerar novo</button>
            <button style={st.perigo} onClick={onDesativar}>⛔ Desativar</button>
          </div>
        </div>
      )}
    </div>
  );

  const estado = (l, url) => (url ? <Etiqueta cor="#10b981">Ativo</Etiqueta> : l && !l.ativo ? <Etiqueta cor="#ef4444">Desativado</Etiqueta> : <Etiqueta cor="#94a3b8">Não gerado</Etiqueta>);
  const Item = ({ titulo, sub, badge, onClick }) => (
    <div onClick={onClick} style={{ ...st.card, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700 }}>{titulo}</div><div style={st.mut}>{sub}</div></div>
      {badge}<span style={{ color: MUT, fontSize: '1.2rem' }}>›</span>
    </div>
  );

  const titulos = { irmaos: 'Irmãos da Loja', qr: 'QR de presença', visitantes: 'Visitantes de outras Lojas', glemt: 'GLEMT · autoridades' };
  return (
    <>
      <Folha titulo={det ? titulos[det] : `Links · sessão de ${fmtData(sessao?.data_sessao)}`} onFechar={onFechar} voltar={det ? () => setDet(null) : null}>
        {R.carregando ? <p style={{ textAlign: 'center', color: MUT }}>Carregando…</p> : !det ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Item titulo="Irmãos da Loja" sub="Cada irmão escolhe o nome e registra" badge={estado(linkIrm, urlIrm)} onClick={() => setDet('irmaos')} />
            <Item titulo="QR de presença" sub="QR fixo: entra direto como presente" badge={estado(linkPres, urlPres)} onClick={() => setDet('qr')} />
            <Item titulo="Visitantes de outras Lojas" sub="Cadastro para confirmar depois" badge={estado(linkVis, urlVis)} onClick={() => setDet('visitantes')} />
            <Item titulo="GLEMT · autoridades" sub="Convite individual e link único" onClick={() => setDet('glemt')} />
            <Item titulo="Convite da sessão" sub="Imagem e texto para os irmãos" onClick={() => setConviteSessao(true)} />
          </div>
        ) : det === 'irmaos' ? (
          <Painel titulo="link dos irmãos" url={urlIrm} img={qrImg.irm} arq="irmaos" link={linkIrm} expira={linkIrm?.expira_em} onGerar={gerarIrm} onDesativar={desativarIrm}
            descricao="Envie no grupo do grau da sessão. O irmão escolhe o nome (só aparece quem ainda não registrou) e a presença entra na hora. Vale até o fim do dia."
            extra={<button style={st.sec} onClick={atualizarIrm}>🔄 Atualizar lista (mantém o link)</button>} />
        ) : det === 'qr' ? (
          <Painel titulo="QR de presença" url={urlPres} img={qrImg.pres} arq="presenca" link={linkPres} expira={linkPres?.expira_em} onGerar={gerarPres} onDesativar={desativarPres}
            descricao="O irmão da Loja escaneia e a presença é registrada na hora. Vale até o fim do dia da sessão. Irmãos de outras Lojas usam o link de Visitantes." />
        ) : det === 'visitantes' ? (
          <Painel titulo="link de visitantes" url={urlVis} img={qrImg.vis} arq="visitantes" link={linkVis} expira={linkVis?.expira_em} onGerar={gerarVis} onDesativar={desativarVis}
            descricao="Visitantes de outras Lojas se cadastram pelo link. Depois você confirma ou exclui em “Confirmar”."
            extra={<button style={st.sec} onClick={() => setConviteVis(true)}>🖼️ Imagem do convite</button>} />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!urlVis && <div style={{ ...st.card, color: '#f59e0b', fontSize: '0.82rem' }}>Gere antes o link de visitantes: os convites da GLEMT usam esse link.</div>}
            <div style={st.card}>
              <b>Convite individual</b>
              <div style={{ ...st.mut, margin: '2px 0 8px' }}>Grão-Mestre e Grão-Mestre Adjunto, com foto.</div>
              <button style={{ ...st.sec, opacity: urlVis ? 1 : 0.5 }} disabled={!urlVis} onClick={() => setConviteGlemt(true)}>🎖️ Abrir convite</button>
            </div>
            <div style={st.card}>
              <b>Demais autoridades</b>
              <div style={{ ...st.mut, margin: '2px 0 8px' }}>Link único: cada autoridade escolhe o próprio cargo e ele some da lista.</div>
              {urlAut && <div style={{ fontSize: '0.72rem', wordBreak: 'break-all', textAlign: 'center', padding: '0.4rem 0.6rem', background: 'var(--color-bg)', border: `1px solid ${BRD}`, borderRadius: 8, marginBottom: 8 }}>{urlAut}</div>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, opacity: urlAut ? 1 : 0.5 }}>
                <button style={st.btn} disabled={!urlAut} onClick={() => setConviteAut(true)}>🖼️ Imagem do convite</button>
                <button style={st.sec} disabled={!urlAut} onClick={() => compartilhar(urlAut, 'Autoridades da GLEMT')}>📤 Compartilhar link</button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button style={st.sec} disabled={!urlAut} onClick={() => copiar(urlAut)}>📋 Copiar link</button>
                  <button style={st.sec} disabled={!urlAut} onClick={() => copiar(mensagemAut())}>💬 Copiar mensagem</button>
                </div>
              </div>
            </div>
          </div>
        )}
      </Folha>
      {Toast}
      {/* os convites têm z-index 80; este invólucro os coloca acima da folha (3000) */}
      <div style={{ position: 'relative', zIndex: 3200 }}>
        {conviteSessao && <ConviteSessao sessao={sessao} url={urlIrm} onGerarLink={gerarIrm} onFechar={() => setConviteSessao(false)} />}
        {conviteVis && <ConviteVisitantes sessao={sessao} url={urlVis} onFechar={() => setConviteVis(false)} />}
        {conviteAut && <ConviteAutoridades sessao={sessao} url={urlAut} onFechar={() => setConviteAut(false)} />}
        {conviteGlemt && <ConviteGlemt sessao={sessao} url={urlVis} onFechar={() => setConviteGlemt(false)} />}
      </div>
    </>
  );
}

// ═════════════ CONFIRMAÇÃO
export function ConfirmarPresencas({ sessaoId, onFechar, onMudou }) {
  const R = useRecepcao(sessaoId, true);
  const { aviso, Toast } = useAviso();
  const [aba, setAba] = useState('vis');
  const [abaVis, setAbaVis] = useState('pendente');
  const [abaQr, setAbaQr] = useState('confirmado');
  const [vinculo, setVinculo] = useState({});
  const [autor, setAutor] = useState({});
  const [ocupado, setOcupado] = useState(null);
  const { sessao, elegiveis, qrPend, bloqueios, visitas, lojas } = R;

  const nomeDe = (id) => elegiveis.find(e => String(e.membro_id) === String(id))?.nome_completo || 'Irmão';
  const visPend = visitas.filter(x => x.status === 'pendente');
  const distPend = qrPend.filter(x => x.status === 'pendente');
  const viaQr = qrPend.filter(x => x.status === 'confirmado');
  const semGrau = (v) => ({ Aprendiz: 1, Companheiro: 2, Mestre: 3 }[v.grau] || 99) < (sessao?.graus_sessao?.grau_minimo_requerido || 1);

  useEffect(() => () => { onMudou?.(); }, []); // eslint-disable-line

  const rpc = async (nome, args, ok) => {
    const { error } = await supabase.rpc(nome, args);
    if (error) { aviso('❌ ' + error.message); return false; }
    if (ok) aviso(ok);
    R.recarregar();
    return true;
  };
  const com = async (id, fn) => { setOcupado(id); await fn(); setOcupado(null); };

  const cadastrarLojaDe = (v) => com(v.id, async () => {
    try {
      const mp = String(v.nome_loja || '').trim().match(/^(.*?)\s*\((GLEMT|GOEMT|GOB)\)\s*$/i);
      const potencia = mp ? mp[2].toUpperCase() : 'GLEMT';
      const nomeBruto = (mp ? mp[1] : String(v.nome_loja || '')).trim();
      const m = nomeBruto.match(/^(ARLS|A\.?R\.?L\.?S\.?)\s+(.+)$/i);
      const nome = (m ? m[2] : nomeBruto).trim();
      const { data, error } = await supabase.from('lojas_visitantes')
        .insert([{ prefixo: 'ARLS', nome, oriente: String(v.oriente || '').trim(), potencia, eh_potencia: false, ativa: true }]).select();
      if (error) {
        const dup = error.code === '23505' || /duplicate|unique/i.test(error.message || '');
        if (!dup) throw error;
        aviso('Esta Loja já está cadastrada — escolha-a na lista para vincular.');
      } else if (data?.[0]) {
        R.setLojas(l => [...l, data[0]].sort((a, b) => String(a.nome).localeCompare(String(b.nome))));
        setVinculo(x => ({ ...x, [v.id]: String(data[0].id) }));
        aviso('🏛️ Loja cadastrada e vinculada. Confirme o visitante.');
      }
    } catch (e) { aviso('Erro ao cadastrar a Loja: ' + (e.message || e)); }
  });
  const confirmarVis = (v) => com(v.id, async () => {
    const a = autor[v.id] || (v.cargo_autoridade ? { on: true, cargo: v.cargo_autoridade } : {});
    await rpc('visita_confirmar', { p_id: v.id, p_loja_id: vinculo[v.id] ? String(vinculo[v.id]) : null, p_autoridade: !!a.on, p_cargo: a.on ? (a.cargo || '') : null }, `✅ ${v.nome} confirmado`);
  });
  const excluirVis = (v) => { if (window.confirm(`Excluir o cadastro de "${v.nome}"?`)) com(v.id, () => rpc('visita_excluir', { p_id: v.id }, 'Cadastro excluído')); };
  const desfazerVis = (v) => { if (window.confirm(`Desfazer a confirmação de "${v.nome}"?\n\nO nome sai da lista de visitantes da sessão e o cadastro volta para Pendentes.`)) com(v.id, () => rpc('visita_desfazer', { p_id: v.id }, `↩️ Confirmação de ${v.nome} desfeita`)); };
  const confirmarTodosVis = () => { if (visPend.length && window.confirm(`Confirmar os ${visPend.length} cadastros pendentes?`)) rpc('visita_confirmar_todos', { p_sessao_id: String(sessaoId) }, `✅ ${visPend.length} confirmados`); };
  const confirmarDist = (x) => com(x.id, () => rpc('presenca_qr_confirmar', { p_id: x.id }, `✅ ${nomeDe(x.membro_id)} confirmado`));
  const excluirDist = (x) => { if (window.confirm(`Remover o registro de "${nomeDe(x.membro_id)}"? A presença dele nesta sessão também será retirada.`)) com(x.id, () => rpc('presenca_qr_excluir', { p_id: x.id }, 'Registro removido')); };
  const confirmarTodosDist = () => { if (distPend.length && window.confirm(`Confirmar as ${distPend.length} presenças aguardando?`)) rpc('presenca_qr_confirmar_todos', { p_sessao_id: String(sessaoId) }, `✅ ${distPend.length} presenças confirmadas`); };

  const listaVis = visitas.filter(x => x.status === abaVis);
  const listaQr = abaQr === 'bloqueado' ? [] : qrPend.filter(x => x.status === abaQr);

  return (
    <>
      <Folha titulo={`Confirmar · sessão de ${fmtData(sessao?.data_sessao)}`} onFechar={onFechar}>
        {R.carregando ? <p style={{ textAlign: 'center', color: MUT }}>Carregando…</p> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <Chip on={aba === 'vis'} onClick={() => setAba('vis')}>Visitantes{visPend.length ? ` (${visPend.length})` : ''}</Chip>
              <Chip on={aba === 'qr'} onClick={() => setAba('qr')}>Pelo QR{distPend.length + bloqueios.length ? ` (${distPend.length + bloqueios.length})` : ''}</Chip>
            </div>

            {aba === 'vis' && <>
              <div style={{ display: 'flex', gap: 6 }}>
                <Chip on={abaVis === 'pendente'} cor="#f59e0b" onClick={() => setAbaVis('pendente')}>Pendentes ({visPend.length})</Chip>
                <Chip on={abaVis === 'confirmado'} cor="#10b981" onClick={() => setAbaVis('confirmado')}>Confirmados ({visitas.filter(x => x.status === 'confirmado').length})</Chip>
              </div>
              {abaVis === 'pendente' && visPend.length > 0 && <button style={st.ok} onClick={confirmarTodosVis}>✅ Confirmar todos ({visPend.length})</button>}
              {listaVis.length === 0 && <p style={{ textAlign: 'center', color: MUT, fontSize: '0.85rem' }}>{abaVis === 'pendente' ? 'Nenhum cadastro aguardando confirmação.' : 'Nenhum visitante confirmado ainda.'}</p>}
              {listaVis.map(v => {
                const a = autor[v.id] || (v.cargo_autoridade ? { on: true, cargo: v.cargo_autoridade } : {});
                return (
                  <div key={v.id} style={{ ...st.card, borderLeft: `4px solid ${v.status === 'pendente' ? '#f59e0b' : '#10b981'}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <b>{v.nome}</b><span style={st.mut}>{hora(v.created_at)}</span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: MUT }}>
                      {v.nome_loja} • {v.oriente}
                      {(v.cim || v.grau) && <div style={{ color: TXT, fontWeight: 600 }}>CIM {v.cim || '—'} • {v.grau || 'grau não informado'}{semGrau(v) && <span style={{ color: '#ef4444', marginLeft: 6 }}>🚫 inelegível</span>}</div>}
                      {v.cargo_autoridade && <div style={{ color: '#c9a84c', fontWeight: 700 }}>🎖️ {v.cargo_autoridade}</div>}
                      {!v.loja_id && v.status === 'pendente' && <div style={{ color: '#f59e0b', fontWeight: 700 }}>Loja não cadastrada</div>}
                    </div>
                    {v.status === 'pendente' && <>
                      {!v.loja_id && (
                        <select value={vinculo[v.id] || ''} onChange={(e) => setVinculo({ ...vinculo, [v.id]: e.target.value })} style={st.input}>
                          <option value="">Vincular a uma Loja cadastrada (opcional)</option>
                          {lojas.map(l => <option key={l.id} value={l.id}>{`${l.prefixo || 'ARLS'} ${l.nome} – ${l.oriente}`}</option>)}
                        </select>
                      )}
                      {!v.loja_id && !vinculo[v.id] && <button style={st.sec} disabled={ocupado === v.id} onClick={() => cadastrarLojaDe(v)}>➕ Cadastrar esta Loja</button>}
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', minHeight: '2rem' }}>
                        <input type="checkbox" checked={!!a.on} onChange={(e) => setAutor({ ...autor, [v.id]: { ...a, on: e.target.checked } })} style={{ width: '1.2rem', height: '1.2rem' }} />
                        🎖️ Autoridade da Potência
                      </label>
                      {a.on && <input value={a.cargo || ''} onChange={(e) => setAutor({ ...autor, [v.id]: { ...a, cargo: e.target.value } })} placeholder="Cargo (ex.: Grão-Mestre)" style={st.input} />}
                      <div style={{ display: 'flex', gap: 8 }}>
                        <div style={{ flex: 2 }}><button style={st.ok} disabled={ocupado === v.id} onClick={() => confirmarVis(v)}>✅ Confirmar</button></div>
                        <div style={{ flex: 1 }}><button style={{ ...st.perigo, height: '2.6rem' }} disabled={ocupado === v.id} onClick={() => excluirVis(v)}>❌ Excluir</button></div>
                      </div>
                    </>}
                    {v.status === 'confirmado' && <button style={{ ...st.sec, color: '#f59e0b', borderColor: '#f59e0b' }} disabled={ocupado === v.id} onClick={() => desfazerVis(v)}>↩️ Desfazer confirmação</button>}
                  </div>
                );
              })}
            </>}

            {aba === 'qr' && <>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Chip on={abaQr === 'confirmado'} cor="#10b981" onClick={() => setAbaQr('confirmado')}>Registrados ({viaQr.length})</Chip>
                <Chip on={abaQr === 'bloqueado'} cor="#ef4444" onClick={() => setAbaQr('bloqueado')}>Bloqueados ({bloqueios.length})</Chip>
                {distPend.length > 0 && <Chip on={abaQr === 'pendente'} cor="#f59e0b" onClick={() => setAbaQr('pendente')}>Aguardando ({distPend.length})</Chip>}
              </div>
              {abaQr === 'pendente' && distPend.length > 0 && <button style={st.ok} onClick={confirmarTodosDist}>✅ Confirmar todos ({distPend.length})</button>}
              {(abaQr === 'bloqueado' ? bloqueios : listaQr).length === 0 && <p style={{ textAlign: 'center', color: MUT, fontSize: '0.85rem' }}>{abaQr === 'bloqueado' ? 'Nenhuma tentativa bloqueada.' : abaQr === 'confirmado' ? 'Nenhuma presença registrada pelo QR ainda.' : 'Nada aguardando.'}</p>}
              {abaQr === 'bloqueado' && bloqueios.map(x => (
                <div key={x.id} style={{ ...st.card, borderLeft: '4px solid #ef4444' }}>
                  <div style={{ fontWeight: 700, color: '#ef4444' }}>🚫 {nomeDe(x.membro_id)} <span style={{ ...st.mut, fontWeight: 400 }}>às {hora(x.created_at)}</span></div>
                  <div style={st.mut}>{x.motivo}</div>
                </div>
              ))}
              {abaQr !== 'bloqueado' && listaQr.map(x => (
                <div key={x.id} style={{ ...st.card, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{nomeDe(x.membro_id)}</b><span style={st.mut}>{hora(x.created_at)}</span></div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {abaQr === 'pendente' && <div style={{ flex: 1 }}><button style={st.ok} disabled={ocupado === x.id} onClick={() => confirmarDist(x)}>✅ Confirmar</button></div>}
                    <div style={{ flex: 1 }}><button style={st.perigo} disabled={ocupado === x.id} onClick={() => excluirDist(x)}>{abaQr === 'pendente' ? '❌ Excluir' : 'Remover (tira a presença)'}</button></div>
                  </div>
                </div>
              ))}
              <div style={st.mut}>Quem não veio de fato é removido daqui. Irmãos que registraram pelo link dos irmãos se desmarcam na tela de Presença.</div>
            </>}
          </div>
        )}
      </Folha>
      {Toast}
    </>
  );
}
