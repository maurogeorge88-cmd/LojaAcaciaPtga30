import { useState } from 'react';

// Campo "Nome do Visitante" com sugestões dos irmãos já cadastrados nas Lojas.
// - Se uma Loja já estiver escolhida, sugere só os irmãos dela.
// - Escolher uma sugestão preenche nome + Loja + oriente.
// - Digitar um nome novo continua funcionando (o irmão é cadastrado ao adicionar a visita).
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function CampoNomeVisitante({ value, onChangeText, lojaId, irmaosLojas = [], lojas = [], onPick, style }) {
  const [aberto, setAberto] = useState(false);
  const q = semAcento(value).trim();
  const lojaDe = (id) => lojas.find(l => String(l.id) === String(id));

  const lista = irmaosLojas
    .filter(i => i.ativo !== false)
    .filter(i => !lojaId || String(i.loja_id) === String(lojaId))
    .filter(i => !q || semAcento(i.nome).includes(q))
    .slice(0, 8);

  const mostrar = aberto && lista.length > 0 && (q.length > 0 || !!lojaId);

  return (
    <div style={{ position: 'relative' }}>
      <input
        type="text"
        placeholder="Nome do Visitante"
        value={value}
        onChange={(e) => { onChangeText(e.target.value); setAberto(true); }}
        onFocus={() => setAberto(true)}
        onBlur={() => setTimeout(() => setAberto(false), 150)}
        autoComplete="off"
        style={style}
      />
      {mostrar && (
        <div style={{ position: 'absolute', zIndex: 30, top: '100%', left: 0, right: 0, marginTop: 2, maxHeight: 240, overflowY: 'auto',
          background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
          {lista.map(i => {
            const l = lojaDe(i.loja_id);
            return (
              <div key={i.id}
                onMouseDown={(e) => { e.preventDefault(); onPick(i, l); setAberto(false); }}
                style={{ padding: '0.45rem 0.7rem', cursor: 'pointer', borderBottom: '1px solid var(--color-border)' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--color-surface-2)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--color-text)' }}>{i.nome}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>
                  {i.cargo && i.cargo !== 'Irmão' ? `${i.cargo} • ` : ''}{l ? `${l.prefixo || 'ARLS'} ${l.nome} – ${l.oriente}` : ''}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
