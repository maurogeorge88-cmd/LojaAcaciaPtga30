import { useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { AUTORIDADES_GLEMT, FotoAutoridade } from '../sistema/GestaoGlemt';

// ════════════════════════════════════════════════════════════════════════
// LOJAS MAÇÔNICAS — cadastro único das Lojas: usado nas visitas que recebemos
// e nas visitas que os Irmãos fazem a outras Lojas.
// O banco recusa nome repetido (compara sem acento, pontuação ou prefixo),
// então a mesma Loja não entra duas vezes com grafias diferentes.
// ════════════════════════════════════════════════════════════════════════

export const POTENCIAS = ['GLEMT', 'GOEMT', 'GOB'];

// Potência não leva o prefixo "ARLS"
export const nomeCompletoLoja = (l) => {
  if (!l) return '';
  const prefixo = l.eh_potencia ? '' : `${l.prefixo || 'ARLS'} `;
  const oriente = l.oriente ? ` – Oriente de ${l.oriente}` : '';
  const pot = l.potencia && !l.eh_potencia ? ` (${l.potencia})` : '';
  return `${prefixo}${l.nome}${oriente}${pot}`;
};

export const CARGOS_LOJA = ['Irmão', 'Venerável Mestre', '1º Vigilante', '2º Vigilante', 'Orador', 'Secretário', 'Tesoureiro', 'Chanceler', 'Past Venerável Mestre'];

const VAZIO = { prefixo: 'ARLS', nome: '', oriente: '', potencia: 'GLEMT', eh_potencia: false, ativa: true };
const lab = { fontSize: '0.7rem', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: '0.25rem' };
const inp = { width: '100%', padding: '0.55rem 0.8rem', borderRadius: 'var(--radius-lg)', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', fontSize: '0.88rem', outline: 'none', boxSizing: 'border-box' };

export default function LojasVisitantes({ showSuccess, showError, permissoes, mobile = false }) {
  // Painel "dados da GLEMT" (puxados de Dados da Loja, somente leitura)
  const [glemt, setGlemt] = useState(null);
  // Outros cargos de autoridade da GLEMT (além dos de Dados da Loja): entram no link único
  const [extras, setExtras] = useState([]);
  const [formExtra, setFormExtra] = useState({ id: null, cargo: '', nome: '', foto: '' });
  const limparExtra = () => setFormExtra({ id: null, cargo: '', nome: '', foto: '' });
  const carregarExtras = async () => {
    const { data, error } = await supabase.from('glemt_cargos_extras').select('*').order('cargo');
    if (error) { console.warn('glemt_cargos_extras:', error.message); return; }
    setExtras(data || []);
  };
  const salvarCargoExtra = async () => {
    const cargo = formExtra.cargo.trim(), nome = formExtra.nome.trim();
    if (!cargo || !nome) { showError?.('Informe o cargo e o nome da autoridade.'); return; }
    const payload = { cargo, nome, foto: formExtra.foto || null };
    const { data, error } = formExtra.id
      ? await supabase.from('glemt_cargos_extras').update(payload).eq('id', formExtra.id).select()
      : await supabase.from('glemt_cargos_extras').insert([payload]).select();
    if (error || !data?.length) {
      const dup = error?.code === '23505' || /duplicate|unique/i.test(error?.message || '');
      showError?.(dup ? 'Este cargo já está cadastrado.' : 'Erro ao salvar: ' + (error?.message || 'sem permissão'));
      return;
    }
    limparExtra(); showSuccess?.('Autoridade salva!'); carregarExtras();
  };
  const alternarCargoExtra = async (x) => {
    const { error } = await supabase.from('glemt_cargos_extras').update({ ativo: !x.ativo }).eq('id', x.id);
    if (error) { showError?.('Erro: ' + error.message); return; }
    carregarExtras();
  };
  const excluirCargoExtra = async (x) => {
    if (!window.confirm(`Remover o cargo "${x.cargo}"?`)) return;
    const { data, error } = await supabase.from('glemt_cargos_extras').delete().eq('id', x.id).select();
    if (error || !data?.length) { showError?.('Erro ao remover: ' + (error?.message || 'sem permissão')); return; }
    carregarExtras();
  };
  const abrirGlemt = async () => {
    carregarExtras();
    const campos = ['glemt_gestao', 'glemt_endereco', 'glemt_email', 'glemt_site', ...AUTORIDADES_GLEMT.flatMap(a => [a.campo, a.campo + '_foto'])].join(', ');
    const { data, error } = await supabase.from('dados_loja').select(campos).limit(1).maybeSingle();
    if (error) { showError?.('Erro ao buscar os dados da GLEMT: ' + error.message); return; }
    setGlemt(data || {});
  };
  const [lojas, setLojas] = useState([]);
  const [busca, setBusca] = useState('');
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState(null);
  const [modal, setModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filtroPot, setFiltroPot] = useState('todas');
  const [maisIrm, setMaisIrm] = useState(null);
  const [maisId, setMaisId] = useState(null);

  const podeEditar = permissoes?.pode_editar_presenca !== false;

  const carregar = async () => {
    const { data, error } = await supabase.from('lojas_visitantes').select('*').order('eh_potencia', { ascending: false }).order('nome');
    if (error) { showError?.('Erro ao carregar as Lojas: ' + error.message); return; }
    setLojas(data || []);
  };
  // Irmãos de cada Loja
  const [irmaosLojas, setIrmaosLojas] = useState([]);
  const [lojaIrmaos, setLojaIrmaos] = useState(null);       // Loja aberta no modal de irmãos
  const [irmaoForm, setIrmaoForm] = useState({ nome: '', cargo: 'Irmão', loja_id: '' });
  const [irmaoEditId, setIrmaoEditId] = useState(null);

  const carregarIrmaos = async () => {
    const { data, error } = await supabase.from('irmaos_lojas').select('*').order('nome');
    if (error) { console.warn('irmaos_lojas:', error.message); return; }
    setIrmaosLojas(data || []);
  };
  useEffect(() => { carregar(); carregarIrmaos(); }, []);

  const irmaosDa = (lojaId) => irmaosLojas.filter(i => String(i.loja_id) === String(lojaId));
  const vmDa = (lojaId) => irmaosDa(lojaId).find(i => i.ativo && i.cargo === 'Venerável Mestre');

  const abrirIrmaos = (l) => { setLojaIrmaos(l); setIrmaoForm({ nome: '', cargo: 'Irmão', loja_id: l.id, cim: '', grau: '' }); setIrmaoEditId(null); };
  const salvarIrmao = async (e) => {
    e.preventDefault();
    const nome = irmaoForm.nome.trim();
    if (!nome) return;
    const cimLimpo = String(irmaoForm.cim || '').replace(/\D/g, '');
    const payload = { nome, cargo: irmaoForm.cargo || 'Irmão', loja_id: irmaoForm.loja_id || lojaIrmaos.id, cim: cimLimpo || null, grau: irmaoForm.grau || null };
    const { data, error } = irmaoEditId
      ? await supabase.from('irmaos_lojas').update(payload).eq('id', irmaoEditId).select()
      : await supabase.from('irmaos_lojas').insert([payload]).select();
    if (error) {
      const dup = error.code === '23505' || /duplicate|unique/i.test(error.message || '');
      showError?.(dup ? 'Este irmão já está cadastrado nesta Loja.' : 'Erro ao salvar o irmão: ' + error.message);
      return;
    }
    if (!data?.length) { showError?.('O banco não permitiu a gravação (sem permissão).'); return; }
    // Nome corrigido (mesma Loja): acerta as visitas já lançadas. Se mudou de Loja, as visitas antigas ficam como estão.
    if (irmaoEditId) {
      const antes = irmaosLojas.find(x => x.id === irmaoEditId);
      if (antes && antes.nome !== nome && String(antes.loja_id) === String(payload.loja_id)) {
        await supabase.from('visitantes_sessao').update({ nome_visitante: nome }).eq('loja_id', antes.loja_id).eq('nome_visitante', antes.nome);
      }
    }
    showSuccess?.(irmaoEditId ? 'Irmão atualizado!' : 'Irmão cadastrado!');
    setIrmaoForm({ nome: '', cargo: 'Irmão', loja_id: lojaIrmaos.id, cim: '', grau: '' });
    setIrmaoEditId(null);
    carregarIrmaos();
  };
  const editarIrmao = (i) => { setIrmaoEditId(i.id); setIrmaoForm({ nome: i.nome, cargo: i.cargo || 'Irmão', loja_id: i.loja_id, cim: i.cim || '', grau: i.grau || '' }); };
  const alternarAtivoIrmao = async (i) => {
    const { error } = await supabase.from('irmaos_lojas').update({ ativo: !i.ativo }).eq('id', i.id);
    if (error) { showError?.('Erro: ' + error.message); return; }
    carregarIrmaos();
  };
  const excluirIrmao = async (i) => {
    if (!window.confirm(`Remover "${i.nome}" do cadastro desta Loja? As visitas já lançadas continuam nas sessões.`)) return;
    const { data, error } = await supabase.from('irmaos_lojas').delete().eq('id', i.id).select();
    if (error || !data?.length) { showError?.('Erro ao remover: ' + (error?.message || 'sem permissão')); return; }
    showSuccess?.('Irmão removido do cadastro.');
    carregarIrmaos();
  };

  const abrirNova = () => { setForm(VAZIO); setEditando(null); setModal(true); };
  const abrirEdicao = (l) => { setForm({ prefixo: l.prefixo || 'ARLS', nome: l.nome, oriente: l.oriente, potencia: l.potencia || 'GLEMT', eh_potencia: !!l.eh_potencia, ativa: l.ativa }); setEditando(l); setModal(true); };

  const salvar = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload = { prefixo: form.eh_potencia ? '' : (form.prefixo || 'ARLS').trim(), nome: form.nome.trim(), oriente: form.oriente.trim(), potencia: form.potencia || 'GLEMT', eh_potencia: !!form.eh_potencia, ativa: form.ativa };
      const { data, error } = editando
        ? await supabase.from('lojas_visitantes').update(payload).eq('id', editando.id).select()
        : await supabase.from('lojas_visitantes').insert([payload]).select();
      if (error) throw error;
      if (!data?.length) throw new Error('o banco não permitiu a gravação (sem permissão).');
      // Ajusta as visitas já lançadas com o novo nome/oriente da Loja
      if (editando) {
        const txt = (x) => `${x.eh_potencia ? '' : `${(x.prefixo || 'ARLS').trim()} `}${x.nome}`;
        const antigo = txt(editando), novo = txt(payload);
        await supabase.from('visitantes_sessao').update({ nome_loja: novo, cidade: payload.oriente }).eq('loja_id', editando.id);
        // visitas antigas sem vínculo, com o mesmo nome/oriente de antes: vinculam à Loja
        await supabase.from('visitantes_sessao').update({ nome_loja: novo, cidade: payload.oriente, loja_id: editando.id })
          .is('loja_id', null).eq('nome_loja', antigo).eq('cidade', editando.oriente);
      }
      showSuccess?.(editando ? 'Loja atualizada (e as visitas já lançadas também)!' : 'Loja cadastrada!');
      setModal(false);
      carregar();
    } catch (err) {
      const dup = err?.code === '23505' || /duplicate|unique/i.test(err?.message || '');
      showError?.(dup ? 'Esta Loja já está cadastrada (mesmo nome e oriente).' : 'Erro ao salvar: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // Excluir: só se nenhum visitante estiver vinculado (senão, desative)
  const excluir = async (l) => {
    try {
      const { count } = await supabase.from('visitantes_sessao')
        .select('id', { count: 'exact', head: true }).eq('loja_id', l.id);
      if (count > 0) {
        showError?.(`Esta Loja tem ${count} visitante(s) vinculado(s). Desative-a ou troque o vínculo antes de excluir.`);
        return;
      }
      const nIrm = irmaosDa(l.id).length;
      if (!window.confirm(`Excluir "${nomeCompletoLoja(l)}"?${nIrm ? `\n\nOs ${nIrm} irmão(s) cadastrado(s) nesta Loja também serão removidos do cadastro.` : ''}`)) return;
      const { data, error } = await supabase.from('lojas_visitantes').delete().eq('id', l.id).select();
      if (error) throw error;
      if (!data?.length) throw new Error('o banco não permitiu a exclusão (sem permissão).');
      showSuccess?.('Loja excluída!');
      carregar();
    } catch (e) {
      showError?.('Erro ao excluir: ' + e.message);
    }
  };

  const alternarAtiva = async (l) => {
    const { error } = await supabase.from('lojas_visitantes').update({ ativa: !l.ativa }).eq('id', l.id);
    if (error) { showError?.('Erro: ' + error.message); return; }
    carregar();
  };

  const t = busca.trim().toLowerCase();
  const filtradas = lojas.filter(l => (!t || `${l.nome} ${l.oriente} ${l.potencia || ''}`.toLowerCase().includes(t)) && (!mobile || filtroPot === 'todas' || l.potencia === filtroPot));

  return (
    <div style={{ padding: mobile ? 0 : '0.5rem', maxWidth: '1000px', margin: '0 auto' }}>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: mobile ? 'nowrap' : 'wrap', alignItems: 'center', marginBottom: mobile ? '0.5rem' : '0.9rem' }}>
        <input type="text" placeholder={mobile ? '🔍 Buscar loja, oriente...' : '🔍 Buscar Loja, oriente ou potência...'} value={busca} onChange={e => setBusca(e.target.value)}
          style={{ ...inp, flex: 1, minWidth: mobile ? 0 : '220px', width: 'auto' }} />
        {podeEditar && (
          <button type="button" onClick={abrirNova}
            style={{ padding: '0.55rem 1rem', borderRadius: 'var(--radius-lg)', border: mobile ? '1px solid #c9a84c' : 'none', background: mobile ? '#14284f' : 'var(--color-accent)', color: '#fff', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>
            {mobile ? '+ Nova' : '➕ Nova Loja'}
          </button>
        )}
      </div>
      {mobile && (
        <div style={{ display: 'flex', gap: 6, justifyContent: 'center', marginBottom: '0.6rem' }}>
          {['todas', ...POTENCIAS].map(p => {
            const ativo = filtroPot === p;
            return <button key={p} type="button" onClick={() => setFiltroPot(p)}
              style={{ padding: '0.35rem 0.9rem', borderRadius: 999, fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', border: '1px solid ' + (ativo ? '#14284f' : 'var(--color-border)'), background: ativo ? '#14284f' : 'var(--color-surface-2)', color: ativo ? '#fff' : 'var(--color-text-muted)' }}>
              {p === 'todas' ? `Todas (${lojas.length})` : p}
            </button>;
          })}
        </div>
      )}

      <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
        <div style={{ padding: '0.6rem 1rem', background: 'var(--color-surface-2)', borderBottom: '1px solid var(--color-border)', fontSize: '0.8rem', fontWeight: 700, color: 'var(--color-text)' }}>
          {filtradas.length} Loja(s) cadastrada(s)
        </div>
        {filtradas.length === 0 && (
          <p style={{ padding: '1rem', margin: 0, fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
            Nenhuma Loja encontrada.
          </p>
        )}
        {mobile ? filtradas.map((l) => {
          const nIrm = irmaosDa(l.id).filter(i => i.ativo).length;
          const vm = vmDa(l.id);
          const btn = { textAlign: 'center', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', borderRadius: 8, padding: '0.5rem 0.2rem', fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-text)', cursor: 'pointer' };
          return (
            <div key={l.id} style={{ margin: '0.5rem', borderRadius: 10, overflow: 'hidden', border: l.eh_potencia ? '1px solid #c9a84c' : '1px solid var(--color-border)', borderLeft: l.eh_potencia ? '1px solid #c9a84c' : '4px solid #378ADD', background: l.eh_potencia ? '#14284f' : 'var(--color-surface)', color: l.eh_potencia ? '#fff' : 'var(--color-text)', opacity: l.ativa ? 1 : 0.6, padding: '0.65rem 0.75rem' }}>
              {l.eh_potencia && <div style={{ fontSize: '0.62rem', letterSpacing: '0.1em', color: '#c9a84c', fontWeight: 700 }}>POTÊNCIA</div>}
              <div style={{ fontSize: '0.9rem', fontWeight: 700, wordBreak: 'break-word' }}>{nomeCompletoLoja(l)}</div>
              {!l.ativa && <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>Inativa</div>}
              {!l.eh_potencia && (
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: 2 }}>
                  👥 {nIrm} irmão(s){vm && <> · <span style={{ color: '#f59e0b', fontWeight: 700 }}>VM: {vm.nome}</span></>}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, (l.eh_potencia ? ((l.potencia === 'GLEMT' ? 1 : 0) + (podeEditar ? 1 : 0)) : (podeEditar ? 3 : 0)))}, minmax(0, 1fr))`, gap: 6, marginTop: '0.55rem' }} className="m-keep">
                {l.eh_potencia && l.potencia === 'GLEMT' && <button type="button" onClick={abrirGlemt} style={{ ...btn, background: 'rgba(201,168,76,0.2)', borderColor: '#c9a84c', color: '#c9a84c' }}>🎖️ Dados</button>}
                {!l.eh_potencia && podeEditar && <button type="button" onClick={() => abrirIrmaos(l)} style={btn}>👥 Irmãos</button>}
                {podeEditar && <button type="button" onClick={() => abrirEdicao(l)} style={btn}>✏️ Editar</button>}
                {podeEditar && !l.eh_potencia && <button type="button" onClick={() => setMaisId(maisId === l.id ? null : l.id)} style={btn}>⋯ Mais</button>}
              </div>
              {podeEditar && maisId === l.id && (
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button type="button" onClick={() => { setMaisId(null); alternarAtiva(l); }} style={{ ...btn, flex: 1 }}>{l.ativa ? '🚫 Desativar' : '↩️ Reativar'}</button>
                  <button type="button" onClick={() => { setMaisId(null); excluir(l); }} style={{ ...btn, flex: 1, color: '#ef4444', borderColor: 'rgba(239,68,68,0.4)' }}>🗑️ Excluir</button>
                </div>
              )}
            </div>
          );
        }) : filtradas.map((l, i) => (
          <div key={l.id} style={{
            display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 1rem',
            borderTop: i ? (l.eh_potencia !== filtradas[i - 1].eh_potencia ? '2px solid var(--color-accent)' : '1px solid var(--color-border)') : 'none',
            opacity: l.ativa ? 1 : 0.55,
          }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-text)' }}>{nomeCompletoLoja(l)}</p>
              {!l.ativa && <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>Inativa</span>}
              {!l.eh_potencia && (
                <p style={{ margin: '2px 0 0', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                  👥 {irmaosDa(l.id).filter(i => i.ativo).length} irmão(s)
                  {vmDa(l.id) && <> • <span style={{ color: '#f59e0b', fontWeight: 700 }}>VM: {vmDa(l.id).nome}</span></>}
                </p>
              )}
            </div>
            {l.eh_potencia && l.potencia === 'GLEMT' && (
              <button type="button" onClick={abrirGlemt} title="Dados da GLEMT (de Dados da Loja)"
                style={{ padding: '0.3rem 0.65rem', borderRadius: 'var(--radius-md)', border: '1px solid #d4a017', background: 'rgba(212,160,23,0.12)', color: '#d4a017', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                🎖️ Dados da GLEMT
              </button>
            )}
            {!l.eh_potencia && podeEditar && (
              <button type="button" onClick={() => abrirIrmaos(l)} title="Irmãos desta Loja"
                style={{ padding: '0.3rem 0.65rem', borderRadius: 'var(--radius-md)', border: '1px solid #d4a017', background: 'rgba(212,160,23,0.12)', color: '#d4a017', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>👥 Irmãos</button>
            )}
            {podeEditar && (<>
              <button type="button" onClick={() => abrirEdicao(l)} title="Editar"
                style={{ padding: '0.3rem 0.6rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-accent)', background: 'transparent', color: 'var(--color-accent)', cursor: 'pointer' }}>✏️</button>
              <button type="button" onClick={() => alternarAtiva(l)} title={l.ativa ? 'Desativar' : 'Reativar'}
                style={{ padding: '0.3rem 0.6rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-muted)', cursor: 'pointer' }}>
                {l.ativa ? '🚫' : '↩️'}
              </button>
              <button type="button" onClick={() => excluir(l)} title="Excluir"
                style={{ padding: '0.3rem 0.6rem', borderRadius: 'var(--radius-md)', border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.12)', color: '#ef4444', cursor: 'pointer' }}>🗑️</button>
            </>)}
          </div>
        ))}
      </div>

      {glemt && (
        <div onClick={() => setGlemt(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 70, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '1rem', overflowY: 'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '32rem', margin: '2rem 0' }}>
            <div style={{ padding: '0.9rem 1.1rem', borderBottom: '1px solid var(--color-border)', fontWeight: 700, color: 'var(--color-text)' }}>🎖️ GLEMT — gestão {glemt.glemt_gestao || '—'}</div>
            <div style={{ padding: '1rem 1.1rem', display: 'grid', gap: '0.7rem' }}>
              {AUTORIDADES_GLEMT.map(a => (
                <div key={a.campo} style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                  <div style={{ width: 48, height: 48, borderRadius: '50%', overflow: 'hidden', background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    {glemt[a.campo + '_foto'] ? <img src={glemt[a.campo + '_foto']} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ opacity: 0.5 }}>👤</span>}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-text)' }}>{glemt[a.campo] || <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}>não informado</span>}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{a.cargo}</div>
                  </div>
                </div>
              ))}
              <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.6rem', fontSize: '0.82rem', color: 'var(--color-text)', display: 'grid', gap: '0.2rem' }}>
                <div>📍 {glemt.glemt_endereco || '—'}</div>
                <div>✉️ {glemt.glemt_email || '—'}</div>
                <div>🌐 {glemt.glemt_site || '—'}</div>
              </div>
              <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.6rem' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--color-text)', marginBottom: '0.4rem' }}>➕ Outras autoridades (cargo + nome)</div>
                {extras.length === 0 && <p style={{ margin: '0 0 0.4rem', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Nenhuma autoridade extra cadastrada.</p>}
                {extras.map(x => (
                  <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.35rem 0', opacity: x.ativo ? 1 : 0.5 }}>
                    <div style={{ width: 40, height: 40, borderRadius: '50%', overflow: 'hidden', background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {x.foto ? <img src={x.foto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ opacity: 0.5 }}>👤</span>}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--color-text)' }}>{x.nome || <span style={{ fontWeight: 400, color: '#f59e0b' }}>sem nome</span>}{!x.ativo && <span style={{ fontWeight: 400, fontSize: '0.7rem' }}> (inativo)</span>}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{x.cargo}</div>
                    </div>
                    {podeEditar && !mobile && (<>
                      <button type="button" onClick={() => setFormExtra({ id: x.id, cargo: x.cargo, nome: x.nome || '', foto: x.foto || '' })} title="Editar" style={{ padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-accent)', background: 'transparent', color: 'var(--color-accent)', cursor: 'pointer' }}>✏️</button>
                      <button type="button" onClick={() => alternarCargoExtra(x)} title={x.ativo ? 'Desativar' : 'Reativar'} style={{ padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-muted)', cursor: 'pointer' }}>{x.ativo ? '🚫' : '↩️'}</button>
                      <button type="button" onClick={() => excluirCargoExtra(x)} title="Remover" style={{ padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-md)', border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.12)', color: '#ef4444', cursor: 'pointer' }}>🗑️</button>
                    </>)}
                  </div>
                ))}
                {podeEditar && !mobile && (
                  <div style={{ marginTop: '0.4rem', padding: '0.6rem', background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', display: 'grid', gap: '0.4rem' }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-text-muted)' }}>{formExtra.id ? '✏️ Editando autoridade' : 'Nova autoridade'}</div>
                    <input style={inp} value={formExtra.cargo} onChange={e => setFormExtra({ ...formExtra, cargo: e.target.value })} placeholder="Cargo. Ex.: Grande Chanceler" maxLength={80} />
                    <input style={inp} value={formExtra.nome} onChange={e => setFormExtra({ ...formExtra, nome: e.target.value })} placeholder="Nome completo" maxLength={120} />
                    <FotoAutoridade valor={formExtra.foto} onChange={v => setFormExtra(p => ({ ...p, foto: v }))} showError={showError} tamanho={56} />
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      <button type="button" onClick={salvarCargoExtra} style={{ flex: 1, height: 34, borderRadius: 'var(--radius-lg)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>{formExtra.id ? '💾 Salvar' : '➕ Adicionar'}</button>
                      {formExtra.id && <button type="button" onClick={limparExtra} style={{ height: 34, padding: '0 0.9rem', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text)', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>}
                    </div>
                  </div>
                )}
                <p style={{ margin: '0.4rem 0 0', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Aparecem no link único das autoridades, junto com Grande Orador, Secretário e Tesoureiro.</p>
              </div>
              <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Dados vindos de Dados da Loja. Para alterar, edite lá (ou use “Nova gestão”).</p>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setGlemt(null)} style={{ padding: '0.5rem 1rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', fontWeight: 600, cursor: 'pointer' }}>Fechar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {lojaIrmaos && (
        <div onClick={() => setLojaIrmaos(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 50, display: 'flex', alignItems: mobile ? 'flex-end' : 'center', justifyContent: 'center', padding: mobile ? 0 : '1rem' }}>
          <div onClick={e => e.stopPropagation()}
            style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--color-border)', width: '100%', maxWidth: '620px', maxHeight: mobile ? '92vh' : '90vh', display: 'flex', flexDirection: 'column', padding: mobile ? '1rem' : '1.25rem', ...(mobile ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, boxSizing: 'border-box' } : {}) }}>
            <h3 style={{ margin: '0 0 0.2rem', fontSize: '1rem', fontWeight: 800, color: 'var(--color-text)' }}>👥 Irmãos da Loja</h3>
            <p style={{ margin: '0 0 0.9rem', fontSize: '0.82rem', color: '#f59e0b', fontWeight: 700 }}>{nomeCompletoLoja(lojaIrmaos)}</p>

            <form onSubmit={salvarIrmao} className="m-keep" style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr' : '1fr 170px', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <input style={inp} required placeholder="Nome do irmão" value={irmaoForm.nome} onChange={e => setIrmaoForm({ ...irmaoForm, nome: e.target.value })} />
              <select style={inp} value={irmaoForm.cargo} onChange={e => setIrmaoForm({ ...irmaoForm, cargo: e.target.value })}>
                {CARGOS_LOJA.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <input style={inp} placeholder="CIM (só números)" inputMode="numeric" value={irmaoForm.cim || ''} onChange={e => setIrmaoForm({ ...irmaoForm, cim: e.target.value.replace(/\D/g, '') })} />
              <select style={inp} value={irmaoForm.grau || ''} onChange={e => setIrmaoForm({ ...irmaoForm, grau: e.target.value })}>
                <option value="">Grau…</option><option value="Aprendiz">Aprendiz</option><option value="Companheiro">Companheiro</option><option value="Mestre">Mestre</option>
              </select>
              {irmaoEditId && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={lab}>Loja (para mudar o irmão de Loja, escolha outra)</label>
                  <select style={inp} value={irmaoForm.loja_id} onChange={e => setIrmaoForm({ ...irmaoForm, loja_id: e.target.value })}>
                    {lojas.filter(x => !x.eh_potencia).map(x => <option key={x.id} value={x.id}>{nomeCompletoLoja(x)}</option>)}
                  </select>
                  <p style={{ margin: '0.3rem 0 0', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                    As visitas já lançadas nas sessões continuam na Loja em que foram feitas.
                  </p>
                </div>
              )}
              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '0.5rem' }}>
                <button type="submit" style={{ flex: 1, height: 36, borderRadius: 'var(--radius-lg)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                  {irmaoEditId ? '💾 Salvar' : '➕ Adicionar irmão'}
                </button>
                {irmaoEditId && (
                  <button type="button" onClick={() => { setIrmaoEditId(null); setIrmaoForm({ nome: '', cargo: 'Irmão', loja_id: lojaIrmaos.id, cim: '', grau: '' }); }}
                    style={{ height: 36, padding: '0 0.9rem', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
                )}
              </div>
            </form>

            <div style={{ overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', marginTop: '0.5rem' }}>
              {irmaosDa(lojaIrmaos.id).length === 0 && (
                <p style={{ margin: 0, padding: '0.9rem', fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>Nenhum irmão cadastrado nesta Loja.</p>
              )}
              {[...irmaosDa(lojaIrmaos.id)].sort((a, b) => (a.cargo === 'Venerável Mestre' ? -1 : 0) - (b.cargo === 'Venerável Mestre' ? -1 : 0) || a.nome.localeCompare(b.nome)).map((i, idx) => (
                <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0.8rem', borderTop: idx ? '1px solid var(--color-border)' : 'none', opacity: i.ativo ? 1 : 0.5 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--color-text)' }}>{i.nome}</div>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: i.cargo === 'Venerável Mestre' ? '#f59e0b' : 'var(--color-text-muted)' }}>{i.cargo}{!i.ativo && ' • inativo'}</div>
                    <div style={{ fontSize: '0.72rem', color: (i.cim && i.grau) ? 'var(--color-text-muted)' : '#f59e0b' }}>{(i.cim && i.grau) ? `CIM ${i.cim} • ${i.grau}` : '⚠️ CIM/Grau pendente'}</div>
                    {maisIrm === i.id && (
          <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.35rem' }}>
            <button type="button" onClick={() => { setMaisIrm(null); alternarAtivoIrmao(i); }}
              style={{ height: '1.7rem', minHeight: 0, lineHeight: 1, padding: '0 0.7rem', fontSize: '0.74rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-muted)', cursor: 'pointer' }}>{i.ativo ? '🚫 Desativar' : '↩️ Reativar'}</button>
            <button type="button" onClick={() => { setMaisIrm(null); excluirIrmao(i); }}
              style={{ height: '1.7rem', minHeight: 0, lineHeight: 1, padding: '0 0.7rem', fontSize: '0.74rem', borderRadius: 'var(--radius-md)', border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.12)', color: '#ef4444', cursor: 'pointer' }}>🗑️ Excluir</button>
          </div>
        )}
                  </div>
                  {mobile ? (<>
                    <button type="button" onClick={() => editarIrmao(i)} title="Editar"
                      style={{ flex: '0 0 auto', width: 'auto', height: '1.7rem', minHeight: 0, lineHeight: 1, padding: '0 0.55rem', fontSize: '0.8rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-accent)', background: 'transparent', color: 'var(--color-accent)', cursor: 'pointer' }}>✏️</button>
                    <button type="button" onClick={() => setMaisIrm(maisIrm === i.id ? null : i.id)} title="Mais"
                      style={{ flex: '0 0 auto', width: 'auto', height: '1.7rem', minHeight: 0, lineHeight: 1, padding: '0 0.55rem', fontSize: '0.8rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: maisIrm === i.id ? 'var(--color-surface-2)' : 'transparent', color: 'var(--color-text-muted)', cursor: 'pointer' }}>⋯</button>
                  </>) : (<>
                  <button type="button" onClick={() => editarIrmao(i)} title="Editar"
                    style={{ padding: '0.25rem 0.5rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-accent)', background: 'transparent', color: 'var(--color-accent)', cursor: 'pointer' }}>✏️</button>
                  <button type="button" onClick={() => alternarAtivoIrmao(i)} title={i.ativo ? 'Desativar' : 'Reativar'}
                    style={{ padding: '0.25rem 0.5rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-muted)', cursor: 'pointer' }}>{i.ativo ? '🚫' : '↩️'}</button>
                  <button type="button" onClick={() => excluirIrmao(i)} title="Remover"
                    style={{ padding: '0.25rem 0.5rem', borderRadius: 'var(--radius-md)', border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.12)', color: '#ef4444', cursor: 'pointer' }}>🗑️</button>
                  </>)}
                </div>
              ))}
            </div>

            <button type="button" onClick={() => setLojaIrmaos(null)}
              style={{ marginTop: '0.8rem', height: 36, borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)', fontWeight: 700, cursor: 'pointer' }}>Fechar</button>
          </div>
        </div>
      )}

      {modal && (
        <div onClick={() => setModal(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 50, display: 'flex', alignItems: mobile ? 'flex-end' : 'center', justifyContent: 'center', padding: mobile ? 0 : '1rem' }}>
          <form onClick={e => e.stopPropagation()} onSubmit={salvar}
            style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--color-border)', width: '100%', maxWidth: '520px', padding: mobile ? '1rem' : '1.25rem', maxHeight: mobile ? '92vh' : undefined, overflowY: mobile ? 'auto' : undefined, boxSizing: 'border-box', ...(mobile ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 } : {}) }}>
            <h3 style={{ margin: '0 0 1rem', fontSize: '1rem', fontWeight: 800, color: 'var(--color-text)' }}>
              {editando ? 'Editar Loja' : 'Nova Loja'}
            </h3>
            {(!mobile || form.eh_potencia) && <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.85rem', color: 'var(--color-text)', marginBottom: '0.75rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={!!form.eh_potencia}
                onChange={e => setForm({ ...form, eh_potencia: e.target.checked, prefixo: e.target.checked ? '' : 'ARLS' })} />
              É uma Potência (Grande Loja / Grande Oriente) — sem o prefixo ARLS
            </label>}
            <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: (form.eh_potencia || mobile) ? '1fr' : '110px 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
              {!form.eh_potencia && (
                <div>
                  <label style={lab}>Prefixo</label>
                  <input type="text" value={form.prefixo} onChange={e => setForm({ ...form, prefixo: e.target.value })} style={inp} />
                </div>
              )}
              <div>
                <label style={lab}>Nome da Loja *</label>
                <input type="text" required
                  placeholder={form.eh_potencia ? 'Ex.: Grande Loja Maçônica do Estado de Mato Grosso' : 'Ex.: Acácia de Paranatinga nº 30'}
                  value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} style={inp} />
              </div>
            </div>
            <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr' : '1fr 140px', gap: '0.75rem', marginBottom: '0.75rem' }}>
              <div>
                <label style={lab}>Oriente (cidade) *</label>
                <input type="text" required placeholder="Ex.: Paranatinga-MT"
                  value={form.oriente} onChange={e => setForm({ ...form, oriente: e.target.value })} style={inp} />
              </div>
              <div>
                <label style={lab}>Potência *</label>
                <select value={form.potencia} onChange={e => setForm({ ...form, potencia: e.target.value })} style={inp}>
                  {POTENCIAS.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
            </div>
            <p style={{ margin: '0 0 1rem', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              Ficará assim: <strong>{nomeCompletoLoja({ ...form, nome: form.nome || '[nome]', oriente: form.oriente })}</strong>
            </p>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button type="button" onClick={() => setModal(false)}
                style={{ flex: 1, height: '38px', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)', background: 'var(--color-surface-2)', color: 'var(--color-text)', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              <button type="submit" disabled={loading}
                style={{ flex: 2, height: '38px', borderRadius: 'var(--radius-lg)', border: 'none', background: loading ? 'var(--color-surface-3)' : 'var(--color-accent)', color: '#fff', fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer' }}>
                {loading ? 'Salvando...' : editando ? 'Atualizar' : 'Cadastrar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
