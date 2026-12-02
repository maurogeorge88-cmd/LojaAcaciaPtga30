import { useState, useEffect } from 'react';
import { supabase } from '../supabaseClient';
import CartaoAniversario from './aniversariantes/CartaoAniversario';

// Função para retornar emoji adequado por idade e sexo
const obterEmojiPessoa = (idade, sexo, tipo = null) => {
  if (idade <= 2) return '👶';
  if (idade <= 12) return sexo === 'F' ? '👧' : '👦';
  if (idade <= 17) return sexo === 'F' ? '👧' : '👦';
  if (idade <= 59) {
    if (tipo === 'esposa') return '💑';
    return sexo === 'F' ? '👩' : '👨';
  }
  return sexo === 'F' ? '👵' : '👴';
};

export function CardAniversariantesDashboard({ onVerTodos }) {
  const [aniversariantesHoje, setAniversariantesHoje] = useState([]);
  const [loading, setLoading] = useState(true);
  const [cartao, setCartao] = useState(null);   // irmão para o cartão de aniversário

  useEffect(() => {
    carregarAniversariantesHoje();
  }, []);

  const carregarAniversariantesHoje = async () => {
    setLoading(true);
    try {
      const hoje = new Date();
      const aniversariantesLista = [];

      console.log('🎂 DEBUG: Data de hoje:', hoje.toLocaleDateString('pt-BR'));
      console.log('🎂 DEBUG: Mês:', hoje.getMonth(), 'Dia:', hoje.getDate());

      // Buscar IRMÃOS
      const { data: irmaos, error: erroIrmaos } = await supabase
        .from('irmaos')
        .select('id, cim, nome, data_nascimento, cargo, foto_url, situacao')
        .neq('situacao', 'falecido')
        .neq('situacao', 'irregular')
        .neq('situacao', 'desligado')
        .neq('situacao', 'suspenso')
        .neq('situacao', 'excluído')
        .neq('situacao', 'ex-ofício');

      console.log('🎂 DEBUG: Total irmãos:', irmaos?.length);
      console.log('🎂 DEBUG: Erro?', erroIrmaos);

      if (irmaos) {
        irmaos.forEach(irmao => {
          if (!irmao.data_nascimento) return; // Pular sem data
          const dataNasc = new Date(irmao.data_nascimento + 'T00:00:00');
          const mesNasc = dataNasc.getMonth();
          const diaNasc = dataNasc.getDate();
          
          console.log(`🎂 ${irmao.nome}: ${diaNasc}/${mesNasc + 1} - Hoje: ${hoje.getDate()}/${hoje.getMonth() + 1}`);
          
          if (mesNasc === hoje.getMonth() && diaNasc === hoje.getDate()) {
            console.log('✅ ANIVERSARIANTE HOJE:', irmao.nome);
            aniversariantesLista.push({
              tipo: 'Irmão',
              irmao_id: irmao.id,
              nome: irmao.nome,
              sexo: 'M',
              cim: irmao.cim,
              data_nascimento: irmao.data_nascimento,
              idade: calcularIdade(dataNasc),
              cargo: irmao.cargo,
              foto_url: irmao.foto_url
            });
          }
        });
      }

      console.log('🎂 DEBUG: Aniversariantes encontrados:', aniversariantesLista.length);

      // Buscar IDs dos irmãos ativos (regular ou licenciado) para filtrar familiares
      const irmaoIdsAtivos = new Set((irmaos || []).map(i => i.id));

      // Buscar ESPOSAS — só de irmãos ativos
      const { data: esposas } = await supabase
        .from('esposas')
        .select('*, irmaos(id, nome, situacao)')
        .in('irmao_id', [...irmaoIdsAtivos]);

      if (esposas) {
        esposas.forEach(esposa => {
          if (!esposa.data_nascimento) return;
          // Dupla verificação: irmão responsável deve ser ativo
          const situacaoIrmao = esposa.irmaos?.situacao?.toLowerCase();
          if (situacaoIrmao && situacaoIrmao !== 'regular' && situacaoIrmao !== 'licenciado') return;
          const dataNasc = new Date(esposa.data_nascimento + 'T00:00:00');
          if (dataNasc.getMonth() === hoje.getMonth() && dataNasc.getDate() === hoje.getDate()) {
            aniversariantesLista.push({
              tipo: 'Esposa',
              nome: esposa.nome,
              sexo: 'F',
              idade: calcularIdade(dataNasc),
              irmao_responsavel: esposa.irmaos?.nome
            });
          }
        });
      }

      // Buscar FILHOS — só de irmãos ativos
      const { data: filhos } = await supabase
        .from('filhos')
        .select('*, irmaos(id, nome, situacao)')
        .in('irmao_id', [...irmaoIdsAtivos]);

      if (filhos) {
        filhos.forEach(filho => {
          if (!filho.data_nascimento) return;
          const situacaoIrmao = filho.irmaos?.situacao?.toLowerCase();
          if (situacaoIrmao && situacaoIrmao !== 'regular' && situacaoIrmao !== 'licenciado') return;
          const dataNasc = new Date(filho.data_nascimento + 'T00:00:00');
          if (dataNasc.getMonth() === hoje.getMonth() && dataNasc.getDate() === hoje.getDate()) {
            aniversariantesLista.push({
              tipo: 'Filho(a)',
              nome: filho.nome,
              sexo: filho.sexo || 'M',
              idade: calcularIdade(dataNasc),
              irmao_responsavel: filho.irmaos?.nome
            });
          }
        });
      }

      // Buscar PAIS e MÃES — só de irmãos ativos
      const { data: pais } = await supabase
        .from('pais')
        .select('nome, data_nascimento, tipo_pai, irmao_id, irmaos(id, nome, situacao)')
        .in('irmao_id', [...irmaoIdsAtivos]);

      if (pais) {
        pais.forEach(pai => {
          if (!pai.data_nascimento) return;
          const situacaoIrmao = pai.irmaos?.situacao?.toLowerCase();
          if (situacaoIrmao && situacaoIrmao !== 'regular' && situacaoIrmao !== 'licenciado') return;
          const dataNasc = new Date(pai.data_nascimento + 'T00:00:00');
          if (dataNasc.getMonth() === hoje.getMonth() && dataNasc.getDate() === hoje.getDate()) {
            const sexo = pai.tipo_pai === 'mae' ? 'F' : 'M';
            const tipoExibicao = pai.tipo_pai === 'mae' ? 'Mãe' : 'Pai';
            aniversariantesLista.push({
              tipo: tipoExibicao,
              nome: pai.nome,
              sexo: sexo,
              idade: calcularIdade(dataNasc),
              irmao_responsavel: pai.irmaos?.nome
            });
          }
        });
      }

      setAniversariantesHoje(aniversariantesLista);
      setLoading(false);
    } catch (error) {
      console.error('Erro ao carregar aniversariantes:', error);
      setLoading(false);
    }
  };

  const calcularIdade = (dataNasc) => {
    const hoje = new Date();
    let idade = hoje.getFullYear() - dataNasc.getFullYear();
    const m = hoje.getMonth() - dataNasc.getMonth();
    if (m < 0 || (m === 0 && hoje.getDate() < dataNasc.getDate())) {
      idade--;
    }
    return idade;
  };

  if (loading) {
    return (
      <div className="bg-white rounded-lg shadow-md p-6">
        <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          🎂 Aniversariantes Hoje
        </h3>
        <div className="text-center py-4">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-br from-yellow-50 to-orange-50 rounded-lg shadow-md p-6 border-2 border-yellow-200">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
          🎂 Aniversariantes Hoje
        </h3>
        <button
          onClick={onVerTodos}
          className="text-sm text-blue-600 hover:text-blue-800 font-medium"
        >
          Ver todos →
        </button>
      </div>

      {aniversariantesHoje.length === 0 ? (
        <div className="text-center py-8">
          <div className="text-5xl mb-3">🎂</div>
          <p className="text-gray-600 font-medium">Nenhum aniversariante hoje</p>
          <p className="text-sm text-gray-500 mt-1">Aproveite o dia!</p>
        </div>
      ) : (
        <div className="space-y-3">
          {aniversariantesHoje.map((aniv, index) => (
            <div
              key={index}
              className="bg-white rounded-lg p-4 shadow-sm border-l-4 border-yellow-400 hover:shadow-md transition-shadow"
            >
              <div className="flex items-center gap-3">
                {aniv.foto_url ? (
                  <img
                    src={aniv.foto_url}
                    alt={aniv.nome}
                    className="w-12 h-12 rounded-full object-cover border-2 border-yellow-400"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-yellow-100 flex items-center justify-center text-2xl border-2 border-yellow-400">
                    {obterEmojiPessoa(aniv.idade, aniv.sexo, aniv.tipo.toLowerCase())}
                  </div>
                )}
                
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-gray-900">{aniv.nome}</p>
                    <span className="text-2xl animate-bounce">🎉</span>
                  </div>
                  <p className="text-sm text-gray-600">
                    {aniv.tipo} - {aniv.idade} anos
                  </p>
                  {aniv.cim && (
                    <p className="text-xs text-gray-500">CIM: {aniv.cim}</p>
                  )}
                  {aniv.grau && (
                    <p className="text-xs text-gray-500">Grau: {aniv.grau}</p>
                  )}
                  {aniv.cargo && (
                    <p className="text-xs text-blue-600 font-medium">{aniv.cargo}</p>
                  )}
                  {aniv.irmao_responsavel && (
                    <p className="text-xs text-gray-500">Irmão: {aniv.irmao_responsavel}</p>
                  )}
                  {aniv.tipo === 'Irmão' && aniv.irmao_id && (
                    <button
                      onClick={() => setCartao(aniv)}
                      style={{marginTop:'0.4rem',padding:'0.25rem 0.7rem',fontSize:'0.75rem',fontWeight:600,background:'rgba(201,168,76,0.15)',border:'1px solid rgba(201,168,76,0.5)',borderRadius:'8px',color:'#92400e',cursor:'pointer'}}
                    >
                      🎂 Cartão
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          
          {aniversariantesHoje.length > 3 && (
            <button
              onClick={onVerTodos}
              className="w-full py-2 text-center text-blue-600 hover:text-blue-800 font-medium text-sm"
            >
              Ver todos os {aniversariantesHoje.length} aniversariantes →
            </button>
          )}
        </div>
      )}
      {cartao && (
        <CartaoAniversario
          irmaoId={cartao.irmao_id}
          nome={cartao.nome}
          dataNascimento={cartao.data_nascimento}
          fotoUrl={cartao.foto_url}
          onFechar={() => setCartao(null)}
        />
      )}
    </div>
  );
}
