import { jsPDF } from 'jspdf';

// ════════════════════════════════════════════════════════════════════════
// Ajustes globais de PDF (valem para TODOS os relatórios do sistema):
//  1) Abrir em NOVA ABA em vez de baixar direto (evita o conflito com o Acrobat
//     quando o "Salvar como" está ligado). Se a aba for bloqueada, baixa normal.
//  2) Rodapé "SysMaçom-MG - Desenvolvedor: Mauro George" em todas as páginas,
//     quando o próprio relatório ainda não o desenhou (sem duplicar).
// ════════════════════════════════════════════════════════════════════════

const RODAPE_DEV = 'SysMaçom-MG - Desenvolvedor: Mauro George';
const MARCA = 'Desenvolvedor: Mauro George';

let instalado = false;

const carimbarRodape = (doc) => {
  try {
    // o relatório já desenhou o rodapé do desenvolvedor? então não duplica
    const jaTem = (doc.internal.pages || []).some(pg => Array.isArray(pg) && pg.join('').includes(MARCA));
    if (jaTem) return;
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const total = doc.internal.getNumberOfPages();
    const fonteAnterior = doc.getFont();
    const tamAnterior = doc.getFontSize();
    const corAnterior = doc.getTextColor();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(148, 163, 184);
      doc.text(RODAPE_DEV, W > 250 ? 12 : 10, H - 4.2);
    }
    doc.setPage(total);
    doc.setFont(fonteAnterior.fontName, fonteAnterior.fontStyle);
    doc.setFontSize(tamAnterior);
    doc.setTextColor(corAnterior);
  } catch (e) { /* nunca impede a geração do PDF */ }
};

const baixarDireto = (doc, nome) => {
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = /\.pdf$/i.test(nome) ? nome : nome + '.pdf';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1500);
};


// ═══════════════════════════════════════════════════════════════════════
// Pasta de relatórios lembrada neste computador (Chrome/Edge).
//  • 1ª vez: escolhe a pasta e ela fica guardada.
//  • Nas próximas gerações: pergunta "manter esta pasta?" (ou trocar).
//  • Vários PDFs em sequência (lote) = uma só pergunta; os demais gravam direto.
// ═══════════════════════════════════════════════════════════════════════
const SERIE_MS = 120000;       // PDFs gerados dentro desse intervalo fazem parte da mesma série
let pastaConfirmada = null;    // pasta já confirmada para a série atual
let ultimaGravacao = 0;
let canceladoEm = 0;           // cancelou a pergunta: o resto do lote também é ignorado
let fila = Promise.resolve();

const abrirBanco = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('sysmacom_pdf', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('config');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const lerPasta = async () => {
  try {
    const db = await abrirBanco();
    return await new Promise((res) => {
      const r = db.transaction('config').objectStore('config').get('pasta');
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => res(null);
    });
  } catch (e) { return null; }
};
const gravarPasta = async (handle) => {
  try {
    const db = await abrirBanco();
    await new Promise((res) => {
      const tx = db.transaction('config', 'readwrite');
      tx.objectStore('config').put(handle, 'pasta');
      tx.oncomplete = res; tx.onerror = res;
    });
  } catch (e) { /* ignora */ }
};

const escolherPasta = () => window.showDirectoryPicker({ id: 'sysmacom-relatorios', mode: 'readwrite' });

// Janela "Manter esta pasta?" — devolve 'manter' | 'trocar' | 'cancelar'
const perguntarPasta = (nomePasta) => new Promise((resolve) => {
  const fundo = document.createElement('div');
  fundo.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,sans-serif';
  const caixa = document.createElement('div');
  caixa.style.cssText = 'background:#14284f;color:#fff;border:1px solid #c9a84c;border-radius:12px;max-width:420px;width:100%;padding:20px;box-shadow:0 10px 40px rgba(0,0,0,0.5)';
  const titulo = document.createElement('div');
  titulo.textContent = '📁 Pasta dos relatórios';
  titulo.style.cssText = 'font-weight:700;font-size:16px;margin-bottom:8px;color:#c9a84c';
  const texto = document.createElement('div');
  texto.textContent = 'Salvar os relatórios em "' + nomePasta + '"?';
  texto.style.cssText = 'font-size:14px;margin-bottom:16px;word-break:break-word';
  const linha = document.createElement('div');
  linha.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end';
  const mk = (rotulo, estilo, valor) => {
    const b = document.createElement('button');
    b.textContent = rotulo;
    b.style.cssText = 'padding:9px 14px;border-radius:8px;font-weight:700;font-size:13px;cursor:pointer;border:1px solid #c9a84c;' + estilo;
    // a escolha acontece dentro do clique, para o navegador aceitar pedir pasta/permissão
    b.onclick = () => resolve({ valor, remover: () => fundo.remove() });
    return b;
  };
  linha.append(
    mk('Cancelar', 'background:transparent;color:#c9d3e6', 'cancelar'),
    mk('Trocar pasta', 'background:transparent;color:#fff', 'trocar'),
    mk('Manter pasta', 'background:#c9a84c;color:#14284f', 'manter'),
  );
  caixa.append(titulo, texto, linha);
  fundo.appendChild(caixa);
  document.body.appendChild(fundo);
});

// Devolve a pasta onde gravar (ou null → usar o "Salvar como" / download normal)
const obterPasta = async () => {
  if (typeof window.showDirectoryPicker !== 'function') return null;
  if (Date.now() - canceladoEm < 15000) return 'cancelado';
  if (pastaConfirmada && Date.now() - ultimaGravacao < SERIE_MS) return pastaConfirmada;
  pastaConfirmada = null;
  try {
    const guardada = await lerPasta();
    if (!guardada) {
      const nova = await escolherPasta();           // 1ª vez
      await gravarPasta(nova);
      pastaConfirmada = nova;
      return nova;
    }
    const r = await perguntarPasta(guardada.name);
    r.remover();
    if (r.valor === 'cancelar') { canceladoEm = Date.now(); return 'cancelado'; }
    if (r.valor === 'trocar') {
      const nova = await escolherPasta();
      await gravarPasta(nova);
      pastaConfirmada = nova;
      return nova;
    }
    let perm = await guardada.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') perm = await guardada.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') return null;
    pastaConfirmada = guardada;
    return guardada;
  } catch (e) {
    if (e && e.name === 'AbortError') { canceladoEm = Date.now(); return 'cancelado'; }
    return null;
  }
};

const gravarNaPasta = async (pasta, nome, blob) => {
  const fh = await pasta.getFileHandle(nome, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
  ultimaGravacao = Date.now();
};

export const instalarAbrirPdfEmNovaAba = () => {
  if (instalado || !jsPDF?.API) return;
  instalado = true;

  // jsPDF aplica os plugins (jsPDF.API) por cima dos métodos internos de cada documento,
  // então definir "save" aqui vale para todo relatório gerado com new jsPDF().
  jsPDF.API.save = function (nomeArquivo) {
    let nome = String(nomeArquivo || 'documento.pdf');
    if (!/\.pdf$/i.test(nome)) nome += '.pdf';
    carimbarRodape(this);
    try { this.setProperties({ title: nome.replace(/\.pdf$/i, '').replace(/_/g, ' ') }); } catch (e) { /* ignora */ }
    const blob = this.output('blob');

    // Pasta lembrada (Chrome/Edge). Os PDFs de um lote esperam a mesma pergunta, na ordem.
    const doc = this;
    fila = fila.then(async () => {
      try {
        const pasta = await obterPasta();
        if (pasta === 'cancelado') return;
        if (pasta) {
          try { await gravarNaPasta(pasta, nome, blob); return; }
          catch (e) { pastaConfirmada = null; /* cai para o método abaixo */ }
        }
        // Sem pasta lembrada: "Salvar como" (ou download normal em navegadores sem suporte)
        if (typeof window.showSaveFilePicker === 'function') {
          try {
            const handle = await window.showSaveFilePicker({
              suggestedName: nome,
              types: [{ description: 'Documento PDF', accept: { 'application/pdf': ['.pdf'] } }],
            });
            const w = await handle.createWritable();
            await w.write(blob);
            await w.close();
          } catch (e) {
            if (e && e.name === 'AbortError') return;
            baixarDireto(doc, nome);
          }
        } else {
          baixarDireto(doc, nome);
        }
      } catch (e) { try { baixarDireto(doc, nome); } catch (e2) { /* ignora */ } }
    });
    return this;
  };
};
