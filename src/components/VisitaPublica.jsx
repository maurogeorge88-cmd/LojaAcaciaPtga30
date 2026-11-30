import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';

// ════════════════════════════════════════════════════════════════════════
// PÁGINA PÚBLICA (sem login) — cadastro de visitante pelo link da sessão.
// Endereço: /?visita=CODIGO   (o código é gerado na Recepção da Sessão)
// O visitante só envia o próprio cadastro; não vê nada de ninguém.
// ════════════════════════════════════════════════════════════════════════

const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const OUTRA = '__outra__';

const C = { fundo: '#0f172a', card: '#1e293b', borda: '#334155', texto: '#f1f5f9', suave: '#94a3b8', ouro: '#d4a017', azul: '#3b82f6', ok: '#10b981', erro: '#ef4444' };
const inp = { width: '100%', boxSizing: 'border-box', padding: '0.85rem 0.9rem', fontSize: '1.05rem', borderRadius: 10, border: `1px solid ${C.borda}`, background: '#0b1220', color: C.texto, outline: 'none' };
const lab = { display: 'block', fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: C.suave, margin: '1rem 0 0.35rem' };

export default function VisitaPublica({ token }) {
  const [estado, setEstado] = useState('carregando');   // carregando | invalido | form | enviado
  const [info, setInfo] = useState(null);
  const [nome, setNome] = useState('');
  const [lojaSel, setLojaSel] = useState('');
  const [lojaTxt, setLojaTxt] = useState('');
  const [oriente, setOriente] = useState('');
  const [site, setSite] = useState('');                // isca anti-robô (fica oculta)
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [duplicado, setDuplicado] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc('visita_publica_info', { p_token: token });
      if (error || !data?.valido) { setEstado('invalido'); return; }
      setInfo(data);
      setEstado('form');
    })();
  }, [token]);

  const escolherLoja = (id) => {
    setLojaSel(id);
    const l = info?.lojas?.find(x => String(x.id) === String(id));
    if (l) setOriente(l.oriente || '');
  };

  const enviar = async (e) => {
    e.preventDefault();
    setErro('');
    const n = nome.trim().replace(/\s+/g, ' ');
    if (n.length < 5 || !n.includes(' ')) { setErro('Informe o nome completo.'); return; }
    if (!lojaSel) { setErro('Selecione a sua Loja.'); return; }
    if (lojaSel === OUTRA && lojaTxt.trim().length < 3) { setErro('Informe o nome da sua Loja.'); return; }
    if (oriente.trim().length < 2) { setErro('Informe o oriente.'); return; }
    setEnviando(true);
    const { data, error } = await supabase.rpc('visita_publica_enviar', {
      p_token: token, p_nome: n,
      p_loja_id: lojaSel === OUTRA ? '' : String(lojaSel),
      p_loja_texto: lojaSel === OUTRA ? lojaTxt.trim() : '',
      p_oriente: oriente.trim(), p_site: site,
    });
    setEnviando(false);
    if (error) { setErro('Não foi possível enviar agora. Tente novamente.'); return; }
    if (!data?.ok) { setErro(data?.msg || 'Não foi possível enviar.'); return; }
    setDuplicado(!!data.duplicado);
    setEstado('enviado');
  };

  const novoCadastro = () => { setNome(''); setLojaSel(''); setLojaTxt(''); setOriente(''); setErro(''); setEstado('form'); };

  const moldura = (children) => (
    <div style={{ minHeight: '100vh', background: C.fundo, color: C.texto, display: 'flex', justifyContent: 'center', padding: '1.25rem 1rem', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }}>
      <div style={{ width: '100%', maxWidth: 520 }}>
        <div style={{ textAlign: 'center', marginBottom: '1.1rem' }}>
          {info?.loja_logo && <img src={info.loja_logo} alt="Logo da Loja" style={{ display: 'block', margin: '0 auto 8px', maxHeight: 96, maxWidth: '60%', objectFit: 'contain' }} />}
          <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.12em', color: C.ouro }}>A∴R∴L∴S∴ ACÁCIA DE PARANATINGA Nº 30</div>
          {info?.loja_fundacao && <div style={{ marginTop: 3, color: C.suave, fontSize: '0.8rem' }}>Fundada em {fmtData(info.loja_fundacao)}</div>}
          <div style={{ color: C.suave, fontSize: '0.78rem' }}>Jurisdicionada à Grande Loja Maçônica do Estado de Mato Grosso</div>
          <h1 style={{ margin: '0.8rem 0 0', fontSize: '1.45rem', fontWeight: 800 }}>Cadastro de Visitante</h1>
          {info?.data_sessao && (
            <div style={{ marginTop: 4, color: C.texto, fontSize: '0.98rem', fontWeight: 600 }}>
              Sessão de {fmtData(info.data_sessao)}{info?.grau ? ` • ${info.grau}` : ''}
            </div>
          )}
          {info?.observacoes && (
            <div style={{ marginTop: 8, padding: '0.6rem 0.8rem', background: C.card, border: `1px solid ${C.borda}`, borderRadius: 10, color: C.suave, fontSize: '0.88rem', lineHeight: 1.4, whiteSpace: 'pre-line' }}>{info.observacoes}</div>
          )}
        </div>
        <div style={{ background: C.card, border: `1px solid ${C.borda}`, borderTop: `3px solid ${C.ouro}`, borderRadius: 14, padding: '1.1rem 1.1rem 1.3rem' }}>{children}</div>
        <p style={{ textAlign: 'center', color: C.suave, fontSize: '0.75rem', marginTop: '1rem' }}>Seu cadastro será conferido na recepção da Loja.</p>
        {estado !== 'invalido' && <p style={{ textAlign: 'center', color: C.ouro, fontSize: '0.95rem', fontWeight: 700, marginTop: '0.6rem' }}>Sua presença, Irmão, é muito importante e irá abrilhantar a nossa sessão! 🙏</p>}
      </div>
    </div>
  );

  if (estado === 'carregando') return moldura(<p style={{ textAlign: 'center', color: C.suave, margin: '1.5rem 0' }}>Carregando…</p>);

  if (estado === 'invalido') return moldura(
    <div style={{ textAlign: 'center', padding: '1rem 0' }}>
      <div style={{ fontSize: '2.2rem' }}>🔒</div>
      <h2 style={{ margin: '0.4rem 0', fontSize: '1.1rem' }}>Link indisponível</h2>
      <p style={{ color: C.suave, margin: 0, fontSize: '0.92rem' }}>Este link não está ativo ou já expirou. Procure a recepção da Loja.</p>
    </div>
  );

  if (estado === 'enviado') return moldura(
    <div style={{ textAlign: 'center', padding: '0.6rem 0' }}>
      <div style={{ fontSize: '2.6rem' }}>✅</div>
      <h2 style={{ margin: '0.4rem 0', fontSize: '1.2rem', color: C.ok }}>{duplicado ? 'Cadastro já recebido' : 'Cadastro enviado!'}</h2>
      <p style={{ color: C.suave, margin: '0 0 1.1rem', fontSize: '0.95rem' }}>
        {duplicado ? 'Já temos o seu nome nesta sessão.' : 'Aguarde a confirmação na recepção da Loja.'} Seja bem-vindo, Irmão!
      </p>
      <button type="button" onClick={novoCadastro}
        style={{ padding: '0.7rem 1.1rem', borderRadius: 10, border: `1px solid ${C.borda}`, background: 'transparent', color: C.texto, fontWeight: 700, fontSize: '0.95rem', cursor: 'pointer' }}>
        Cadastrar outro irmão
      </button>
    </div>
  );

  return moldura(
    <form onSubmit={enviar} autoComplete="off">
      <label style={{ ...lab, marginTop: 0 }}>Nome completo *</label>
      <input style={inp} value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome e sobrenome" maxLength={120} autoCapitalize="words" />

      <label style={lab}>Sua Loja *</label>
      <select style={inp} value={lojaSel} onChange={e => escolherLoja(e.target.value)}>
        <option value="">Selecione…</option>
        {(info?.lojas || []).map(l => <option key={l.id} value={l.id}>{l.rotulo} – {l.oriente}</option>)}
        <option value={OUTRA}>Minha Loja não está na lista</option>
      </select>
      {lojaSel === OUTRA && (
        <input style={{ ...inp, marginTop: 8 }} value={lojaTxt} onChange={e => setLojaTxt(e.target.value)} placeholder="Nome e número da Loja" maxLength={120} />
      )}

      <label style={lab}>Oriente *</label>
      <input style={inp} value={oriente} onChange={e => setOriente(e.target.value)} placeholder="Ex.: Cuiabá-MT" maxLength={80} />

      {/* isca anti-robô: pessoas não veem nem preenchem */}
      <input tabIndex={-1} autoComplete="off" value={site} onChange={e => setSite(e.target.value)} aria-hidden="true"
        style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />

      {erro && <div style={{ marginTop: 14, padding: '0.7rem 0.85rem', borderRadius: 10, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '0.92rem', fontWeight: 600 }}>{erro}</div>}

      <button type="submit" disabled={enviando}
        style={{ marginTop: 18, width: '100%', padding: '1rem', borderRadius: 12, border: 'none', background: enviando ? C.borda : C.azul, color: '#fff', fontSize: '1.1rem', fontWeight: 800, cursor: enviando ? 'wait' : 'pointer' }}>
        {enviando ? 'Enviando…' : 'Enviar cadastro'}
      </button>
    </form>
  );
}
