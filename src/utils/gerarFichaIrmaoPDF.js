import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { supabase } from '../supabaseClient';
import { calcularPresencaIrmao } from './calcularPresencaIrmao';

// ═══════════════════════════════════════════════════════════════════════
// RELATÓRIO GERAL DA VIDA MAÇÔNICA DO IRMÃO (PDF)
// Busca os dados sozinho: gerarFichaIrmaoPDF(irmao) → baixa o arquivo.
// ═══════════════════════════════════════════════════════════════════════

const AZUL = [30, 58, 138];
const DOURADO = [201, 168, 76];
const CINZA = [100, 116, 139];
const TEXTO = [30, 41, 59];
const CREME = [248, 244, 232];
const BORDA = [226, 232, 240];
const VERDE = [22, 163, 74];

const fmtData = (d) => (d ? String(d).substring(0, 10).split('-').reverse().join('/') : '');
const limpar = (t) => String(t == null ? '' : t).replace(/[^ -ÿ]/g, '').replace(/\s{2,}/g, ' ').trim();
const semAcento = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const idadeDe = (d) => {
  if (!d) return null;
  const n = new Date(String(d).substring(0, 10) + 'T12:00:00'); const h = new Date();
  let i = h.getFullYear() - n.getFullYear();
  if (h.getMonth() < n.getMonth() || (h.getMonth() === n.getMonth() && h.getDate() < n.getDate())) i--;
  return i;
};
const tempoDe = (d) => {
  if (!d) return '';
  const n = new Date(String(d).substring(0, 10) + 'T12:00:00'); const h = new Date();
  let meses = (h.getFullYear() - n.getFullYear()) * 12 + (h.getMonth() - n.getMonth());
  if (h.getDate() < n.getDate()) meses--;
  const a = Math.floor(meses / 12); const m = meses % 12;
  return [a ? `${a} ${a === 1 ? 'ano' : 'anos'}` : '', m ? `${m} ${m === 1 ? 'mês' : 'meses'}` : ''].filter(Boolean).join(' e ') || 'menos de 1 mês';
};

// Mascara documentos deixando só o miolo visível (ex.: 123.456.789-09 → ***.456.789-**)
const mascarar = (valor, tipo) => {
  const dig = String(valor || '').replace(/[^0-9a-zA-Z]/g, '');
  if (!dig) return '';
  if (tipo === 'cpf' && dig.length === 11) return `***.${dig.slice(3, 6)}.${dig.slice(6, 9)}-**`;
  const t = Math.max(1, Math.floor(dig.length / 3));
  return '*'.repeat(t) + dig.slice(t, dig.length - t) + '*'.repeat(t);
};

const grauAtual = (i) => (i.mestre_instalado ? 'Mestre Instalado' : i.data_exaltacao ? 'Mestre Maçom' : i.data_elevacao ? 'Companheiro Maçom' : 'Aprendiz Maçom');

const ROTULO_SIT = { licenca: 'Licença', licenciado: 'Licença', desligado: 'Quite Placet', ex_oficio: 'Ex-Ofício', suspenso: 'Suspenso', irregular: 'Irregular', falecido: 'Falecimento', excluido: 'Exclusão' };
const rotuloSit = (t) => ROTULO_SIT[semAcento(t).replace(/[-\s]/g, '_')] || limpar(t);

const urlParaDataUrl = async (url, jpeg = false) => {
  const rsp = await fetch(url); const blob = await rsp.blob();
  const bruto = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  if (!jpeg) return bruto;
  // converte qualquer formato (webp etc.) para JPEG, que o PDF aceita
  return await new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); res({ url: c.toDataURL('image/jpeg', 0.9), w: img.width, h: img.height }); };
    img.onerror = rej; img.src = bruto;
  });
};

const tentar = async (fn, padrao) => { try { const r = await fn(); return r ?? padrao; } catch (e) { return padrao; } };

export const gerarFichaIrmaoPDF = async (irmaoBase) => {
  // ── Dados ──
  const id = irmaoBase.id;
  const irmao = (await tentar(async () => (await supabase.from('irmaos').select('*').eq('id', id).single()).data, null)) || irmaoBase;
  const loja = await tentar(async () => (await supabase.from('dados_loja').select('*').limit(1).maybeSingle()).data, {});
  const logo = loja?.logo_url ? await tentar(() => urlParaDataUrl(loja.logo_url), null) : null;
  const foto = irmao.foto_url ? await tentar(() => urlParaDataUrl(irmao.foto_url, true), null) : null;

  const [esposa, pais, filhos, cargosHist, corpo, trabalhos, altos, grausCad, comendas, situacoes] = await Promise.all([
    tentar(async () => (await supabase.from('esposas').select('*').eq('irmao_id', id).maybeSingle()).data, null),
    tentar(async () => (await supabase.from('pais').select('*').eq('irmao_id', id)).data, []),
    tentar(async () => (await supabase.from('filhos').select('*').eq('irmao_id', id).order('data_nascimento', { ascending: true })).data, []),
    tentar(async () => (await supabase.from('historico_cargos').select('*').eq('irmao_id', id)).data, []),
    tentar(async () => (await supabase.from('corpo_administrativo').select('cargo, ano_exercicio').eq('irmao_id', id)).data, []),
    tentar(async () => (await supabase.from('instrucoes_trabalhos_irmao').select('*').eq('irmao_id', id).order('data_instrucao', { ascending: false })).data, []),
    tentar(async () => (await supabase.from('vida_maconica').select('*, grau:graus_maconicos(*)').eq('irmao_id', id)).data, []),
    tentar(async () => (await supabase.from('graus_maconicos').select('*').eq('ativo', true)).data, []),
    tentar(async () => (await supabase.from('irmaos_comendas').select('data_entrega, ano_referencia, concedida_por, observacoes, classificacao, comendas(nome)').eq('irmao_id', id).order('data_entrega', { ascending: false })).data, []),
    tentar(async () => (await supabase.from('historico_situacoes').select('*').eq('membro_id', id).order('data_inicio', { ascending: false })).data, []),
  ]);
  const pres = await tentar(() => calcularPresencaIrmao({ irmao, inicio: '1900-01-01', fim: null }), null);

  // ── PDF ──
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 14;
  const nomeLoja = `ACÁCIA DE PARANATINGA Nº ${loja?.numero_loja || '30'}`;

  const triPontos = (cx, ty, r = 0.32) => { doc.circle(cx, ty - 2.6, r, 'F'); doc.circle(cx - 1.45, ty - 0.55, r, 'F'); doc.circle(cx + 1.45, ty - 0.55, r, 'F'); };

  let y = 8;
  if (logo) { try { doc.addImage(logo, logo.includes('image/png') ? 'PNG' : 'JPEG', (W - 24) / 2, y, 24, 24); } catch (e) { /* sem logo */ } }
  y += 29;
  {
    const partes = ['AUG', '∴', ' E RESP', '∴', ' LOJA SIMB', '∴', ` ${nomeLoja}`];
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    const lt = 1.9;
    const total = partes.reduce((t, p) => t + (p === '∴' ? lt : doc.getTextWidth(p)), 0);
    let x = (W - total) / 2;
    doc.setTextColor(...AZUL); doc.setFillColor(...AZUL);
    partes.forEach(p => {
      if (p === '∴') { const r = 0.32; doc.circle(x + lt / 2, y - 2.6, r, 'F'); doc.circle(x + 0.45, y - 0.55, r, 'F'); doc.circle(x + lt - 0.45, y - 0.55, r, 'F'); x += lt; }
      else { doc.text(p, x, y); x += doc.getTextWidth(p); }
    });
  }
  y += 5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...TEXTO);
  doc.text(`Fundada em ${loja?.data_fundacao ? fmtData(loja.data_fundacao) : '20/12/1997'}`, W / 2, y, { align: 'center' });
  y += 4.5; doc.setFontSize(8.5); doc.setTextColor(...CINZA);
  doc.text('Sob os auspícios da Sereníssima Grande Loja Maçônica do Estado de Mato Grosso', W / 2, y, { align: 'center' });
  y += 4;
  doc.text([loja?.endereco, [loja?.cidade || 'Paranatinga', loja?.estado || 'MT'].join('/')].filter(Boolean).join(' — '), W / 2, y, { align: 'center' });
  y += 4;
  doc.setDrawColor(...DOURADO); doc.setLineWidth(0.8); doc.line(M, y, W - M, y); doc.setLineWidth(0.2); doc.line(M, y + 1.2, W - M, y + 1.2);
  y += 8.5;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...AZUL);
  doc.text('RELATÓRIO GERAL DA VIDA MAÇÔNICA DO IRMÃO', W / 2, y, { align: 'center' });
  y += 5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...CINZA);
  doc.text(`Gerado em ${new Date().toLocaleDateString('pt-BR')}`, W / 2, y, { align: 'center' });
  y += 6;

  const garantir = (h) => { if (y + h > H - 16) { doc.addPage(); y = 16; } };
  const secao = (titulo) => {
    garantir(26);
    doc.setFillColor(...AZUL); doc.rect(M, y, W - 2 * M, 6.3, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(255, 255, 255);
    doc.text(titulo.toUpperCase(), M + 3, y + 4.4);
    y += 8.3;
  };
  const baseTabela = () => ({
    margin: { left: M, right: M, bottom: 16 }, theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 1.6, lineColor: BORDA, lineWidth: 0.15, textColor: TEXTO, overflow: 'linebreak' },
    headStyles: { fillColor: [238, 242, 255], textColor: AZUL, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] }, rowPageBreak: 'avoid',
  });
  const tabela = (head, body, colunas = {}) => {
    doc.autoTable({ ...baseTabela(), startY: y, head: [head], body, columnStyles: colunas });
    y = doc.lastAutoTable.finalY + 6;
  };
  // grade de campos rótulo/valor
  const campos = (lista, cols = 3) => {
    const cw = (W - 2 * M) / cols;
    lista.forEach((c, i) => {
      if (i % cols === 0) garantir(11);
      const col = i % cols; const x = M + col * cw + 1;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...CINZA);
      doc.text(String(c[0]).toUpperCase(), x, y + 3);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...TEXTO);
      let v = limpar(c[1]) || '—';
      while (v.length > 1 && doc.getTextWidth(v) > cw - 3) v = v.slice(0, -1);
      doc.text(v, x, y + 7.2);
      if (col === cols - 1 || i === lista.length - 1) y += 10.5;
    });
    y += 1;
  };

  // ── Identificação (foto + resumo) ──
  const boxH = 38;
  doc.setFillColor(...CREME); doc.setDrawColor(...DOURADO); doc.setLineWidth(0.3);
  doc.roundedRect(M, y, W - 2 * M, boxH, 2, 2, 'FD');
  const fx = M + 4, fy = y + 4, fw = 24, fh = 30;
  doc.setFillColor(226, 232, 240); doc.rect(fx, fy, fw, fh, 'F');
  if (foto?.url) {
    try {
      const esc = Math.max(fw / foto.w, fh / foto.h);
      // recorte centralizado (cobre o quadro 3x4)
      const cv = document.createElement('canvas'); cv.width = Math.round(fw * 12); cv.height = Math.round(fh * 12);
      const im = await new Promise((res, rej) => { const i2 = new Image(); i2.onload = () => res(i2); i2.onerror = rej; i2.src = foto.url; });
      const sx = Math.max(0, (foto.w - fw / esc) / 2), sy = Math.max(0, (foto.h - fh / esc) / 2);
      cv.getContext('2d').drawImage(im, sx, sy, fw / esc, fh / esc, 0, 0, cv.width, cv.height);
      doc.addImage(cv.toDataURL('image/jpeg', 0.9), 'JPEG', fx, fy, fw, fh);
    } catch (e) { /* mantém o quadro vazio */ }
  } else {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...CINZA);
    doc.text('SEM FOTO', fx + fw / 2, fy + fh / 2, { align: 'center' });
  }
  doc.setDrawColor(...BORDA); doc.rect(fx, fy, fw, fh);
  const tx = fx + fw + 6;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...TEXTO);
  doc.text(limpar(irmao.nome), tx, y + 10);
  const sit = String(irmao.situacao || 'regular').replace(/_/g, '-');
  const resumo = [['CIM', irmao.cim || '—'], ['Grau atual', grauAtual(irmao)], ['Situação', sit.charAt(0).toUpperCase() + sit.slice(1)], ['Tempo de Maçonaria', tempoDe(irmao.data_iniciacao) || '—']];
  const rw = (W - M - 4 - tx) / 2;
  resumo.forEach(([l, v], i) => {
    const x = tx + (i % 2) * rw; const yy = y + 17 + Math.floor(i / 2) * 10;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...CINZA); doc.text(l.toUpperCase(), x, yy);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...TEXTO); doc.text(limpar(v), x, yy + 4.3);
  });
  y += boxH + 6;

  // ── Dados pessoais ──
  secao('Dados pessoais');
  const idade = idadeDe(irmao.data_nascimento);
  campos([
    ['Nascimento', irmao.data_nascimento ? `${fmtData(irmao.data_nascimento)}${idade != null ? ` (${idade} anos)` : ''}` : ''],
    ['CPF', mascarar(irmao.cpf, 'cpf')], ['RG', mascarar(irmao.rg, 'rg')],
    ['Estado civil', irmao.estado_civil ? irmao.estado_civil.charAt(0).toUpperCase() + irmao.estado_civil.slice(1) : ''],
    ['Profissão', irmao.profissao], ['Escolaridade', irmao.escolaridade],
    ['Telefone', irmao.telefone], ['E-mail', irmao.email], ['Naturalidade', irmao.naturalidade],
    ['Endereço', [irmao.endereco, irmao.numero].filter(Boolean).join(', ')], ['Bairro', irmao.bairro], ['Cidade / UF', [irmao.cidade, irmao.estado].filter(Boolean).join(' / ')],
  ]);

  // ── Dados maçônicos ──
  secao('Dados maçônicos');
  campos([
    ['Iniciação', fmtData(irmao.data_iniciacao)], ['Elevação', fmtData(irmao.data_elevacao)], ['Exaltação', fmtData(irmao.data_exaltacao)],
    ['Instalação', fmtData(irmao.data_instalacao)], ['Ingresso na Loja', fmtData(irmao.data_ingresso_loja)], ['Loja de origem', irmao.loja_origem],
    ['Oriente', irmao.oriente], ['Grande Oriente', irmao.grande_oriente], ['Origem DeMolay/Lowton', irmao.oriundo_demolay_lowton ? 'Sim' : 'Não'],
  ]);

  // ── Família ──
  const fam = [];
  if (esposa?.nome) fam.push(['Cônjuge', esposa.nome, fmtData(esposa.data_nascimento), idadeDe(esposa.data_nascimento) ?? '', esposa.data_casamento ? `Casamento: ${fmtData(esposa.data_casamento)}` : '']);
  ['pai', 'mae'].forEach(t => {
    const p = (pais || []).find(x => x.tipo === t);
    if (p?.nome) fam.push([t === 'pai' ? 'Pai' : 'Mãe', p.nome, fmtData(p.data_nascimento), p.falecido ? '' : (idadeDe(p.data_nascimento) ?? ''), p.falecido ? `Falecid${t === 'pai' ? 'o' : 'a'}${p.data_obito ? ' em ' + fmtData(p.data_obito) : ''}` : '']);
  });
  (filhos || []).forEach(f => {
    const vinc = f.tipo_vinculo && f.tipo_vinculo !== 'filho' ? f.tipo_vinculo.charAt(0).toUpperCase() + f.tipo_vinculo.slice(1) : (f.sexo === 'F' ? 'Filha' : 'Filho');
    fam.push([vinc, f.nome, fmtData(f.data_nascimento), f.vivo === false ? '' : (idadeDe(f.data_nascimento) ?? ''), f.vivo === false ? `Falecido${f.data_obito ? ' em ' + fmtData(f.data_obito) : ''}` : '']);
  });
  secao('Família');
  if (fam.length) tabela(['Parentesco', 'Nome', 'Nascimento', 'Idade', 'Observação'], fam.map(r => r.map(limpar)), { 0: { cellWidth: 24 }, 2: { cellWidth: 24, halign: 'center' }, 3: { cellWidth: 14, halign: 'center' } });
  else { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA); doc.text('Nenhum familiar cadastrado.', M + 1, y + 3); y += 9; }

  // ── Presença por grau ──
  secao('Presença por grau — todo o período na Loja');
  if (pres && pres.validas?.length) {
    const nomes = { 1: 'Aprendiz', 2: 'Companheiro', 3: 'Mestre' };
    const acc = { 1: { t: 0, p: 0, j: 0 }, 2: { t: 0, p: 0, j: 0 }, 3: { t: 0, p: 0, j: 0 } };
    pres.validas.forEach(s => {
      let g = s.grau_sessao_id || 1; if (g === 4) g = 1; if (!acc[g]) g = 1;
      const r = pres.registros[s.id]; acc[g].t++;
      if (r?.presente) acc[g].p++; else if (r?.justificativa) acc[g].j++;
    });
    const linhas = [1, 2, 3].filter(g => acc[g].t > 0).map(g => [nomes[g], acc[g].t, acc[g].p, acc[g].j, acc[g].t - acc[g].p - acc[g].j, `${Math.round((acc[g].p / acc[g].t) * 100)}%`]);
    const st = pres.stats;
    linhas.push(['TOTAL', st.total, st.presencas, st.justificadas, st.ausencias, `${st.taxa}%`]);
    doc.autoTable({
      ...baseTabela(), startY: y, head: [['Grau da sessão', 'Sessões válidas', 'Presenças', 'Justificadas', 'Ausências', 'Presença']], body: linhas,
      columnStyles: { 1: { halign: 'center' }, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'center' }, 5: { halign: 'center', fontStyle: 'bold' } },
      didParseCell: (d) => { if (d.section === 'body' && d.row.index === linhas.length - 1) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [241, 245, 249]; } },
    });
    y = doc.lastAutoTable.finalY + 2;
    doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(...CINZA);
    doc.text('Considera apenas sessões com registro, após o ingresso, no grau do irmão na data e fora de situações bloqueadoras. Licença não conta como falta.', M, y + 2);
    y += 8;
  } else { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA); doc.text('Sem registros de presença no período.', M + 1, y + 3); y += 9; }

  // ── Cargos ──
  const mapaCargos = {};
  const addCargo = (ano, cargo) => { if (!ano || !cargo) return; const c = limpar(cargo); const k = `${ano}|${semAcento(c)}`; mapaCargos[k] = { ano: String(ano), cargo: c }; };
  (cargosHist || []).forEach(c => addCargo(c.ano, c.cargo));
  (corpo || []).forEach(c => addCargo(c.ano_exercicio, c.cargo));
  const porAno = {};
  Object.values(mapaCargos).forEach(c => { (porAno[c.ano] = porAno[c.ano] || []).push(c.cargo); });
  secao('Cargos exercidos');
  const anos = Object.keys(porAno).sort((a, b) => b - a);
  if (anos.length) tabela(['Ano', 'Cargo(s)'], anos.map(a => [a, porAno[a].join(', ')]), { 0: { cellWidth: 24, halign: 'center' } });
  else { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA); doc.text('Nenhum cargo registrado.', M + 1, y + 3); y += 9; }

  // ── Peças de arquitetura / instruções ──
  secao('Peças de arquitetura e instruções apresentadas');
  if ((trabalhos || []).length) {
    tabela(['Data', 'Grau', 'Instrução', 'Tema'],
      trabalhos.map(t => [fmtData(t.data_apresentacao || t.data_instrucao), limpar(t.grau), limpar(t.numero_instrucao), limpar(t.tema)]),
      { 0: { cellWidth: 22, halign: 'center' }, 1: { cellWidth: 26 }, 2: { cellWidth: 38 } });
  } else { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA); doc.text('Nenhum trabalho registrado.', M + 1, y + 3); y += 9; }

  // ── Vida maçônica: altos graus agrupados ──
  secao('Vida maçônica — altos graus');
  if ((altos || []).length) {
    const porRito = {};
    altos.filter(a => a.grau).forEach(a => { (porRito[a.grau.rito] = porRito[a.grau.rito] || []).push(a); });
    const linhas = [];
    Object.keys(porRito).sort().forEach(rito => {
      const conq = porRito[rito];
      const todos = (grausCad || []).filter(g => g.rito === rito);
      const grupos = {}; const avulsos = [];
      conq.forEach(c => { if (c.grau.grupo) (grupos[c.grau.grupo] = grupos[c.grau.grupo] || []).push(c); else avulsos.push(c); });
      const ultimo = (lista) => lista.slice().sort((a, b) => b.grau.numero_grau - a.grau.numero_grau)[0];
      const textoUltimo = (c) => `${c.grau.numero_grau}º — ${limpar(c.grau.nome_grau)}${c.data_conquista ? `, ${fmtData(c.data_conquista)}` : ''}`;
      Object.keys(grupos).sort((a, b) => Math.min(...grupos[a].map(x => x.grau.numero_grau)) - Math.min(...grupos[b].map(x => x.grau.numero_grau))).forEach(nome => {
        const doGrupo = todos.filter(g => g.grupo === nome);
        const nums = doGrupo.map(g => g.numero_grau);
        const faixa = nums.length ? ` (${Math.min(...nums)}º ao ${Math.max(...nums)}º)` : '';
        const total = Math.max(doGrupo.length, grupos[nome].length);
        const completo = grupos[nome].length >= total;
        linhas.push([limpar(rito), limpar(nome) + faixa, completo ? 'Completo' : `${grupos[nome].length} de ${total} graus`, textoUltimo(ultimo(grupos[nome]))]);
      });
      avulsos.sort((a, b) => a.grau.numero_grau - b.grau.numero_grau).forEach(c => {
        linhas.push([limpar(rito), `${c.grau.numero_grau}º — ${limpar(c.grau.nome_grau)}`, 'Conquistado', c.data_conquista ? fmtData(c.data_conquista) : '']);
      });
    });
    doc.autoTable({
      ...baseTabela(), startY: y, head: [['Rito', 'Grupo de graus', 'Situação', 'Último grau / data']], body: linhas,
      columnStyles: { 0: { cellWidth: 20 }, 2: { cellWidth: 30, halign: 'center', fontStyle: 'bold' } },
      didParseCell: (d) => { if (d.section === 'body' && d.column.index === 2 && d.cell.raw === 'Completo') d.cell.styles.textColor = VERDE; },
    });
    y = doc.lastAutoTable.finalY + 6;
  } else { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA); doc.text('Nenhum alto grau registrado.', M + 1, y + 3); y += 9; }

  // ── Comendas ──
  secao('Comendas recebidas');
  const comOk = (comendas || []).filter(c => c.concedida_por !== 'nao_entregue' && c.comendas);
  if (comOk.length) {
    tabela(['Comenda', 'Entrega', 'Classificação / observação'],
      comOk.map(c => [`${limpar(c.comendas.nome)}${c.ano_referencia ? ` (${c.ano_referencia})` : ''}`, fmtData(c.data_entrega), [limpar(c.classificacao), limpar(c.observacoes)].filter(Boolean).join(' — ')]),
      { 1: { cellWidth: 24, halign: 'center' } });
  } else { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA); doc.text('Nenhuma comenda registrada.', M + 1, y + 3); y += 9; }

  // ── Situações ──
  secao('Situações (histórico)');
  if ((situacoes || []).length) {
    const stRot = { ativa: 'Em vigor', vencida: 'Encerrada', cancelada: 'Cancelada' };
    tabela(['Tipo', 'Início', 'Fim', 'Status', 'Motivo'],
      situacoes.map(s => [rotuloSit(s.tipo_situacao), fmtData(s.data_inicio), fmtData(s.data_fim) || '—', stRot[s.status] || limpar(s.status), limpar(s.motivo || s.destino_transferencia)]),
      { 1: { cellWidth: 22, halign: 'center' }, 2: { cellWidth: 22, halign: 'center' }, 3: { cellWidth: 22, halign: 'center' } });
  } else { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...CINZA); doc.text('Sem registros de situação. Irmão regular.', M + 1, y + 3); y += 9; }

  // ── Rodapé ──
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BORDA); doc.setLineWidth(0.2); doc.line(M, H - 12, W - M, H - 12);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...CINZA);
    doc.text('SysMaçom-MG - Desenvolvedor: Mauro George', M, H - 8);
    doc.text(`Página ${i} de ${n}`, W - M, H - 8, { align: 'right' });
  }
  doc.save(`Ficha_${limpar(irmao.nome).replace(/\s+/g, '_')}_${irmao.cim || ''}.pdf`);
};
