import jsPDF from 'jspdf';

// ════════════════════════════════════════════════════════════════════════
// Relatório final de presença da sessão — PDF (retrato, A4)
// Cabeçalho padrão da Loja → dados da sessão → lista de presentes
// (Nome, CIM, Grau, Loja, Oriente) → ausências.
// ════════════════════════════════════════════════════════════════════════

const AZUL = [30, 58, 138];
const DOURADO = [201, 168, 76];
const CINZA = [100, 116, 139];
const TEXTO = [30, 41, 59];
const CREME = [248, 244, 232];

const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const linhaLoja = (doc, nomeLoja, y, W) => {
  const partes = ['AUG', '∴', ' E RESP', '∴', ' LOJA SIMB', '∴', ` ${nomeLoja}`];
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
  const lt = 1.9;
  const total = partes.reduce((t, p) => t + (p === '∴' ? lt : doc.getTextWidth(p)), 0);
  let x = (W - total) / 2;
  doc.setTextColor(...AZUL); doc.setFillColor(...AZUL);
  partes.forEach(p => {
    if (p === '∴') {
      const r = 0.32;
      doc.circle(x + lt / 2, y - 2.6, r, 'F');
      doc.circle(x + 0.45, y - 0.55, r, 'F');
      doc.circle(x + lt - 0.45, y - 0.55, r, 'F');
      x += lt;
    } else { doc.text(p, x, y); x += doc.getTextWidth(p); }
  });
};

const cortar = (doc, txt, larg) => {
  let t = String(txt || '');
  if (doc.getTextWidth(t) <= larg) return t;
  while (t.length > 1 && doc.getTextWidth(t + '…') > larg) t = t.slice(0, -1);
  return t + '…';
};

/**
 * @param {Object} p
 * @param {Object} p.sessao      sessoes_presenca (+ graus_sessao, classificacoes_sessao)
 * @param {Array}  p.presentes   [{ nome, cim, grau }]                 irmãos do quadro presentes
 * @param {Array}  p.ausentes    [{ nome, situacao }]                  situacao: texto (Licenciado / Justificada: ... / Sem justificativa)
 * @param {Array}  p.visitantes  [{ nome, cim, grau, loja, oriente, autoridade }]
 * @param {number} p.elegiveis
 * @param {Object} p.chanceler   { nome, cargo } para a assinatura
 * @param {Object} p.dadosLoja
 * @param {string} p.logo        data URL, opcional
 */
export const gerarPresencaSessaoPDF = ({ sessao, presentes = [], ausentes = [], visitantes = [], elegiveis = 0, chanceler = null, dadosLoja = {}, logo = null }) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const nomeLoja = `ACÁCIA DE PARANATINGA Nº ${dadosLoja?.numero_loja || '30'}`;
  const nomeLojaLinha = `ARLS Acácia de Paranatinga nº ${dadosLoja?.numero_loja || '30'}`;
  const oriLoja = `${dadosLoja?.cidade || 'Paranatinga'}-${dadosLoja?.estado || 'MT'}`;

  // ── Cabeçalho padrão ──
  let y = 8;
  if (logo) { try { doc.addImage(logo, logo.includes('image/png') ? 'PNG' : 'JPEG', M, y, 24, 24); } catch (e) { /* sem logo */ } }
  linhaLoja(doc, nomeLoja, y + 8, W);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...TEXTO);
  doc.text(`Fundada em ${dadosLoja?.data_fundacao ? fmtData(dadosLoja.data_fundacao) : '20/12/1997'}`, W / 2, y + 13.5, { align: 'center' });
  doc.setFontSize(8.5); doc.setTextColor(...CINZA);
  doc.text('Sob os auspícios da Sereníssima Grande Loja Maçônica do Estado de Mato Grosso', W / 2, y + 18.5, { align: 'center' });
  const end = [dadosLoja?.endereco, [dadosLoja?.cidade || 'Paranatinga', dadosLoja?.estado || 'MT'].join('/')].filter(Boolean).join(' — ');
  doc.text(end, W / 2, y + 23, { align: 'center' });
  y += 28;
  doc.setDrawColor(...DOURADO); doc.setLineWidth(0.8); doc.line(M, y, W - M, y);
  doc.setLineWidth(0.2); doc.line(M, y + 1.2, W - M, y + 1.2);

  y += 9;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...AZUL);
  doc.text('RELATÓRIO DE PRESENÇA DA SESSÃO', W / 2, y, { align: 'center' });
  y += 6;

  // ── Dados da sessão ──
  const dataIso = String(sessao?.data_sessao || '').substring(0, 10);
  const dt = dataIso ? new Date(dataIso + 'T12:00:00') : null;
  const dataTxt = dt ? `${fmtData(dataIso)} (${DIAS[dt.getDay()]})` : '—';
  const grau = sessao?.graus_sessao?.nome || '—';
  const tipo = sessao?.classificacoes_sessao?.nome || '—';
  const obs = String(sessao?.observacoes || '').trim();

  const campos = [
    ['DATA', dataTxt],
    ['GRAU DA SESSÃO', grau],
    ['TIPO DE SESSÃO', tipo],
  ];
  const boxY = y;
  doc.setFillColor(...CREME); doc.setDrawColor(...DOURADO); doc.setLineWidth(0.3);
  const linhasObs = obs ? doc.splitTextToSize(obs, W - 2 * M - 8) : [];
  const boxH = 6 + 11 + (linhasObs.length ? 5 + linhasObs.length * 4.2 : 0) + 12;
  doc.roundedRect(M, boxY, W - 2 * M, boxH, 2, 2, 'FD');
  const cw = (W - 2 * M) / 3;
  campos.forEach(([l, v], i) => {
    const cx = M + 4 + i * cw;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...CINZA);
    doc.text(l, cx, boxY + 6);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...TEXTO);
    doc.text(cortar(doc, v, cw - 6), cx, boxY + 11.5);
  });
  let by = boxY + 17;
  if (linhasObs.length) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...CINZA);
    doc.text('OBSERVAÇÕES', M + 4, by);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...TEXTO);
    doc.text(linhasObs, M + 4, by + 4.5);
    by += 5 + linhasObs.length * 4.2;
  }
  // totais
  const totPres = presentes.length;
  const pct = elegiveis > 0 ? Math.round((totPres / elegiveis) * 100) : 0;
  const totais = [['ELEGÍVEIS', elegiveis], ['PRESENTES', totPres], ['PRESENÇA', `${pct}%`], ['AUSENTES', ausentes.length], ['VISITANTES', visitantes.length]];
  const tw = (W - 2 * M) / totais.length;
  totais.forEach(([l, v], i) => {
    const cx = M + i * tw + tw / 2;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...CINZA);
    doc.text(l, cx, by + 1, { align: 'center' });
    doc.setFontSize(11); doc.setTextColor(...AZUL);
    doc.text(String(v), cx, by + 6.5, { align: 'center' });
  });
  y = boxY + boxH + 7;

  // ── Tabelas ──
  const COLS = [
    { t: 'Nº', w: 6 }, { t: 'Nome', w: 46 }, { t: 'CIM', w: 11 }, { t: 'Grau', w: 13, c: true }, { t: 'Loja', w: 56 }, { t: 'Potência', w: 15, p: true }, { t: 'Oriente', w: 33 },
  ];
  const soma = COLS.reduce((a, c) => a + c.w, 0);
  COLS.forEach(c => { c.w = c.w * (W - 2 * M) / soma; });
  const ROW = 6;
  const limite = H - 16;

  // Texto com ∴ (a fonte do PDF não tem o glifo): desenha os 3 pontos
  const textoTriPontos = (txt, cx, ty) => {
    const partes = txt.split('');
    const lt = 1.7;
    const total = partes.reduce((t, ch) => t + (ch === '∴' ? lt : doc.getTextWidth(ch)), 0);
    let x = cx - total / 2;
    partes.forEach(ch => {
      if (ch === '∴') {
        const r = 0.28;
        doc.circle(x + lt / 2, ty - 2.3, r, 'F');
        doc.circle(x + 0.4, ty - 0.5, r, 'F');
        doc.circle(x + lt - 0.4, ty - 0.5, r, 'F');
        x += lt;
      } else { doc.text(ch, x, ty); x += doc.getTextWidth(ch); }
    });
  };
  const abrevGrau = (g) => {
    const t = String(g || '').toLowerCase();
    if (t.includes('mestre')) return 'M∴M∴';
    if (t.includes('companheiro')) return 'C∴M∴';
    if (t.includes('aprendiz')) return 'A∴M∴';
    return '—';
  };

  const cabecalhoColunas = () => {
    doc.setFillColor(...AZUL); doc.rect(M, y, W - 2 * M, 6.5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255, 255, 255);
    let x = M;
    COLS.forEach(c => { (c.c || c.p) ? doc.text(c.t, x + c.w / 2, y + 4.4, { align: 'center' }) : doc.text(c.t, x + 1.5, y + 4.4); x += c.w; });
    y += 6.5;
  };
  const linha = (vals, zebra) => {
    if (y + ROW > limite) { doc.addPage(); y = 14; cabecalhoColunas(); }
    if (zebra) { doc.setFillColor(246, 247, 250); doc.rect(M, y, W - 2 * M, ROW, 'F'); }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...TEXTO); doc.setFillColor(...TEXTO);
    let x = M;
    COLS.forEach((c, k) => {
      if (c.c) textoTriPontos(abrevGrau(vals[k]), x + c.w / 2, y + 4.2);
      else if (c.p) doc.text(cortar(doc, vals[k], c.w - 2), x + c.w / 2, y + 4.2, { align: 'center' });
      else doc.text(cortar(doc, vals[k], c.w - 3), x + 1.5, y + 4.2);
      x += c.w;
    });
    doc.setDrawColor(228, 231, 238); doc.setLineWidth(0.15); doc.line(M, y + ROW, W - M, y + ROW);
    y += ROW;
  };
  const tabela = (titulo, linhas, vazio) => {
    if (y + 25 > limite) { doc.addPage(); y = 14; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...AZUL);
    doc.text(titulo, M, y); y += 2;
    cabecalhoColunas();
    if (!linhas.length) {
      doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA);
      doc.text(vazio, M + 2, y + 5); y += 8;
    }
    linhas.forEach((v, i) => linha([String(i + 1), ...v], i % 2 === 1));
  };

  tabela('IRMÃOS PRESENTES (QUADRO DA LOJA)',
    presentes.map(p => [p.nome, p.cim || '—', p.grau || '—', nomeLojaLinha, 'GLEMT', oriLoja]),
    'Nenhuma presença registrada.');
  y += 8;
  tabela('VISITANTES',
    visitantes.map(v => [v.nome + (v.autoridade ? ' *' : ''), v.cim || '—', v.grau || '—', v.loja || '—', v.potencia || '—', v.oriente || '—']),
    'Nenhum visitante nesta sessão.');
  if (visitantes.some(v => v.autoridade)) {
    y += 3;
    doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(...CINZA);
    doc.text('* Autoridade da Potência', M, y);
  }
  y += 6;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...CINZA);
  doc.text(`Total de presentes: ${totPres + visitantes.length} (${totPres} do quadro e ${visitantes.length} visitante(s))`, M, y);

  // ── Local, data e assinatura do Chanceler ──
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  if (y + 45 > limite) { doc.addPage(); y = 20; }
  y += 14;
  const dataExt = dt ? `${dt.getDate()} de ${MESES[dt.getMonth()]} de ${dt.getFullYear()}` : '';
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...TEXTO);
  doc.text(`${oriLoja}, ${dataExt}.`, W / 2, y, { align: 'center' });
  y += 20;
  const lw = 80;
  doc.setDrawColor(...TEXTO); doc.setLineWidth(0.3); doc.line(W / 2 - lw / 2, y, W / 2 + lw / 2, y);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.text(chanceler?.nome || '', W / 2, y + 5, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...CINZA);
  doc.text(chanceler?.cargo || 'Chanceler', W / 2, y + 10, { align: 'center' });

  // ── Rodapé ──
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...CINZA);
    doc.text(`Página ${i} de ${n}`, W - M, H - 8, { align: 'right' });
  }
  doc.save(`presenca-sessao-${dataIso || 'sessao'}.pdf`);
};
