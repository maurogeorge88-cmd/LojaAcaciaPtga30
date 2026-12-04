import jsPDF from 'jspdf';

// ═══════════════════════════════════════════════════════════════════════
// Lista de presença da sessão — PDF (retrato, A4)
// Cabeçalho padrão da Loja → dados da sessão (data, horário, grau, tipo) →
// lista única de irmãos (Nome, CIM, Grau, marcador de presença) →
// IRMÃOS VISITANTES (mesmas informações + Loja/Potência/Oriente) →
// assinaturas do Chanceler e do Venerável Mestre.
// ═══════════════════════════════════════════════════════════════════════

const AZUL = [30, 58, 138];
const DOURADO = [201, 168, 76];
const CINZA = [100, 116, 139];
const TEXTO = [30, 41, 59];
const CREME = [248, 244, 232];

const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const cortar = (doc, txt, larg) => {
  let t = String(txt || '');
  if (doc.getTextWidth(t) <= larg) return t;
  while (t.length > 1 && doc.getTextWidth(t + '…') > larg) t = t.slice(0, -1);
  return t + '…';
};

/**
 * @param {Object} p
 * @param {Object} p.sessao      sessoes_presenca (+ graus_sessao, classificacoes_sessao)
 * @param {Array}  p.irmaos      [{ nome, cim, grau, presente }]   já filtrada e em ordem alfabética
 * @param {Array}  p.visitantes  [{ nome, cim, grau, loja, potencia, oriente, autoridade }]
 * @param {Object} p.chanceler   { nome, cargo }
 * @param {Object} p.veneravel   { nome, cargo }
 * @param {Object} p.dadosLoja
 * @param {string} p.logo        data URL, opcional
 */
export const gerarListaPresencaPDF = ({ sessao, irmaos = [], visitantes = [], chanceler = null, veneravel = null, dadosLoja = {}, logo = null }) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const nomeLoja = `ACÁCIA DE PARANATINGA Nº ${dadosLoja?.numero_loja || '30'}`;
  const oriLoja = `${dadosLoja?.cidade || 'Paranatinga'}-${dadosLoja?.estado || 'MT'}`;

  // Desenha texto que contém ∴ (a fonte do PDF não tem o glifo): troca por 3 pontos
  const textoTriPontos = (txt, cx, ty, alinhar = 'center', r = 0.28, lt = 1.7) => {
    const partes = String(txt).split('');
    const total = partes.reduce((t, ch) => t + (ch === '∴' ? lt : doc.getTextWidth(ch)), 0);
    let x = alinhar === 'center' ? cx - total / 2 : cx;
    partes.forEach(ch => {
      if (ch === '∴') {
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

  // Marcador de presença: quadrado, com ✓ desenhado quando presente
  const marcador = (cx, cy, presente) => {
    const s = 3.6;
    doc.setDrawColor(...TEXTO); doc.setLineWidth(0.25);
    doc.rect(cx - s / 2, cy - s / 2, s, s);
    if (presente) {
      doc.setLineWidth(0.55);
      doc.line(cx - 1.2, cy + 0.1, cx - 0.3, cy + 1.1);
      doc.line(cx - 0.3, cy + 1.1, cx + 1.4, cy - 1.2);
    }
  };

  // ── Cabeçalho padrão ──
  let y = 8;
  if (logo) { try { doc.addImage(logo, logo.includes('image/png') ? 'PNG' : 'JPEG', M, y, 24, 24); } catch (e) { /* sem logo */ } }
  {
    const partes = ['AUG', '∴', ' E RESP', '∴', ' LOJA SIMB', '∴', ` ${nomeLoja}`];
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    const lt = 1.9;
    const total = partes.reduce((t, p) => t + (p === '∴' ? lt : doc.getTextWidth(p)), 0);
    let x = (W - total) / 2; const ly = y + 8;
    doc.setTextColor(...AZUL); doc.setFillColor(...AZUL);
    partes.forEach(p => {
      if (p === '∴') {
        const r = 0.32;
        doc.circle(x + lt / 2, ly - 2.6, r, 'F'); doc.circle(x + 0.45, ly - 0.55, r, 'F'); doc.circle(x + lt - 0.45, ly - 0.55, r, 'F');
        x += lt;
      } else { doc.text(p, x, ly); x += doc.getTextWidth(p); }
    });
  }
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
  doc.text('LISTA DE PRESENÇA', W / 2, y, { align: 'center' });
  y += 6;

  // ── Dados da sessão ──
  const dataIso = String(sessao?.data_sessao || '').substring(0, 10);
  const dt = dataIso ? new Date(dataIso + 'T12:00:00') : null;
  const dataTxt = dt ? `${fmtData(dataIso)} (${DIAS[dt.getDay()]})` : '—';
  const horario = sessao?.horario ? String(sessao.horario).substring(0, 5).replace(':', 'h') : '—';
  const grau = sessao?.graus_sessao?.nome || '—';
  const classif = Array.isArray(sessao?.classificacoes_sessao) ? sessao.classificacoes_sessao[0] : sessao?.classificacoes_sessao;
  const tipo = classif?.nome || '—';

  const campos = [['DATA', dataTxt, 1.5], ['HORÁRIO', horario, 0.8], ['GRAU DA SESSÃO', grau, 1.1], ['TIPO DE SESSÃO', tipo, 1.1]];
  const somaF = campos.reduce((a, c) => a + c[2], 0);
  const boxY = y; const boxH = 27;
  doc.setFillColor(...CREME); doc.setDrawColor(...DOURADO); doc.setLineWidth(0.3);
  doc.roundedRect(M, boxY, W - 2 * M, boxH, 2, 2, 'FD');
  let cx = M + 4;
  campos.forEach(([l, v, f]) => {
    const cw = (W - 2 * M - 8) * f / somaF;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...CINZA);
    doc.text(l, cx, boxY + 6);
    doc.setFontSize(10); doc.setTextColor(...TEXTO);
    doc.text(cortar(doc, v, cw - 3), cx, boxY + 11.5);
    cx += cw;
  });
  // totais
  const totPres = irmaos.filter(i => i.presente).length;
  const totAus = irmaos.length - totPres;
  const pct = irmaos.length > 0 ? Math.round((totPres / irmaos.length) * 100) : 0;
  const totais = [['NA LISTA', irmaos.length], ['PRESENTES', totPres], ['AUSENTES', totAus], ['PRESENÇA', `${pct}%`], ['VISITANTES', visitantes.length]];
  const tw = (W - 2 * M) / totais.length;
  totais.forEach(([l, v], i) => {
    const tx = M + i * tw + tw / 2;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...CINZA);
    doc.text(l, tx, boxY + 18, { align: 'center' });
    doc.setFontSize(11); doc.setTextColor(...AZUL);
    doc.text(String(v), tx, boxY + 23.5, { align: 'center' });
  });
  y = boxY + boxH + 7;

  // ── Tabelas ──
  const ROW = 6;
  const limite = H - 16;
  const escala = (cols) => { const s = cols.reduce((a, c) => a + c.w, 0); cols.forEach(c => { c.w = c.w * (W - 2 * M) / s; }); return cols; };

  const tabela = (titulo, cols, linhas, vazio) => {
    const cabecalho = () => {
      doc.setFillColor(...AZUL); doc.rect(M, y, W - 2 * M, 6.5, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255, 255, 255);
      let x = M;
      doc.setFillColor(255, 255, 255);
      cols.forEach(c => {
        if (c.t.includes('∴')) textoTriPontos(c.t, c.c ? x + c.w / 2 : x + 1.5, y + 4.4, c.c ? 'center' : 'left');
        else if (c.c) doc.text(c.t, x + c.w / 2, y + 4.4, { align: 'center' });
        else doc.text(c.t, x + 1.5, y + 4.4);
        x += c.w;
      });
      y += 6.5;
    };
    if (y + 25 > limite) { doc.addPage(); y = 14; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...AZUL);
    doc.text(titulo, M, y); y += 2;
    cabecalho();
    if (!linhas.length) {
      doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA);
      doc.text(vazio, M + 2, y + 5); y += 8;
    }
    linhas.forEach((v, i) => {
      if (y + ROW > limite) { doc.addPage(); y = 14; cabecalho(); }
      if (i % 2 === 1) { doc.setFillColor(246, 247, 250); doc.rect(M, y, W - 2 * M, ROW, 'F'); }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...TEXTO); doc.setFillColor(...TEXTO);
      let x = M;
      cols.forEach((c, k) => {
        if (c.marca) marcador(x + c.w / 2, y + ROW / 2, !!v.presente);
        else if (c.grau) textoTriPontos(abrevGrau(v.cols[k]), x + c.w / 2, y + 4.2);
        else if (c.c) doc.text(cortar(doc, v.cols[k], c.w - 2), x + c.w / 2, y + 4.2, { align: 'center' });
        else doc.text(cortar(doc, v.cols[k], c.w - 3), x + 1.5, y + 4.2);
        x += c.w;
      });
      doc.setDrawColor(228, 231, 238); doc.setLineWidth(0.15); doc.line(M, y + ROW, W - M, y + ROW);
      y += ROW;
    });
  };

  const colsIrmaos = escala([
    { t: 'Nº', w: 8 }, { t: 'Nome', w: 98 }, { t: 'CIM', w: 22 }, { t: 'Grau', w: 22, c: true, grau: true }, { t: 'Presença', w: 24, c: true, marca: true },
  ]);
  tabela('IRMÃOS DA LOJA', colsIrmaos,
    irmaos.map((i, n) => ({ presente: i.presente, cols: [String(n + 1), i.nome, i.cim || '—', i.grau || '—', ''] })),
    'Nenhum irmão na lista.');

  // legenda
  y += 4;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...CINZA);
  doc.text('Legenda:', M, y);
  marcador(M + 17, y - 1, true); doc.text('presente', M + 20.5, y);
  marcador(M + 38, y - 1, false); doc.text('ausente', M + 41.5, y);
  y += 8;

  const colsVis = escala([
    { t: 'Nº', w: 7 }, { t: 'Nome', w: 46 }, { t: 'CIM', w: 14 }, { t: 'Grau', w: 14, c: true, grau: true }, { t: 'Loja - A∴R∴L∴S∴', w: 40 }, { t: 'Potência', w: 14, c: true }, { t: 'Oriente', w: 33 }, { t: 'Presença', w: 17, c: true, marca: true },
  ]);
  tabela('IRMÃOS VISITANTES', colsVis,
    visitantes.map((v, n) => ({ presente: true, cols: [String(n + 1), v.nome + (v.autoridade ? ' *' : ''), v.cim || '—', v.grau || '—', String(v.loja || '—').replace(/^\s*(ARLS|A\.?R\.?L\.?S\.?)\s+/i, ''), v.potencia || '—', v.oriente || '—', ''] })),
    'Nenhum visitante nesta sessão.');
  if (visitantes.some(v => v.autoridade)) {
    y += 3;
    doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(...CINZA);
    doc.text('* Autoridade da Potência', M, y);
  }
  y += 6;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...CINZA);
  doc.text(`Total de presentes: ${totPres + visitantes.length} (${totPres} da Loja e ${visitantes.length} visitante(s))`, M, y);

  // ── Local, data e assinaturas ──
  if (y + 50 > limite) { doc.addPage(); y = 20; }
  y += 14;
  const dataExt = dt ? `${dt.getDate()} de ${MESES[dt.getMonth()]} de ${dt.getFullYear()}` : '';
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...TEXTO);
  doc.text(`${oriLoja}, ${dataExt}.`, W / 2, y, { align: 'center' });
  y += 20;
  const lw = 75;
  [[W * 0.27, chanceler, 'Chanceler'], [W * 0.73, veneravel, 'Venerável Mestre']].forEach(([px, pessoa, cargoPadrao]) => {
    doc.setDrawColor(...TEXTO); doc.setLineWidth(0.3); doc.line(px - lw / 2, y, px + lw / 2, y);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...TEXTO);
    doc.text(cortar(doc, pessoa?.nome || '', lw), px, y + 5, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...CINZA);
    doc.text(cargoPadrao, px, y + 10, { align: 'center' });
  });

  // ── Rodapé ──
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...CINZA);
    doc.text('SysMaçom-MG - Desenvolvedor: Mauro George', M, H - 8);
    doc.text(`Página ${i} de ${n}`, W - M, H - 8, { align: 'right' });
  }
  doc.save(`lista-presenca-${dataIso || 'sessao'}.pdf`);
};
