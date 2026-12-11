import { semAcento } from './extratoParsers';

// ════════════════════════════════════════════════════════════════════════
// IDENTIFICAÇÃO AUTOMÁTICA — extrato × lançamentos do sistema
// Critérios: VALOR (exato, mesmo sentido), DATA (tolerância) e DESCRIÇÃO (trechos em comum).
//  • Alta  → vincula sozinho (valor + data próxima + texto em comum, sem ambiguidade)
//  • Média → só sugere (você aceita ou recusa)
// ════════════════════════════════════════════════════════════════════════

const PARASITAS = new Set([
  'PIX', 'TED', 'DOC', 'RECEBIMENTO', 'RECEBIDO', 'ENVIADO', 'PAGAMENTO', 'PAGTO', 'DEBITO', 'CREDITO', 'AUTOMATICO',
  'TRANSFERENCIA', 'LTDA', 'EIRELI', 'DAS', 'DOS', 'COM', 'CARTAO', 'COMPRA', 'DEPOSITO', 'BOLETO', 'CPF', 'CNPJ',
  'PARA', 'MENSALIDADE', 'LOJA', 'REF', 'REFERENTE', 'PGTO', 'PAG', 'ONLINE', 'CONTA', 'EXTRATO',
]);

export const tokens = (texto) => {
  const t = semAcento(texto).toUpperCase().replace(/[0-9]+/g, ' ').replace(/[^A-Z\s]/g, ' ');
  return new Set(t.split(/\s+/).filter(p => p.length >= 3 && !PARASITAS.has(p)));
};

export const diasEntre = (a, b) => Math.abs(Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 86400000));
export const centavos = (v) => Math.round(Number(v || 0) * 100);

// Quanto o texto do extrato "conversa" com o do lançamento (0, 1 ou 2+ trechos em comum)
const textoEmComum = (tokensItem, tokensLanc) => {
  let n = 0;
  tokensItem.forEach(t => { if (tokensLanc.has(t)) n++; });
  return n;
};

const pontuar = (item, lanc) => {
  if (centavos(item.valor) !== centavos(lanc.valorAssinado)) return null;
  const d = diasEntre(item.data, lanc.data);
  if (d > 5) return null;
  const pData = d === 0 ? 35 : d === 1 ? 30 : d <= 3 ? 20 : 8;
  const comum = textoEmComum(item._tok, lanc._tok);
  const pTexto = comum >= 2 ? 25 : comum === 1 ? 15 : 0;
  return { score: 50 + pData + pTexto, dias: d, comum };
};

// itens e lancs já devem vir SEM vínculo. Retorna { altas:[{itemId,lancId,score}], sugestoes: Map(itemId → {lancId,score,dias,comum}) }
export const identificar = (itens, lancs) => {
  const its = itens.map(i => ({ ...i, _tok: tokens(i.descricao) }));
  const ls = lancs.map(l => ({ ...l, _tok: tokens(`${l.descricao || ''} ${l.irmaoNome || ''} ${l.observacoes || ''}`) }));

  const pares = [];
  for (const i of its) for (const l of ls) {
    const p = pontuar(i, l);
    if (p && p.score >= 70) pares.push({ itemId: i.id, lancId: l.id, ...p });
  }
  pares.sort((a, b) => b.score - a.score || a.dias - b.dias);

  // segundo melhor de cada item e de cada lançamento (para detectar ambiguidade)
  const melhores = (chave) => {
    const m = new Map();
    for (const p of pares) {
      const arr = m.get(p[chave]) || [];
      arr.push(p.score);
      m.set(p[chave], arr);
    }
    return m;
  };
  const porItem = melhores('itemId'), porLanc = melhores('lancId');
  const folga = (arr, score) => { const outros = arr.filter(s => s !== undefined); return outros.filter(s => s >= score - 9).length <= 1; };

  const usadosI = new Set(), usadosL = new Set();
  const altas = [];
  for (const p of pares) {
    if (usadosI.has(p.itemId) || usadosL.has(p.lancId)) continue;
    const alta = p.score >= 95 && folga(porItem.get(p.itemId), p.score) && folga(porLanc.get(p.lancId), p.score);
    if (alta) { altas.push(p); usadosI.add(p.itemId); usadosL.add(p.lancId); }
  }

  const sugestoes = new Map();
  for (const p of pares) {
    if (usadosI.has(p.itemId) || usadosL.has(p.lancId) || sugestoes.has(p.itemId)) continue;
    sugestoes.set(p.itemId, p);
  }
  // uma sugestão por lançamento (a de maior pontuação já veio primeiro)
  const lancJa = new Set();
  for (const [itemId, p] of [...sugestoes.entries()]) {
    if (lancJa.has(p.lancId)) sugestoes.delete(itemId); else lancJa.add(p.lancId);
  }
  return { altas, sugestoes };
};

// Chave para "lembrar a categoria": primeiros trechos úteis da descrição (sem números e sem palavras genéricas)
export const chaveDescricao = (descricao) => [...tokens(descricao)].slice(0, 3).join(' ');

// Forma de pagamento sugerida pelo texto do extrato
export const formaSugerida = (descricao) => {
  const t = semAcento(descricao).toUpperCase();
  if (/\bPIX\b/.test(t)) return 'pix';
  if (/DEBITO|DEB\.|CARTAO/.test(t)) return 'debito';
  if (/DEPOSITO|\bDEP\b/.test(t)) return 'deposito';
  return 'transferencia'; // TED, DOC, boleto e demais
};

// Descrição inicial do lançamento: texto do extrato sem números longos (CPF/CNPJ) e com espaços limpos
export const descricaoLimpa = (descricao) =>
  String(descricao || '').replace(/\d{8,}/g, ' ').replace(/\s*-\s*-\s*/g, ' - ').replace(/\s+/g, ' ').replace(/^[\s-]+|[\s-]+$/g, '').slice(0, 120);


// ═════════════════════════════════════════════════════════════════════
// REPETIDOS — linha do extrato × lançamento que JÁ existe no sistema (evita lançar duas vezes)
// Regra: mesmo valor (e sentido) + data com no máximo 3 dias de diferença (pendente: até 15 dias do vencimento).
// O texto só reforça (mostra "valor, data e texto"); não é obrigatório porque o extrato e o sistema descrevem diferente.
// Retorna Map(itemId → { lanc, dias, comum, situacao: 'pago' | 'pendente' }) — um lançamento por linha.
// ═════════════════════════════════════════════════════════════════════
export const repetidosProvaveis = (itens, pagos, pendentes = []) => {
  const its = itens.map(i => ({ ...i, _tok: tokens(i.descricao) }));
  const cands = [
    ...pagos.map(l => ({ ...l, situacao: 'pago' })),
    ...pendentes.map(l => ({ ...l, situacao: 'pendente' })),
  ].map(l => ({ ...l, _tok: tokens(`${l.descricao || ''} ${l.irmaoNome || ''} ${l.observacoes || ''} ${l.categoria || ''}`) }));

  const pares = [];
  for (const i of its) for (const l of cands) {
    if (!l.data || centavos(i.valor) !== centavos(l.valorAssinado)) continue;
    const dias = diasEntre(i.data, l.data);
    if (dias > (l.situacao === 'pago' ? 3 : 15)) continue;
    pares.push({ itemId: i.id, lanc: l, dias, comum: textoEmComum(i._tok, l._tok), situacao: l.situacao });
  }
  pares.sort((a, b) => (b.comum > 0) - (a.comum > 0) || (a.situacao === 'pago' ? 0 : 1) - (b.situacao === 'pago' ? 0 : 1) || a.dias - b.dias);

  const usadosI = new Set(), usadosL = new Set(), out = new Map();
  for (const p of pares) {
    if (usadosI.has(p.itemId) || usadosL.has(p.lanc.id + p.situacao)) continue;
    usadosI.add(p.itemId); usadosL.add(p.lanc.id + p.situacao);
    out.set(p.itemId, { lanc: p.lanc, dias: p.dias, comum: p.comum, situacao: p.situacao });
  }
  return out;
};
