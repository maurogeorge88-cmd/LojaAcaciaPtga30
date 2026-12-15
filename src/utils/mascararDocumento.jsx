// Máscara de CPF e RG para quem vê o perfil de OUTRO irmão.
// Mesma regra da Ficha em PDF (gerarFichaIrmaoPDF): só o miolo fica visível.
//   CPF 123.456.789-01 → ***.456.789-**
//   RG  12345678       → **3456**
export const mascararCPF = (valor) => {
  const dig = String(valor || '').replace(/\D/g, '');
  if (!dig) return '';
  if (dig.length === 11) return `***.${dig.slice(3, 6)}.${dig.slice(6, 9)}-**`;
  return mascararRG(valor);
};

export const mascararRG = (valor) => {
  const dig = String(valor || '').replace(/[^0-9a-zA-Z]/g, '');
  if (!dig) return '';
  const t = Math.max(1, Math.floor(dig.length / 3));
  return '*'.repeat(t) + dig.slice(t, dig.length - t) + '*'.repeat(t);
};
