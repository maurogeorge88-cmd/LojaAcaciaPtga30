import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';

// ════════════════════════════════════════════════════════════════════════
// PÁGINA PÚBLICA (sem login) — o irmão da Loja registra a própria presença.
// Endereço: /?irmaos=CODIGO   (gerado na Recepção da Sessão)
// O irmão escolhe só o nome. Só aparece quem ainda não registrou.
// ════════════════════════════════════════════════════════════════════════
const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const C = { fundo: '#0f172a', card: '#1e293b', borda: '#334155', texto: '#f1f5f9', suave: '#94a3b8', ouro: '#d4a017', azul: '#3b82f6', ok: '#10b981', erro: '#ef4444' };
const inp = { width: '100%', boxSizing: 'border-box', padding: '0.75rem 0.8rem', fontSize: '1.05rem', borderRadius: 10, border: `1px solid ${C.borda}`, background: '#0b1220', color: C.texto, outline: 'none' };
const lab = { display: 'block', fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: C.suave, margin: '0.8rem 0 0.3rem' };
const GRUPOS = [['Aprendiz', 'Aprendizes'], ['Companheiro', 'Companheiros'], ['Mestre', 'Mestres']];

export default function PresencaIrmaos({ token }) {
  const [estado, setEstado] = useState('carregando');   // carregando | invalido | form | feito
  const [info, setInfo] = useState(null);
  const [sel, setSel] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState(null);
  const [aberta, setAberta] = useState(false);   // tela cheia com a lista de nomes

  const carregar = async () => {
    const { data, error } = await supabase.rpc('presenca_link_irm_info', { p_token: token });
    if (error || !data?.valido) { setEstado('invalido'); setInfo(data || null); return; }
    setInfo(data); setEstado('form');
  };
  useEffect(() => { carregar(); }, [token]);

  const grupos = useMemo(() => {
    const itens = Array.isArray(info?.itens) ? info.itens : [];
    return GRUPOS.map(([g, rot]) => ({
      rot, lista: itens.filter(i => i.grau === g).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    })).filter(g => g.lista.length);
  }, [info]);

  const nomeSel = useMemo(() => {
    const itens = Array.isArray(info?.itens) ? info.itens : [];
    return itens.find(i => String(i.id) === String(sel))?.nome || '';
  }, [info, sel]);

  const registrar = async (e) => {
    e.preventDefault(); setErro('');
    if (!sel) { setErro('Escolha o seu nome na lista.'); return; }
    setEnviando(true);
    const { data, error } = await supabase.rpc('presenca_link_irm_registrar_nome', { p_token: token, p_membro_id: sel });
    setEnviando(false);
    if (error) { setErro('Não foi possível enviar agora. Tente novamente.'); return; }
    if (!data?.ok) { setErro(data?.msg || 'Não foi possível registrar.'); return; }
    setFeito(data); setEstado('feito');
  };
  const voltar = () => { setSel(''); setErro(''); setFeito(null); carregar(); };

  const classTxt = info?.classificacao ? (/^sess/i.test(info.classificacao) ? info.classificacao : `Sessão ${info.classificacao}`) : '';
  const moldura = (children) => (
    <div style={{ minHeight: '100vh', background: C.fundo, color: C.texto, display: 'flex', justifyContent: 'center', padding: '0.8rem', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }}>
      <div style={{ width: '100%', maxWidth: 520 }}>
        <div style={{ textAlign: 'center', marginBottom: '0.7rem' }}>
          {info?.loja_logo && <img src={info.loja_logo} alt="Logo da Loja" style={{ display: 'block', margin: '0 auto 4px', maxHeight: 96, maxWidth: '50%', objectFit: 'contain' }} />}
          <div style={{ fontSize: '0.74rem', fontWeight: 800, letterSpacing: '0.12em', color: C.ouro }}>A∴R∴L∴S∴ ACÁCIA DE PARANATINGA Nº 30</div>
          <h1 style={{ margin: '0.5rem 0 0', fontSize: '1.35rem', fontWeight: 800 }}>Registro de Presença</h1>
          {info?.data_sessao && <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>Sessão {fmtData(info.data_sessao)}{info.horario ? ` · ${String(info.horario).substring(0, 5).replace(':', 'h')}` : ''}</div>}
          {info?.grau && <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>{info.grau}{classTxt ? ` · ${classTxt}` : ''}</div>}
        </div>
        <div style={{ background: C.card, border: `1px solid ${C.borda}`, borderTop: `3px solid ${C.ouro}`, borderRadius: 14, padding: '0.9rem 1rem 1.1rem' }}>{children}</div>
      </div>
    </div>
  );

  if (estado === 'carregando') return moldura(<p style={{ textAlign: 'center', color: C.suave }}>Carregando…</p>);
  if (estado === 'invalido') return moldura(
    <div style={{ textAlign: 'center', padding: '1rem 0' }}>
      <div style={{ fontSize: '2.2rem' }}>🔒</div>
      <h2 style={{ margin: '0.4rem 0', fontSize: '1.1rem' }}>Link indisponível</h2>
      <p style={{ color: C.suave, margin: 0, fontSize: '0.95rem' }}>{info?.expirado ? 'A sessão já passou.' : 'Este link não está ativo.'} Procure a recepção da Loja.</p>
    </div>
  );
  if (estado === 'feito') return moldura(
    <div style={{ textAlign: 'center', padding: '0.6rem 0' }}>
      <div style={{ fontSize: '2.8rem' }}>✅</div>
      <h2 style={{ margin: '0.4rem 0', fontSize: '1.25rem', color: C.ok }}>{feito?.ja ? 'Presença já registrada' : 'Presença registrada!'}</h2>
      <p style={{ fontSize: '1.05rem', fontWeight: 700, margin: '0.3rem 0' }}>Ir∴ {feito?.nome}</p>
      <p style={{ color: C.suave, fontSize: '0.9rem', margin: '0 0 1rem' }}>Se este não é o seu nome, avise a recepção.</p>
      <button type="button" onClick={voltar} style={{ padding: '0.7rem 1.1rem', borderRadius: 10, border: `1px solid ${C.borda}`, background: 'transparent', color: C.texto, fontWeight: 700, fontSize: '0.95rem', cursor: 'pointer' }}>Voltar à lista</button>
    </div>
  );

  return moldura(
    <form onSubmit={registrar} autoComplete="off">
      <div style={{ fontSize: '0.8rem', color: C.suave, textAlign: 'center', marginBottom: '0.3rem' }}>
        {info.registrados} de {info.total} presenças registradas · registre somente a sua
      </div>
      <label style={{ ...lab, marginTop: 0 }}>Seu nome *</label>
      <button type="button" disabled={!grupos.length} onClick={() => setAberta(true)}
        style={{ ...inp, display: 'flex', justifyContent: 'space-between', alignItems: 'center', textAlign: 'left', cursor: grupos.length ? 'pointer' : 'default', color: nomeSel ? C.texto : C.suave, fontWeight: nomeSel ? 700 : 400 }}>
        <span>{nomeSel || (grupos.length ? 'Toque para escolher o seu nome…' : 'Todos já registraram')}</span><span>▾</span>
      </button>
      {aberta && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: C.fundo, color: C.texto, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.9rem 1rem', borderBottom: `1px solid ${C.borda}` }}>
            <b style={{ fontSize: '1.1rem' }}>Escolha o seu nome</b>
            <button type="button" onClick={() => setAberta(false)} aria-label="Fechar" style={{ background: 'none', border: 'none', color: C.suave, fontSize: '1.8rem', lineHeight: 1, cursor: 'pointer' }}>×</button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 1rem 1.5rem', WebkitOverflowScrolling: 'touch' }}>
            {grupos.map(g => (
              <div key={g.rot}>
                <div style={{ position: 'sticky', top: 0, background: C.fundo, color: C.ouro, fontWeight: 800, fontSize: '0.8rem', letterSpacing: '0.06em', textTransform: 'uppercase', padding: '0.9rem 0.2rem 0.4rem' }}>{g.rot}</div>
                {g.lista.map(i => (
                  <div key={i.id} onClick={() => { setSel(String(i.id)); setErro(''); setAberta(false); }}
                    style={{ padding: '0.95rem 0.7rem', borderBottom: `1px solid ${C.card}`, fontSize: '1.1rem', cursor: 'pointer', borderRadius: 8, background: String(sel) === String(i.id) ? 'rgba(59,130,246,0.22)' : 'transparent' }}>{i.nome}</div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {erro && <div style={{ marginTop: 14, padding: '0.7rem 0.85rem', borderRadius: 10, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '0.95rem', fontWeight: 600 }}>{erro}</div>}

      <button type="submit" disabled={enviando || !grupos.length}
        style={{ marginTop: 14, width: '100%', padding: '0.9rem', borderRadius: 12, border: 'none', background: enviando ? C.borda : C.ok, color: '#fff', fontSize: '1.1rem', fontWeight: 800, cursor: enviando ? 'wait' : 'pointer', opacity: grupos.length ? 1 : 0.5 }}>
        {enviando ? 'Registrando…' : '✅ Registrar minha presença'}
      </button>
      <p style={{ margin: '10px 0 0', fontSize: '0.74rem', color: C.suave, textAlign: 'center' }}>Quem já registrou some da lista. Só registre a sua presença.</p>
    </form>
  );
}
