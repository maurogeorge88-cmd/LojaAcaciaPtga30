// Filtro em lista suspensa (mobile): botão com rótulo + valor; ao tocar sobe uma lista com a quantidade de cada opção.
import { useState } from 'react';
import { createPortal } from 'react-dom';

const TXT = 'var(--color-text)';
const MUT = 'var(--color-text-muted)';
const BRD = 'var(--color-border)';
const BRD2 = 'var(--color-border-light)';

// opcoes = [[valor, texto, quantidade?], ...]
export function Filtro({ rotulo, valor, opcoes, onChange }) {
  const [aberto, setAberto] = useState(false);
  const atual = opcoes.find(o => o[0] === valor) || opcoes[0];
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'var(--color-bg)', color: TXT, border: `1px solid ${aberto ? 'var(--color-accent)' : BRD2}`, borderRadius: 9, padding: '0.35rem 0.7rem', minHeight: '2.8rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, cursor: 'pointer' }}>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: '0.62rem', fontWeight: 700, color: 'var(--color-accent)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{rotulo}</span>
          <span style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{atual?.[1]}</span>
        </span>
        <span style={{ color: MUT, fontSize: '0.8rem', flexShrink: 0 }}>▾</span>
      </button>
      {aberto && createPortal(
        <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3500, display: 'flex', alignItems: 'flex-end', boxSizing: 'border-box' }} onClick={() => setAberto(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', color: TXT, width: '100%', maxHeight: '70dvh', borderRadius: '16px 16px 0 0', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', overflow: 'hidden' }}>
            <div style={{ padding: '0.7rem 1rem', borderBottom: `1px solid ${BRD}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', color: TXT }}>{rotulo}</h3>
              <button onClick={() => setAberto(false)} aria-label="Fechar" style={{ background: 'none', border: 'none', fontSize: '1.6rem', color: MUT, lineHeight: 1, width: 40, height: 40 }}>×</button>
            </div>
            <div style={{ overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '0.2rem 1rem', paddingBottom: 'calc(0.8rem + env(safe-area-inset-bottom, 0px))' }}>
              {opcoes.map(([v, t, n]) => {
                const on = v === valor;
                return (
                  <button key={v} type="button" onClick={() => { onChange(v); setAberto(false); }} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: '3rem', background: 'none', border: 'none', borderBottom: `1px solid ${BRD}`, color: TXT, fontSize: '0.95rem', textAlign: 'left', cursor: 'pointer' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span style={{ width: 18, height: 18, borderRadius: '50%', flexShrink: 0, border: `2px solid ${on ? 'var(--color-accent)' : BRD2}`, background: on ? 'radial-gradient(var(--color-accent) 45%, transparent 50%)' : 'transparent' }} />
                      <span style={{ fontWeight: on ? 700 : 500 }}>{t}</span>
                    </span>
                    {n != null && <span style={{ color: MUT, fontSize: '0.8rem' }}>{n}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>, document.body)}
    </>
  );
}

// Linha "N registro(s)" + link "Limpar filtros"
export const ContagemFiltro = ({ total, rotulo = 'registro(s)', ativo, onLimpar }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: MUT, margin: '0.35rem 0' }}>
    <span>{total} {rotulo}</span>
    {ativo && <button type="button" onClick={onLimpar} style={{ background: 'none', border: 'none', color: 'var(--color-accent)', fontWeight: 700, fontSize: '0.75rem', padding: '0.4rem 0' }}>Limpar filtros</button>}
  </div>
);

export default Filtro;
