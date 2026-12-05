import { supabase } from '../supabaseClient';

export async function gerarTermoComodato(emprestimo, { showSuccess = () => {}, showError = () => {} } = {}) {
  try {
    showSuccess('Gerando Termo de Comodato...');

    // Importar jsPDF
    const jsPDFModule = await import('jspdf');
    const jsPDF = jsPDFModule.default;

    // Buscar dados da loja
    const { data: dadosLoja } = await supabase
      .from('dados_loja')
      .select('*')
      .single();

    // Buscar dados completos
    const { data: emprestimoCompleto, error: erroEmp } = await supabase
      .from('comodatos')
      .select(`
        *,
        beneficiarios (*),
        itens:comodato_itens (
          *,
          equipamentos (*, tipos_equipamentos (*))
        )
      `)
      .eq('id', emprestimo.id)
      .single();

    if (erroEmp) throw erroEmp;

    // Buscar responsáveis
    const { data: responsaveis } = await supabase
      .from('responsaveis')
      .select('*')
      .eq('beneficiario_id', emprestimoCompleto.beneficiario_id);

    emprestimoCompleto.beneficiarios.responsaveis = responsaveis || [];

    // Gerar PDF
    const doc = new jsPDF();
    let yPos = 8;

    // ── CABEÇALHO ──
    if (dadosLoja?.logo_url) {
      try {
        doc.addImage(dadosLoja.logo_url, 'PNG', 91, yPos, 28, 28);
        yPos += 32; // espaço suficiente para o texto não sobrepor a logo
      } catch (e) {
        console.log('Logo não disponível');
        yPos += 2;
      }
    } else {
      yPos += 2;
    }

    // Nome da Loja
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    const nomeLoja = `${dadosLoja?.nome_loja || 'Loja Maçônica'} nº ${dadosLoja?.numero_loja || '30'}`;
    doc.text(nomeLoja, 105, yPos, { align: 'center' });
    yPos += 5;

    // Endereço
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    if (dadosLoja?.endereco) {
      doc.text(dadosLoja.endereco, 105, yPos, { align: 'center' });
      yPos += 4;
    }
    if (dadosLoja?.cidade) {
      doc.text(`${dadosLoja.cidade}/${dadosLoja.estado || ''} - CEP: ${dadosLoja.cep || ''}`, 105, yPos, { align: 'center' });
      yPos += 4;
    }
    if (dadosLoja?.telefone) {
      doc.text(`Telefone: ${dadosLoja.telefone}`, 105, yPos, { align: 'center' });
      yPos += 4;
    }

    yPos += 2;

    // Linha separadora
    doc.setDrawColor(0);
    doc.setLineWidth(0.5);
    doc.line(15, yPos, 195, yPos);
    yPos += 5;

    // ========================================
    // TÍTULO
    // ========================================
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('TERMO DE COMODATO', 105, yPos, { align: 'center' });
    yPos += 7;

    // ========================================
    // COMODANTE - NOME EM NEGRITO NA MESMA LINHA
    // ========================================
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text('Comodante: ', 15, yPos);
    doc.text(nomeLoja, 42, yPos);
    yPos += 6;

    // ========================================
    // COMODATÁRIO - NOME EM NEGRITO NA MESMA LINHA, QUALIFICAÇÃO ABAIXO
    // ========================================
    const beneficiario = emprestimoCompleto.beneficiarios;
    
    doc.setFont('helvetica', 'bold');
    doc.text('Comodatário: ', 15, yPos);
    doc.text(beneficiario?.nome || '', 42, yPos); // Nome em negrito
    yPos += 5; // Próxima linha para qualificação
    
    // Qualificação na linha de baixo com data de nascimento
    doc.setFont('helvetica', 'normal');
    
    let textoQualificacao = 'brasileiro(a)';
    
    // Adicionar data de nascimento se existir
    if (beneficiario?.data_nascimento) {
      const dataNasc = new Date(beneficiario.data_nascimento + 'T00:00:00').toLocaleDateString('pt-BR');
      textoQualificacao += `, nascido(a) aos ${dataNasc}`;
    }
    
    textoQualificacao += `, inscrito(a) no CPF sob nº ${beneficiario?.cpf || ''}`;
    
    if (beneficiario?.rg) {
      textoQualificacao += `, portador(a) do RG sob nº ${beneficiario.rg}`;
    }
    
    textoQualificacao += `, com endereço na ${beneficiario?.endereco || ''}, no Município de ${beneficiario?.cidade || ''}/${beneficiario?.estado || ''}.`;
    
    const linhasQualificacao = doc.splitTextToSize(textoQualificacao, 180);
    linhasQualificacao.forEach(linha => {
      doc.text(linha, 15, yPos, { align: 'justify', maxWidth: 180 });
      yPos += 5;
    });
    yPos += 2;

    // ========================================
    // RESPONSÁVEL (se houver) - MESMO PADRÃO DO BENEFICIÁRIO
    // ========================================
    if (responsaveis && responsaveis.length > 0) {
      const resp = responsaveis[0];
      
      doc.setFont('helvetica', 'bold');
      doc.text('Comodatário - Responsável: ', 15, yPos);
      doc.text(resp.nome || '', 75, yPos); // Nome em negrito ao lado
      yPos += 5; // Próxima linha para qualificação
      
      // Qualificação na linha de baixo
      doc.setFont('helvetica', 'normal');
      
      let textoQualificacaoResp = 'brasileiro(a)';
      
      textoQualificacaoResp += `, inscrito(a) no CPF sob nº ${resp.cpf || 'não informado'}`;
      
      if (resp.rg) {
        textoQualificacaoResp += `, portador(a) do RG sob nº ${resp.rg}`;
      }
      
      textoQualificacaoResp += `, com endereço na ${resp.endereco || 'não informado'}, no Município de ${resp.cidade || 'não informado'}/${resp.estado || 'MT'}.`;
      
      const linhasQualificacaoResp = doc.splitTextToSize(textoQualificacaoResp, 180);
      linhasQualificacaoResp.forEach(linha => {
        doc.text(linha, 15, yPos, { align: 'justify', maxWidth: 180 });
        yPos += 5;
      });
      yPos += 2;
    }

    // ========================================
    // EQUIPAMENTOS em 2 colunas
    doc.setFont('helvetica', 'bold');
    doc.text('Equipamento(s):', 15, yPos);
    yPos += 5;
    doc.setFont('helvetica', 'normal');

    const itensEquip = emprestimoCompleto.itens || [];
    for (let ei = 0; ei < itensEquip.length; ei += 2) {
      const iA = itensEquip[ei];
      const nA = (iA?.equipamentos?.tipos_equipamentos?.nome || 'Equipamento') + ' - Patrimônio: ' + (iA?.equipamentos?.numero_patrimonio || 'S/N');
      doc.text(nA, 15, yPos);
      if (itensEquip[ei + 1]) {
        const iB = itensEquip[ei + 1];
        const nB = (iB?.equipamentos?.tipos_equipamentos?.nome || 'Equipamento') + ' - Patrimônio: ' + (iB?.equipamentos?.numero_patrimonio || 'S/N');
        doc.text(nB, 108, yPos);
      }
      yPos += 5;
    }
    yPos += 2;

    // ── Irmão Responsável ──────────────────────────────────────────────────
    if (emprestimoCompleto.irmao_responsavel?.nome) {
      doc.setFont('helvetica', 'bold');
      doc.text('Acompanhamento do Irmão:', 15, yPos);
      doc.setFont('helvetica', 'normal');
      doc.text(emprestimoCompleto.irmao_responsavel.nome, 73, yPos);
      yPos += 7;
    }

    // ========================================
    // PRAZO DE UTILIZAÇÃO
    // ========================================
    doc.setFont('helvetica', 'bold');
    doc.text('Prazo de utilização: ', 15, yPos);
    doc.setFont('helvetica', 'normal');
    
    if (emprestimoCompleto.data_devolucao_prevista) {
      const dataDevolucao = new Date(emprestimoCompleto.data_devolucao_prevista + 'T00:00:00').toLocaleDateString('pt-BR');
      doc.text(`Por tempo determinado até ${dataDevolucao}`, 56, yPos);
    } else {
      doc.text('Por prazo indeterminado', 56, yPos);
    }
    yPos += 5;

    // ========================================
    // TEXTO DO COMODATO (da imagem)
    // ========================================
    doc.setFont('helvetica', 'normal');
    
    const textoComodato = `Este  Termo  de  Comodato  estabelece as condições do empréstimo gratuito do(s) bem(s) descrito(s)   acima,  o(s) qual(is)   é(são)    disponibilizado(s)    pela    Loja    Maçônica   -   ARLS   Acácia   de   Paranatinga   nº    30,   para  que    seja(m)    utilizado(s)    pelo    beneficiário   acima   identificado,  sendo  vedada  a  transferência  à  terceiros sem  a autorização do cedente.

O beneficiário deve cuidar do(s) bem(s) disponibilizado(s) e devolvê-lo(s) em boas condições para uso  posterior,  e será  responsabilizado  por quaisquer danos ou perda.

Se  o(s)  bem(s)   disponibilizado(s)  não  seja(m)  mais  necessário(s) ao beneficiário identificado, que seja(m) o(s) mesmo(s) devidamente devolvido(s).

Caso  os  dados  de  endereço  ou de contato houver alterações,  solicitamos que as novas informações sejam nos enviados de imediato, para que seja possível o acesso e contato quando necessário.`;

    const linhasTexto = doc.splitTextToSize(textoComodato, 180);
    linhasTexto.forEach(linha => {
      if (yPos > 265) {
        doc.addPage();
        yPos = 15;
      }
      doc.text(linha, 15, yPos, { align: 'justify', maxWidth: 180 });
      yPos += 4.5;
    });
    yPos += 6;

    // ========================================
    // LOCAL E DATA
    // ========================================
    if (yPos > 240) {
      doc.addPage();
      yPos = 20;
    }

    const hoje = new Date();
    const meses = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
    const dataExtenso = `${dadosLoja?.cidade || 'Paranatinga-MT'}, ${hoje.getDate()} de ${meses[hoje.getMonth()]} de ${hoje.getFullYear()}.`;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(dataExtenso, 105, yPos, { align: 'center' });
    yPos += 14; // espaço antes da linha de assinatura

    // ── Assinatura Comodante (centro) ──
    doc.line(60, yPos, 150, yPos);
    yPos += 4; // espaço simples linha → texto
    doc.setFontSize(9);
    doc.text(`${nomeLoja}`, 105, yPos, { align: 'center' });
    yPos += 4; // espaço simples entre textos
    doc.text('Comodante', 105, yPos, { align: 'center' });
    yPos += 14; // espaço antes das assinaturas finais

    // ── Assinaturas Beneficiário + Responsável ──
    doc.line(15, yPos, 95, yPos);
    doc.line(115, yPos, 195, yPos);
    yPos += 4; // espaço simples linha → texto
    doc.setFontSize(9);
    doc.text('Comodatário - Beneficiário', 55, yPos, { align: 'center' });
    doc.text('Comodatário - Responsável', 155, yPos, { align: 'center' });

    // SALVAR
    const nomeArquivo = `Termo_Comodato_${String(emprestimo.id).padStart(4, '0')}_${beneficiario?.nome?.replace(/\s+/g,'_') || 'Beneficiario'}.pdf`;
    doc.save(nomeArquivo);
    
    showSuccess('Termo gerado com sucesso!');
  } catch (error) {
    console.error('Erro:', error);
    showError('Erro ao gerar termo: ' + error.message);
  }
}

export default gerarTermoComodato;
