import { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';

// Reduz a imagem (máx. 700px de largura) mantendo transparência → PNG leve
const reduzir = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const esc = Math.min(1, 700 / img.width);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL('image/png'));
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Imagem inválida')); };
  img.src = url;
});

// Assinatura do irmão (imagem usada nas pranchas em PDF). Fica em tabela própria.
export default function AssinaturaIrmao({ irmaoId, showSuccess, showError }) {
  const [imagem, setImagem] = useState('');
  const [semTabela, setSemTabela] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error } = await supabase.from('irmaos_assinaturas').select('imagem').eq('irmao_id', irmaoId).maybeSingle();
      if (!vivo) return;
      if (error) { setSemTabela(/does not exist|schema cache|42P01|PGRST205/i.test(`${error.code} ${error.message}`)); return; }
      setImagem(data?.imagem || '');
    })();
    return () => { vivo = false; };
  }, [irmaoId]);

  const enviar = async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { showError('Apenas imagens são permitidas'); return; }
    if (file.size > 5 * 1024 * 1024) { showError('Imagem muito grande. Máximo 5MB'); return; }
    setOcupado(true);
    try {
      const dataUrl = await reduzir(file);
      const { data, error } = await supabase.from('irmaos_assinaturas')
        .upsert({ irmao_id: irmaoId, imagem: dataUrl, updated_at: new Date().toISOString() }).select();
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Sem permissão para salvar a assinatura.');
      setImagem(dataUrl);
      showSuccess('✅ Assinatura salva!');
    } catch (err) { showError('Erro ao salvar assinatura: ' + err.message); }
    finally { setOcupado(false); }
  };

  const remover = async () => {
    if (!window.confirm('Remover a assinatura deste irmão?')) return;
    const { data, error } = await supabase.from('irmaos_assinaturas').delete().eq('irmao_id', irmaoId).select();
    if (error || !data || data.length === 0) { showError('Erro ao remover' + (error ? ': ' + error.message : ' (sem permissão).')); return; }
    setImagem(''); showSuccess('Assinatura removida.');
  };

  return (
    <div>
      <label className="block text-sm font-medium mb-2" style={{ color: 'var(--color-text-muted)' }}>Assinatura (para pranchas em PDF)</label>
      {semTabela ? (
        <p className="text-sm" style={{ color: '#b45309' }}>⚠️ Rode o SQL <strong>irmaos_assinaturas.sql</strong> no Supabase.</p>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ width: 200, height: 80, background: '#fff', border: '1px dashed var(--color-border)', borderRadius: 'var(--radius-md)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {imagem ? <img src={imagem} alt="Assinatura" style={{ maxWidth: '100%', maxHeight: '100%' }} /> : <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Sem assinatura</span>}
          </div>
          <label style={{ cursor: ocupado ? 'wait' : 'pointer', background: 'var(--color-accent)', color: '#fff', padding: '0.5rem 1rem', borderRadius: 'var(--radius-lg)', fontWeight: 600, fontSize: '0.875rem', display: 'inline-block' }}>
            ✍️ {ocupado ? 'Salvando…' : imagem ? 'Alterar assinatura' : 'Enviar assinatura'}
            <input type="file" accept="image/*" onChange={enviar} disabled={ocupado} style={{ display: 'none' }} />
          </label>
          {imagem && <button type="button" onClick={remover} style={{ background: 'transparent', color: '#ef4444', border: '1px solid #ef4444', borderRadius: 'var(--radius-lg)', padding: '0.45rem 0.9rem', fontSize: '0.8rem', cursor: 'pointer' }}>🗑️ Remover</button>}
        </div>
      )}
    </div>
  );
}
