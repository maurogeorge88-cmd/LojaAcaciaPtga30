import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../supabaseClient';
import { formatarMoeda, formatarDataBR } from './utils/formatadores';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const hoje = () => new Date().toISOString().split('T')[0];
const tabelaAusente = (e) => /does not exist|schema cache|42P01|PGRST205/i.test(`${e?.code || ''} ${e?.message || ''}`);
const PREFIXO_RESTANTE = '🔸 Restante Compensação: ';

// Baixa de débitos do irmão por adiantamentos que ele já pagou (categoria "Repasse Irmão").
// É só informativo: não cria receita/despesa nova, não mexe no caixa. A baixa usa a forma
// "compensacao", que o sistema já ignora em todos os totais e saldos.
export default function ModalBaixaAdiantamento({ irmao, onClose, onSuccess, showSuccess, showError }) {
  const [carregando, setCarregando] = useState(true);
  const [semTabela, setSemTabela] = useState(false);
  const [adiantamentos, setAdiantamentos] = useState([]);
  const [baixas, setBaixas] = useState([]);
  const [debitos, setDebitos] = useState([]);
  const [valores, setValores] = useState({});          // id do débito → valor a baixar (string)
  const [dataBaixa, setDataBaixa] = useState(hoje());
  const [obs, setObs] = useState('');
  const [salvando, setSalvando] = useState(false);

  const carregar = async () => {
    setCarregando(true);
    try {
      const { data: lancs, error } = await supabase.from('lancamentos_loja')
        .select('*, categorias_financeiras(nome, tipo)')
        .eq('origem_irmao_id', irmao.id)
        .order('data_vencimento', { ascending: true });
      if (error) throw error;
      const todos = lancs || [];
      setAdiantamentos(todos.filter(l =>
        l.status === 'pago' && l.tipo_pagamento !== 'compensacao' && !l.eh_pagamento_parcial
        && l.categorias_financeiras?.tipo === 'receita' && norm(l.categorias_financeiras?.nome).includes('repasse irm')));
      setDebitos(todos.filter(l =>
        l.status === 'pendente' && !l.eh_pagamento_parcial && l.categorias_financeiras?.tipo === 'receita'));
      const { data: bx, error: eb } = await supabase.from('baixas_adiantamento')
        .select('*').eq('irmao_id', irmao.id).order('created_at', { ascending: false });
      if (eb) { if (tabelaAusente(eb)) setSemTabela(true); else throw eb; setBaixas([]); }
      else setBaixas(bx || []);
    } catch (e) { showError('Erro ao carregar dados: ' + e.message); }
    finally { setCarregando(false); }
  };
  useEffect(() => { carregar(); /* eslint-disable-next-line */ }, [irmao.id]);

  const totalAdiantado = useMemo(() => r2(adiantamentos.reduce((s, l) => s + parseFloat(l.valor || 0), 0)), [adiantamentos]);
  const totalBaixado = useMemo(() => r2(baixas.reduce((s, b) => s + parseFloat(b.valor || 0), 0)), [baixas]);
  const saldo = r2(totalAdiantado - totalBaixado);
  const totalSelecionado = r2(Object.values(valores).reduce((s, v) => s + (parseFloat(String(v).replace(',', '.')) || 0), 0));
  const saldoApos = r2(saldo - totalSelecionado);

  const alternar = (d) => {
    setValores(prev => {
      const novo = { ...prev };
      if (d.id in novo) { delete novo[d.id]; return novo; }
      const usado = Object.values(novo).reduce((s, v) => s + (parseFloat(String(v).replace(',', '.')) || 0), 0);
      const sugestao = Math.max(0, Math.min(parseFloat(d.valor), r2(saldo - usado)));
      novo[d.id] = sugestao > 0 ? String(sugestao) : '';
      return novo;
    });
  };

  const baixar = async () => {
    const ids = Object.keys(valores);
    if (ids.length === 0) { showError('Selecione ao menos um débito.'); return; }
    const itens = [];
    for (const id of ids) {
      const d = debitos.find(x => String(x.id) === String(id));
      const v = r2(parseFloat(String(valores[id]).replace(',', '.')));
      if (!d || !(v > 0)) { showError('Informe um valor válido para cada débito marcado.'); return; }
      if (v > r2(parseFloat(d.valor)) + 0.005) { showError(`O valor de "${d.descricao}" excede o débito (${formatarMoeda(d.valor)}).`); return; }
      itens.push({ d, v });
    }
    if (totalSelecionado > saldo + 0.005) { showError(`O total (${formatarMoeda(totalSelecionado)}) excede o saldo de adiantamentos (${formatarMoeda(saldo)}).`); return; }

    setSalvando(true);
    try {
      const dtBr = new Date(dataBaixa + 'T12:00:00').toLocaleDateString('pt-BR');
      for (const { d, v } of itens) {
        const valorDebito = r2(parseFloat(d.valor));
        const total = v >= valorDebito - 0.005;
        const notaObs = `[Baixa por adiantamento anterior de ${formatarMoeda(v)} em ${dtBr}${obs.trim() ? ' — ' + obs.trim() : ''}]`;
        if (total) {
          const { error: e1 } = await supabase.from('baixas_adiantamento').insert({
            irmao_id: irmao.id, lancamento_id: d.id, tipo: 'total', valor: valorDebito, data_baixa: dataBaixa,
            descricao_debito: d.descricao, valor_debito_antes: valorDebito,
            tipo_pagamento_anterior: d.tipo_pagamento || null, data_pagamento_anterior: d.data_pagamento || null, observacao: obs.trim() || null,
          });
          if (e1) throw e1;
          const { error: e2 } = await supabase.from('lancamentos_loja').update({
            status: 'pago', data_pagamento: dataBaixa, tipo_pagamento: 'compensacao',
            observacoes: `${d.observacoes || ''}\n${notaObs}`.trim(),
          }).eq('id', d.id);
          if (e2) throw e2;
        } else {
          // Baixa parcial: mesmo padrão da compensação (registro pago por "compensacao" + débito reduzido)
          const { data: reg, error: e1 } = await supabase.from('lancamentos_loja').insert({
            tipo: 'receita', categoria_id: d.categoria_id,
            descricao: `💰 Baixa por adiantamento: ${d.descricao}`, valor: v,
            data_lancamento: dataBaixa, data_vencimento: dataBaixa, data_pagamento: dataBaixa,
            tipo_pagamento: 'compensacao', status: 'pago',
            origem_tipo: d.origem_tipo, origem_irmao_id: d.origem_irmao_id,
            evento_comemorativo_id: d.evento_comemorativo_id || null,
            eh_pagamento_parcial: true, lancamento_principal_id: d.id,
          }).select().single();
          if (e1) throw e1;
          let o = d.observacoes || '';
          if (!o.includes('Valor original:')) o = `[Valor original: R$ ${valorDebito.toFixed(2)}]\n${o}`.trim();
          const desc = (d.descricao || '').startsWith(PREFIXO_RESTANTE) ? d.descricao : PREFIXO_RESTANTE + (d.descricao || '');
          const { error: e2 } = await supabase.from('lancamentos_loja').update({
            valor: r2(valorDebito - v), observacoes: `${o}\n${notaObs}`.trim(), descricao: desc,
          }).eq('id', d.id);
          if (e2) throw e2;
          const { error: e3 } = await supabase.from('baixas_adiantamento').insert({
            irmao_id: irmao.id, lancamento_id: d.id, registro_parcial_id: reg.id, tipo: 'parcial', valor: v, data_baixa: dataBaixa,
            descricao_debito: d.descricao, valor_debito_antes: valorDebito, observacao: obs.trim() || null,
          });
          if (e3) throw e3;
        }
      }
      showSuccess(`✅ Baixa realizada: ${formatarMoeda(totalSelecionado)} (informativa, sem movimento no caixa).`);
      setValores({}); setObs('');
      await carregar();
      onSuccess?.();
    } catch (e) { showError('Erro ao baixar: ' + e.message); }
    finally { setSalvando(false); }
  };

  const desfazer = async (b) => {
    if (!window.confirm(`Desfazer a baixa de ${formatarMoeda(b.valor)} ("${b.descricao_debito || 'débito'}")?\n\nO débito volta a ficar pendente e o saldo de adiantamento é devolvido.`)) return;
    setSalvando(true);
    try {
      if (b.lancamento_id) {
        const { data: l, error } = await supabase.from('lancamentos_loja').select('*').eq('id', b.lancamento_id).maybeSingle();
        if (error) throw error;
        if (l) {
          const nota = `[Baixa por adiantamento de ${formatarMoeda(b.valor)} DESFEITA em ${new Date().toLocaleDateString('pt-BR')}]`;
          if (b.tipo === 'total') {
            if (l.status !== 'pago' || l.tipo_pagamento !== 'compensacao') throw new Error('O débito foi alterado depois da baixa; ajuste-o manualmente.');
            const { error: e1 } = await supabase.from('lancamentos_loja').update({
              status: 'pendente', data_pagamento: b.data_pagamento_anterior || null,
              tipo_pagamento: b.tipo_pagamento_anterior || null, observacoes: `${l.observacoes || ''}\n${nota}`.trim(),
            }).eq('id', l.id);
            if (e1) throw e1;
          } else {
            if (l.status !== 'pendente') throw new Error('O restante do débito já foi quitado; não é possível desfazer automaticamente.');
            const { data: outras } = await supabase.from('lancamentos_loja').select('id')
              .eq('lancamento_principal_id', l.id).eq('eh_pagamento_parcial', true).neq('id', b.registro_parcial_id || '00000000-0000-0000-0000-000000000000');
            let desc = l.descricao || '';
            if ((outras || []).length === 0 && desc.startsWith(PREFIXO_RESTANTE)) desc = desc.slice(PREFIXO_RESTANTE.length);
            const { error: e1 } = await supabase.from('lancamentos_loja').update({
              valor: r2(parseFloat(l.valor) + parseFloat(b.valor)), descricao: desc, observacoes: `${l.observacoes || ''}\n${nota}`.trim(),
            }).eq('id', l.id);
            if (e1) throw e1;
            if (b.registro_parcial_id) {
              const { error: e2 } = await supabase.from('lancamentos_loja').delete().eq('id', b.registro_parcial_id);
              if (e2) throw e2;
            }
          }
        }
      }
      const { error: ed } = await supabase.from('baixas_adiantamento').delete().eq('id', b.id);
      if (ed) throw ed;
      showSuccess('Baixa desfeita.');
      await carregar();
      onSuccess?.();
    } catch (e) { showError('Erro ao desfazer: ' + e.message); }
    finally { setSalvando(false); }
  };

  const box = { background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '0.7rem 0.85rem' };
  const inp = { background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '0.4rem 0.6rem', fontSize: '0.85rem' };

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50 p-4 overflow-y-auto" style={{ background: 'rgba(0,0,0,0.7)' }}>
      <div className="rounded-lg max-w-3xl w-full my-8" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
        <div className="px-6 py-4 rounded-t-lg" style={{ background: 'var(--color-surface-2)', borderBottom: '1px solid var(--color-border)' }}>
          <h3 className="text-xl font-bold" style={{ color: 'var(--color-text)' }}>💳 Baixar por adiantamento</h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Irmão: {irmao.nome} — baixa informativa: não cria crédito nem movimenta o caixa.</p>
        </div>

        <div className="p-6" style={{ display: 'grid', gap: '1rem' }}>
          {semTabela && <div style={{ ...box, color: '#b45309' }}>⚠️ Rode o SQL <strong>baixas_adiantamento.sql</strong> no Supabase.</div>}
          {carregando ? <p style={{ color: 'var(--color-text-muted)' }}>Carregando…</p> : <>
            <div>
              <h4 style={{ fontWeight: 700, color: 'var(--color-text)', marginBottom: '0.5rem' }}>📥 Adiantamentos já pagos (Repasse Irmão)</h4>
              {adiantamentos.length === 0 ? <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Nenhum adiantamento pago encontrado para este irmão.</p> : (
                <div style={{ display: 'grid', gap: '0.35rem' }}>
                  {adiantamentos.map(a => (
                    <div key={a.id} style={{ ...box, display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <span style={{ fontSize: '0.85rem', color: 'var(--color-text)' }}>{a.descricao} <span style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem' }}>• {formatarDataBR(a.data_pagamento || a.data_vencimento)}</span></span>
                      <strong style={{ color: '#10b981' }}>{formatarMoeda(a.valor)}</strong>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ ...box, marginTop: '0.5rem', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.85rem' }}>
                <span>Adiantado: <strong>{formatarMoeda(totalAdiantado)}</strong></span>
                <span>Já baixado: <strong>{formatarMoeda(totalBaixado)}</strong></span>
                <span>Saldo disponível: <strong style={{ color: saldo > 0 ? '#10b981' : '#ef4444' }}>{formatarMoeda(saldo)}</strong></span>
              </div>
            </div>

            <div>
              <h4 style={{ fontWeight: 700, color: 'var(--color-text)', marginBottom: '0.5rem' }}>📤 Débitos pendentes (marque e ajuste o valor a baixar)</h4>
              {debitos.length === 0 ? <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Sem débitos pendentes.</p> : (
                <div style={{ display: 'grid', gap: '0.35rem', maxHeight: '18rem', overflowY: 'auto' }}>
                  {debitos.map(d => {
                    const marcado = d.id in valores;
                    return (
                      <div key={d.id} style={{ ...box, display: 'flex', alignItems: 'center', gap: '0.6rem', borderColor: marcado ? 'rgba(16,185,129,0.6)' : 'var(--color-border)' }}>
                        <input type="checkbox" checked={marcado} onChange={() => alternar(d)} style={{ accentColor: '#10b981', width: '1rem', height: '1rem' }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '0.85rem', color: 'var(--color-text)' }}>{d.descricao}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>Venc: {formatarDataBR(d.data_vencimento)}</div>
                        </div>
                        <strong style={{ color: '#ef4444', whiteSpace: 'nowrap' }}>{formatarMoeda(d.valor)}</strong>
                        {marcado && (
                          <input type="number" step="0.01" min="0" max={d.valor} value={valores[d.id]} style={{ ...inp, width: '7rem' }}
                            onChange={e => setValores(p => ({ ...p, [d.id]: e.target.value }))} title="Valor a baixar" />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>Data da baixa</label>
                <input type="date" value={dataBaixa} onChange={e => setDataBaixa(e.target.value)} style={{ ...inp, width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>Observação (opcional)</label>
                <input value={obs} onChange={e => setObs(e.target.value)} placeholder="Ex: adiantamento do processo de iniciação" style={{ ...inp, width: '100%' }} />
              </div>
            </div>

            <div style={{ ...box, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.85rem' }}>
              <span>A baixar: <strong>{formatarMoeda(totalSelecionado)}</strong></span>
              <span>Saldo após: <strong style={{ color: saldoApos >= -0.005 ? '#10b981' : '#ef4444' }}>{formatarMoeda(saldoApos)}</strong></span>
            </div>

            {baixas.length > 0 && (
              <div>
                <h4 style={{ fontWeight: 700, color: 'var(--color-text)', marginBottom: '0.5rem' }}>🕘 Baixas realizadas</h4>
                <div style={{ display: 'grid', gap: '0.35rem' }}>
                  {baixas.map(b => (
                    <div key={b.id} style={{ ...box, display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <div style={{ flex: 1, minWidth: 0, fontSize: '0.82rem', color: 'var(--color-text)' }}>
                        {b.descricao_debito || 'Débito'} <span style={{ color: 'var(--color-text-muted)', fontSize: '0.72rem' }}>• {b.tipo === 'parcial' ? 'parcial' : 'total'} • {formatarDataBR(b.data_baixa)}</span>
                      </div>
                      <strong style={{ color: '#8b5cf6' }}>{formatarMoeda(b.valor)}</strong>
                      <button type="button" disabled={salvando} onClick={() => desfazer(b)}
                        style={{ background: 'transparent', color: '#ef4444', border: '1px solid #ef4444', borderRadius: 'var(--radius-md)', padding: '0.2rem 0.6rem', fontSize: '0.75rem', cursor: 'pointer' }}>↩️ Desfazer</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button type="button" onClick={onClose} style={{ ...inp, cursor: 'pointer', fontWeight: 600 }}>Fechar</button>
            <button type="button" disabled={salvando || semTabela || Object.keys(valores).length === 0} onClick={baixar}
              style={{ background: '#10b981', color: '#fff', border: 'none', borderRadius: 'var(--radius-lg)', padding: '0.5rem 1.2rem', fontWeight: 700, cursor: 'pointer', opacity: (salvando || Object.keys(valores).length === 0) ? 0.5 : 1 }}>
              {salvando ? 'Processando…' : '💳 Baixar selecionados'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
