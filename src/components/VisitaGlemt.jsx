import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';

// ═════════════════════════════════════════════════════════════════════
// PÁGINA PÚBLICA (sem login) — convite individual para autoridade da GLEMT.
// Endereço: /?visita=CODIGO&glemt=CAMPO   (gerado pelo botão "Convite GLEMT")
// A autoridade só confirma a visita; o cadastro fica PENDENTE na recepção da Loja.
// ═════════════════════════════════════════════════════════════════════
const C = { fundo: '#0f1e3d', card: '#162a52', ouro: '#c9a84c', texto: '#f5f1e3', suave: '#b7c0d6', ok: '#10b981', erro: '#ef4444' };
const F = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const iniciais = (n) => String(n || '').split(/\s+/).filter(p => p.length > 2).slice(0, 2).map(p => p[0].toUpperCase()).join('');


// ─────────────────────────────────────────────────────────────────────
// LINK ÚNICO DAS DEMAIS AUTORIDADES: /?visita=CODIGO&glemt=autoridades
// A autoridade escolhe o próprio cargo; o cargo escolhido some da lista.
// ─────────────────────────────────────────────────────────────────────
function VisitaAutoridades({ token }) {
  const [estado, setEstado] = useState('carregando');   // carregando | invalido | form | enviado
  const [info, setInfo] = useState(null);
  const [cargos, setCargos] = useState([]);
  const [chave, setChave] = useState('');
  const [nome, setNome] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const carregar = async () => {
    const [r1, r2] = await Promise.all([
      supabase.rpc('visita_publica_info', { p_token: token }),
      supabase.rpc('visita_publica_autoridades', { p_token: token }),
    ]);
    if (r1.error || r2.error || !r1.data?.valido || !r2.data?.valido) { setEstado('invalido'); return; }
    setInfo(r1.data); setCargos(r2.data.cargos || []); setEstado('form');
  };
  useEffect(() => { carregar(); }, [token]);

  const sel = cargos.find(c => c.chave === chave);
  const enviar = async () => {
    setErro('');
    if (!sel) { setErro('Escolha o seu cargo.'); return; }
    const n = (sel.nome || nome).trim().replace(/\s+/g, ' ');
    if (n.length < 5 || !n.includes(' ')) { setErro('Informe o nome completo.'); return; }
    setEnviando(true);
    const { data, error } = await supabase.rpc('visita_publica_autoridade_confirmar', { p_token: token, p_chave: sel.chave, p_nome: n });
    setEnviando(false);
    if (error) { setErro('Não foi possível enviar agora. Tente novamente.'); return; }
    if (!data?.ok) { setErro(data?.msg || 'Não foi possível enviar.'); carregar(); return; }
    setEstado('enviado');
  };

  const d = info?.data_sessao ? new Date(String(info.data_sessao).substring(0, 10) + 'T00:00:00') : null;
  const dataTxt = d && !isNaN(d) ? d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) : '';
  const inp = { width: '100%', boxSizing: 'border-box', padding: '0.7rem 0.8rem', fontSize: '1rem', borderRadius: 10, border: '1px solid #3b4b72', background: '#0f1e3d', color: C.texto, outline: 'none' };

  const moldura = (children) => (
    <div style={{ minHeight: '100vh', background: C.fundo, color: C.texto, display: 'flex', justifyContent: 'center', padding: '1rem 0.8rem', fontFamily: F }}>
      <div style={{ width: '100%', maxWidth: 440, textAlign: 'center' }}>
        {info?.loja_logo && <img src={info.loja_logo} alt="Logo da Loja" style={{ display: 'block', margin: '0 auto 6px', maxHeight: 96, maxWidth: '50%', objectFit: 'contain' }} />}
        <div style={{ fontSize: '0.74rem', fontWeight: 800, letterSpacing: '0.12em', color: C.ouro }}>A∴R∴L∴S∴ ACÁCIA DE PARANATINGA Nº 30</div>
        <div style={{ width: 44, height: 2, background: C.ouro, opacity: 0.7, margin: '10px auto 14px' }} />
        {children}
      </div>
    </div>
  );

  if (estado === 'carregando') return moldura(<p style={{ color: C.suave }}>Carregando…</p>);
  if (estado === 'invalido') return moldura(
    <div style={{ padding: '1rem 0' }}>
      <div style={{ fontSize: '2.2rem' }}>🔒</div>
      <h2 style={{ margin: '0.4rem 0', fontSize: '1.1rem' }}>Convite indisponível</h2>
      <p style={{ color: C.suave, fontSize: '0.92rem' }}>Este link não está ativo ou já expirou. Procure a recepção da Loja.</p>
    </div>
  );
  if (estado === 'enviado') return moldura(
    <div style={{ padding: '0.6rem 0' }}>
      <div style={{ fontSize: '2.6rem' }}>✅</div>
      <h2 style={{ margin: '0.4rem 0', fontSize: '1.2rem', color: C.ok }}>Visita registrada!</h2>
      <p style={{ color: C.suave, fontSize: '0.95rem', lineHeight: 1.5 }}>A confirmação será feita na recepção da Loja. Seja bem-vindo!</p>
      <p style={{ color: C.ouro, fontWeight: 700, fontSize: '0.95rem' }}>Tríplice e Fraternal Abraço de seus Irmãos!</p>
    </div>
  );

  return moldura(
    <div style={{ background: C.card, border: `1px solid ${C.ouro}`, borderRadius: 16, padding: '1.1rem 1rem 1.2rem' }}>
      <div style={{ fontSize: '0.72rem', letterSpacing: '0.2em', color: C.ouro, fontWeight: 700 }}>CONVITE ESPECIAL</div>
      <div style={{ color: C.suave, fontSize: '0.8rem', marginTop: 4 }}>Autoridades da Grande Loja Maçônica do Estado de Mato Grosso</div>
      <p style={{ margin: '12px 4px 10px', fontSize: '0.95rem', lineHeight: 1.5 }}>Temos a honra de convidá-lo para abrilhantar a sessão em nossa Oficina!</p>
      <div style={{ background: 'rgba(201,168,76,0.14)', border: '1px solid rgba(201,168,76,0.5)', borderRadius: 10, padding: '10px', lineHeight: 1.5 }}>
        {dataTxt && <div style={{ fontWeight: 700 }}>{dataTxt.charAt(0).toUpperCase() + dataTxt.slice(1)}</div>}
        {info?.grau && <div>{/^sess/i.test(info.grau) ? info.grau : `Sessão de ${info.grau}`}</div>}
        {info?.observacoes && <div style={{ fontSize: '0.85rem', color: C.ouro, marginTop: 2 }}>{info.observacoes}</div>}
      </div>

      <div style={{ textAlign: 'left', marginTop: 16 }}>
        <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: C.suave, marginBottom: 4 }}>Seu cargo *</label>
        <select style={inp} value={chave} onChange={e => { setChave(e.target.value); setNome(''); setErro(''); }}>
          <option value="">{cargos.length ? 'Escolha o seu cargo…' : 'Todos os cargos já foram registrados'}</option>
          {cargos.map(c => <option key={c.chave} value={c.chave}>{c.cargo}</option>)}
        </select>
        {sel && sel.nome && (
          <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'center' }}>
            <div style={{ width: 72, height: 72, borderRadius: '50%', border: `2px solid ${C.ouro}`, background: '#243a66', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              {sel.foto ? <img src={sel.foto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 25%' }} /> : <span style={{ fontSize: 26, fontWeight: 800, color: C.ouro }}>{iniciais(sel.nome)}</span>}
            </div>
            <div style={{ fontWeight: 800, fontSize: '1.05rem', lineHeight: 1.2 }}>Ir∴ {sel.nome}</div>
          </div>
        )}
        {sel && !sel.nome && (
          <div style={{ marginTop: 12 }}>
            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: C.suave, marginBottom: 4 }}>Seu nome completo *</label>
            <input style={inp} value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome completo" maxLength={120} autoCapitalize="words" />
          </div>
        )}
      </div>

      {erro && <div style={{ marginTop: 12, padding: '0.6rem 0.8rem', borderRadius: 10, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '0.9rem' }}>{erro}</div>}
      <button type="button" onClick={enviar} disabled={enviando || !cargos.length}
        style={{ marginTop: 16, width: '100%', padding: '0.85rem', borderRadius: 12, border: 'none', background: enviando ? '#64748b' : C.ouro, color: '#0f1e3d', fontSize: '1.05rem', fontWeight: 800, cursor: enviando ? 'wait' : 'pointer', opacity: cargos.length ? 1 : 0.5 }}>
        {enviando ? 'Enviando…' : '✅ Confirmar visita'}
      </button>
      <p style={{ margin: '10px 0 0', fontSize: '0.72rem', color: C.suave }}>Sua visita ficará pendente de confirmação na recepção da Loja.</p>
    </div>
  );
}

// campo=autoridades → link único; qualquer outro → convite individual
export default function VisitaGlemt({ token, campo }) {
  return campo === 'autoridades' ? <VisitaAutoridades token={token} /> : <VisitaGlemtIndividual token={token} campo={campo} />;
}

function VisitaGlemtIndividual({ token, campo }) {
  const [estado, setEstado] = useState('carregando');   // carregando | invalido | pronto | enviado
  const [info, setInfo] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [duplicado, setDuplicado] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc('visita_publica_glemt', { p_token: token, p_campo: campo });
      if (error || !data?.valido) { setEstado('invalido'); return; }
      setInfo(data); setEstado('pronto');
    })();
  }, [token, campo]);

  const confirmar = async () => {
    setErro(''); setEnviando(true);
    const { data, error } = await supabase.rpc('visita_publica_glemt_confirmar', { p_token: token, p_campo: campo });
    setEnviando(false);
    if (error) { setErro('Não foi possível enviar agora. Tente novamente.'); return; }
    if (!data?.ok) { setErro(data?.msg || 'Não foi possível enviar.'); return; }
    setDuplicado(!!data.duplicado); setEstado('enviado');
  };

  const d = info?.data_sessao ? new Date(String(info.data_sessao).substring(0, 10) + 'T00:00:00') : null;
  const dataTxt = d && !isNaN(d) ? d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) : '';
  const classTxt = info?.classificacao ? (/^sess/i.test(info.classificacao) ? info.classificacao : `Sessão ${info.classificacao}`) : '';
  const hora = info?.horario ? String(info.horario).substring(0, 5).replace(':', 'h') : '';

  const moldura = (children) => (
    <div style={{ minHeight: '100vh', background: C.fundo, color: C.texto, display: 'flex', justifyContent: 'center', padding: '1rem 0.8rem', fontFamily: F }}>
      <div style={{ width: '100%', maxWidth: 440, textAlign: 'center' }}>
        {info?.loja_logo && <img src={info.loja_logo} alt="Logo da Loja" style={{ display: 'block', margin: '0 auto 6px', maxHeight: 96, maxWidth: '50%', objectFit: 'contain' }} />}
        <div style={{ fontSize: '0.74rem', fontWeight: 800, letterSpacing: '0.12em', color: C.ouro }}>A∴R∴L∴S∴ ACÁCIA DE PARANATINGA Nº 30</div>
        <div style={{ width: 44, height: 2, background: C.ouro, opacity: 0.7, margin: '10px auto 14px' }} />
        {children}
      </div>
    </div>
  );

  if (estado === 'carregando') return moldura(<p style={{ color: C.suave }}>Carregando…</p>);
  if (estado === 'invalido') return moldura(
    <div style={{ padding: '1rem 0' }}>
      <div style={{ fontSize: '2.2rem' }}>🔒</div>
      <h2 style={{ margin: '0.4rem 0', fontSize: '1.1rem' }}>Convite indisponível</h2>
      <p style={{ color: C.suave, fontSize: '0.92rem' }}>Este link não está ativo ou já expirou. Procure a recepção da Loja.</p>
    </div>
  );
  if (estado === 'enviado') return moldura(
    <div style={{ padding: '0.6rem 0' }}>
      <div style={{ fontSize: '2.6rem' }}>✅</div>
      <h2 style={{ margin: '0.4rem 0', fontSize: '1.2rem', color: C.ok }}>{duplicado ? 'Visita já registrada' : 'Visita registrada!'}</h2>
      <p style={{ color: C.suave, fontSize: '0.95rem', lineHeight: 1.5 }}>A confirmação será feita na recepção da Loja. Seja bem-vindo!</p>
      <p style={{ color: C.ouro, fontWeight: 700, fontSize: '0.95rem' }}>Tríplice e Fraternal Abraço de seus Irmãos!</p>
    </div>
  );

  return moldura(
    <div style={{ background: C.card, border: `1px solid ${C.ouro}`, borderRadius: 16, padding: '1.1rem 1rem 1.2rem' }}>
      <div style={{ fontSize: '0.72rem', letterSpacing: '0.2em', color: C.ouro, fontWeight: 700 }}>CONVITE ESPECIAL</div>
      <div style={{ width: 150, height: 150, borderRadius: '50%', margin: '12px auto 0', border: `3px solid ${C.ouro}`, background: '#243a66', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {info.foto ? <img src={info.foto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 25%' }} /> : <span style={{ fontSize: 48, fontWeight: 800, color: C.ouro }}>{iniciais(info.nome)}</span>}
      </div>
      <div style={{ fontSize: '1.3rem', fontWeight: 800, marginTop: 10, lineHeight: 1.2 }}>Ir∴ {info.nome}</div>
      <div style={{ color: C.ouro, fontWeight: 700, fontSize: '0.9rem', marginTop: 4 }}>{info.cargo} da GLEMT</div>
      <div style={{ color: C.suave, fontSize: '0.78rem' }}>Grande Loja Maçônica do Estado de Mato Grosso</div>

      <p style={{ margin: '14px 4px 10px', fontSize: '0.95rem', lineHeight: 1.5 }}>Temos a honra de convidá-lo para abrilhantar a sessão em nossa Oficina!</p>

      <div style={{ background: 'rgba(201,168,76,0.14)', border: '1px solid rgba(201,168,76,0.5)', borderRadius: 10, padding: '10px', lineHeight: 1.5 }}>
        {dataTxt && <div style={{ fontWeight: 700 }}>{dataTxt.charAt(0).toUpperCase() + dataTxt.slice(1)}{hora ? ` · ${hora}` : ''}</div>}
        {info.grau && <div>{/^sess/i.test(info.grau) ? info.grau : `Sessão de ${info.grau}`}</div>}
        {classTxt && <div style={{ fontWeight: 700, color: C.ouro }}>{classTxt}</div>}
        {info.observacoes && <div style={{ fontSize: '0.85rem', color: C.ouro, marginTop: 2 }}>{info.observacoes}</div>}
      </div>

      {erro && <div style={{ marginTop: 12, padding: '0.6rem 0.8rem', borderRadius: 10, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '0.9rem' }}>{erro}</div>}

      <button type="button" onClick={confirmar} disabled={enviando}
        style={{ marginTop: 16, width: '100%', padding: '0.85rem', borderRadius: 12, border: 'none', background: enviando ? '#64748b' : C.ouro, color: '#0f1e3d', fontSize: '1.05rem', fontWeight: 800, cursor: enviando ? 'wait' : 'pointer' }}>
        {enviando ? 'Enviando…' : '✅ Confirmar visita'}
      </button>
      <p style={{ margin: '10px 0 0', fontSize: '0.72rem', color: C.suave }}>Sua visita ficará pendente de confirmação na recepção da Loja.</p>
    </div>
  );
}
