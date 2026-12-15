import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';

// ════════════════════════════════════════════════════════════════════════
// PÁGINA PÚBLICA (sem login) — cadastro de visitante pelo link da sessão.
// Endereço: /?visita=CODIGO   (o código é gerado na Recepção da Sessão)
// O visitante só envia o próprio cadastro; não vê nada de ninguém.
// ════════════════════════════════════════════════════════════════════════

const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const OUTRA = '__outra__';
const NOVO_NOME = '__novo_nome__';
const POTENCIAS = ['GLEMT', 'GOEMT', 'GOB'];
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

const C = { fundo: '#0f172a', card: '#1e293b', borda: '#334155', texto: '#f1f5f9', suave: '#94a3b8', ouro: '#d4a017', azul: '#3b82f6', ok: '#10b981', erro: '#ef4444' };
const inp = { width: '100%', boxSizing: 'border-box', padding: '0.6rem 0.75rem', fontSize: '0.95rem', borderRadius: 9, border: `1px solid ${C.borda}`, background: '#0b1220', color: C.texto, outline: 'none' };
const lab = { display: 'block', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: C.suave, margin: '0.65rem 0 0.25rem' };

export default function VisitaPublica({ token }) {
  const [estado, setEstado] = useState('carregando');   // carregando | invalido | form | enviado
  const [info, setInfo] = useState(null);
  const [nome, setNome] = useState('');
  const [potSel, setPotSel] = useState('');
  const [lojasTodas, setLojasTodas] = useState([]);
  const [lojaSel, setLojaSel] = useState('');
  const [lojaTxt, setLojaTxt] = useState('');
  const [oriente, setOriente] = useState('');
  const [irmaosLoja, setIrmaosLoja] = useState([]);
  const [confirmados, setConfirmados] = useState([]);   // irmãos desta Loja que já se cadastraram nesta sessão
  const lojaAtual = useRef('');                         // evita que a resposta de uma Loja anterior sobrescreva a atual
  const [nomeSel, setNomeSel] = useState('');
  const [cim, setCim] = useState('');
  const [grau, setGrau] = useState('');
  const [site, setSite] = useState('');                // isca anti-robô (fica oculta)
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [duplicado, setDuplicado] = useState(false);
  const [editando, setEditando] = useState(false);     // corrigir os dados vindos do cadastro da Loja

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc('visita_publica_info', { p_token: token });
      if (error || !data?.valido) { setEstado('invalido'); return; }
      setInfo(data);
      // Lojas com a Potência de cada uma (função nova); se ainda não existir, usa a lista de sempre
      const { data: lj, error: eLj } = await supabase.rpc('visita_publica_lojas', { p_token: token });
      setLojasTodas(!eLj && Array.isArray(lj) && lj.length ? lj : (data.lojas || []));
      setEstado('form');
    })();
  }, [token]);

  // Só mostra o passo da Potência se o cadastro das Lojas informa a Potência de cada uma
  const temPot = lojasTodas.some(l => l.potencia);
  const lojasDaPot = temPot ? lojasTodas.filter(l => l.potencia === potSel) : lojasTodas;

  const escolherPot = (p) => {
    setPotSel(p); setLojaSel(''); setLojaTxt(''); setOriente(''); setNomeSel(''); setNome(''); setIrmaosLoja([]); setConfirmados([]); setGrau(''); setCim(''); setEditando(false);
  };
  const escolherLoja = async (id) => {
    setLojaSel(id); setNomeSel(''); setNome(''); setIrmaosLoja([]); setConfirmados([]); setGrau(''); setCim(''); setEditando(false);
    lojaAtual.current = id;
    const l = lojasTodas.find(x => String(x.id) === String(id));
    if (l) setOriente(l.oriente || '');
    if (id && id !== OUTRA) {
      // _disp = lista já sem os irmãos cadastrados nesta sessão (pendentes); a completa traz todos da Loja.
      // "Já Confirmado" = está na completa e não está na _disp. Se a _disp não existir, mostra a completa como antes.
      const p = { p_token: token, p_loja_id: String(id) };
      const [rDisp, rTodos] = await Promise.all([
        supabase.rpc('visita_publica_irmaos_disp', p),
        supabase.rpc('visita_publica_irmaos', p),
      ]);
      if (lojaAtual.current !== id) return;
      const disp = !rDisp.error && Array.isArray(rDisp.data) ? rDisp.data : null;
      const todos = !rTodos.error && Array.isArray(rTodos.data) ? rTodos.data : null;
      const porNome = (a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
      if (disp) {
        const pend = new Set(disp.map(x => norm(x.nome)));
        const vistos = new Set();
        const conf = (todos || []).filter(x => {
          const k = norm(x.nome);
          if (!k || pend.has(k) || vistos.has(k)) return false;
          vistos.add(k); return true;
        });
        setIrmaosLoja(disp);
        setConfirmados(conf.sort(porNome));
      } else {
        setIrmaosLoja(todos || []);
        setConfirmados([]);
      }
    }
  };
  // com a Loja escolhida e lista disponível, o nome vem da lista (ou "Meu nome não está na lista")
  const usaLista = lojaSel && lojaSel !== OUTRA && (irmaosLoja.length > 0 || confirmados.length > 0);
  const digitando = !usaLista || nomeSel === NOVO_NOME;
  const resumo = usaLista && !!nomeSel && nomeSel !== NOVO_NOME && !editando && !!cim && !!grau;
  const NIVEL = { Aprendiz: 1, Companheiro: 2, Mestre: 3 };
  const gmin = info?.grau_min || 1;
  const inelegivel = !!grau && (NIVEL[grau] || 0) < gmin;
  const msgInelegivel = `Esta é uma ${info?.grau || 'sessão de grau superior'}. Irmãos de grau ${grau} não participam desta sessão.`;

  const enviar = async (e) => {
    e.preventDefault();
    setErro('');
    if (temPot && !potSel) { setErro('Selecione a sua Potência.'); return; }
    if (!lojaSel) { setErro('Selecione a sua Loja.'); return; }
    if (usaLista && !nomeSel) { setErro('Escolha o seu nome na lista.'); return; }
    let n = (usaLista && nomeSel !== NOVO_NOME ? (nome || nomeSel) : nome).trim().replace(/\s+/g, ' ');
    if (n.length < 5 || !n.includes(' ')) { setErro('Informe o nome completo.'); return; }
    // se o nome digitado é igual a um da lista (sem acento/maiúscula), usa o da lista
    const igual = irmaosLoja.find(x => norm(x.nome) === norm(n));
    if (igual) n = igual.nome;
    if (lojaSel === OUTRA && lojaTxt.trim().length < 3) { setErro('Informe o nome da sua Loja.'); return; }
    if (oriente.trim().length < 2) { setErro('Informe o oriente.'); return; }
    if (!/^[0-9]{1,12}$/.test(cim.trim())) { setErro('Informe o CIM (somente números).'); return; }
    if (!grau) { setErro('Informe o seu grau.'); return; }
    if (inelegivel) { setErro(msgInelegivel); return; }
    setEnviando(true);
    const { data, error } = await supabase.rpc('visita_publica_enviar', {
      p_token: token, p_nome: n,
      p_loja_id: lojaSel === OUTRA ? '' : String(lojaSel),
      p_loja_texto: lojaSel === OUTRA ? (temPot ? `${lojaTxt.trim()} (${potSel})` : lojaTxt.trim()) : '',
      p_oriente: oriente.trim(), p_cim: cim.trim(), p_grau: grau, p_site: site,
    });
    setEnviando(false);
    if (error) { setErro('Não foi possível enviar agora. Tente novamente.'); return; }
    if (!data?.ok) { setErro(data?.msg || 'Não foi possível enviar.'); return; }
    setDuplicado(!!data.duplicado);
    setEstado('enviado');
  };

  const novoCadastro = () => { setCim(''); setGrau(''); setNome(''); setNomeSel(''); setIrmaosLoja([]); setConfirmados([]); setPotSel(''); setLojaSel(''); setLojaTxt(''); setOriente(''); setErro(''); setEstado('form'); };

  const moldura = (children) => (
    <div style={{ minHeight: '100vh', background: C.fundo, color: C.texto, display: 'flex', justifyContent: 'center', padding: '0.7rem 0.8rem', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }}>
      <div style={{ width: '100%', maxWidth: 520 }}>
        <div style={{ textAlign: 'center', marginBottom: '0.6rem' }}>
          {info?.loja_logo && <img src={info.loja_logo} alt="Logo da Loja" style={{ display: 'block', margin: '0 auto 4px', maxHeight: 104, maxWidth: '55%', objectFit: 'contain' }} />}
          <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.12em', color: C.ouro }}>A∴R∴L∴S∴ ACÁCIA DE PARANATINGA Nº 30</div>
          {info?.loja_fundacao && <div style={{ marginTop: 2, color: C.suave, fontSize: '0.74rem' }}>Fundada em {fmtData(info.loja_fundacao)}</div>}
          <div style={{ color: C.suave, fontSize: '0.7rem' }}>Jurisdicionada à Grande Loja Maçônica do Estado de Mato Grosso</div>
          <h1 style={{ margin: '0.5rem 0 0', fontSize: '1.3rem', fontWeight: 800 }}>Cadastro de Visitante</h1>
          {info?.data_sessao && <div style={{ marginTop: 2, color: C.texto, fontSize: '0.95rem', fontWeight: 700 }}>Sessão {fmtData(info.data_sessao)}</div>}
          {info?.grau && <div style={{ color: C.texto, fontSize: '0.95rem', fontWeight: 700 }}>{info.grau}</div>}
          {info?.observacoes && (
            <div style={{ marginTop: 8, padding: '0.5rem 0.7rem', background: '#1e3a8a', border: '1px solid #3b82f6', borderRadius: 10, color: '#fff', fontSize: '0.85rem', fontWeight: 600, lineHeight: 1.35, whiteSpace: 'pre-line' }}>{info.observacoes}</div>
          )}
        </div>
        <div style={{ background: C.card, border: `1px solid ${C.borda}`, borderTop: `3px solid ${C.ouro}`, borderRadius: 14, padding: '0.7rem 0.9rem 0.9rem' }}>{children}</div>
        <p style={{ textAlign: 'center', color: C.suave, fontSize: '0.7rem', marginTop: '0.5rem', marginBottom: 0 }}>Seu cadastro será conferido na recepção da Loja.</p>
        {estado !== 'invalido' && <p style={{ textAlign: 'center', color: C.ouro, fontSize: '0.85rem', fontWeight: 700, marginTop: '0.3rem' }}>Sua presença, Irmão, é muito importante e irá abrilhantar a nossa sessão! 🙏</p>}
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
      {temPot && (<>
        <label style={{ ...lab, marginTop: 0 }}>Sua Potência *</label>
        <select style={inp} value={potSel} onChange={e => escolherPot(e.target.value)}>
          <option value="">Selecione…</option>
          {POTENCIAS.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      </>)}

      <label style={temPot ? lab : { ...lab, marginTop: 0 }}>Sua Loja *</label>
      <select style={inp} value={lojaSel} onChange={e => escolherLoja(e.target.value)} disabled={temPot && !potSel}>
        <option value="">{temPot && !potSel ? 'Escolha a Potência primeiro…' : 'Selecione…'}</option>
        {lojasDaPot.map(l => <option key={l.id} value={l.id}>{l.rotulo} – {l.oriente}</option>)}
        <option value={OUTRA}>Minha Loja não está na lista</option>
      </select>
      {lojaSel === OUTRA && (
        <input style={{ ...inp, marginTop: 8 }} value={lojaTxt} onChange={e => setLojaTxt(e.target.value)} placeholder="Nome e número da Loja" maxLength={120} />
      )}

      <label style={lab}>Oriente *</label>
      <input style={inp} value={oriente} onChange={e => setOriente(e.target.value)} placeholder="Ex.: Cuiabá-MT" maxLength={80} />

      <label style={lab}>Seu nome *</label>
      {usaLista && (
        <select style={inp} value={nomeSel} onChange={e => { const v = e.target.value; setNomeSel(v); setEditando(false); const ir = irmaosLoja.find(x => x.nome === v); setNome(v && v !== NOVO_NOME ? v : ''); setCim(ir?.cim ? String(ir.cim).replace(/\D/g, '') : ''); setGrau(ir?.grau || ''); }}>
          <option value="">Escolha o seu nome…</option>
          {irmaosLoja.map(i => <option key={i.nome} value={i.nome}>{i.nome}</option>)}
          <option value={NOVO_NOME}>Meu nome não está na lista</option>
          {confirmados.length > 0 && (<>
            <option disabled value="__sep_confirmado__">──────── Já Confirmado ────────</option>
            {confirmados.map(i => <option key={'ok:' + i.nome} value={'__ok__' + i.nome} disabled>✓ {i.nome}</option>)}
          </>)}
        </select>
      )}
      {usaLista && nomeSel && nomeSel !== NOVO_NOME && editando && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: '0.72rem', color: C.suave, marginBottom: 3 }}>Corrija o seu nome:</div>
          <input style={inp} value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome completo" maxLength={120} autoCapitalize="words" />
        </div>
      )}
      {digitando && (
        <input style={{ ...inp, marginTop: usaLista ? 8 : 0 }} value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome completo" maxLength={120} autoCapitalize="words" disabled={!lojaSel} />
      )}

      {resumo && (
        <div style={{ marginTop: 10, padding: '0.6rem 0.8rem', borderRadius: 10, background: '#0b1220', border: `1px solid ${C.borda}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ fontSize: '0.9rem', lineHeight: 1.5 }}>
            <div><span style={{ color: C.suave }}>CIM:</span> <strong>{cim}</strong></div>
            <div><span style={{ color: C.suave }}>Grau:</span> <strong>{grau}</strong></div>
          </div>
          <button type="button" onClick={() => setEditando(true)}
            style={{ padding: '0.45rem 0.8rem', borderRadius: 9, border: `1px solid ${C.borda}`, background: 'transparent', color: C.texto, fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}>✏️ Editar</button>
        </div>
      )}
      {!resumo && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label style={lab}>CIM *</label>
          <input style={inp} value={cim} onChange={e => setCim(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="Somente números" maxLength={12} />
        </div>
        <div>
          <label style={lab}>Grau *</label>
          <select style={inp} value={grau} onChange={e => setGrau(e.target.value)}>
            <option value="">Selecione…</option>
            <option value="Aprendiz">Aprendiz</option>
            <option value="Companheiro">Companheiro</option>
            <option value="Mestre">Mestre</option>
          </select>
        </div>
      </div>}
      {inelegivel && <div style={{ marginTop: 10, padding: '0.6rem 0.8rem', borderRadius: 10, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '0.85rem', fontWeight: 600 }}>{msgInelegivel}</div>}

      {/* isca anti-robô: pessoas não veem nem preenchem */}
      <input tabIndex={-1} autoComplete="off" value={site} onChange={e => setSite(e.target.value)} aria-hidden="true"
        style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />

      {erro && <div style={{ marginTop: 14, padding: '0.7rem 0.85rem', borderRadius: 10, background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '0.92rem', fontWeight: 600 }}>{erro}</div>}

      <button type="submit" disabled={enviando}
        style={{ marginTop: 12, width: '100%', padding: '0.75rem', borderRadius: 11, border: 'none', background: enviando ? C.borda : C.azul, color: '#fff', fontSize: '1rem', fontWeight: 800, cursor: enviando ? 'wait' : 'pointer' }}>
        {enviando ? 'Enviando…' : 'Enviar cadastro'}
      </button>
    </form>
  );
}
