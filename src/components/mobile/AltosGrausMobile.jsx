// Altos Graus — versão celular, somente consulta.
// Irmãos (regulares e licenciados) com graus filosóficos cadastrados na Vida Maçônica.
// Cartão por irmão com o maior grau; tocar abre os graus por rito em linha do tempo.
import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../supabaseClient';
import { Filtro } from './FiltroMobile';

const TXT = 'var(--color-text)';
const MUT = 'var(--color-text-muted)';
const BRD = 'var(--color-border)';
const BRD2 = 'var(--color-border-light)';
const DOURADO = '#c9a84c';
const AZUL = '#38bdf8';

const SITUACOES_ATIVAS = ['regular', 'licenciado'];

const nomeCurto = (nome) => {
  if (!nome) return '';
  const p = nome.trim().split(/\s+/);
  if (p.length <= 2) return nome;
  if (['de', 'da', 'do', 'dos', 'das', 'e'].includes(p[1].toLowerCase())) return `${p[0]} ${p[p.length - 1]}`;
  return `${p[0]} ${p[1]}`;
};

const iniciais = (nome) => {
  const p = nomeCurto(nome).split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase();
};

const dataBR = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function AltosGrausMobile({ showError = () => {} }) {
  const [lista, setLista] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rito, setRito] = useState('');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('vida_maconica')
        .select('id, irmao_id, data_conquista, loja_conferente, oriente_conferente, observacoes, irmao:irmaos(id, nome, cim, foto_url, situacao), grau:graus_maconicos(*)');
      if (!vivo) return;
      if (error) { showError('Erro ao carregar os Altos Graus.'); setLoading(false); return; }

      const mapa = {};
      (data || []).forEach(item => {
        const ir = item.irmao;
        if (!ir || !item.grau) return;
        if (!SITUACOES_ATIVAS.includes(String(ir.situacao || '').toLowerCase())) return;
        if (!mapa[ir.id]) mapa[ir.id] = { irmao: ir, graus: [] };
        mapa[ir.id].graus.push({
          ...item.grau,
          numero_grau: Number(item.grau.numero_grau) || 0,
          data_conquista: item.data_conquista,
          loja_conferente: item.loja_conferente,
          oriente_conferente: item.oriente_conferente,
          observacoes: item.observacoes,
          conquista_id: item.id,
        });
      });

      const itens = Object.values(mapa).map(d => {
        const porRito = {};
        d.graus.forEach(g => { const r = g.rito || 'Sem rito'; (porRito[r] = porRito[r] || []).push(g); });
        Object.values(porRito).forEach(gs => gs.sort((a, b) => a.numero_grau - b.numero_grau));
        return { ...d, porRito };
      });
      setLista(itens);
      setLoading(false);
    })();
    return () => { vivo = false; };
  }, []);

  const ritos = useMemo(() => {
    const cont = {};
    lista.forEach(d => Object.keys(d.porRito).forEach(r => { cont[r] = (cont[r] || 0) + 1; }));
    return Object.keys(cont).sort().map(r => [r, r, cont[r]]);
  }, [lista]);

  // maior grau considerando o rito escolhido (ou todos)
  const maiorGrau = (d) => {
    const gs = rito ? (d.porRito[rito] || []) : d.graus;
    return gs.reduce((m, g) => (g.numero_grau > m ? g.numero_grau : m), 0);
  };

  const filtrados = useMemo(() => {
    const q = semAcento(busca.trim());
    return lista
      .filter(d => !rito || d.porRito[rito])
      .filter(d => !q || semAcento(d.irmao.nome).includes(q) || String(d.irmao.cim || '').includes(q))
      .sort((a, b) => (maiorGrau(b) - maiorGrau(a)) || String(a.irmao.nome).localeCompare(String(b.irmao.nome)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lista, rito, busca]);

  const totalGraus = filtrados.reduce((s, d) => s + (rito ? (d.porRito[rito] || []).length : d.graus.length), 0);
  const totalRitos = rito ? 1 : new Set(filtrados.flatMap(d => Object.keys(d.porRito))).size;

  if (loading) return <div style={{ textAlign: 'center', padding: '3rem 1rem', color: MUT }}>Carregando...</div>;

  const numero = (valor, rotulo) => (
    <div style={{ background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 12, padding: '0.45rem 0.25rem', textAlign: 'center' }}>
      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: DOURADO, lineHeight: 1.2 }}>{valor}</div>
      <div style={{ fontSize: '0.68rem', fontWeight: 600, color: MUT }}>{rotulo}</div>
    </div>
  );

  return (
    <div style={{ padding: '0.6rem', color: TXT }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 8 }}>
        {numero(filtrados.length, filtrados.length === 1 ? 'irmão' : 'irmãos')}
        {numero(totalGraus, 'graus conferidos')}
        {numero(totalRitos, totalRitos === 1 ? 'rito' : 'ritos')}
      </div>

      {ritos.length > 1 && (
        <div style={{ display: 'flex', marginBottom: 8 }}>
          <Filtro rotulo="Rito" valor={rito} onChange={(v) => { setRito(v); setAberto(null); }}
            opcoes={[['', 'Todos os ritos', lista.length], ...ritos]} />
        </div>
      )}

      <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="🔍 Buscar irmão…"
        style={{ width: '100%', boxSizing: 'border-box', background: 'var(--color-bg)', color: TXT, border: `1px solid ${BRD2}`, borderRadius: 9, padding: '0.6rem 0.75rem', fontSize: '16px', marginBottom: 10 }} />

      {filtrados.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '2.5rem 1rem', border: `1px dashed ${BRD2}`, borderRadius: 12, color: MUT }}>
          <div style={{ fontSize: '2.5rem' }}>🔺</div>
          <div style={{ fontWeight: 600, color: TXT, marginTop: 6 }}>Nenhum irmão encontrado</div>
          <div style={{ fontSize: '0.8rem', marginTop: 4 }}>{busca ? 'Tente outro nome.' : 'Os graus são cadastrados no perfil do irmão, no PC.'}</div>
        </div>
      ) : filtrados.map(d => {
        const ir = d.irmao;
        const on = aberto === ir.id;
        const maior = maiorGrau(d);
        const ritosDoIrmao = Object.entries(d.porRito).filter(([r]) => !rito || r === rito);
        return (
          <div key={ir.id} onClick={() => setAberto(on ? null : ir.id)}
            style={{ background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderLeft: `4px solid ${on ? AZUL : DOURADO}`, borderRadius: 12, padding: '0.6rem 0.7rem', marginBottom: 8, cursor: 'pointer' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {ir.foto_url
                ? <img src={ir.foto_url} alt="" style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                : <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--color-surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.9rem', color: MUT, flexShrink: 0 }}>{iniciais(ir.nome)}</div>}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: '0.98rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nomeCurto(ir.nome)}</div>
                {ir.cim && <div style={{ fontSize: '0.75rem', color: MUT }}>CIM {ir.cim}</div>}
              </div>
              <div style={{ textAlign: 'center', flexShrink: 0 }}>
                <div style={{ fontSize: '1.45rem', fontWeight: 800, color: DOURADO, lineHeight: 1 }}>{maior}º</div>
                <div style={{ fontSize: '0.6rem', fontWeight: 700, color: MUT, letterSpacing: '0.03em' }}>MAIOR GRAU</div>
              </div>
            </div>

            {!on && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7, paddingLeft: 52 }}>
                {ritosDoIrmao.map(([r, gs], i) => (
                  <span key={r} style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: 999, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    background: i % 2 ? 'rgba(201,168,76,0.15)' : 'rgba(56,189,248,0.14)', border: `1px solid ${i % 2 ? 'rgba(201,168,76,0.5)' : 'rgba(56,189,248,0.4)'}`, color: i % 2 ? '#e5c873' : '#7dd3fc' }}>
                    {r} · {gs.length} {gs.length === 1 ? 'grau' : 'graus'}
                  </span>
                ))}
              </div>
            )}

            {on && ritosDoIrmao.map(([r, gs]) => (
              <div key={r}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0.75rem 0 0.5rem', fontSize: '0.75rem', fontWeight: 800, color: MUT, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <span>{r}</span><span style={{ flex: 1, height: 1, background: BRD }} /><span>{gs.length} {gs.length === 1 ? 'grau' : 'graus'}</span>
                </div>
                <div style={{ position: 'relative', paddingLeft: 18 }}>
                  <div style={{ position: 'absolute', left: 6, top: 4, bottom: 4, width: 2, background: BRD }} />
                  {gs.map(g => (
                    <div key={g.conquista_id} style={{ position: 'relative', display: 'flex', gap: 10, marginBottom: 10 }}>
                      <span style={{ position: 'absolute', left: -17, top: 16, width: 12, height: 12, borderRadius: '50%', background: AZUL, border: '2px solid var(--color-surface)' }} />
                      <div style={{ width: 46, height: 46, borderRadius: 10, background: 'rgba(255,255,255,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' }}>
                        {g.imagem_url
                          ? <img src={g.imagem_url} alt={g.nome_grau} style={{ maxWidth: '90%', maxHeight: '90%', objectFit: 'contain' }} />
                          : <span style={{ fontSize: '1.4rem' }}>🔺</span>}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{g.numero_grau}º — {g.nome_grau}</div>
                        <div style={{ fontSize: '0.78rem', color: MUT, lineHeight: 1.35 }}>
                          {g.data_conquista && <span style={{ color: AZUL, fontWeight: 700 }}>📅 {dataBR(g.data_conquista)}</span>}
                          {g.data_conquista && g.loja_conferente && ' · '}
                          {g.loja_conferente}
                          {g.oriente_conferente && <><br />Oriente de {String(g.oriente_conferente).replace(/^oriente de\s+/i, '')}</>}
                        </div>
                        {g.observacoes && (
                          <div style={{ marginTop: 4, fontSize: '0.75rem', fontStyle: 'italic', color: MUT, background: 'var(--color-bg)', border: `1px solid ${BRD}`, borderRadius: 8, padding: '0.3rem 0.5rem' }}>{g.observacoes}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {on && <div style={{ textAlign: 'center', fontSize: '0.75rem', color: MUT }}>▴ tocar de novo para fechar</div>}
          </div>
        );
      })}
    </div>
  );
}
