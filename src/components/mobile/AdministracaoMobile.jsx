// Administração (corpo administrativo) — versão celular, somente consulta:
// gestões por ano, painel irmão × cargo e PDF das gestões.
import { useState, useMemo, useEffect } from 'react';
import { supabase } from '../../supabaseClient';
import { montarGestoes } from '../administracao/cargosAdmin';
import { PainelCorpoAdmin } from '../administracao/PainelCorpoAdmin';
import { gerarGestoesPDF } from '../../utils/gerarGestoesPDF';

const TXT = 'var(--color-text)';
const MUT = 'var(--color-text-muted)';
const BRD = 'var(--color-border)';
const BRD2 = 'var(--color-border-light)';
const ACC = 'var(--color-accent)';

const Chip = ({ on, children, onClick }) => (
  <button type="button" onClick={onClick} style={{ border: `1px solid ${on ? ACC : BRD2}`, background: on ? ACC : 'transparent', color: on ? '#fff' : TXT, borderRadius: 999, padding: '0.45rem 0.85rem', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', minHeight: '2.25rem' }}>{children}</button>
);

export default function AdministracaoMobile({ corpoAdmin = [], irmaos = [], showError = () => {} }) {
  const [aba, setAba] = useState('gestoes'); // gestoes | painel
  const [periodo, setPeriodo] = useState('atual'); // atual | 5 | 10 | todas
  const [busca, setBusca] = useState('');
  const [abertos, setAbertos] = useState({});
  const [gerando, setGerando] = useState(false);
  const [dataFundacao, setDataFundacao] = useState('1997-12-20');

  useEffect(() => {
    supabase.from('dados_loja').select('data_fundacao').limit(1).maybeSingle()
      .then(({ data }) => { if (data?.data_fundacao) setDataFundacao(String(data.data_fundacao).substring(0, 10)); });
  }, []);

  const anos = useMemo(() => {
    const todos = [...new Set(corpoAdmin
      .filter(ca => !busca.trim() || String(ca.ano_exercicio || '').includes(busca.trim()))
      .map(ca => ca.ano_exercicio))].filter(Boolean).sort((a, b) => b - a);
    const n = busca.trim() ? todos.length : periodo === 'atual' ? 1 : periodo === '5' ? 5 : periodo === '10' ? 10 : todos.length;
    return todos.slice(0, n);
  }, [corpoAdmin, periodo, busca]);

  const anoAtual = useMemo(() => corpoAdmin.reduce((m, ca) => (ca.ano_exercicio && ca.ano_exercicio > m ? ca.ano_exercicio : m), ''), [corpoAdmin]);
  const anoFundacao = useMemo(() => corpoAdmin.reduce((m, ca) => (ca.ano_exercicio && (!m || ca.ano_exercicio < m) ? ca.ano_exercicio : m), ''), [corpoAdmin]);
  const fundacaoBR = dataFundacao.split('-').reverse().join('/');
  const gestoes = useMemo(
    () => montarGestoes(corpoAdmin, irmaos, anos).map(g => ({ ...g, fundacao: g.ano === anoFundacao ? fundacaoBR : null })),
    [corpoAdmin, irmaos, anos, anoFundacao, fundacaoBR]
  );
  const rotuloPeriodo = { atual: 'Gestão atual', '5': '5 últimas gestões', '10': '10 últimas gestões', todas: 'Todas as gestões' }[periodo];

  const gerarPdf = async () => {
    setGerando(true);
    try {
      const { data: loja } = await supabase.from('dados_loja').select('*').limit(1).maybeSingle();
      let logo = null;
      if (loja?.logo_url) {
        try {
          const r = await fetch(loja.logo_url); const blob = await r.blob();
          logo = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
        } catch (e) { /* sem logo */ }
      }
      const filtro = [rotuloPeriodo, busca.trim() && `Ano: ${busca.trim()}`].filter(Boolean).join(' • ');
      gerarGestoesPDF({ gestoes, dadosLoja: loja || {}, logo, filtro });
    } catch (e) { console.error(e); showError('Erro ao gerar o PDF: ' + e.message); }
    setGerando(false);
  };

  const abaBtn = (k, t) => (
    <button key={k} type="button" onClick={() => setAba(k)} style={{ flex: 1, minHeight: '2.5rem', borderRadius: 8, fontWeight: 700, fontSize: '0.85rem', border: `1px solid ${aba === k ? ACC : BRD2}`, background: aba === k ? ACC : 'transparent', color: aba === k ? '#fff' : TXT }}>{t}</button>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 4 }}>
      <div style={{ display: 'flex', gap: 8 }}>{abaBtn('gestoes', '📋 Gestões')}{abaBtn('painel', '📊 Painel')}</div>

      {aba === 'painel' && <PainelCorpoAdmin corpoAdmin={corpoAdmin} irmaos={irmaos} />}

      {aba === 'gestoes' && (
        <>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} inputMode="numeric" placeholder="Buscar por ano"
            style={{ width: '100%', height: '2.6rem', padding: '0 0.75rem', borderRadius: 8, background: 'var(--color-bg)', color: TXT, border: `1px solid ${BRD2}`, fontSize: '0.9rem', boxSizing: 'border-box' }} />
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
            {[['atual', 'Atual'], ['5', '5 últimas'], ['10', '10 últimas'], ['todas', 'Todas']].map(([k, t]) => <Chip key={k} on={periodo === k} onClick={() => setPeriodo(k)}>{t}</Chip>)}
          </div>
          <div style={{ fontSize: '0.75rem', color: MUT }}>{gestoes.length} gestão(ões)</div>

          {gestoes.map(g => {
            const aberto = !!abertos[g.ano];
            const destaque = g.ano === anoAtual || g.fundacao;
            const preenchidos = g.principais.filter(p => p.nomes.length);
            const lista = aberto ? g.principais : preenchidos.slice(0, 3);
            return (
              <div key={g.ano} style={{ background: 'var(--color-surface)', border: destaque ? '2px solid #d4a017' : `1px solid ${BRD}`, borderRadius: 10, padding: '0.7rem 0.8rem', color: TXT }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <b style={{ color: '#f59e0b', fontSize: '1rem' }}>Gestão {g.ano}</b>
                  {g.ano === anoAtual && <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 9px', borderRadius: 99, background: 'rgba(59,130,246,0.16)', color: '#60a5fa' }}>Atual</span>}
                  {g.fundacao && <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 9px', borderRadius: 99, background: 'rgba(212,160,23,0.16)', color: '#d4a017' }}>Fundação</span>}
                </div>
                {g.fundacao && <div style={{ fontSize: '0.72rem', color: MUT }}>Fundada em {g.fundacao}</div>}
                <div style={{ marginTop: 6 }}>
                  {lista.map((p, i) => (
                    <div key={p.chave} style={{ display: 'flex', gap: 10, alignItems: 'baseline', padding: '0.3rem 0', borderTop: i ? `1px solid ${BRD}` : 'none' }}>
                      <span style={{ width: 92, flexShrink: 0, fontSize: '0.64rem', fontWeight: 700, textTransform: 'uppercase', color: MUT }}>{p.label}</span>
                      <span style={{ minWidth: 0, fontSize: '0.85rem', fontWeight: 600, color: p.nomes.length ? TXT : MUT, overflowWrap: 'anywhere' }}>{p.nomes.length ? p.nomes.join(' / ') : '—'}</span>
                    </div>
                  ))}
                </div>
                {aberto && g.demais.map((d, i) => (
                  <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'baseline', padding: '0.3rem 0', borderTop: `1px solid ${BRD}` }}>
                    <span style={{ width: 92, flexShrink: 0, fontSize: '0.62rem', fontWeight: 700, textTransform: 'uppercase', color: MUT }}>{d.cargo}</span>
                    <span style={{ minWidth: 0, fontSize: '0.82rem', overflowWrap: 'anywhere' }}>{d.nome}</span>
                  </div>
                ))}
                <button type="button" onClick={() => setAbertos(a => ({ ...a, [g.ano]: !a[g.ano] }))}
                  style={{ width: '100%', marginTop: 6, minHeight: '2.25rem', background: 'transparent', border: `1px dashed ${BRD2}`, borderRadius: 8, color: ACC, fontWeight: 700, fontSize: '0.8rem' }}>
                  {aberto ? '▴ Recolher' : `▾ Ver todos os cargos${g.demais.length ? ` (+${g.demais.length})` : ''}`}
                </button>
              </div>
            );
          })}
          {gestoes.length === 0 && <div style={{ padding: '1.5rem', textAlign: 'center', color: MUT }}>Nenhuma gestão encontrada.</div>}

          <button type="button" onClick={gerarPdf} disabled={gerando || gestoes.length === 0}
            style={{ width: '100%', minHeight: '2.75rem', background: 'transparent', border: `1px solid ${ACC}`, color: ACC, borderRadius: 8, fontWeight: 700, fontSize: '0.9rem' }}>
            {gerando ? 'Gerando…' : '📄 PDF das gestões'}
          </button>
        </>
      )}
    </div>
  );
}
