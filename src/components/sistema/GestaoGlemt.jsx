import { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';
import { reduzirImagem } from '../../utils/reduzirImagem';

// Autoridades da GLEMT: campo de nome, rótulo e cargo (o cargo é definido pelo campo)
export const AUTORIDADES_GLEMT = [
  { campo: 'glemt_grao_mestre', rotulo: 'Sereníssimo Grão-Mestre', cargo: 'Grão-Mestre' },
  { campo: 'glemt_grao_mestre_adjunto', rotulo: 'Grão-Mestre Adjunto', cargo: 'Grão-Mestre Adjunto' },
  { campo: 'glemt_grande_orador', rotulo: 'Grande Orador', cargo: 'Grande Orador' },
  { campo: 'glemt_grande_secretario', rotulo: 'Grande Secretário', cargo: 'Grande Secretário' },
  { campo: 'glemt_grande_tesoureiro', rotulo: 'Grande Tesoureiro', cargo: 'Grande Tesoureiro' },
];
const CAMPOS_GESTAO = ['gestao', ...AUTORIDADES_GLEMT.flatMap(a => [a.campo, a.campo + '_foto'])];
const tabelaAusente = (e) => /does not exist|schema cache|42P01|PGRST205/i.test(`${e?.code || ''} ${e?.message || ''}`);

// Foto da autoridade: prévia redonda + enviar/trocar/remover
export function FotoAutoridade({ valor, onChange, desabilitado, showError, tamanho = 64 }) {
  const enviar = async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { showError?.('Selecione uma imagem válida'); return; }
    if (file.size > 5 * 1024 * 1024) { showError?.('A imagem deve ter no máximo 5MB'); return; }
    try { onChange(await reduzirImagem(file)); } catch (err) { showError?.('Erro ao ler a imagem: ' + err.message); }
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '0.4rem' }}>
      <div style={{ width: tamanho, height: tamanho, borderRadius: '50%', overflow: 'hidden', background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {valor ? <img src={valor} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: tamanho * 0.45, opacity: 0.5 }}>👤</span>}
      </div>
      {!desabilitado && (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <label style={{ cursor: 'pointer', padding: '0.25rem 0.65rem', fontSize: '0.75rem', fontWeight: 600, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
            📷 {valor ? 'Trocar foto' : 'Enviar foto'}
            <input type="file" accept="image/*" onChange={enviar} style={{ display: 'none' }} />
          </label>
          {valor && <button type="button" onClick={() => onChange('')} style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem', fontWeight: 600, background: 'transparent', color: '#ef4444', border: '1px solid rgba(239,68,68,0.5)', borderRadius: 'var(--radius-md)', cursor: 'pointer' }}>Remover</button>}
        </div>
      )}
    </div>
  );
}

// "Nova gestão" + lista das gestões anteriores (somente consulta)
export default function GestaoGlemt({ editando, showSuccess, showError, onAplicada }) {
  const [anteriores, setAnteriores] = useState([]);
  const [semTabela, setSemTabela] = useState(false);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({});
  const [salvando, setSalvando] = useState(false);
  const [autoridades, setAutoridades] = useState([]);
  const [semTabAut, setSemTabAut] = useState(false);
  const [novaAut, setNovaAut] = useState(null);      // { cargo(campo)|null, nome, foto } em edição
  const [gerencia, setGerencia] = useState(false);   // modal do cadastro

  const carregarAut = async () => {
    const { data, error } = await supabase.from('glemt_autoridades').select('*').order('nome');
    if (error) { setSemTabAut(tabelaAusente(error)); setAutoridades([]); return []; }
    setSemTabAut(false); setAutoridades(data || []); return data || [];
  };
  useEffect(() => { carregarAut(); }, []);

  // Garante que as autoridades da gestão vigente (Dados da Loja) estejam no cadastro
  const importarAtuais = async () => {
    const sel = AUTORIDADES_GLEMT.flatMap(a => [a.campo, a.campo + '_foto']).join(', ');
    const { data: atual } = await supabase.from('dados_loja').select(sel).single();
    const lista = await carregarAut();
    const existentes = new Set(lista.map(x => x.nome.trim().toLowerCase()));
    const novos = [];
    AUTORIDADES_GLEMT.forEach(a => {
      const n = String(atual?.[a.campo] || '').trim();
      if (n && !existentes.has(n.toLowerCase())) { existentes.add(n.toLowerCase()); novos.push({ nome: n, foto: atual[a.campo + '_foto'] || null }); }
    });
    if (novos.length) { await supabase.from('glemt_autoridades').insert(novos); await carregarAut(); }
  };

  const salvarAut = async () => {
    const nome = String(novaAut?.nome || '').trim();
    if (!nome) { showError('Informe o nome da autoridade.'); return; }
    const payload = { nome, foto: novaAut.foto || null };
    const { data, error } = novaAut.id
      ? await supabase.from('glemt_autoridades').update(payload).eq('id', novaAut.id).select()
      : await supabase.from('glemt_autoridades').insert([payload]).select();
    if (error || !data?.length) { showError('Erro ao salvar a autoridade: ' + (error?.message || 'sem permissão')); return; }
    await carregarAut();
    // vindo de um cargo da "Nova gestão": já seleciona
    if (novaAut.campo) setForm(p => ({ ...p, [novaAut.campo]: data[0].nome, [novaAut.campo + '_foto']: data[0].foto || '' }));
    setNovaAut(null);
    showSuccess('Autoridade salva no cadastro.');
  };

  const escolher = (campo, id) => {
    if (id === '__nova') { setNovaAut({ campo, nome: '', foto: '' }); return; }
    const a = autoridades.find(x => x.id === id);
    setForm(p => ({ ...p, [campo]: a ? a.nome : '', [campo + '_foto']: a ? (a.foto || '') : '' }));
  };

  const carregar = async () => {
    const { data, error } = await supabase.from('glemt_gestoes').select('*').order('arquivada_em', { ascending: false });
    if (error) { setSemTabela(tabelaAusente(error)); setAnteriores([]); return; }
    setSemTabela(false); setAnteriores(data || []);
  };
  useEffect(() => { carregar(); }, []);

  const abrir = async () => {
    await importarAtuais();
    const sel = AUTORIDADES_GLEMT.flatMap(a => [a.campo, a.campo + '_foto']).join(', ');
    const { data: atual } = await supabase.from('dados_loja').select(sel).single();
    const f = { gestao: '' };
    AUTORIDADES_GLEMT.forEach(a => { f[a.campo] = atual?.[a.campo] || ''; f[a.campo + '_foto'] = atual?.[a.campo + '_foto'] || ''; });
    setForm(f); setModal(true);
  };

  const aplicar = async () => {
    if (!String(form.gestao || '').trim()) { showError('Informe o período da nova gestão (ex: 2027/2030).'); return; }
    if (!window.confirm(`Registrar a gestão ${form.gestao}?\n\nA gestão atual vai para o histórico (somente consulta) e os documentos passam a usar a nova.`)) return;
    setSalvando(true);
    try {
      // No dados_loja o período é "glemt_gestao"; no histórico (glemt_gestoes) é "gestao"
      const CAMPOS_AUT = CAMPOS_GESTAO.filter(c => c !== 'gestao');
      const sel = ['id', 'glemt_gestao', ...CAMPOS_AUT].join(', ');
      const { data: atual, error: e0 } = await supabase.from('dados_loja').select(sel).single();
      if (e0) throw e0;
      const novo = { glemt_gestao: String(form.gestao || '').trim() || null };
      CAMPOS_AUT.forEach(c => { novo[c] = (form[c] || '').toString().trim() || null; });
      const voltar = { glemt_gestao: atual.glemt_gestao ?? null };
      CAMPOS_AUT.forEach(c => { voltar[c] = atual[c] ?? null; });
      const anterior = { gestao: atual.glemt_gestao ?? null };
      CAMPOS_AUT.forEach(c => { anterior[c] = atual[c] ?? null; });

      // 1) nova gestão passa a ser a vigente (campos de sempre em dados_loja)
      const { error: e1 } = await supabase.from('dados_loja').update(novo).eq('id', atual.id);
      if (e1) throw e1;
      // 2) a anterior vai para o histórico (se tinha alguma informação)
      const tinha = CAMPOS_AUT.some(c => !c.endsWith('_foto') && atual[c]);
      if (tinha) {
        const { error: e2 } = await supabase.from('glemt_gestoes').insert([anterior]);
        if (e2) {
          await supabase.from('dados_loja').update(voltar).eq('id', atual.id);   // desfaz
          throw e2;
        }
      }
      showSuccess('✅ Nova gestão registrada. A anterior ficou no histórico.');
      setModal(false);
      await carregar();
      onAplicada?.();
    } catch (e) { showError('Erro ao registrar a nova gestão: ' + e.message); }
    finally { setSalvando(false); }
  };

  const inp = { width: '100%', padding: '0.5rem 0.7rem', borderRadius: 'var(--radius-md)', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', fontSize: '0.9rem' };
  const lbl = { fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-text-muted)', display: 'block', marginBottom: '0.2rem' };

  return (
    <div style={{ gridColumn: '1 / -1', marginTop: '0.5rem', paddingTop: '1rem', borderTop: '1px solid var(--color-border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ fontWeight: 700, color: 'var(--color-text)' }}>📜 Gestões anteriores ({anteriores.length})</div>
        <button type="button" onClick={async () => { await importarAtuais(); setGerencia(true); }} disabled={semTabAut}
          style={{ padding: '0.45rem 1rem', fontSize: '0.8rem', fontWeight: 700, background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', cursor: semTabAut ? 'not-allowed' : 'pointer', opacity: semTabAut ? 0.5 : 1 }}>
          👥 Autoridades cadastradas
        </button>
        <button type="button" onClick={abrir} disabled={editando || semTabela || semTabAut}
          title={editando ? 'Salve ou cancele a edição antes de registrar uma nova gestão' : ''}
          style={{ padding: '0.45rem 1rem', fontSize: '0.8rem', fontWeight: 700, background: 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', cursor: (editando || semTabela || semTabAut) ? 'not-allowed' : 'pointer', opacity: (editando || semTabela || semTabAut) ? 0.5 : 1 }}>
          ➕ Nova gestão
        </button>
      </div>
      {semTabAut && <p style={{ fontSize: '0.8rem', color: '#b45309', margin: '0.5rem 0 0' }}>⚠️ Rode o SQL <strong>glemt_autoridades.sql</strong> no Supabase.</p>}
      {semTabela && <p style={{ fontSize: '0.8rem', color: '#b45309', margin: '0.5rem 0 0' }}>⚠️ Rode o SQL <strong>gestao_glemt.sql</strong> no Supabase.</p>}
      {!semTabela && anteriores.length === 0 && <p style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', margin: '0.5rem 0 0' }}>Nenhuma gestão anterior registrada.</p>}
      <div style={{ display: 'grid', gap: '0.6rem', marginTop: '0.6rem' }}>
        {anteriores.map(g => (
          <div key={g.id} style={{ background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '0.7rem 0.9rem' }}>
            <div style={{ fontWeight: 700, color: 'var(--color-text)', marginBottom: '0.5rem' }}>Gestão {g.gestao || '—'}
              <span style={{ fontWeight: 400, fontSize: '0.72rem', color: 'var(--color-text-muted)', marginLeft: '0.5rem' }}>arquivada em {new Date(g.arquivada_em).toLocaleDateString('pt-BR')}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem' }}>
              {AUTORIDADES_GLEMT.filter(a => g[a.campo]).map(a => (
                <div key={a.campo} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: '14rem' }}>
                  <div style={{ width: 40, height: 40, borderRadius: '50%', overflow: 'hidden', background: 'var(--color-surface)', border: '1px solid var(--color-border)', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {g[a.campo + '_foto'] ? <img src={g[a.campo + '_foto']} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ opacity: 0.5 }}>👤</span>}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.85rem', color: 'var(--color-text)', fontWeight: 600 }}>{g[a.campo]}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>{a.cargo}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {modal && (
        <div onClick={() => !salvando && setModal(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 70, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '1rem', overflowY: 'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '34rem', margin: '2rem 0' }}>
            <div style={{ padding: '0.9rem 1.1rem', borderBottom: '1px solid var(--color-border)', fontWeight: 700, color: 'var(--color-text)' }}>➕ Nova gestão da GLEMT</div>
            <div style={{ padding: '1rem 1.1rem', display: 'grid', gap: '0.9rem' }}>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>A gestão atual será guardada no histórico (somente consulta). Endereço, e-mail e site da GLEMT não mudam.</p>
              <div>
                <label style={lbl}>Gestão (período) *</label>
                <input style={inp} value={form.gestao || ''} onChange={e => setForm(p => ({ ...p, gestao: e.target.value }))} placeholder="Ex: 2027/2030" />
              </div>
              {AUTORIDADES_GLEMT.map(a => {
                const sel = autoridades.find(x => x.nome === form[a.campo]);
                return (
                  <div key={a.campo}>
                    <label style={lbl}>{a.rotulo}</label>
                    <select style={inp} value={sel?.id || ''} onChange={e => escolher(a.campo, e.target.value)}>
                      <option value="">— Selecione —</option>
                      {autoridades.filter(x => x.ativo).map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}
                      <option value="__nova">➕ Cadastrar nova autoridade…</option>
                    </select>
                    {form[a.campo] && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.4rem' }}>
                        <div style={{ width: 40, height: 40, borderRadius: '50%', overflow: 'hidden', background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {form[a.campo + '_foto'] ? <img src={form[a.campo + '_foto']} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ opacity: 0.5 }}>👤</span>}
                        </div>
                        <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>{form[a.campo]}</span>
                      </div>
                    )}
                  </div>
                );
              })}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" onClick={() => setModal(false)} disabled={salvando} style={{ padding: '0.5rem 1rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', fontWeight: 600, cursor: 'pointer' }}>Cancelar</button>
                <button type="button" onClick={aplicar} disabled={salvando} style={{ padding: '0.5rem 1.2rem', background: '#10b981', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: 700, cursor: salvando ? 'wait' : 'pointer' }}>{salvando ? 'Salvando…' : '💾 Registrar gestão'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {gerencia && (
        <div onClick={() => setGerencia(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 70, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '1rem', overflowY: 'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '34rem', margin: '2rem 0' }}>
            <div style={{ padding: '0.9rem 1.1rem', borderBottom: '1px solid var(--color-border)', fontWeight: 700, color: 'var(--color-text)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>👥 Autoridades da GLEMT</span>
              <button type="button" onClick={() => setNovaAut({ campo: null, nome: '', foto: '' })} style={{ padding: '0.3rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, background: 'var(--color-accent)', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', cursor: 'pointer' }}>➕ Nova</button>
            </div>
            <div style={{ padding: '1rem 1.1rem', display: 'grid', gap: '0.6rem' }}>
              {autoridades.length === 0 && <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Nenhuma autoridade cadastrada.</p>}
              {autoridades.map(x => (
                <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', opacity: x.ativo ? 1 : 0.5 }}>
                  <div style={{ width: 44, height: 44, borderRadius: '50%', overflow: 'hidden', background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    {x.foto ? <img src={x.foto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ opacity: 0.5 }}>👤</span>}
                  </div>
                  <div style={{ flex: 1, fontSize: '0.88rem', fontWeight: 600, color: 'var(--color-text)' }}>{x.nome}{!x.ativo && <span style={{ fontWeight: 400, fontSize: '0.7rem' }}> (inativa)</span>}</div>
                  <button type="button" onClick={() => setNovaAut({ id: x.id, campo: null, nome: x.nome, foto: x.foto || '' })} style={{ padding: '0.25rem 0.6rem', border: '1px solid var(--color-accent)', background: 'transparent', color: 'var(--color-accent)', borderRadius: 'var(--radius-md)', cursor: 'pointer' }}>✏️</button>
                  <button type="button" onClick={async () => { await supabase.from('glemt_autoridades').update({ ativo: !x.ativo }).eq('id', x.id); carregarAut(); }} title={x.ativo ? 'Desativar' : 'Reativar'} style={{ padding: '0.25rem 0.6rem', border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text-muted)', borderRadius: 'var(--radius-md)', cursor: 'pointer' }}>{x.ativo ? '🚫' : '↩️'}</button>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setGerencia(false)} style={{ padding: '0.5rem 1rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', fontWeight: 600, cursor: 'pointer' }}>Fechar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {novaAut && (
        <div onClick={() => setNovaAut(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 80, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '1rem', overflowY: 'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xl)', width: '100%', maxWidth: '26rem', margin: '3rem 0' }}>
            <div style={{ padding: '0.9rem 1.1rem', borderBottom: '1px solid var(--color-border)', fontWeight: 700, color: 'var(--color-text)' }}>{novaAut.id ? '✏️ Editar autoridade' : '➕ Nova autoridade'}</div>
            <div style={{ padding: '1rem 1.1rem', display: 'grid', gap: '0.8rem' }}>
              <div>
                <label style={lbl}>Nome completo *</label>
                <input style={inp} value={novaAut.nome} onChange={e => setNovaAut(p => ({ ...p, nome: e.target.value }))} placeholder="Nome completo" />
              </div>
              <FotoAutoridade valor={novaAut.foto} onChange={v => setNovaAut(p => ({ ...p, foto: v }))} showError={showError} tamanho={72} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" onClick={() => setNovaAut(null)} style={{ padding: '0.5rem 1rem', background: 'var(--color-surface-2)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', fontWeight: 600, cursor: 'pointer' }}>Cancelar</button>
                <button type="button" onClick={salvarAut} style={{ padding: '0.5rem 1.2rem', background: '#10b981', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', fontWeight: 700, cursor: 'pointer' }}>💾 Salvar</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
