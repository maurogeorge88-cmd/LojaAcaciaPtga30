import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';

// ════════════════════════════════════════════════════════════════════════
// PRESENÇA POR QR CODE (celular do irmão) — /?presenca=CODIGO
// O irmão entra com o login do sistema e a presença é registrada na hora,
// como "à distância / aguardando confirmação" da recepção.
// ════════════════════════════════════════════════════════════════════════

const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const C = { fundo: '#0f172a', card: '#1e293b', borda: '#334155', texto: '#f1f5f9', suave: '#94a3b8', ouro: '#d4a017', azul: '#3b82f6', ok: '#10b981', erro: '#ef4444', amb: '#f59e0b' };
const inp = { width: '100%', boxSizing: 'border-box', padding: '0.85rem 0.9rem', fontSize: '1.05rem', borderRadius: 10, border: `1px solid ${C.borda}`, background: '#0b1220', color: C.texto, outline: 'none' };

export default function PresencaQR({ token }) {
  const [fase, setFase] = useState('verificando');   // verificando | login | registrando | pronto | bloqueado | erro
  const [res, setRes] = useState(null);
  const [msg, setMsg] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [entrando, setEntrando] = useState(false);

  const registrar = async () => {
    setFase('registrando');
    const { data, error } = await supabase.rpc('presenca_qr_registrar', { p_token: token });
    if (error) { setMsg('Não foi possível registrar agora. Tente novamente.'); setFase('erro'); return; }
    setRes(data);
    if (data?.ok) setFase('pronto');
    else if (data?.bloqueado) setFase('bloqueado');
    else { setMsg(data?.msg || 'Não foi possível registrar.'); setFase('erro'); }
  };

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (data?.session) registrar(); else setFase('login');
    })();
  }, [token]);

  const entrar = async (e) => {
    e.preventDefault();
    setMsg(''); setEntrando(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setEntrando(false);
    if (error) { setMsg('E-mail ou senha incorretos.'); return; }
    registrar();
  };

  const sair = async () => { await supabase.auth.signOut(); setRes(null); setSenha(''); setFase('login'); };

  const moldura = (children) => (
    <div style={{ minHeight: '100vh', background: C.fundo, color: C.texto, display: 'flex', justifyContent: 'center', padding: '1.25rem 1rem', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }}>
      <div style={{ width: '100%', maxWidth: 480 }}>
        <div style={{ textAlign: 'center', marginBottom: '1.1rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.12em', color: C.ouro }}>A∴R∴L∴S∴ ACÁCIA DE PARANATINGA Nº 30</div>
          <h1 style={{ margin: '0.35rem 0 0', fontSize: '1.45rem', fontWeight: 800 }}>Registro de Presença</h1>
        </div>
        <div style={{ background: C.card, border: `1px solid ${C.borda}`, borderTop: `3px solid ${C.ouro}`, borderRadius: 14, padding: '1.2rem' }}>{children}</div>
      </div>
    </div>
  );

  if (fase === 'verificando' || fase === 'registrando') {
    return moldura(<p style={{ textAlign: 'center', color: C.suave, margin: '1.5rem 0' }}>{fase === 'registrando' ? 'Registrando sua presença…' : 'Carregando…'}</p>);
  }

  if (fase === 'login') {
    return moldura(
      <form onSubmit={entrar}>
        <p style={{ margin: '0 0 0.4rem', color: C.suave, fontSize: '0.95rem', textAlign: 'center' }}>Entre com o seu login do sistema da Loja para registrar a presença.</p>
        <p style={{ margin: '0 0 1rem', color: C.suave, fontSize: '0.8rem', textAlign: 'center' }}>Nas próximas leituras, neste mesmo navegador, o login permanece e a presença é registrada sozinha.</p>
        <input style={inp} type="email" placeholder="E-mail" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" required />
        <input style={{ ...inp, marginTop: 10 }} type="password" placeholder="Senha" value={senha} onChange={e => setSenha(e.target.value)} autoComplete="current-password" required />
        {msg && <div style={{ marginTop: 12, color: '#fca5a5', fontSize: '0.92rem', fontWeight: 600 }}>{msg}</div>}
        <button type="submit" disabled={entrando}
          style={{ marginTop: 16, width: '100%', padding: '1rem', borderRadius: 12, border: 'none', background: entrando ? C.borda : C.azul, color: '#fff', fontSize: '1.1rem', fontWeight: 800, cursor: 'pointer' }}>
          {entrando ? 'Entrando…' : 'Entrar e registrar presença'}
        </button>
      </form>
    );
  }

  if (fase === 'erro') {
    return moldura(
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: '2.2rem' }}>⚠️</div>
        <p style={{ margin: '0.5rem 0 1rem', fontSize: '1rem' }}>{msg}</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={registrar} style={{ flex: 1, padding: '0.8rem', borderRadius: 10, border: 'none', background: C.azul, color: '#fff', fontWeight: 800, cursor: 'pointer' }}>Tentar de novo</button>
          <button type="button" onClick={sair} style={{ flex: 1, padding: '0.8rem', borderRadius: 10, border: `1px solid ${C.borda}`, background: 'transparent', color: C.texto, fontWeight: 700, cursor: 'pointer' }}>Trocar de login</button>
        </div>
      </div>
    );
  }

  if (fase === 'bloqueado') {
    return moldura(
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: '2.8rem' }}>🚫</div>
        <h2 style={{ margin: '0.4rem 0 0.2rem', fontSize: '1.25rem', color: C.erro }}>Presença não permitida</h2>
        <p style={{ margin: '0 0 0.5rem', fontSize: '1.05rem', fontWeight: 700 }}>{res?.nome}</p>
        <p style={{ margin: '0 0 0.8rem', color: C.suave, fontSize: '0.95rem' }}>{res?.msg}</p>
        <p style={{ margin: 0, color: C.suave, fontSize: '0.82rem' }}>A recepção foi avisada desta tentativa.</p>
        <button type="button" onClick={sair}
          style={{ marginTop: '1.2rem', padding: '0.6rem 1rem', borderRadius: 10, border: `1px solid ${C.borda}`, background: 'transparent', color: C.suave, fontWeight: 700, fontSize: '0.88rem', cursor: 'pointer' }}>
          Sair deste login
        </button>
      </div>
    );
  }

  return moldura(
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: '2.8rem' }}>✅</div>
      <h2 style={{ margin: '0.4rem 0 0.2rem', fontSize: '1.25rem', color: C.ok }}>{res?.ja ? 'Presença já registrada' : 'Presença registrada!'}</h2>
      <p style={{ margin: '0 0 0.2rem', fontSize: '1.05rem', fontWeight: 700 }}>{res?.nome}</p>
      {res?.data_sessao && <p style={{ margin: '0 0 0.9rem', color: C.suave }}>Sessão de {fmtData(res.data_sessao)}</p>}
      <p style={{ margin: 0, color: C.suave, fontSize: '0.92rem' }}>Sua presença já consta na lista da sessão. Bem-vindo, Irmão!</p>
      <button type="button" onClick={sair}
        style={{ marginTop: '1.2rem', padding: '0.6rem 1rem', borderRadius: 10, border: `1px solid ${C.borda}`, background: 'transparent', color: C.suave, fontWeight: 700, fontSize: '0.88rem', cursor: 'pointer' }}>
        Sair deste login
      </button>
    </div>
  );
}
