import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../supabaseClient';
import Filtro, { ContagemFiltro } from './FiltroMobile';

// Créditos e Débitos no celular: painel, lista de operações e detalhe das parcelas.
// Só quem pode editar o financeiro (Admin, VM, Tesoureiro) vê o botão "Quitar".
const MUT = 'var(--color-text-muted)';
const brl = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtD = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '—');
const hojeISO = () => new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);

const Kpi = ({ rot, val, cor, sub, onClick }) => (
  <div onClick={onClick} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderLeft: `4px solid ${cor}`, borderRadius: 10, padding: '0.6rem 0.7rem', minWidth: 0, cursor: onClick ? 'pointer' : 'default' }}>
    <div style={{ fontSize: '0.68rem', color: MUT }}>{rot}</div>
    <div style={{ fontSize: '1.02rem', fontWeight: 800, color: cor, overflowWrap: 'anywhere' }}>{val}</div>
    {sub && <div style={{ fontSize: '0.68rem', color: MUT }}>{sub}</div>}
  </div>
);

const Selo = ({ txt, cor }) => (
  <span style={{ fontSize: '0.66rem', fontWeight: 700, padding: '0.1rem 0.5rem', borderRadius: 999, whiteSpace: 'nowrap', background: `${cor}26`, color: cor }}>{txt}</span>
);

export default function CreditosDebitosMobile({ podeQuitar = false, showSuccess, showError }) {
  const [tela, setTela] = useState({ nome: 'painel' }); // painel | lista(tipo) | detalhe(id, tipo)
  const voltar = () => setTela((t) => (t.nome === 'detalhe' ? { nome: 'lista', tipo: t.tipo } : { nome: 'painel' }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
      {tela.nome !== 'painel' && (
        <div>
          <button type="button" onClick={voltar} style={{ background: 'none', border: '1px solid var(--color-border)', borderRadius: 9, height: '2.3rem', padding: '0 0.8rem', color: 'var(--color-text)', fontWeight: 600 }}>← Voltar</button>
        </div>
      )}
      {tela.nome === 'painel' && <Painel onAbrir={(tipo) => setTela({ nome: 'lista', tipo })} />}
      {tela.nome === 'lista' && <Lista tipo={tela.tipo} onAbrir={(id) => setTela({ nome: 'detalhe', id, tipo: tela.tipo })} />}
      {tela.nome === 'detalhe' && <Detalhe id={tela.id} podeQuitar={podeQuitar} showSuccess={showSuccess} showError={showError} />}
    </div>
  );
}

function Painel({ onAbrir }) {
  const [st, setSt] = useState(null);
  const [atrasadas, setAtrasadas] = useState([]);
  const [vencendo, setVencendo] = useState([]);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.from('vw_dashboard_creditos_debitos').select('*').single();
        setSt(data || {});
        const sel = '*, operacao:operacoes_credito_debito(tipo_operacao, entidade_nome, descricao)';
        const { data: at } = await supabase.from('parcelas_operacoes').select(sel).eq('status', 'atrasado').order('data_vencimento', { ascending: true }).limit(10);
        const lim = new Date(); lim.setDate(lim.getDate() + 7);
        const { data: ve } = await supabase.from('parcelas_operacoes').select(sel).eq('status', 'pendente')
          .gte('data_vencimento', hojeISO()).lte('data_vencimento', lim.toISOString().slice(0, 10)).order('data_vencimento', { ascending: true }).limit(10);
        setAtrasadas(at || []); setVencendo(ve || []);
      } finally { setCarregando(false); }
    })();
  }, []);

  if (carregando) return <div style={{ textAlign: 'center', padding: '2rem', color: MUT }}>Carregando...</div>;
  const s = st || {};
  const pos = Number(s.posicao_liquida || 0);
  const lista = (itens, cor, vazio, texto) => (
    <div style={{ border: '1px solid var(--color-border)', borderRadius: 10, background: 'var(--color-surface)' }}>
      {itens.length === 0 && <div style={{ padding: '0.7rem', fontSize: '0.8rem', color: MUT }}>{vazio}</div>}
      {itens.map((a, i) => (
        <div key={a.id} style={{ padding: '0.5rem 0.7rem', borderTop: i ? '1px solid var(--color-border)' : 'none', display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.82rem' }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{a.operacao?.entidade_nome || '—'}</span>
            <span style={{ fontSize: '0.7rem', color: MUT }}>Parcela {a.numero_parcela} · {texto(a)}</span>
          </span>
          <strong style={{ color: cor, whiteSpace: 'nowrap', flexShrink: 0 }}>{brl(a.valor)}</strong>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <div className="m-keep" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem' }}>
        <Kpi rot="A receber" val={brl(s.total_a_receber)} cor="#10b981" sub={`${s.num_creditos_ativos || 0} ativa(s)`} onClick={() => onAbrir('credito')} />
        <Kpi rot="A pagar" val={brl(s.total_a_pagar)} cor="#ef4444" sub={`${s.num_debitos_ativos || 0} ativa(s)`} onClick={() => onAbrir('debito')} />
        <Kpi rot="Posição líquida" val={brl(Math.abs(pos))} cor={pos >= 0 ? '#10b981' : '#ef4444'} sub={pos >= 0 ? 'saldo credor' : 'saldo devedor'} />
        <Kpi rot="Parcelas atrasadas" val={String(s.parcelas_atrasadas || 0)} cor={Number(s.parcelas_atrasadas) > 0 ? '#ef4444' : '#10b981'} sub={Number(s.parcelas_atrasadas) > 0 ? 'requer atenção' : 'tudo em dia'} />
      </div>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button type="button" onClick={() => onAbrir('credito')} style={{ flex: 1, height: '2.8rem', borderRadius: 10, border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text)', fontWeight: 700 }}>💵 Créditos</button>
        <button type="button" onClick={() => onAbrir('debito')} style={{ flex: 1, height: '2.8rem', borderRadius: 10, border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text)', fontWeight: 700 }}>💳 Débitos</button>
      </div>
      <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--color-text)' }}>Atrasadas ({atrasadas.length})</div>
      {lista(atrasadas, '#ef4444', 'Nenhuma parcela atrasada.', (a) => `${a.dias_atraso || 0} dia(s) de atraso`)}
      <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--color-text)' }}>Vencem em 7 dias ({vencendo.length})</div>
      {lista(vencendo, '#f59e0b', 'Nenhuma parcela próxima.', (a) => `vence ${fmtD(a.data_vencimento)}`)}
    </>
  );
}

function Lista({ tipo, onAbrir }) {
  const [ops, setOps] = useState([]);
  const [parc, setParc] = useState({});
  const [carregando, setCarregando] = useState(true);
  const [sit, setSit] = useState('ativo');

  useEffect(() => {
    (async () => {
      setCarregando(true);
      try {
        const { data } = await supabase.from('operacoes_credito_debito').select('*').eq('tipo_operacao', tipo).order('data_lancamento', { ascending: false });
        setOps(data || []);
        const ids = (data || []).map((o) => o.id);
        if (ids.length) {
          const { data: ps } = await supabase.from('parcelas_operacoes').select('operacao_id, status, data_vencimento').in('operacao_id', ids);
          const m = {};
          (ps || []).forEach((p) => {
            const x = (m[p.operacao_id] = m[p.operacao_id] || { pagas: 0, atrasada: false, proxima: null });
            if (p.status === 'pago') x.pagas++;
            else if (p.status === 'atrasado') x.atrasada = true;
            if ((p.status === 'pendente' || p.status === 'atrasado') && (!x.proxima || p.data_vencimento < x.proxima)) x.proxima = p.data_vencimento;
          });
          setParc(m);
        }
      } finally { setCarregando(false); }
    })();
  }, [tipo]);

  const cont = (st) => ops.filter((o) => o.status === st).length;
  const vis = ops.filter((o) => sit === 'todos' || o.status === sit);
  const cor = tipo === 'credito' ? '#10b981' : '#ef4444';
  return (
    <>
      <div style={{ fontWeight: 800, color: 'var(--color-text)' }}>{tipo === 'credito' ? '💵 Créditos (a receber)' : '💳 Débitos (a pagar)'}</div>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <Filtro rotulo="Situação" valor={sit} onChange={setSit} opcoes={[['ativo', 'Ativos', cont('ativo')], ['quitado', 'Quitados', cont('quitado')], ['todos', 'Todos', ops.length]]} />
      </div>
      <ContagemFiltro total={vis.length} rotulo="operação(ões)" ativo={sit !== 'ativo'} onLimpar={() => setSit('ativo')} />
      {carregando && <div style={{ textAlign: 'center', padding: '2rem', color: MUT }}>Carregando...</div>}
      {!carregando && vis.length === 0 && <div style={{ textAlign: 'center', padding: '2rem', color: MUT, border: '1px dashed var(--color-border)', borderRadius: 10 }}>Nenhuma operação.</div>}
      {vis.map((o) => {
        const x = parc[o.id] || { pagas: 0, atrasada: false, proxima: null };
        const pct = o.valor_total > 0 ? Math.min(100, (Number(o.valor_pago || 0) / o.valor_total) * 100) : 0;
        const selo = o.status === 'quitado' ? <Selo txt="Quitada" cor="#3b82f6" /> : o.status === 'cancelado' ? <Selo txt="Cancelada" cor="#94a3b8" /> : x.atrasada ? <Selo txt="Atrasada" cor="#ef4444" /> : <Selo txt="Ativa" cor="#10b981" />;
        return (
          <div key={o.id} onClick={() => onAbrir(o.id)} style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderLeft: `4px solid ${cor}`, borderRadius: 12, padding: '0.7rem 0.8rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontWeight: 700, color: 'var(--color-text)', overflowWrap: 'anywhere' }}>{o.entidade_nome || '—'}</span>{selo}
            </div>
            {o.descricao && <div style={{ fontSize: '0.75rem', color: MUT, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>{o.descricao}</div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
              <div><div style={{ fontSize: '0.66rem', color: MUT }}>Total</div><div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{brl(o.valor_total)}</div></div>
              <div><div style={{ fontSize: '0.66rem', color: MUT }}>Pago</div><div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{brl(o.valor_pago)}</div></div>
              <div style={{ textAlign: 'right' }}><div style={{ fontSize: '0.66rem', color: MUT }}>Saldo</div><div style={{ fontWeight: 700, fontSize: '0.85rem', color: cor }}>{brl(o.saldo_devedor ?? (o.valor_total - (o.valor_pago || 0)))}</div></div>
            </div>
            <div style={{ height: 6, borderRadius: 999, background: 'var(--color-border)', overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: '#10b981' }} /></div>
            <div style={{ fontSize: '0.7rem', color: MUT }}>{x.pagas} de {o.numero_parcelas || '—'} parcela(s){x.proxima && o.status === 'ativo' ? ` · próxima ${fmtD(x.proxima)}` : ''}</div>
          </div>
        );
      })}
    </>
  );
}

function Detalhe({ id, podeQuitar, showSuccess, showError }) {
  const [op, setOp] = useState(null);
  const [parcelas, setParcelas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [alvo, setAlvo] = useState(null);       // parcela sendo quitada
  const [valor, setValor] = useState('');
  const [data, setData] = useState(hojeISO());
  const [meio, setMeio] = useState('pix');
  const [salvando, setSalvando] = useState(false);
  const [verPagas, setVerPagas] = useState(false);
  const [verFuturas, setVerFuturas] = useState(false);
  const [qtdFuturas, setQtdFuturas] = useState(5);

  const carregar = useCallback(async () => {
    const { data: o } = await supabase.from('operacoes_credito_debito').select('*').eq('id', id).single();
    const { data: ps } = await supabase.from('parcelas_operacoes').select('*').eq('operacao_id', id).order('numero_parcela');
    setOp(o); setParcelas(ps || []); setCarregando(false);
  }, [id]);
  useEffect(() => { carregar(); }, [carregar]);

  const abrirQuitar = (p) => { setAlvo(p); setValor(Number(p.valor).toFixed(2)); setData(hojeISO()); setMeio(op?.meio_pagamento || 'pix'); };

  // Mesma regra da tela do PC (DetalhesOperacao.quitarParcela)
  const quitar = async () => {
    const valorPago = parseFloat(String(valor).replace(',', '.'));
    if (!valorPago || valorPago <= 0) { showError('Valor pago deve ser maior que zero'); return; }
    if (!data) { showError('Informe a data do pagamento'); return; }
    setSalvando(true);
    try {
      let lancamentoId = null;
      if (op.categoria_id) {
        const { data: lanc, error: errLanc } = await supabase.from('lancamentos_loja').insert([{
          tipo: op.tipo_operacao === 'credito' ? 'receita' : 'despesa',
          categoria_id: op.categoria_id,
          descricao: `Parcela ${alvo.numero_parcela}/${op.numero_parcelas} – ${op.entidade_nome || 'Operação'}`,
          valor: valorPago, status: 'pago',
          data_lancamento: data, data_vencimento: alvo.data_vencimento, data_pagamento: data,
          tipo_pagamento: meio || op.meio_pagamento || 'pix', observacoes: null,
        }]).select();
        if (errLanc) throw errLanc;
        lancamentoId = lanc?.[0]?.id || null;
      }
      const { error: errP } = await supabase.from('parcelas_operacoes').update({
        lancamento_id: lancamentoId, status: 'pago', valor_pago: valorPago, data_pagamento: data, meio_pagamento: meio, observacoes: null, dias_atraso: 0,
      }).eq('id', alvo.id);
      if (errP) throw errP;
      const { data: todas } = await supabase.from('parcelas_operacoes').select('valor_pago').eq('operacao_id', id);
      const totalPago = (todas || []).reduce((s, p) => s + (p.valor_pago || 0), 0);
      const saldo = op.valor_total - totalPago;
      const { error: errO } = await supabase.from('operacoes_credito_debito').update({
        valor_pago: totalPago, saldo_devedor: saldo, status: saldo <= 0.01 ? 'quitado' : 'ativo', updated_at: new Date().toISOString(),
      }).eq('id', id);
      if (errO) throw errO;
      showSuccess('Parcela quitada com sucesso!');
      setAlvo(null);
      await carregar();
    } catch (e) {
      console.error(e);
      showError('Erro ao quitar parcela');
    } finally { setSalvando(false); }
  };

  if (carregando) return <div style={{ textAlign: 'center', padding: '2rem', color: MUT }}>Carregando...</div>;
  if (!op) return <div style={{ textAlign: 'center', padding: '2rem', color: MUT }}>Operação não encontrada.</div>;
  const cor = op.tipo_operacao === 'credito' ? '#10b981' : '#ef4444';
  const st = { pago: ['paga', '#10b981'], atrasado: ['atrasada', '#ef4444'], pendente: ['a vencer', '#f59e0b'], cancelado: ['cancelada', '#94a3b8'] };
  const campo = { width: '100%', boxSizing: 'border-box', height: '2.6rem', padding: '0 0.7rem', borderRadius: 9, background: 'var(--color-bg)', color: 'var(--color-text)', border: '1px solid var(--color-border-light)', fontSize: '0.9rem' };
  return (
    <>
      <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderLeft: `4px solid ${cor}`, borderRadius: 12, padding: '0.7rem 0.8rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        <div style={{ fontWeight: 800, color: 'var(--color-text)', overflowWrap: 'anywhere' }}>{op.entidade_nome || '—'} <span style={{ color: MUT, fontWeight: 500 }}>· {op.tipo_operacao === 'credito' ? 'Crédito' : 'Débito'}</span></div>
        {op.descricao && <div style={{ fontSize: '0.78rem', color: MUT, overflowWrap: 'anywhere' }}>{op.descricao}</div>}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
          <div><div style={{ fontSize: '0.66rem', color: MUT }}>Total</div><strong style={{ fontSize: '0.85rem' }}>{brl(op.valor_total)}</strong></div>
          <div><div style={{ fontSize: '0.66rem', color: MUT }}>Pago</div><strong style={{ fontSize: '0.85rem' }}>{brl(op.valor_pago)}</strong></div>
          <div style={{ textAlign: 'right' }}><div style={{ fontSize: '0.66rem', color: MUT }}>Saldo</div><strong style={{ fontSize: '0.85rem', color: cor }}>{brl(op.saldo_devedor)}</strong></div>
        </div>
      </div>
      <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--color-text)' }}>Parcelas ({parcelas.length})</div>
      {(() => {
        const pagas = parcelas.filter((p) => p.status === 'pago');
        const abertas = parcelas.filter((p) => p.status === 'pendente' || p.status === 'atrasado');
        const atrasadas = abertas.filter((p) => p.status === 'atrasado');
        const pendentes = abertas.filter((p) => p.status === 'pendente');
        const atual = pendentes[0] || null;
        const futuras = pendentes.slice(1);
        const totalPago = pagas.reduce((s2, p) => s2 + Number(p.valor_pago || 0), 0);
        const totalFuturas = futuras.reduce((s2, p) => s2 + Number(p.valor || 0), 0);
        const podeBotao = podeQuitar && op.status === 'ativo';
        const faixa = (aberto, onClick, children) => (
          <button type="button" onClick={onClick} style={{ width: '100%', textAlign: 'left', background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 10, padding: '0.6rem 0.7rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.82rem', minWidth: 0 }}>{children}</span>
            <span style={{ color: MUT }}>{aberto ? '▴' : '▾'}</span>
          </button>
        );
        const linha = (p, i, destaque) => {
          const [txt, c] = st[p.status] || st.pendente;
          const dias = Math.round((new Date(`${String(p.data_vencimento).slice(0, 10)}T12:00:00`) - new Date(`${hojeISO()}T12:00:00`)) / 86400000);
          const quando = p.status === 'pago' ? `paga em ${fmtD(p.data_pagamento)}` : p.status === 'atrasado' ? `atrasada${p.dias_atraso ? ` há ${p.dias_atraso} dia(s)` : ''}` : dias === 0 ? 'vence hoje' : dias === 1 ? 'vence amanhã' : dias > 0 ? `vence em ${dias} dias` : txt;
          const cor = p.status === 'atrasado' ? '#ef4444' : p.status === 'pago' ? '#10b981' : dias <= 7 ? '#f59e0b' : MUT;
          return (
            <div key={p.id} style={{ padding: '0.55rem 0.7rem', borderTop: i ? '1px solid var(--color-border)' : 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.82rem', ...(destaque ? { background: `${cor}14` } : {}) }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 600 }}>Parcela {p.numero_parcela} · {fmtD(p.data_vencimento)}</span>
                <span style={{ fontSize: '0.7rem', color: cor, fontWeight: 700 }}>{quando}</span>
              </span>
              <span style={{ textAlign: 'right', flexShrink: 0 }}>
                <strong style={{ display: 'block' }}>{brl(p.status === 'pago' ? p.valor_pago : p.valor)}</strong>
                {podeBotao && p.status !== 'pago' && (p.status === 'atrasado' || destaque) && (
                  <button type="button" onClick={() => abrirQuitar(p)} style={{ marginTop: 4, height: '1.9rem', padding: '0 0.8rem', borderRadius: 8, border: 'none', background: 'var(--color-accent)', color: '#fff', fontWeight: 700, fontSize: '0.75rem' }}>Quitar</button>
                )}
              </span>
            </div>
          );
        };
        const caixa = (itens, destaque) => (
          <div style={{ border: '1px solid var(--color-border)', borderRadius: 10, background: 'var(--color-surface)', overflow: 'hidden' }}>
            {itens.map((p, i) => linha(p, i, destaque))}
          </div>
        );
        return (
          <>
            {pagas.length > 0 && (
              <>
                {faixa(verPagas, () => setVerPagas(!verPagas), (
                  <>✅ Quitadas: <strong>{pagas.length} de {parcelas.length}</strong><br /><span style={{ fontSize: '0.72rem', color: MUT }}>total pago {brl(totalPago)}</span></>
                ))}
                {verPagas && caixa(pagas, false)}
              </>
            )}
            {atrasadas.length > 0 && (
              <>
                <div style={{ fontSize: '0.72rem', color: '#ef4444', fontWeight: 700 }}>Atrasadas ({atrasadas.length})</div>
                {caixa(atrasadas, true)}
              </>
            )}
            {atual && (
              <>
                <div style={{ fontSize: '0.72rem', color: MUT, fontWeight: 700 }}>Atual</div>
                {caixa([atual], true)}
              </>
            )}
            {futuras.length > 0 && (
              <>
                {faixa(verFuturas, () => setVerFuturas(!verFuturas), (
                  <>🕒 Futuras: <strong>{futuras.length} parcela(s)</strong><br /><span style={{ fontSize: '0.72rem', color: MUT }}>a pagar {brl(totalFuturas)} · próxima {fmtD(futuras[0].data_vencimento)}</span></>
                ))}
                {verFuturas && (
                  <>
                    {caixa(futuras.slice(0, qtdFuturas), false)}
                    {futuras.length > qtdFuturas && (
                      <button type="button" onClick={() => setQtdFuturas(qtdFuturas + 5)} style={{ width: '100%', background: 'none', border: '1px solid var(--color-border)', borderRadius: 10, padding: '0.55rem', fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-accent)' }}>
                        Ver mais 5 ({futuras.length - qtdFuturas} restantes)
                      </button>
                    )}
                  </>
                )}
              </>
            )}
            {pagas.length === 0 && abertas.length === 0 && <div style={{ padding: '0.7rem', fontSize: '0.8rem', color: MUT }}>Nenhuma parcela.</div>}
          </>
        );
      })()}
      {alvo && createPortal(
        <div onClick={() => !salvando && setAlvo(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3600, display: 'flex', alignItems: 'flex-end' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', background: 'var(--color-surface)', borderRadius: '16px 16px 0 0', padding: '1rem 1rem calc(1rem + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '0.7rem', maxHeight: '85dvh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 700, color: 'var(--color-text)' }}>Quitar parcela {alvo.numero_parcela}/{op.numero_parcelas}</div>
            <div style={{ fontSize: '0.8rem', color: MUT }}>{op.entidade_nome} · vencimento {fmtD(alvo.data_vencimento)}{op.categoria_id ? ' · será lançado no financeiro da Loja' : ''}</div>
            <div><label style={{ fontSize: '0.72rem', color: MUT, fontWeight: 600 }}>Valor pago *</label><input type="number" inputMode="decimal" step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} style={campo} /></div>
            <div><label style={{ fontSize: '0.72rem', color: MUT, fontWeight: 600 }}>Data do pagamento *</label><input type="date" value={data} onChange={(e) => setData(e.target.value)} style={campo} /></div>
            <div><label style={{ fontSize: '0.72rem', color: MUT, fontWeight: 600 }}>Meio de pagamento</label>
              <select value={meio} onChange={(e) => setMeio(e.target.value)} style={campo}>
                <option value="pix">PIX</option><option value="transferencia">Transferência</option><option value="dinheiro">Dinheiro</option><option value="cheque">Cheque</option><option value="boleto">Boleto</option>
              </select>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" disabled={salvando} onClick={() => setAlvo(null)} style={{ flex: 1, height: '2.9rem', borderRadius: 10, border: '1px solid var(--color-border)', background: 'transparent', color: 'var(--color-text)', fontWeight: 600 }}>Cancelar</button>
              <button type="button" disabled={salvando} onClick={quitar} style={{ flex: 2, height: '2.9rem', borderRadius: 10, border: 'none', background: 'var(--color-accent)', color: '#fff', fontWeight: 700 }}>{salvando ? 'Salvando...' : 'Confirmar quitação'}</button>
            </div>
          </div>
        </div>, document.body)}
    </>
  );
}
