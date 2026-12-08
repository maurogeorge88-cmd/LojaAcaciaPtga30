// Textos do convite da sessão: nome especial (opcional) e identificação do grau.
// Com nome especial: título = nome e, logo abaixo, "Grau de ... Maçom". Sem nome: título = tipo da sessão (ex.: SESSÃO APRENDIZ).
export function grauDoConvite(grauNome) {
  const g = String(grauNome || '').toLowerCase();
  if (g.includes('aprendiz')) return 'Grau de Aprendiz Maçom';
  if (g.includes('companheiro')) return 'Grau de Companheiro Maçom';
  if (g.includes('mestre')) return 'Grau de Mestre Maçom';
  return '';
}

export function dadosConvite(sessao) {
  const nomeEsp = String(sessao?.nome_convite || '').trim();
  const grauNome = sessao?.graus_sessao?.nome || '';
  const grauTxt = grauNome ? (/^sess/i.test(grauNome) ? grauNome : `Sessão de ${grauNome}`) : 'Sessão';
  return {
    nomeEsp,
    titulo: nomeEsp || grauTxt,
    grauLinha: nomeEsp ? grauDoConvite(grauNome) : '',
  };
}
