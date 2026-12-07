// Visitas a outras Lojas — celular: o irmão lança a visita (Potência → oriente → Loja → irmãos que foram)
// com a foto do comprovante; Admin, Venerável e Secretário confirmam ou recusam. Ao confirmar, a visita
// entra no quadro de visitas de cada irmão (tabela visitas_outras_lojas, a mesma da tela Sessões).
import { useEffect, useMemo, useState, useCallback } from 'react';
import { supabase } from '../../supabaseClient';

const TXT = 'var(--color-text)';
const MUT = 'var(--color-text-muted)';
const BRD = 'var(--color-border)';
const BRD2 = 'var(--color-border-light)';
const ACC = 'var(--color-accent)';
const ORDEM_POT = ['GLEMT', 'GOEMT', 'GOB'];
const hojeISO = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const nomeLoja = (l) => (l ? `${l.prefixo || 'ARLS'} ${l.nome}` : '');

const st = {
  card: { background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 10, padding: '0.65rem 0.75rem', color: TXT },
  btn: { background: ACC, color: '#fff', border: 'none', borderRadius: 8, height: '2.6rem', fontWeight: 700, fontSize: '0.9rem', width: '100%' },
  sec: { background: 'transparent', color: TXT, border: `1px solid ${BRD2}`, borderRadius: 8, height: '2.4rem', fontWeight: 600, fontSize: '0.82rem', width: '100%' },
  ok: { background: '#10b981', color: '#fff', border: 'none', borderRadius: 8, height: '2.6rem', fontWeight: 700, fontSize: '0.9rem', width: '100%' },
  perigo: { background: 'transparent', color: '#ef4444', border: '1px solid rgba(239,68,68,0.5)', borderRadius: 8, height: '2.6rem', fontWeight: 700, fontSize: '0.9rem', width: '100%' },
  input: { width: '100%', height: '2.5rem', padding: '0 0.7rem', borderRadius: 8, background: 'var(--color-bg)', color: TXT, border: `1px solid ${BRD2}`, fontSize: '0.9rem', boxSizing: 'border-box' },
  lbl: { fontSize: '0.68rem', fontWeight: 700, color: MUT, textTransform: 'uppercase', margin: '0.7rem 0 0.25rem', display: 'block' },
  mut: { fontSize: '0.75rem', color: MUT },
};

function Etiqueta({ cor, children }) {
  return <span style={{ background: `${cor}29`, color: cor, borderRadius: 99, padding: '2px 9px', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{children}</span>;
}
function Chip({ on, children, onClick }) {
  return <button type="button" onClick={onClick} style={{ border: `1px solid ${on ? ACC : BRD2}`, background: on ? ACC : 'transparent', color: on ? '#fff' : TXT, borderRadius: 999, padding: '0.45rem 1rem', fontSize: '0.85rem', fontWeight: 700 }}>{children}</button>;
}
function Folha({ titulo, onFechar, children, rodape, z = 3000 }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: z, display: 'flex', alignItems: 'flex-end' }} onClick={onFechar}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', color: TXT, width: '100%', height: '94vh', borderRadius: '16px 16px 0 0', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '0.8rem 1rem', borderBottom: `1px solid ${BRD}`, display: 'flex', alignItems: 'center', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: '1rem', color: TXT, flex: 1 }}>{titulo}</h3>
          <button onClick={onFechar} aria-label="Fechar" style={{ background: 'none', border: 'none', fontSize: '1.5rem', color: MUT, lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: '0.9rem 1rem', overflowY: 'auto', flex: 1 }}>{children}</div>
        {rodape && <div style={{ padding: '0.7rem 1rem', borderTop: `1px solid ${BRD}`, display: 'flex', gap: 8 }}>{rodape}</div>}
      </div>
    </div>
  );
}

// Reduz a foto (lado maior 1600px, JPEG 80%) antes de enviar
const comprimir = (file) => new Promise((resolve, reject) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const w = Math.round(img.width * k); const h = Math.round(img.height * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Não foi possível processar a foto'))), 'image/jpeg', 0.8);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Foto inválida')); };
  img.src = url;
});

// Miniatura do comprovante (link assinado, 5 min) — toque para ampliar
function Comprovante({ path }) {
  const [url, setUrl] = useState('');
  const [grande, setGrande] = useState(false);
  useEffect(() => {
    let vivo = true;
    supabase.storage.from('comprovantes-visitas').createSignedUrl(path, 300).then(({ data }) => { if (vivo) setUrl(data?.signedUrl || ''); });
    return () => { vivo = false; };
  }, [path]);
  if (!url) return <div style={{ ...st.mut, padding: '0.6rem 0' }}>Carregando comprovante…</div>;
  return (
    <>
      <img src={url} alt="Comprovante" onClick={() => setGrande(true)} style={{ width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 8, border: `1px solid ${BRD}`, cursor: 'zoom-in' }} />
      {grande && (
        <div onClick={() => setGrande(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 3600, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 8 }}>
          <img src={url} alt="Comprovante ampliado" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          <button onClick={() => setGrande(false)} aria-label="Fechar" style={{ position: 'absolute', top: 10, right: 14, background: 'rgba(255,255,255,0.2)', color: '#fff', border: 'none', borderRadius: 8, fontSize: '1.6rem', lineHeight: 1, padding: '0.2rem 0.7rem' }}>×</button>
        </div>
      )}
    </>
  );
}

// ───────────── Formulário de lançamento
function FormVisita({ inicial, lojas, irmaos, userData, irmaoLogadoId, onFechar, onEnviado, showError }) {
  const email = String(userData?.email || '').toLowerCase();
  const [pot, setPot] = useState(inicial?.potencia || '');
  const [oriente, setOriente] = useState(inicial?.oriente || '');
  const [lojaId, setLojaId] = useState(inicial?.loja_id || '');
  const [data, setData] = useState(inicial?.data_visita || hojeISO());
  const [sel, setSel] = useState(() => new Set((inicial?.irmaos_ids || (irmaoLogadoId ? [irmaoLogadoId] : [])).map(String)));
  const [busca, setBusca] = useState('');
  const [obs, setObs] = useState(inicial?.observacoes || '');
  const [foto, setFoto] = useState(null);       // Blob já reduzido
  const [previa, setPrevia] = useState('');
  const [enviando, setEnviando] = useState(false);

  const lojasReais = lojas.filter(l => !l.eh_potencia && l.potencia);
  const potencias = [...new Set(lojasReais.map(l => l.potencia))].sort((a, b) => (ORDEM_POT.indexOf(a) + 99 * (ORDEM_POT.indexOf(a) < 0)) - (ORDEM_POT.indexOf(b) + 99 * (ORDEM_POT.indexOf(b) < 0)));
  const orientes = [...new Set(lojasReais.filter(l => l.potencia === pot).map(l => l.oriente).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const lojasDoOriente = lojasReais.filter(l => l.potencia === pot && l.oriente === oriente).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const loja = lojasReais.find(l => String(l.id) === String(lojaId));
  const q = busca.trim().toLowerCase();
  const lista = irmaos.filter(i => !q || (i.nome || '').toLowerCase().includes(q));

  const alt = (id) => setSel(s => { const n = new Set(s); const k = String(id); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const escolherFoto = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    try { const b = await comprimir(f); setFoto(b); setPrevia(URL.createObjectURL(b)); } catch (err) { showError(err.message); }
  };

  const enviar = async () => {
    if (!pot) return showError('Escolha a Potência.');
    if (!oriente) return showError('Escolha o oriente.');
    if (!loja) return showError('Escolha a Loja.');
    if (!data) return showError('Informe a data da visita.');
    if (sel.size === 0) return showError('Marque pelo menos um irmão.');
    if (!foto) return showError('Tire a foto do comprovante.');
    setEnviando(true);
    const caminho = `${email}/${Date.now()}.jpg`;
    try {
      // não duplica: tira os irmãos que já têm essa visita (mesma data e Loja) registrada ou aguardando confirmação
      const idsSel = [...sel];
      const [{ data: jaReg }, { data: jaPed }] = await Promise.all([
        supabase.from('visitas_outras_lojas').select('irmao_id').eq('data_visita', data).eq('loja_id', String(loja.id)).in('irmao_id', idsSel),
        supabase.from('visitas_externas_pendentes').select('id, irmaos_ids').eq('data_visita', data).eq('loja_id', String(loja.id)).eq('status', 'pendente'),
      ]);
      const ocupados = new Set((jaReg || []).map(x => String(x.irmao_id)));
      (jaPed || []).filter(x => x.id !== inicial?.reenviarDe?.id).forEach(x => (Array.isArray(x.irmaos_ids) ? x.irmaos_ids : []).forEach(id => ocupados.add(String(id))));
      const jaTinham = irmaos.filter(i => sel.has(String(i.id)) && ocupados.has(String(i.id)));
      if (jaTinham.length) {
        if (jaTinham.length === sel.size) { setEnviando(false); return showError(sel.size === 1 ? 'Esta visita já está registrada (ou aguardando confirmação) para este irmão nesta data e Loja.' : 'Todos os irmãos marcados já têm esta visita registrada (ou aguardando confirmação).'); }
        setSel(s => { const n = new Set(s); jaTinham.forEach(i => n.delete(String(i.id))); return n; });
        setEnviando(false);
        return showError(`Já registrado(s) nesta data e Loja: ${jaTinham.map(i => i.nome.split(' ').slice(0, 2).join(' ')).join(', ')}. Eles foram desmarcados — confira e envie de novo.`);
      }
      const up = await supabase.storage.from('comprovantes-visitas').upload(caminho, foto, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      const marcados = irmaos.filter(i => sel.has(String(i.id)));
      const { error } = await supabase.from('visitas_externas_pendentes').insert([{
        data_visita: data, loja_id: String(loja.id), nome_loja: nomeLoja(loja), oriente: loja.oriente, potencia: loja.potencia,
        irmaos_ids: marcados.map(i => i.id), irmaos_nomes: marcados.map(i => i.nome),
        observacoes: obs.trim() || null, comprovante_path: caminho,
        solicitante_email: email, solicitante_nome: userData?.nome || null,
      }]);
      if (error) { await supabase.storage.from('comprovantes-visitas').remove([caminho]); throw error; }
      onEnviado();
    } catch (err) { console.error(err); showError(err.message || 'Erro ao enviar a visita'); }
    setEnviando(false);
  };

  return (
    <Folha titulo={inicial?.reenviarDe ? 'Reenviar visita' : 'Lançar visita a outra Loja'} onFechar={onFechar}
      rodape={<><button style={{ ...st.sec, height: '2.6rem', width: '40%' }} onClick={onFechar}>Cancelar</button><button style={st.btn} disabled={enviando} onClick={enviar}>{enviando ? 'Enviando…' : 'Enviar para confirmação'}</button></>}>
      <span style={{ ...st.lbl, marginTop: 0 }}>Potência</span>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {potencias.map(p => <Chip key={p} on={pot === p} onClick={() => { setPot(p); setOriente(''); setLojaId(''); }}>{p}</Chip>)}
      </div>
      {pot && <>
        <span style={st.lbl}>Oriente</span>
        <select style={st.input} value={oriente} onChange={(e) => { setOriente(e.target.value); setLojaId(''); }}>
          <option value="">Escolha o oriente…</option>
          {orientes.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      </>}
      {oriente && <>
        <span style={st.lbl}>Loja</span>
        <select style={st.input} value={lojaId} onChange={(e) => setLojaId(e.target.value)}>
          <option value="">Escolha a Loja…</option>
          {lojasDoOriente.map(l => <option key={l.id} value={l.id}>{nomeLoja(l)}</option>)}
        </select>
      </>}
      <span style={st.lbl}>Data da visita</span>
      <input type="date" style={st.input} value={data} max={hojeISO()} onChange={(e) => setData(e.target.value)} />

      <span style={st.lbl}>Irmãos que foram ({sel.size})</span>
      <input style={{ ...st.input, marginBottom: 6 }} placeholder="Buscar irmão" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div style={{ border: `1px solid ${BRD}`, borderRadius: 8, maxHeight: 220, overflowY: 'auto' }}>
        {lista.map((i, n) => (
          <label key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.6rem 0.7rem', borderTop: n ? `1px solid ${BRD}` : 'none', fontSize: '0.9rem' }}>
            <input type="checkbox" checked={sel.has(String(i.id))} onChange={() => alt(i.id)} style={{ width: '1.2rem', height: '1.2rem' }} />
            <span style={{ flex: 1 }}>{i.nome}{String(i.id) === String(irmaoLogadoId) ? ' (eu)' : ''}</span>
          </label>
        ))}
      </div>

      <span style={st.lbl}>Comprovante (foto)</span>
      {previa && <img src={previa} alt="Prévia do comprovante" style={{ width: '100%', maxHeight: 200, objectFit: 'cover', borderRadius: 8, border: `1px solid ${BRD}`, marginBottom: 6 }} />}
      <label style={{ ...st.sec, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxSizing: 'border-box' }}>
        {foto ? '📷 Trocar foto' : '📷 Tirar foto do comprovante'}
        <input type="file" accept="image/*" capture="environment" onChange={escolherFoto} style={{ display: 'none' }} />
      </label>

      <span style={st.lbl}>Observações (opcional)</span>
      <textarea style={{ ...st.input, height: 'auto', minHeight: 60, padding: '0.5rem 0.7rem' }} value={obs} onChange={(e) => setObs(e.target.value)} />
    </Folha>
  );
}

// ───────────── Tela
export default function VisitasOutrasLojasMobile({ userData, irmaoLogadoId, podeConfirmar = false, showSuccess = () => {}, showError = () => {} }) {
  const email = String(userData?.email || '').toLowerCase();
  const [loading, setLoading] = useState(true);
  const [linhas, setLinhas] = useState([]);
  const [lojas, setLojas] = useState([]);
  const [irmaos, setIrmaos] = useState([]);
  const [form, setForm] = useState(null);          // null fechado | {} novo | objeto reenvio
  const [recusando, setRecusando] = useState(null);
  const [excluindo, setExcluindo] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(null);
  const [erroTabela, setErroTabela] = useState(false);

  const carregar = useCallback(async () => {
    const [l, ls, ir] = await Promise.all([
      supabase.from('visitas_externas_pendentes').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('lojas_visitantes').select('*').eq('ativa', true).order('nome'),
      supabase.from('irmaos').select('id, nome').in('situacao', ['regular', 'licenciado']).order('nome'),
    ]);
    if (l.error) setErroTabela(true);
    else {
      setErroTabela(false);
      let lista = l.data || [];
      // pedido confirmado cuja visita foi excluída do quadro não deve mais aparecer
      const conf = lista.filter(x => x.status === 'confirmada');
      if (conf.length) {
        const datas = [...new Set(conf.map(x => x.data_visita))];
        const { data: vs, error: ev } = await supabase.from('visitas_outras_lojas').select('irmao_id, data_visita, loja_id').in('data_visita', datas);
        if (!ev) {
          const chaves = new Set((vs || []).map(v => `${String(v.data_visita).slice(0, 10)}|${v.loja_id}|${v.irmao_id}`));
          lista = lista.filter(x => x.status !== 'confirmada' ||
            (Array.isArray(x.irmaos_ids) ? x.irmaos_ids : []).some(id => chaves.has(`${String(x.data_visita).slice(0, 10)}|${x.loja_id}|${id}`)));
        }
      }
      setLinhas(lista);
    }
    setLojas(ls.data || []); setIrmaos(ir.data || []);
    setLoading(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const pendentes = useMemo(() => linhas.filter(x => x.status === 'pendente' && podeConfirmar), [linhas, podeConfirmar]);
  const minhas = useMemo(() => linhas.filter(x => String(x.solicitante_email).toLowerCase() === email).slice(0, 30), [linhas, email]);

  const confirmar = async (r) => {
    setOcupado(r.id);
    try {
      const ids = Array.isArray(r.irmaos_ids) ? r.irmaos_ids : [];
      const { data: pot } = await supabase.from('potencias_masonicas').select('id, sigla').eq('sigla', r.potencia).maybeSingle();
      const { data: ex } = await supabase.from('visitas_outras_lojas').select('irmao_id').eq('data_visita', r.data_visita).eq('loja_id', r.loja_id).in('irmao_id', ids);
      const jaTem = new Set((ex || []).map(x => String(x.irmao_id)));
      const novos = ids.filter(id => !jaTem.has(String(id))).map(id => ({
        irmao_id: id, data_visita: r.data_visita, nome_loja: r.nome_loja, oriente: r.oriente, loja_id: r.loja_id,
        potencia_id: pot?.id ?? null,
        observacoes: [r.observacoes, `Lançada por ${r.solicitante_nome || r.solicitante_email} com comprovante`].filter(Boolean).join(' — '),
      }));
      if (novos.length) {
        const { data: ins, error } = await supabase.from('visitas_outras_lojas').insert(novos).select();
        if (error) throw error;
        if (!ins || ins.length === 0) throw new Error('Nenhuma visita foi gravada (verifique a permissão da tabela visitas_outras_lojas).');
      }
      const { data: up, error: e2 } = await supabase.from('visitas_externas_pendentes')
        .update({ status: 'confirmada', decidido_por: email, decidido_em: new Date().toISOString() }).eq('id', r.id).select();
      if (e2) throw e2;
      if (!up || up.length === 0) throw new Error('A confirmação não foi salva (sem permissão).');
      showSuccess(`Visita confirmada: ${novos.length} lançada(s)${jaTem.size ? `, ${jaTem.size} já existia(m)` : ''}.`);
      carregar();
    } catch (err) { console.error(err); showError(err.message || 'Erro ao confirmar'); }
    setOcupado(null);
  };

  const recusar = async () => {
    if (!motivo.trim()) return showError('Informe o motivo da recusa.');
    setOcupado(recusando.id);
    const { data, error } = await supabase.from('visitas_externas_pendentes')
      .update({ status: 'recusada', motivo_recusa: motivo.trim(), decidido_por: email, decidido_em: new Date().toISOString() }).eq('id', recusando.id).select();
    setOcupado(null);
    if (error || !data?.length) return showError(error?.message || 'A recusa não foi salva (sem permissão).');
    showSuccess('Visita recusada.');
    setRecusando(null); setMotivo(''); carregar();
  };

  const excluirPedido = async () => {
    const r = excluindo;
    setOcupado(r.id);
    const { data, error } = await supabase.from('visitas_externas_pendentes').delete().eq('id', r.id).select();
    setOcupado(null);
    if (error || !data?.length) return showError(error?.message || 'Não foi possível excluir (sem permissão).');
    if (r.comprovante_path) await supabase.storage.from('comprovantes-visitas').remove([r.comprovante_path]);
    setExcluindo(null); showSuccess('Pedido excluído.'); carregar();
  };

  const reenviar = (r) => setForm({ reenviarDe: r, potencia: r.potencia, oriente: r.oriente, loja_id: r.loja_id, data_visita: r.data_visita, irmaos_ids: r.irmaos_ids, observacoes: r.observacoes });

  const enviado = async () => {
    const antiga = form?.reenviarDe;
    if (antiga) {   // a recusada antiga sai da lista (e a foto antiga é apagada)
      await supabase.from('visitas_externas_pendentes').delete().eq('id', antiga.id);
      await supabase.storage.from('comprovantes-visitas').remove([antiga.comprovante_path]);
    }
    setForm(null); showSuccess('Visita enviada para confirmação.'); carregar();
  };

  const cor = { pendente: '#f59e0b', confirmada: '#10b981', recusada: '#ef4444' };
  const rot = { pendente: 'Aguardando', confirmada: 'Confirmada', recusada: 'Recusada' };

  if (loading) return <p style={{ textAlign: 'center', color: MUT, padding: 30 }}>Carregando…</p>;
  if (erroTabela) return <div style={{ ...st.card, color: '#f59e0b' }}>Esta tela ainda não foi ativada no banco. Peça ao administrador para executar o arquivo visitas_externas_pendentes.sql.</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <button style={st.btn} onClick={() => setForm({})}>+ Lançar visita a outra Loja</button>

      {podeConfirmar && <>
        <div style={{ fontWeight: 800, color: TXT, marginTop: 6 }}>Para confirmar {pendentes.length ? `(${pendentes.length})` : ''}</div>
        {pendentes.length === 0 && <div style={{ ...st.mut, textAlign: 'center' }}>Nenhuma visita aguardando confirmação.</div>}
        {pendentes.map(r => (
          <div key={r.id} style={{ ...st.card, borderLeft: '4px solid #f59e0b', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{r.nome_loja}</b><span style={st.mut}>{fmtData(r.data_visita)}</span></div>
            <div style={st.mut}>{r.potencia} · {r.oriente}</div>
            <div style={{ fontSize: '0.85rem' }}>{(r.irmaos_nomes || []).join(', ')}</div>
            <Comprovante path={r.comprovante_path} />
            <div style={st.mut}>Enviado por {r.solicitante_nome || r.solicitante_email}{r.observacoes ? ` · ${r.observacoes}` : ''}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 2 }}><button style={st.ok} disabled={ocupado === r.id} onClick={() => confirmar(r)}>✅ Confirmar</button></div>
              <div style={{ flex: 1 }}><button style={st.perigo} disabled={ocupado === r.id} onClick={() => { setRecusando(r); setMotivo(''); }}>Recusar</button></div>
            </div>
          </div>
        ))}
      </>}

      <div style={{ fontWeight: 800, color: TXT, marginTop: 6 }}>Minhas visitas lançadas</div>
      {minhas.length === 0 && <div style={{ ...st.mut, textAlign: 'center' }}>Você ainda não lançou nenhuma visita por aqui.</div>}
      {minhas.map(r => (
        <div key={r.id} style={{ ...st.card, borderLeft: `4px solid ${cor[r.status]}`, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}><b>{r.nome_loja}</b><Etiqueta cor={cor[r.status]}>{rot[r.status]}</Etiqueta></div>
          <div style={st.mut}>{fmtData(r.data_visita)} · {r.potencia} · {r.oriente}</div>
          <div style={{ fontSize: '0.82rem' }}>{(r.irmaos_nomes || []).join(', ')}</div>
          {r.status === 'recusada' && <>
            <div style={{ fontSize: '0.82rem', color: '#ef4444' }}>Motivo: {r.motivo_recusa}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 2 }}><button style={st.sec} onClick={() => reenviar(r)}>↻ Corrigir e reenviar</button></div>
              <div style={{ flex: 1 }}><button style={{ ...st.sec, color: '#ef4444', borderColor: 'rgba(239,68,68,0.5)' }} onClick={() => setExcluindo(r)}>🗑️ Excluir</button></div>
            </div>
          </>}
        </div>
      ))}

      {form && <FormVisita inicial={form.reenviarDe ? form : null} lojas={lojas} irmaos={irmaos} userData={userData} irmaoLogadoId={irmaoLogadoId} onFechar={() => setForm(null)} onEnviado={enviado} showError={showError} />}

      {excluindo && (
        <Folha titulo="Excluir pedido" onFechar={() => setExcluindo(null)} z={3100}
          rodape={<><button style={{ ...st.sec, height: '2.6rem', width: '40%' }} onClick={() => setExcluindo(null)}>Cancelar</button><button style={{ ...st.btn, background: '#ef4444' }} disabled={ocupado === excluindo.id} onClick={excluirPedido}>Excluir</button></>}>
          <div style={{ fontSize: '0.9rem' }}><b>{excluindo.nome_loja}</b> · {fmtData(excluindo.data_visita)}</div>
          <div style={{ ...st.mut, marginTop: 6 }}>O pedido recusado e a foto do comprovante serão apagados. Esta ação não pode ser desfeita.</div>
        </Folha>
      )}

      {recusando && (
        <Folha titulo="Recusar visita" onFechar={() => setRecusando(null)} z={3100}
          rodape={<><button style={{ ...st.sec, height: '2.6rem', width: '40%' }} onClick={() => setRecusando(null)}>Cancelar</button><button style={{ ...st.btn, background: '#ef4444' }} disabled={ocupado === recusando.id} onClick={recusar}>Recusar</button></>}>
          <div style={{ fontSize: '0.9rem', marginBottom: 8 }}><b>{recusando.nome_loja}</b> · {fmtData(recusando.data_visita)}</div>
          <span style={{ ...st.lbl, marginTop: 0 }}>Motivo (o irmão verá)</span>
          <textarea style={{ ...st.input, height: 'auto', minHeight: 90, padding: '0.5rem 0.7rem' }} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: foto ilegível, tire novamente" />
        </Folha>
      )}
    </div>
  );
}
