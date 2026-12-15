// Sobre — versão celular, somente consulta.
// Mesmos textos da tela do PC (tabela config_sistema); a edição continua só no PC.
import { useState, useEffect } from 'react';
import { supabase } from '../../supabaseClient';

const TXT = 'var(--color-text)';
const MUT = 'var(--color-text-muted)';
const BRD = 'var(--color-border)';
const DOURADO = '#c9a84c';
const MARINHO = '#14284f';

// Versão automática: gerada a cada build/deploy (ver vite.config.js)
const VERSAO_APP = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
const BUILD_APP = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : '';
const COMMIT_APP = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : '';

const fmtBuild = (iso) => {
  try {
    return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Cuiaba', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) { return ''; }
};

// Datas ficam salvas como AAAA-MM-DD (aceita também o formato antigo DD/MM/AAAA)
const fmtData = (v) => {
  const t = String(v ?? '').trim();
  const m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const iso = m ? `${m[3]}-${m[2]}-${m[1]}` : t.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return t || '—';
  return iso.split('-').reverse().join('/');
};

const FUNCIONALIDADES = [
  ['👥', 'Gestão de Irmãos', 'Cadastro completo com fotos, graus, cargos e familiares'],
  ['💰', 'Controle Financeiro', 'Receitas, despesas, mensalidades e pagamentos parcelados'],
  ['📋', 'Balaustres', 'Registro de sessões ordinárias, extraordinárias e de grau'],
  ['📄', 'Pranchas', 'Gestão de documentos e correspondências oficiais'],
  ['📚', 'Biblioteca', 'Controle de livros com acesso por grau maçônico'],
  ['🎂', 'Aniversariantes', 'Controle de aniversários de irmãos e familiares'],
  ['📅', 'Cronograma', 'Planejamento e organização de atividades da loja'],
  ['👔', 'Administração', 'Gestão do corpo administrativo e cargos da loja'],
  ['📋', 'Comissões', 'Controle de comissões e seus membros'],
  ['🔺', 'Altos Graus', 'Registro de progressão em Altos Graus'],
  ['♿', 'Comodatos', 'Gestão de empréstimos de equipamentos'],
  ['✅', 'Controle de Presença', 'Registro e acompanhamento de presenças em sessões'],
  ['🔐', 'Gestão de Acesso', 'Controle de usuários e permissões por tela e por cargo'],
  ['❤️', 'Caridade', 'Registro de ações beneficentes e filantrópicas'],
  ['📣', 'Comunicados e Avisos', 'Comunicados internos e notificações push no celular (aniversários, sessão, visitas, licenças)'],
  ['📲', 'Recepção da Sessão', 'QR Code de presença, link para visitantes de outras Lojas e confirmação das visitas'],
  ['🧳', 'Visitas e Lojas Maçônicas', 'Visitas a outras Lojas e cadastro das Lojas visitantes'],
  ['🗓️', 'Licenças e Situações', 'Controle de licenças e situações com data final, com aviso de vencimento'],
  ['🎖️', 'Comendas', 'Registro e acompanhamento das comendas dos irmãos'],
  ['📢', 'Editais', 'Editais e convocações da Loja'],
  ['🍽️', 'Ágape e Festas', 'Custos, rateio de cotas e lançamento no financeiro da Loja'],
  ['💵', 'Créditos e Débitos', 'Empréstimos a receber e a pagar, com parcelas e quitação'],
  ['🧾', 'Obrigações e Auditoria', 'Despesas pendentes, auditoria e relatórios financeiros'],
  ['🏛️', 'Recursos Públicos', 'Recursos recebidos, prestação de contas e relatórios'],
  ['📱', 'Versão para Celular', 'Aplicativo instalável (PWA) com menu por grupos, para consulta e ações rápidas'],
  ['🛡️', 'Controle de Acesso', 'Registro de acessos e telas visitadas, por usuário, no PC e no celular'],
];

const Cartao = ({ icone, titulo, children }) => (
  <div style={{ background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 12, padding: '0.75rem 0.85rem', marginBottom: 10 }}>
    <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: DOURADO, marginBottom: 8 }}>{icone} {titulo}</div>
    {children}
  </div>
);

const Linha = ({ rotulo, valor }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '0.35rem 0', borderTop: `1px solid ${BRD}`, fontSize: '0.85rem' }}>
    <span style={{ color: MUT, flexShrink: 0 }}>{rotulo}</span>
    <span style={{ color: TXT, fontWeight: 600, textAlign: 'right', minWidth: 0, wordBreak: 'break-word' }}>{valor || '—'}</span>
  </div>
);

export default function SobreMobile() {
  const [config, setConfig] = useState({});
  const [loading, setLoading] = useState(true);
  const [verFuncoes, setVerFuncoes] = useState(false);

  useEffect(() => {
    let vivo = true;
    supabase.from('config_sistema').select('chave, valor').then(({ data }) => {
      if (!vivo) return;
      const obj = {};
      (data || []).forEach(i => { obj[i.chave] = i.valor; });
      setConfig(obj);
      setLoading(false);
    });
    return () => { vivo = false; };
  }, []);

  if (loading) return <div style={{ textAlign: 'center', padding: '3rem 1rem', color: MUT }}>Carregando...</div>;

  const publicacao = BUILD_APP ? `${fmtBuild(BUILD_APP)}${COMMIT_APP ? ` · ${COMMIT_APP}` : ''}` : '';

  return (
    <div style={{ padding: '0.6rem', color: TXT }}>
      {/* Topo */}
      <div style={{ background: MARINHO, border: `1px solid ${DOURADO}`, borderRadius: 14, padding: '1.1rem 0.9rem', textAlign: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: '2.4rem', lineHeight: 1 }}>🏛️</div>
        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#fff', marginTop: 6 }}>{config.sistema_nome || 'SysMaçom-MG'}</div>
        {config.sistema_loja && <div style={{ fontSize: '0.85rem', color: DOURADO, marginTop: 2 }}>{config.sistema_loja}</div>}
        {config.sistema_versao && (
          <div style={{ display: 'inline-block', marginTop: 8, padding: '0.15rem 0.6rem', borderRadius: 999, border: `1px solid ${DOURADO}`, color: '#fff', fontSize: '0.75rem', fontWeight: 700 }}>
            Versão {config.sistema_versao}
          </div>
        )}
      </div>

      <Cartao icone="ℹ️" titulo="Sobre o Sistema">
        {config.sistema_finalidade && <p style={{ margin: '0 0 8px', fontSize: '0.85rem', lineHeight: 1.45 }}>{config.sistema_finalidade}</p>}
        <Linha rotulo="Sistema" valor="Gestão Administrativa e Financeira" />
        {publicacao && <Linha rotulo="Publicação em uso" valor={publicacao} />}
        {VERSAO_APP && <Linha rotulo="Pacote" valor={VERSAO_APP} />}
        <Linha rotulo="Criado em" valor={fmtData(config.sistema_data_criacao)} />
        <Linha rotulo="Última atualização" valor={fmtData(config.sistema_ultima_atualizacao)} />
      </Cartao>

      <Cartao icone="👨‍💻" titulo="Desenvolvedor">
        <Linha rotulo="Desenvolvido por" valor={config.dev_nome} />
        <Linha rotulo="Loja" valor={config.dev_loja} />
        <Linha rotulo="Localização" valor={config.dev_localizacao} />
        <Linha rotulo="Tecnologias" valor={config.dev_tecnologias} />
        <Linha rotulo="Assistência" valor={config.dev_assistencia} />
      </Cartao>

      <Cartao icone="⚙️" titulo={`Funcionalidades (${FUNCIONALIDADES.length})`}>
        {(verFuncoes ? FUNCIONALIDADES : FUNCIONALIDADES.slice(0, 6)).map(([ic, t, d]) => (
          <div key={t} style={{ display: 'flex', gap: 10, padding: '0.45rem 0', borderTop: `1px solid ${BRD}` }}>
            <span style={{ fontSize: '1.3rem', lineHeight: 1.2, flexShrink: 0 }}>{ic}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{t}</div>
              <div style={{ fontSize: '0.78rem', color: MUT, lineHeight: 1.35 }}>{d}</div>
            </div>
          </div>
        ))}
        <button type="button" onClick={() => setVerFuncoes(v => !v)}
          style={{ width: '100%', marginTop: 6, padding: '0.55rem', background: 'transparent', color: DOURADO, border: `1px solid ${DOURADO}`, borderRadius: 9, fontSize: '0.85rem', fontWeight: 700 }}>
          {verFuncoes ? '▴ Mostrar menos' : `▾ Ver todas (${FUNCIONALIDADES.length})`}
        </button>
      </Cartao>

      <Cartao icone="©️" titulo="Direitos Autorais">
        <div style={{ fontSize: '0.88rem', fontWeight: 700, marginBottom: 6 }}>© {config.copyright_ano} {config.copyright_autor}</div>
        {config.copyright_uso && <p style={{ margin: '0 0 6px', fontSize: '0.82rem', lineHeight: 1.45 }}>{config.copyright_uso}</p>}
        {config.copyright_restricao && <p style={{ margin: '0 0 6px', fontSize: '0.82rem', lineHeight: 1.45 }}><strong>Uso restrito:</strong> {config.copyright_restricao}</p>}
        {config.copyright_codigo && <p style={{ margin: '0 0 6px', fontSize: '0.82rem', lineHeight: 1.45 }}><strong>Código fonte:</strong> {config.copyright_codigo}</p>}
        <p style={{ margin: 0, fontSize: '0.78rem', fontStyle: 'italic', color: MUT }}>Desenvolvido com dedicação para servir à Ordem Maçônica.</p>
      </Cartao>

      <div style={{ background: MARINHO, border: `1px solid ${DOURADO}`, borderRadius: 12, padding: '0.9rem', textAlign: 'center' }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: DOURADO, marginBottom: 6 }}>🙏 Agradecimentos</div>
        {config.agradecimento_texto && <p style={{ margin: '0 0 8px', fontSize: '0.85rem', lineHeight: 1.45, color: '#fff' }}>{config.agradecimento_texto}</p>}
        <div style={{ fontSize: '1.6rem' }}>🔺🔻🔺</div>
        <div style={{ fontSize: '1rem', fontWeight: 700, color: DOURADO, marginTop: 4 }}>T∴F∴A∴</div>
      </div>
    </div>
  );
}
