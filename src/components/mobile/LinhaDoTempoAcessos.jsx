// Controle de Acesso — versão celular em LINHA DO TEMPO (separada por dia).
// Usada no Arco Real (escopo="arco_real", só telas do Arco Real) e na Loja
// (Gerenciar Acesso → aba Acessos, todos os registros). Somente leitura:
// excluir registros continua só na versão do PC.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../supabaseClient';
import { Filtro } from './FiltroMobile';
import { nomeCurto } from '../../utils/arcoRealMembros';

const TXT = 'var(--color-text)', MUT = 'var(--color-text-muted)', BRD = 'var(--color-border)';
const OURO = '#c9a84c', AZUL = '#2d6a9f';
const JANELA_MIN = 30; // telas do mesmo usuário com menos de 30 min entre si viram um só acesso

// Entrar no sistema / no Arco Real não vira "tela": é o começo do acesso
const ENTRADAS = ['acesso_sistema', 'login'];
const ACOES = {
  criar: ['➕', 'Criou', '#10b981'], editar: ['✏️', 'Editou', '#f59e0b'], excluir: ['🗑️', 'Excluiu', '#ef4444'],
  exportar: ['📥', 'Exportou', '#60a5fa'], visualizar: ['👁️', 'Visualizou', '#a78bfa'], gerar_relatorio: ['📄', 'Relatório', '#60a5fa'],
  logout: ['🔒', 'Saiu', '#94a3b8'],
};

// Não repete o verbo quando o texto já começa com ele ("Editou Editou o irmão...")
const semVerbo = (det, rot) => { const d = String(det || ''); return d.toLowerCase().startsWith(rot.toLowerCase()) ? d.slice(rot.length).replace(/^[\s:—-]+/, '') : d; };
const iniciais = (n = '') => nomeCurto(n).split(/\s+/).slice(0, 2).map(p => p[0] || '').join('').toUpperCase();
const ehEntradaArco = (l) => /^Acessou:\s*\S+\s+Arco Real$/.test(l.detalhes || '');
const ehDoArco = (l) => /Arco Real/.test(l.detalhes || '');
const tipoDoLog = (l) => (ENTRADAS.includes(l.acao) || ehEntradaArco(l) ? 'entrada' : l.acao === 'acessar_tela' ? 'tela' : 'acao');

// "Acessou: 📊 Arco Real / Dashboard" → { icone: '📊', nome: 'Dashboard' }
const telaDoLog = (det = '', escopo) => {
  const t = String(det).replace(/^Acessou:\s*/, '');
  const m = t.match(/^(\S+)\s+Arco Real\s*\/\s*(.+)$/);
  if (m) {
    const nome = m[2] === 'Presença / Dashboard' ? 'Dashboard de Presença' : m[2].replace(/^Presença \/ /, '');
    return { icone: m[1], nome };
  }
  const s = t.match(/^(\S+)\s+(.+)$/);
  if (s && !/^[\p{L}\p{N}]/u.test(s[1])) return { icone: s[1], nome: s[2] };
  return { icone: '🧭', nome: t };
};

const aparelho = (ua = '') => {
  if (!ua) return { cel: null, txt: 'Sem informação' };
  const cel = /Android|iPhone|iPod|iPad|Mobile|Windows Phone/i.test(ua);
  const txt = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : cel ? 'Celular' : 'PC';
  return { cel, txt };
};
const icoAparelho = (a) => (a.cel == null ? '' : a.cel ? '📱' : '💻');

const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const diaChave = (iso) => new Date(iso).toDateString();
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const rotuloDia = (iso) => {
  const d = new Date(iso);
  const dd = Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 864e5);
  const base = `${DIAS[d.getDay()]}, ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
  return dd === 0 ? `Hoje · ${base}` : dd === 1 ? `Ontem · ${base}` : base;
};

const PERIODOS = [['1', 'Hoje'], ['7', '7 dias'], ['30', '30 dias'], ['0', 'Tudo']];

function Avatar({ nome, tam = 32 }) {
  return (
    <span style={{ width: tam, height: tam, flexShrink: 0, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg,#1e3a5f,#2d6a9f)', border: `1.5px solid ${OURO}`, color: '#fff', fontWeight: 700, fontSize: tam * 0.36 }}>
      {iniciais(nome)}
    </span>
  );
}
// Linha que separa os acessos da Loja e do Arco Real (para quem tem os dois)
const Divisor = ({ texto }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', margin: '0.5rem 0 0.1rem' }}>
    <span style={{ flex: 1, height: 1, background: 'var(--color-border-light)' }} />
    <span style={{ fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: OURO, whiteSpace: 'nowrap' }}>{texto}</span>
    <span style={{ flex: 1, height: 1, background: 'var(--color-border-light)' }} />
  </div>
);
const Rotulo = ({ children, style }) => <div style={{ fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: MUT, ...style }}>{children}</div>;

const filtroEscopo = (q, escopo) => (escopo === 'arco_real' ? q.ilike('detalhes', '%Arco Real%') : q);

export default function LinhaDoTempoAcessos({ escopo = null, rotuloPessoa, embutido = false, showError }) {
  const arco = escopo === 'arco_real';
  const pessoa = rotuloPessoa || (arco ? 'Companheiro' : 'Irmão');
  const [logs, setLogs] = useState([]);
  const [deHoje, setDeHoje] = useState([]);
  const [nomes, setNomes] = useState({});
  const [pessoas, setPessoas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [periodo, setPeriodo] = useState('7');
  const [quem, setQuem] = useState('');
  const [tipo, setTipo] = useState(''); // Loja: '' | 'telas' | 'alteracoes'
  const [detalhe, setDetalhe] = useState(null);

  // Nomes dos usuários (para a lista do filtro e os cartões)
  useEffect(() => {
    supabase.from('usuarios').select('id, nome').order('nome').then(({ data }) => {
      setNomes(Object.fromEntries((data || []).map(u => [String(u.id), u.nome])));
    });
  }, []);

  // Quadro "entraram hoje": sempre de hoje, sem depender dos filtros
  useEffect(() => {
    const ini = new Date(); ini.setHours(0, 0, 0, 0);
    filtroEscopo(supabase.from('logs_acesso').select('id, usuario_id, acao, detalhes').gte('created_at', ini.toISOString()), escopo)
      .limit(1000).then(({ data }) => setDeHoje(data || []));
  }, [escopo]);

  // Quem aparece no filtro: quem tem registro nos últimos 90 dias
  useEffect(() => {
    const ini = new Date(); ini.setHours(0, 0, 0, 0); ini.setDate(ini.getDate() - 89);
    filtroEscopo(supabase.from('logs_acesso').select('usuario_id').gte('created_at', ini.toISOString()), escopo)
      .limit(5000).then(({ data }) => setPessoas([...new Set((data || []).map(l => l.usuario_id).filter(Boolean).map(String))]));
  }, [escopo]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setCarregando(true);
      try {
        let q = filtroEscopo(supabase.from('logs_acesso').select('*').order('created_at', { ascending: false }), escopo);
        if (periodo !== '0') { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (Number(periodo) - 1)); q = q.gte('created_at', d.toISOString()); }
        if (quem) q = q.eq('usuario_id', quem);
        const { data, error } = await q.limit(1000);
        if (error) throw error;
        if (vivo) setLogs(data || []);
      } catch (e) {
        console.error('Erro ao carregar acessos:', e);
        showError?.('Erro ao carregar o histórico de acessos');
      }
      if (vivo) setCarregando(false);
    })();
    return () => { vivo = false; };
  }, [periodo, quem, escopo]); // eslint-disable-line react-hooks/exhaustive-deps

  const nomeDe = (id) => nomes[String(id)] || 'Usuário não encontrado';

  // Acessos = sequência do mesmo usuário com menos de 30 min entre um registro e outro, separados por dia
  const dias = useMemo(() => {
    const abertos = {};
    const visitas = [];
    [...logs].sort((a, b) => a.created_at.localeCompare(b.created_at)).forEach(l => {
      const k = String(l.usuario_id);
      const v = abertos[k];
      if (v && diaChave(v.fim) === diaChave(l.created_at) && new Date(l.created_at) - new Date(v.fim) < JANELA_MIN * 60e3) {
        v.itens.push(l); v.fim = l.created_at; if (!v.ua && l.user_agent) v.ua = l.user_agent;
      } else {
        abertos[k] = { uid: l.usuario_id, ini: l.created_at, fim: l.created_at, ua: l.user_agent, itens: [l] };
        visitas.push(abertos[k]);
      }
    });
    const comTipo = visitas.map(v => ({
      ...v,
      telas: v.itens.filter(l => tipoDoLog(l) === 'tela'),
      acoes: v.itens.filter(l => tipoDoLog(l) === 'acao'),
    })).filter(v => (tipo === 'telas' ? v.telas.length : tipo === 'alteracoes' ? v.acoes.length : true));
    comTipo.sort((a, b) => b.ini.localeCompare(a.ini));
    const out = [];
    comTipo.forEach(v => { const k = diaChave(v.ini); let d = out.find(x => x.k === k); if (!d) out.push(d = { k, iso: v.ini, visitas: [] }); d.visitas.push(v); });
    return out;
  }, [logs, tipo]);

  const quemHoje = [...new Set(deHoje.map(l => String(l.usuario_id)).filter(id => id !== 'null' && id !== 'undefined'))];
  const opcoesQuem = [['', 'Todos'], ...pessoas.map(id => [id, nomeCurto(nomeDe(id))]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))];
  const totalAcessos = dias.reduce((s, d) => s + d.visitas.length, 0);

  const card = { background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 14, boxShadow: '0 1px 4px rgba(0,0,0,0.12)' };
  const chip = { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.72rem', padding: '0.18rem 0.5rem', borderRadius: 999, background: 'var(--color-surface-2)', color: TXT, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

  return (
    <div style={{ padding: embutido ? 0 : '0.75rem 0.6rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.7rem', minWidth: 0 }}>
      {/* Quem entrou hoje */}
      <div style={{ ...card, background: 'linear-gradient(135deg,#1e3a5f,#2d6a9f)', border: `1px solid ${OURO}`, padding: '0.8rem 0.9rem', color: '#fff' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
          <span style={{ fontSize: '2rem', fontWeight: 800, color: OURO, lineHeight: 1 }}>{quemHoje.length}</span>
          <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>{pessoa.toLowerCase()}(s) {quemHoje.length === 1 ? 'entrou' : 'entraram'} hoje</span>
        </div>
        {quemHoje.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', marginTop: '0.55rem', minWidth: 0 }}>
            {quemHoje.slice(0, 7).map((id, i) => <span key={id} style={{ marginLeft: i ? -8 : 0 }}><Avatar nome={nomeDe(id)} /></span>)}
            {quemHoje.length > 7 && <span style={{ marginLeft: 4, fontSize: '0.75rem', fontWeight: 700 }}>+{quemHoje.length - 7}</span>}
            <span style={{ marginLeft: '0.6rem', fontSize: '0.75rem', opacity: 0.85 }}>{deHoje.filter(l => tipoDoLog(l) === 'tela').length} tela(s) aberta(s)</span>
          </div>
        )}
      </div>

      {/* Filtros */}
      <div style={{ display: 'flex', gap: '0.45rem' }}>
        <Filtro rotulo="Período" valor={periodo} onChange={setPeriodo} opcoes={PERIODOS} />
        <Filtro rotulo={pessoa} valor={quem} onChange={setQuem} opcoes={opcoesQuem} />
        {!arco && <Filtro rotulo="Mostrar" valor={tipo} onChange={setTipo} opcoes={[['', 'Tudo'], ['telas', 'Telas'], ['alteracoes', 'Alterações']]} />}
      </div>

      {carregando && <p style={{ padding: '1.5rem', textAlign: 'center', color: MUT, margin: 0 }}>Carregando acessos…</p>}
      {!carregando && dias.length === 0 && (
        <div style={{ ...card, padding: '1.5rem 1rem', textAlign: 'center', color: MUT }}>
          <div style={{ fontSize: '2rem' }}>🕊️</div>Nenhum acesso no período.
        </div>
      )}

      {!carregando && dias.map(d => (
        <div key={d.k}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.2rem 0 0.45rem' }}>
            <Rotulo style={{ color: OURO }}>{rotuloDia(d.iso)}</Rotulo>
            <span style={{ flex: 1, height: 1, background: BRD }} />
            <span style={{ fontSize: '0.68rem', color: MUT }}>{d.visitas.length} acesso(s)</span>
          </div>
          <div style={{ position: 'relative', paddingLeft: '1.1rem' }}>
            <span style={{ position: 'absolute', left: 5, top: 6, bottom: 6, width: 2, background: BRD }} />
            {d.visitas.map((v, i) => {
              const a = aparelho(v.ua);
              const nome = nomeDe(v.uid);
              return (
                <button key={i} type="button" onClick={() => setDetalhe(v)} style={{ ...card, position: 'relative', display: 'block', width: '100%', textAlign: 'left', padding: '0.6rem 0.7rem', marginBottom: '0.45rem', color: TXT, cursor: 'pointer', boxSizing: 'border-box' }}>
                  <span style={{ position: 'absolute', left: -17, top: 14, width: 10, height: 10, borderRadius: '50%', background: a.cel ? OURO : AZUL, border: '2px solid var(--color-bg)' }} />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                    <Avatar nome={nome} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nomeCurto(nome)}</div>
                      <div style={{ fontSize: '0.72rem', color: MUT }}>{hora(v.ini)}{v.fim !== v.ini ? ` – ${hora(v.fim)}` : ''} · {icoAparelho(a)} {a.txt}</div>
                    </div>
                    <span style={{ fontSize: '0.7rem', color: MUT, whiteSpace: 'nowrap' }}>
                      {v.telas.length} tela(s){v.acoes.length ? ` · ${v.acoes.length} alt.` : ''}
                    </span>
                  </div>
                  {(() => {
                    const secoes = arco
                      ? [{ texto: null, telas: v.telas, acoes: v.acoes }]
                      : [
                          { texto: 'Loja Acácia', telas: v.telas.filter(l => !ehDoArco(l)), acoes: v.acoes.filter(l => !ehDoArco(l)) },
                          { texto: 'Arco Real', telas: v.telas.filter(ehDoArco), acoes: v.acoes.filter(ehDoArco) },
                        ];
                    const comConteudo = secoes.filter(sc => sc.telas.length || sc.acoes.length);
                    const dividir = !arco && v.itens.some(ehDoArco);
                    return comConteudo.map(sc => (
                      <div key={sc.texto || 'unica'}>
                        {dividir && <Divisor texto={sc.texto} />}
                        {sc.telas.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.45rem' }}>
                            {sc.telas.slice(0, 6).map(l => { const t = telaDoLog(l.detalhes, escopo); return <span key={l.id} style={chip}>{t.icone} {t.nome}</span>; })}
                            {sc.telas.length > 6 && <span style={{ ...chip, color: MUT }}>+{sc.telas.length - 6}</span>}
                          </div>
                        )}
                        {sc.acoes.slice(0, 3).map(l => {
                          const [ic, rot, cor] = ACOES[l.acao] || ['📋', String(l.acao || '').replace(/_/g, ' '), '#94a3b8'];
                          return (
                            <div key={l.id} style={{ marginTop: '0.4rem', padding: '0.3rem 0.5rem', borderLeft: `3px solid ${cor}`, background: 'var(--color-surface-2)', borderRadius: 6, fontSize: '0.74rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {ic} <b style={{ color: cor }}>{rot}</b> {semVerbo(l.detalhes, rot)}
                            </div>
                          );
                        })}
                        {sc.acoes.length > 3 && <div style={{ fontSize: '0.7rem', color: MUT, marginTop: '0.3rem' }}>+{sc.acoes.length - 3} alteração(ões)</div>}
                      </div>
                    ));
                  })()}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {!carregando && dias.length > 0 && (
        <p style={{ fontSize: '0.72rem', color: MUT, textAlign: 'center', margin: 0 }}>
          {totalAcessos} acesso(s). Toque num acesso para ver os detalhes. Excluir registros: versão completa (PC).
        </p>
      )}

      {detalhe && createPortal(
        <div onClick={() => setDetalhe(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3500, display: 'flex', alignItems: 'flex-end' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--color-surface)', width: '100%', maxHeight: '75dvh', overflowY: 'auto', borderRadius: '16px 16px 0 0', padding: '0.9rem 1rem', paddingBottom: 'calc(1.2rem + env(safe-area-inset-bottom, 0px))', color: TXT, boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
              <Avatar nome={nomeDe(detalhe.uid)} tam={38} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{nomeDe(detalhe.uid)}</div>
                <div style={{ fontSize: '0.75rem', color: MUT }}>{rotuloDia(detalhe.ini)} · {hora(detalhe.ini)}{detalhe.fim !== detalhe.ini ? `–${hora(detalhe.fim)}` : ''}</div>
              </div>
              <button type="button" onClick={() => setDetalhe(null)} aria-label="Fechar" style={{ background: 'none', border: 'none', color: MUT, fontSize: '1.6rem', width: 40, height: 40 }}>×</button>
            </div>
            <div style={{ fontSize: '0.78rem', color: MUT, marginBottom: '0.5rem' }}>
              {(() => { const a = aparelho(detalhe.ua); return `${icoAparelho(a)} ${a.cel == null ? '' : a.cel ? 'Celular · ' : 'PC · '}${a.txt}`; })()}
              {detalhe.itens.find(l => l.ip)?.ip ? ` · IP ${detalhe.itens.find(l => l.ip).ip}` : ''}
            </div>
            {(arco || !detalhe.itens.some(ehDoArco)
              ? [{ texto: null, itens: detalhe.itens }]
              : [{ texto: 'Loja Acácia', itens: detalhe.itens.filter(l => !ehDoArco(l)) }, { texto: 'Arco Real', itens: detalhe.itens.filter(ehDoArco) }].filter(sc => sc.itens.length)
            ).map(sc => (<div key={sc.texto || 'unica'}>
            {sc.texto && <Divisor texto={sc.texto} />}
            {sc.itens.map(l => {
              const tp = tipoDoLog(l);
              let ic, txt, cor = TXT;
              if (tp === 'tela') { const t = telaDoLog(l.detalhes, escopo); ic = t.icone; txt = t.nome; }
              else if (tp === 'entrada') { ic = ehEntradaArco(l) ? '🔺' : '🔓'; txt = ehEntradaArco(l) ? 'Entrou no Arco Real' : 'Entrou no sistema'; cor = MUT; }
              else { const [i2, rot, c] = ACOES[l.acao] || ['📋', String(l.acao || '').replace(/_/g, ' '), '#94a3b8']; ic = i2; const resto = semVerbo(l.detalhes, rot); txt = `${rot}${resto ? `: ${resto}` : ''}`; cor = c; }
              return (
                <div key={l.id} style={{ display: 'flex', gap: '0.6rem', padding: '0.45rem 0', borderTop: `1px solid ${BRD}`, fontSize: '0.86rem' }}>
                  <span style={{ width: 42, flexShrink: 0, color: MUT }}>{hora(l.created_at)}</span>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere', color: cor }}>{ic} {txt}</span>
                </div>
              );
            })}
            </div>))}
          </div>
        </div>, document.body)}
    </div>
  );
}

