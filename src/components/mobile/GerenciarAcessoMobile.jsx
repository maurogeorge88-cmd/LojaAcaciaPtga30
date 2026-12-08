// Gerenciar Acesso — versão celular: usuários (cadastrar, editar, permissões, senha, ativar/desativar,
// excluir) e log de acessos. Regras e gravações iguais às da tela do PC (administracao/Usuarios.jsx).
import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../supabaseClient';
import NotificacoesAvisos from '../administracao/NotificacoesAvisos';
import PermissoesModulos from '../administracao/PermissoesModulos';
import PermissoesArcoReal from '../administracao/PermissoesArcoReal';
import { derivarDoLegado, limparMapa, colunasLegadoDoMapa, montarPermissoesLegado, MODULOS } from '../../config/permissoes';
import { limparMapaArcoReal } from '../../config/permissoesArcoReal';
import { montarArvore } from '../recursospublicos/comum';

const ACC = 'var(--color-accent)';
const TXT = 'var(--color-text)';
const MUT = 'var(--color-text-muted)';
const BRD = 'var(--color-border)';
const BRD2 = 'var(--color-border-light)';

const css = {
  card: { background: 'var(--color-surface)', border: `1px solid ${BRD}`, borderRadius: 10, padding: '0.65rem 0.8rem', color: TXT },
  btnNavy: { background: ACC, color: '#fff', border: 'none', borderRadius: 8, height: '2.75rem', fontWeight: 700, fontSize: '0.9rem', width: '100%' },
  btnCinza: { background: 'transparent', color: MUT, border: `1px solid ${BRD2}`, borderRadius: 8, height: '2.75rem', fontWeight: 600, fontSize: '0.9rem', width: '100%' },
  btnLinha: { background: 'var(--color-surface)', color: TXT, border: `1px solid ${BRD}`, borderRadius: 10, minHeight: '2.9rem', padding: '0 0.8rem', fontWeight: 700, fontSize: '0.92rem', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxSizing: 'border-box' },
  input: { width: '100%', height: '2.6rem', padding: '0 0.7rem', borderRadius: 8, background: 'var(--color-bg)', color: TXT, border: `1px solid ${BRD2}`, fontSize: '0.9rem', boxSizing: 'border-box' },
  label: { fontSize: '0.68rem', fontWeight: 700, color: MUT, textTransform: 'uppercase', margin: '0 0 0.25rem', display: 'block' },
};

const CARGOS = [
  ['irmao', 'Irmão'], ['secretario', 'Secretário'], ['tesoureiro', 'Tesoureiro'], ['chanceler', 'Chanceler'],
  ['primeiro_vigilante', 'Primeiro Vigilante'], ['segundo_vigilante', 'Segundo Vigilante'], ['orador', 'Orador'],
  ['veneravel', 'Venerável'], ['administrador', 'Administrador'],
  ['arco_real_externo', '🔺 Arco Real (externo, não é irmão da Loja)'], ['ente_publico', '🏛️ Ente Público (Comodato, somente leitura)'],
];
const rotuloCargo = (c) => (CARGOS.find(x => x[0] === c)?.[1] || String(c || '').replace(/_/g, ' ')).replace(/^🔺 |^🏛️ /, '').replace(/ \(.*\)$/, '');

// Sugestões por cargo (mesmas da tela do PC)
const SUG_BASE = { pode_editar_cadastros: false, pode_visualizar_financeiro: false, pode_editar_financeiro: false, pode_visualizar_arco_real: false, pode_gerenciar_usuarios: false, pode_editar_biblioteca: false, pode_editar_comodatos: false, pode_editar_caridade: false, pode_editar_balaustres: false, pode_editar_pranchas: false, pode_editar_comissoes: false, pode_editar_corpo_admin: false, pode_editar_presenca: false, pode_editar_projetos: false };
const SUG_TRUE = {
  irmao: [],
  secretario: ['pode_editar_cadastros', 'pode_visualizar_financeiro', 'pode_editar_biblioteca', 'pode_editar_balaustres', 'pode_editar_pranchas', 'pode_editar_comissoes', 'pode_editar_corpo_admin', 'pode_editar_presenca', 'pode_editar_projetos'],
  tesoureiro: ['pode_visualizar_financeiro', 'pode_editar_financeiro', 'pode_editar_caridade', 'pode_editar_projetos'],
  chanceler: ['pode_editar_cadastros', 'pode_visualizar_financeiro', 'pode_editar_balaustres', 'pode_editar_pranchas'],
  primeiro_vigilante: ['pode_editar_cadastros', 'pode_visualizar_financeiro', 'pode_editar_balaustres', 'pode_editar_comissoes'],
  segundo_vigilante: ['pode_editar_cadastros', 'pode_visualizar_financeiro', 'pode_editar_balaustres', 'pode_editar_comissoes'],
  orador: ['pode_visualizar_financeiro', 'pode_editar_pranchas'],
  veneravel: Object.keys(SUG_BASE).filter(k => k !== 'pode_visualizar_arco_real'),
  administrador: Object.keys(SUG_BASE).filter(k => k !== 'pode_visualizar_arco_real'),
  ente_publico: [],
  arco_real_externo: ['pode_visualizar_arco_real'],
  arco_real_oficial: ['pode_editar_cadastros', 'pode_visualizar_financeiro', 'pode_editar_financeiro', 'pode_visualizar_arco_real', 'pode_editar_presenca'],
};
const sugestaoDe = (cargo) => { const t = SUG_TRUE[cargo] || SUG_TRUE.irmao; const o = { ...SUG_BASE }; t.forEach(k => { o[k] = true; }); return o; };
const nivelDoCargo = (cargo) => cargo === 'arco_real_externo' ? 'arco_real' : cargo === 'ente_publico' ? 'ente_publico' : cargo === 'irmao' ? 'irmao' : (cargo === 'veneravel' || cargo === 'administrador') ? 'admin' : 'cargo';
const modeloDoCargo = (cargo) => derivarDoLegado({ ...sugestaoDe(cargo), cargo, nivel_acesso: nivelDoCargo(cargo) });

const FLAGS_ARCO_EXTERNO = [
  ['pode_editar_cadastros', '✏️ Editar cadastros'], ['pode_visualizar_financeiro', '👁️ Ver finanças'], ['pode_editar_financeiro', '💰 Editar finanças'],
  ['pode_visualizar_arco_real', '🔺 Arco Real'], ['pode_gerenciar_usuarios', '👥 Gerenciar usuários'], ['pode_editar_biblioteca', '📚 Biblioteca'],
  ['pode_editar_comodatos', '♿ Comodatos'], ['pode_editar_caridade', '❤️ Caridade'], ['pode_editar_balaustres', '📜 Balaustres'], ['pode_editar_pranchas', '📄 Pranchas'],
  ['pode_editar_comissoes', '🏛️ Comissões'], ['pode_editar_corpo_admin', '👔 Corpo administrativo'], ['pode_editar_presenca', '✅ Presença'], ['pode_editar_projetos', '📊 Projetos'],
];

const FORM_VAZIO = () => ({ nome: '', email: '', senha: '', cargo: 'irmao', ativo: true, arco_real_membro_id: '', ente_origem_id: '', ente_acesso_estendido: false, ...SUG_BASE, permissoes: modeloDoCargo('irmao'), permissoes_arco_real: null });

const temAcessoArcoReal = (u) => !!(u.pode_visualizar_arco_real || u.arco_real_membro_id || (u.permissoes_arco_real && typeof u.permissoes_arco_real === 'object' && Object.keys(u.permissoes_arco_real).length > 0));

const Campo = ({ label, children }) => <div style={{ marginBottom: 10 }}><span style={css.label}>{label}</span>{children}</div>;
const Chip = ({ on, children, onClick }) => (
  <button type="button" onClick={onClick} style={{ border: `1px solid ${on ? ACC : BRD2}`, background: on ? ACC : 'transparent', color: on ? '#fff' : TXT, borderRadius: 999, padding: '0.45rem 0.85rem', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', minHeight: '2.25rem' }}>{children}</button>
);
const Pill = ({ ativo }) => <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 9px', borderRadius: 99, whiteSpace: 'nowrap', color: ativo ? '#10b981' : '#ef4444', background: ativo ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)' }}>{ativo ? 'Ativo' : 'Inativo'}</span>;

// Folha que sobe de baixo, no body (fora do shell)
function Folha({ titulo, onFechar, children, rodape, alta }) {
  const n = rodape ? (Array.isArray(rodape.props?.children) ? rodape.props.children.filter(Boolean).length : 1) : 0;
  const alt = alta ? '94dvh' : '88dvh';
  return createPortal(
    <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3000, display: 'flex', alignItems: 'flex-end' }} onClick={onFechar}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--color-surface)', color: TXT, width: '100%', maxHeight: alt, height: alta ? alt : 'auto', borderRadius: '16px 16px 0 0', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', overflow: 'hidden' }}>
        <div style={{ padding: '0.7rem 1rem', borderBottom: `1px solid ${BRD}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0, gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: '1rem', color: TXT, minWidth: 0 }}>{titulo}</h3>
          <button onClick={onFechar} aria-label="Fechar" style={{ background: 'none', border: 'none', fontSize: '1.6rem', color: MUT, lineHeight: 1, width: 40, height: 40, flexShrink: 0 }}>×</button>
        </div>
        <div style={{ padding: '0.9rem 1rem', overflowY: 'auto', WebkitOverflowScrolling: 'touch', flex: 1, minHeight: 0 }}>{children}</div>
        {rodape && (
          <div style={{ padding: '0.7rem 1rem', paddingBottom: 'calc(0.7rem + env(safe-area-inset-bottom, 0px))', borderTop: `1px solid ${BRD}`, display: 'grid', gridTemplateColumns: n === 2 ? '1fr 2fr' : '1fr', gap: 8, flexShrink: 0, background: 'var(--color-surface)' }}>{rodape}</div>
        )}
      </div>
    </div>, document.body);
}

const resumoAcesso = (u) => {
  if (['veneravel', 'administrador'].includes(u.cargo) || u.nivel_acesso === 'admin') return '👑 Acesso total';
  if (u.nivel_acesso === 'ente_publico') return '🏛️ Ente público';
  if (u.nivel_acesso === 'arco_real') return '🔺 Arco Real';
  const mapa = u.permissoes && typeof u.permissoes === 'object' ? limparMapa(u.permissoes) : derivarDoLegado(u);
  const ed = MODULOS.filter(m => mapa[m.id] === 'editar').length;
  const ve = MODULOS.filter(m => m.base === 'nenhum' && mapa[m.id] === 'ver').length;
  if (!ed && !ve) return 'Acesso padrão';
  return [ed && `✏️ ${ed}`, ve && `👁️ ${ve}`].filter(Boolean).join('  ');
};

export default function GerenciarAcessoMobile({ usuarios = [], onUpdate = () => {}, showSuccess = () => {}, showError = () => {} }) {
  const [aba, setAba] = useState('usuarios'); // usuarios | acessos | avisos
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 4 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        {[['usuarios', '👤 Usuários'], ['acessos', '🔐 Acessos'], ['avisos', '🔔 Avisos']].map(([k, t]) => (
          <button key={k} type="button" onClick={() => setAba(k)} style={{ flex: 1, minHeight: '2.5rem', borderRadius: 8, fontWeight: 700, fontSize: '0.85rem', border: `1px solid ${aba === k ? ACC : BRD2}`, background: aba === k ? ACC : 'transparent', color: aba === k ? '#fff' : TXT }}>{t}</button>
        ))}
      </div>
      {aba === 'usuarios' && <AbaUsuarios usuarios={usuarios} onUpdate={onUpdate} showSuccess={showSuccess} showError={showError} />}
      {aba === 'acessos' && <AbaAcessos usuarios={usuarios} showError={showError} />}
      {aba === 'avisos' && <NotificacoesAvisos usuarios={usuarios} showSuccess={showSuccess} showError={showError} mobile />}
    </div>
  );
}

// ───────────── Usuários
function AbaUsuarios({ usuarios, onUpdate, showSuccess, showError }) {
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('todos'); // todos | ativos | inativos | externos | entes
  const [detalhe, setDetalhe] = useState(null); // usuário
  const [form, setForm] = useState(null); // null | { modo:'novo'|'editar', usuario? }
  const [senhaDe, setSenhaDe] = useState(null); // usuário
  const [excluir, setExcluir] = useState(null);
  const [credenciais, setCredenciais] = useState(null);
  const [membrosArco, setMembrosArco] = useState([]);
  const [origensEnte, setOrigensEnte] = useState([]);
  const [senhasTemp, setSenhasTemp] = useState({});
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    supabase.from('arco_real_membros').select('id, nome').order('nome').then(({ data }) => setMembrosArco(data || []));
    supabase.from('comodato_origens_recurso').select('id, nome, parent_id').order('nome')
      .then(async ({ data, error }) => {
        if (error) { const alt = await supabase.from('comodato_origens_recurso').select('id, nome').order('nome'); data = alt.data; }
        setOrigensEnte(montarArvore(data || []));
      });
  }, []);
  useEffect(() => {
    supabase.from('usuarios_senha_temp').select('usuario_id, senha').then(({ data, error }) => {
      if (error) return;
      const m = {}; (data || []).forEach(r => { m[r.usuario_id] = r.senha; });
      setSenhasTemp(m);
    });
  }, [usuarios]);
  const senhaTempDe = (u) => (senhasTemp[u.id] ?? (u.senha_temporaria && u.senha_temporaria !== '(oculta)' ? u.senha_temporaria : null));

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return [...(usuarios || [])]
      .filter(u => (!t || `${u.nome || ''} ${u.email || ''}`.toLowerCase().includes(t)) &&
        (filtro === 'todos' || (filtro === 'ativos' && u.ativo) || (filtro === 'inativos' && !u.ativo) || (filtro === 'externos' && u.nivel_acesso === 'arco_real') || (filtro === 'entes' && u.nivel_acesso === 'ente_publico')))
      .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
  }, [usuarios, busca, filtro]);

  const alternarAtivo = async (u) => {
    setOcupado(true);
    try {
      const { data, error } = await supabase.from('usuarios').update({ ativo: !u.ativo }).eq('id', u.id).select();
      if (error) throw error;
      if (!data || data.length === 0) { showError('❌ Nada foi salvo (sem permissão para alterar usuários).'); }
      else { showSuccess(u.ativo ? 'Usuário desativado' : 'Usuário ativado'); setDetalhe({ ...u, ativo: !u.ativo }); onUpdate(); }
    } catch (e) { console.error(e); showError('❌ Erro: ' + e.message); }
    setOcupado(false);
  };

  const confirmarExcluir = async () => {
    setOcupado(true);
    try {
      const { error } = await supabase.from('usuarios').delete().eq('id', excluir.id);
      if (error) throw error;
      showSuccess('✅ Usuário excluído!'); setExcluir(null); setDetalhe(null); onUpdate();
    } catch (e) { console.error(e); showError('❌ Erro: ' + e.message); }
    setOcupado(false);
  };

  return (
    <>
      <button style={css.btnNavy} onClick={() => setForm({ modo: 'novo' })}>+ Novo usuário</button>
      <input style={css.input} placeholder="Buscar nome ou e-mail" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
        {[['todos', 'Todos'], ['ativos', 'Ativos'], ['inativos', 'Inativos'], ['externos', '🔺 Arco Real'], ['entes', '🏛️ Entes']].map(([k, t]) => <Chip key={k} on={filtro === k} onClick={() => setFiltro(k)}>{t}</Chip>)}
      </div>
      <div style={{ fontSize: '0.75rem', color: MUT }}>{lista.length} usuário(s)</div>
      {lista.map(u => (
        <div key={u.id} style={{ ...css.card, cursor: 'pointer' }} onClick={() => setDetalhe(u)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <b style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{u.nome}{temAcessoArcoReal(u) && u.nivel_acesso !== 'arco_real' ? ' 🔺' : ''}</b>
            <Pill ativo={!!u.ativo} />
          </div>
          <div style={{ fontSize: 12, color: MUT, overflowWrap: 'anywhere' }}>{u.email}</div>
          <div style={{ fontSize: 12, color: MUT, marginTop: 2 }}>{rotuloCargo(u.cargo)} · {resumoAcesso(u)}</div>
        </div>
      ))}
      {lista.length === 0 && <div style={{ padding: '1.5rem', textAlign: 'center', color: MUT }}>Nenhum usuário encontrado.</div>}

      {detalhe && !form && !senhaDe && !excluir && (
        <Folha titulo="Usuário" onFechar={() => setDetalhe(null)}>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 2, overflowWrap: 'anywhere' }}>{detalhe.nome}</div>
          <div style={{ fontSize: 13, color: MUT, marginBottom: 10, overflowWrap: 'anywhere' }}>{detalhe.email}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}><Pill ativo={!!detalhe.ativo} /><span style={{ fontSize: 13 }}>{rotuloCargo(detalhe.cargo)}</span></div>
          <div style={{ ...css.card, marginBottom: 10 }}><span style={css.label}>Acesso</span><div style={{ fontSize: 14 }}>{resumoAcesso(detalhe)}</div></div>
          {senhaTempDe(detalhe) && <div style={{ ...css.card, marginBottom: 10 }}><span style={css.label}>Senha temporária</span><div style={{ fontFamily: 'monospace', fontSize: 14, overflowWrap: 'anywhere' }}>🔑 {senhaTempDe(detalhe)}</div></div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button style={css.btnLinha} onClick={() => setForm({ modo: 'editar', usuario: detalhe })}><span>✏️ Editar dados e permissões</span><span>›</span></button>
            <button style={css.btnLinha} onClick={() => setSenhaDe(detalhe)}><span>🔑 Redefinir senha</span><span>›</span></button>
            <button style={css.btnLinha} disabled={ocupado} onClick={() => alternarAtivo(detalhe)}><span>{detalhe.ativo ? '🚫 Desativar usuário' : '✅ Ativar usuário'}</span><span>›</span></button>
            <button style={{ ...css.btnLinha, color: '#ef4444' }} onClick={() => setExcluir(detalhe)}><span>🗑️ Excluir usuário</span><span>›</span></button>
          </div>
        </Folha>
      )}

      {form && (
        <FormUsuario modo={form.modo} usuario={form.usuario} membrosArco={membrosArco} origensEnte={origensEnte} showError={showError}
          onFechar={() => setForm(null)}
          onSalvo={(cred) => { setForm(null); setDetalhe(null); onUpdate(); if (cred) setCredenciais(cred); else showSuccess('✅ Usuário atualizado com sucesso!'); }} />
      )}

      {senhaDe && <RedefinirSenha usuario={senhaDe} showError={showError} showSuccess={showSuccess} onFechar={() => setSenhaDe(null)} onSalvo={() => { setSenhaDe(null); onUpdate(); }} />}

      {excluir && (
        <Folha titulo="Excluir usuário" onFechar={() => setExcluir(null)}
          rodape={<><button style={css.btnCinza} onClick={() => setExcluir(null)}>Cancelar</button><button style={{ ...css.btnNavy, background: '#ef4444' }} disabled={ocupado} onClick={confirmarExcluir}>{ocupado ? 'Excluindo…' : 'Excluir'}</button></>}>
          <div style={{ fontSize: 15 }}>Tem certeza que deseja excluir <b>{excluir.nome}</b>? Essa ação não pode ser desfeita.</div>
        </Folha>
      )}

      {credenciais && (
        <Folha titulo="Usuário criado" onFechar={() => setCredenciais(null)}
          rodape={<><button style={css.btnCinza} onClick={() => setCredenciais(null)}>Fechar</button><button style={css.btnNavy} onClick={() => { navigator.clipboard?.writeText(credenciais.texto).then(() => showSuccess('Credenciais copiadas'), () => showError('Não foi possível copiar')); }}>Copiar credenciais</button></>}>
          <div style={{ fontSize: 14, marginBottom: 8 }}>Passe estas informações para <b>{credenciais.nome}</b>:</div>
          <pre style={{ ...css.card, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 13, margin: 0 }}>{credenciais.texto}</pre>
          <div style={{ fontSize: 12, color: MUT, marginTop: 8 }}>No primeiro acesso, a pessoa entra com a senha temporária e define uma nova.</div>
        </Folha>
      )}
    </>
  );
}

// ───────────── Redefinir senha (mesma regra do PC: grava a senha temporária)
function RedefinirSenha({ usuario, onFechar, onSalvo, showError, showSuccess }) {
  const [senha, setSenha] = useState('');
  const [ver, setVer] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [feito, setFeito] = useState(false);
  const [erro, setErro] = useState('');
  const gerar = () => { const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%'; let s = ''; for (let i = 0; i < 12; i++) s += c.charAt(Math.floor(Math.random() * c.length)); setSenha(s); setVer(true); };
  const salvar = async () => {
    setErro(''); if (senha.length < 6) { setErro('❌ Senha deve ter no mínimo 6 caracteres!'); return; }
    setSalvando(true);
    try {
      const { error } = await supabase.from('usuarios').update({ senha_temporaria: senha }).eq('id', usuario.id);
      if (error) throw error;
      showSuccess('💡 Senha temporária salva!'); setFeito(true);
    } catch (e) { console.error(e); setErro('❌ Erro ao salvar: ' + e.message); showError('❌ Erro ao salvar: ' + e.message); }
    setSalvando(false);
  };
  return (
    <Folha titulo="Redefinir senha" onFechar={feito ? onSalvo : onFechar}
      rodape={feito ? <button style={css.btnNavy} onClick={onSalvo}>Concluir</button> : <><button style={css.btnCinza} onClick={onFechar}>Cancelar</button><button style={css.btnNavy} disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar senha'}</button></>}>
      {erro && <div style={{ background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.45)', color: '#ef4444', borderRadius: 8, padding: '0.6rem 0.75rem', fontSize: 13, marginBottom: 10 }}>{erro}</div>}
      <div style={{ fontSize: 14, marginBottom: 10 }}>Nova senha para <b>{usuario.nome}</b></div>
      {!feito ? (
        <>
          <Campo label="Nova senha (mínimo 6 caracteres)">
            <div style={{ display: 'flex', gap: 6 }}>
              <input style={{ ...css.input, flex: 1 }} type={ver ? 'text' : 'password'} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" />
              <button type="button" onClick={() => setVer(!ver)} style={{ ...css.btnCinza, width: '2.9rem' }}>{ver ? '🙈' : '👁️'}</button>
              <button type="button" onClick={gerar} style={{ ...css.btnCinza, width: '3.6rem' }}>🎲</button>
            </div>
          </Campo>
          <div style={{ fontSize: 12, color: MUT }}>A senha fica registrada no sistema. Para valer no login, é preciso aplicá-la no Supabase (Authentication → Users → Reset Password) ou pedir à pessoa que use "Esqueci minha senha".</div>
        </>
      ) : (
        <div style={{ ...css.card, fontSize: 13 }}>
          <div style={{ marginBottom: 6 }}>✅ Senha temporária salva: <b style={{ fontFamily: 'monospace' }}>{senha}</b></div>
          <div style={{ color: MUT }}>Para valer no login: Supabase → Authentication → Users → {usuario.email} → Reset Password, ou a pessoa usa "Esqueci minha senha".</div>
        </div>
      )}
    </Folha>
  );
}

// ───────────── Formulário (novo / editar)
function FormUsuario({ modo, usuario, membrosArco, origensEnte, onFechar, onSalvo, showError }) {
  const edicao = modo === 'editar';
  const [aba, setAba] = useState('dados');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [f, setF] = useState(() => {
    if (!edicao) return FORM_VAZIO();
    const u = usuario; const b = {};
    Object.keys(SUG_BASE).forEach(k => { b[k] = !!u[k]; });
    return {
      nome: u.nome || '', email: u.email || '', senha: '', cargo: u.cargo, ativo: !!u.ativo,
      arco_real_membro_id: u.arco_real_membro_id || '', ente_origem_id: u.ente_origem_id || '', ente_acesso_estendido: !!u.ente_acesso_estendido, ...b,
      permissoes: u.permissoes && typeof u.permissoes === 'object' ? limparMapa(u.permissoes) : derivarDoLegado(u),
      permissoes_arco_real: u.permissoes_arco_real && typeof u.permissoes_arco_real === 'object' ? u.permissoes_arco_real : null,
    };
  });
  const falha = (m) => { setErro(m); showError(m); };
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const externo = f.cargo === 'arco_real_externo';
  const ente = f.cargo === 'ente_publico';
  const total = ['veneravel', 'administrador'].includes(f.cargo);

  const trocarCargo = (cargo) => { setF(p => (edicao ? { ...p, cargo } : { ...p, ...sugestaoDe(cargo), cargo, permissoes: modeloDoCargo(cargo) })); };
  const aplicarArco = (tipo) => setF(p => ({ ...p, ...sugestaoDe(tipo) }));
  const gerar = () => { const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%'; let s = ''; for (let i = 0; i < 12; i++) s += c.charAt(Math.floor(Math.random() * c.length)); setF(p => ({ ...p, senha: s })); setVerSenha(true); };

  const camposPermissao = () => {
    if (externo || ente) return { permissoes: null };
    const mapa = limparMapa(f.permissoes);
    if (String(f.cargo || '').includes('tesoureiro')) mapa.financeiro = 'editar';
    return { permissoes: mapa, ...colunasLegadoDoMapa(mapa) };
  };
  const camposEnte = () => (ente ? { ente_origem_id: f.ente_origem_id ? Number(f.ente_origem_id) : null, ente_acesso_estendido: !!f.ente_acesso_estendido } : { ente_origem_id: null, ente_acesso_estendido: false });
  const camposArco = () => {
    if (ente) return {};
    const novo = f.permissoes_arco_real;
    if (novo && typeof novo === 'object') return { permissoes_arco_real: limparMapaArcoReal(novo) };
    if (edicao && usuario.permissoes_arco_real != null) return { permissoes_arco_real: null };
    return {};
  };
  const legadoDoForm = () => {
    if (externo) return { canEditMembers: !!f.pode_editar_cadastros, canEdit: !!f.pode_editar_cadastros, canViewFinancial: !!f.pode_visualizar_financeiro, canEditFinancial: !!f.pode_editar_financeiro, pode_editar_presenca: !!f.pode_editar_presenca, canManageUsers: !!f.pode_gerenciar_usuarios };
    const mapa = limparMapa(f.permissoes);
    if (String(f.cargo || '').includes('tesoureiro')) mapa.financeiro = 'editar';
    return montarPermissoesLegado(mapa, { cargo: f.cargo, nivel_acesso: nivelDoCargo(f.cargo) });
  };
  // só as colunas que existem na tabela usuarios (pode_editar_projetos não é coluna)
  const COLUNAS_FLAGS = Object.keys(SUG_BASE).filter(k => k !== 'pode_editar_projetos');
  const flagsLegado = () => { const o = {}; COLUNAS_FLAGS.forEach(k => { o[k] = !!f[k]; }); return o; };

  const salvar = async () => {
    if (!f.nome.trim()) { falha('❌ Informe o nome.'); setAba('dados'); return; }
    if (!f.email.trim()) { falha('❌ Informe o e-mail.'); setAba('dados'); return; }
    if (ente && !f.ente_origem_id) { falha('❌ Selecione a entidade do ente público.'); setAba('dados'); return; }
    if (!edicao && (!f.senha || f.senha.length < 6)) { falha('❌ Senha deve ter no mínimo 6 caracteres!'); setAba('dados'); return; }
    setErro('');
    setSalvando(true);
    try {
      if (edicao) {
        const { data, error } = await supabase.from('usuarios').update({
          nome: f.nome, cargo: f.cargo, nivel_acesso: nivelDoCargo(f.cargo), ativo: f.ativo, ...flagsLegado(),
          arco_real_membro_id: f.arco_real_membro_id || null, ...camposEnte(), ...camposPermissao(), ...camposArco(),
        }).eq('id', usuario.id).select();
        if (error) throw error;
        if (!data || data.length === 0) { falha('❌ Nada foi salvo: nenhuma linha foi alterada (provável falta de permissão/RLS na tabela usuarios).'); setSalvando(false); return; }
        onSalvo(null);
      } else {
        const { data: sessaoAdmin } = await supabase.auth.getSession();
        const tokens = sessaoAdmin?.session ? { access_token: sessaoAdmin.session.access_token, refresh_token: sessaoAdmin.session.refresh_token } : null;
        const { error: authError } = await supabase.auth.signUp({
          email: f.email, password: f.senha,
          options: { data: { nome: f.nome }, emailRedirectTo: window.location.origin + '/primeiro-acesso' },
        });
        if (tokens) {
          const { data: atual } = await supabase.auth.getSession();
          if (atual?.session?.access_token !== tokens.access_token) await supabase.auth.setSession(tokens);
        }
        if (authError) throw authError;
        const { error: dbError } = await supabase.from('usuarios').insert([{
          email: f.email, nome: f.nome, cargo: f.cargo, ativo: f.ativo, senha_temporaria: f.senha, nivel_acesso: nivelDoCargo(f.cargo),
          ...flagsLegado(), arco_real_membro_id: f.arco_real_membro_id || null, ...camposEnte(), ...camposPermissao(), ...camposArco(),
        }]);
        if (dbError) throw dbError;
        const link = window.location.origin + '/primeiro-acesso';
        onSalvo({ nome: f.nome, texto: `📧 E-mail: ${f.email}\n🔑 Senha temporária: ${f.senha}\n🔗 Link: ${link}` });
      }
    } catch (e) { console.error(e); falha((edicao ? '❌ Erro: ' : '❌ Erro ao criar usuário: ') + e.message); }
    setSalvando(false);
  };

  const abaBtn = (k, t) => <button key={k} type="button" onClick={() => setAba(k)} style={{ flex: 1, minHeight: '2.4rem', borderRadius: 8, fontWeight: 700, fontSize: '0.82rem', border: `1px solid ${aba === k ? ACC : BRD2}`, background: aba === k ? ACC : 'transparent', color: aba === k ? '#fff' : TXT }}>{t}</button>;
  const linhaFlag = ([k, t]) => (
    <label key={k} style={{ ...css.card, display: 'flex', alignItems: 'center', gap: 10, minHeight: '2.6rem', padding: '0.4rem 0.7rem' }}>
      <input type="checkbox" checked={!!f[k]} onChange={(e) => set(k, e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0 }} /><span style={{ fontSize: 14 }}>{t}</span>
    </label>
  );

  return (
    <Folha titulo={edicao ? 'Editar usuário' : 'Novo usuário'} onFechar={onFechar} alta
      rodape={<><button style={css.btnCinza} onClick={onFechar}>Cancelar</button><button style={css.btnNavy} disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : edicao ? 'Salvar' : 'Criar usuário'}</button></>}>
      {erro && <div style={{ background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.45)', color: '#ef4444', borderRadius: 8, padding: '0.6rem 0.75rem', fontSize: 13, marginBottom: 10, overflowWrap: 'anywhere' }}>{erro}</div>}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>{abaBtn('dados', '👤 Dados')}{abaBtn('perm', '🔐 Permissões')}</div>

      {aba === 'dados' && (
        <>
          <Campo label="Nome completo *"><input style={css.input} value={f.nome} onChange={(e) => set('nome', e.target.value)} /></Campo>
          <Campo label="E-mail *"><input style={{ ...css.input, opacity: edicao ? 0.6 : 1 }} type="email" inputMode="email" disabled={edicao} value={f.email} onChange={(e) => set('email', e.target.value)} /></Campo>
          {!edicao && (
            <Campo label="Senha * (mínimo 6 caracteres)">
              <div style={{ display: 'flex', gap: 6 }}>
                <input style={{ ...css.input, flex: 1 }} type={verSenha ? 'text' : 'password'} value={f.senha} onChange={(e) => set('senha', e.target.value)} autoComplete="new-password" />
                <button type="button" onClick={() => setVerSenha(!verSenha)} style={{ ...css.btnCinza, width: '2.9rem' }}>{verSenha ? '🙈' : '👁️'}</button>
                <button type="button" onClick={gerar} style={{ ...css.btnCinza, width: '3.6rem' }}>🎲</button>
              </div>
              <div style={{ fontSize: 11, color: MUT, marginTop: 4 }}>Copie a senha antes de criar o usuário.</div>
            </Campo>
          )}
          <Campo label="Cargo *">
            <select style={css.input} value={f.cargo} onChange={(e) => trocarCargo(e.target.value)}>
              {CARGOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
            {!edicao && <div style={{ fontSize: 11, color: ACC, marginTop: 4 }}>As permissões do cargo são aplicadas automaticamente.</div>}
          </Campo>
          <Campo label="Status">
            <select style={css.input} value={String(f.ativo)} onChange={(e) => set('ativo', e.target.value === 'true')}>
              <option value="true">✅ Ativo</option><option value="false">🚫 Inativo</option>
            </select>
          </Campo>

          {ente && (
            <div style={{ ...css.card, background: 'rgba(16,185,129,0.08)', borderColor: 'rgba(16,185,129,0.5)', marginBottom: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>🏛️ Ente público: somente Comodato</div>
              <Campo label="Entidade (origem do recurso) *">
                <select style={css.input} value={f.ente_origem_id} onChange={(e) => set('ente_origem_id', e.target.value)}>
                  <option value="">— Selecione —</option>
                  {origensEnte.map(o => <option key={o.id} value={o.id}>{o.rotulo || o.nome}</option>)}
                </select>
              </Campo>
              <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={!!f.ente_acesso_estendido} onChange={(e) => set('ente_acesso_estendido', e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0, marginTop: 2 }} />
                <span style={{ fontSize: 13 }}><b>Autorização estendida:</b> vê todos os empréstimos (CPF mascarado).</span>
              </label>
            </div>
          )}

          {externo && (
            <div style={{ ...css.card, borderColor: ACC, marginBottom: 10 }}>
              <Campo label="Vincular ao membro do Arco Real *">
                <select style={css.input} value={f.arco_real_membro_id} onChange={(e) => set('arco_real_membro_id', e.target.value)}>
                  <option value="">— Selecione o membro —</option>
                  {membrosArco.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
                </select>
              </Campo>
              <span style={css.label}>Tipo de acesso</span>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 6 }}>
                {(() => { const completo = f.pode_editar_cadastros || f.pode_visualizar_financeiro; return (
                  <>
                    <button type="button" onClick={() => aplicarArco('arco_real_externo')} style={{ ...css.btnCinza, background: !completo ? ACC : 'transparent', color: !completo ? '#fff' : TXT, height: 'auto', minHeight: '2.6rem', padding: '0.4rem' }}>👤 Acesso simples (só meus dados)</button>
                    <button type="button" onClick={() => aplicarArco('arco_real_oficial')} style={{ ...css.btnCinza, background: completo ? ACC : 'transparent', color: completo ? '#fff' : TXT, height: 'auto', minHeight: '2.6rem', padding: '0.4rem' }}>🔺 Cargo oficial (acesso de gestão)</button>
                  </>); })()}
              </div>
            </div>
          )}

          {!externo && !ente && (
            <div style={{ ...css.card, borderColor: ACC }}>
              <Campo label="Vincular ao cadastro no Arco Real (opcional)">
                <select style={css.input} value={f.arco_real_membro_id} onChange={(e) => set('arco_real_membro_id', e.target.value)}>
                  <option value="">— Nenhum vínculo —</option>
                  {membrosArco.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
                </select>
              </Campo>
              <div style={{ fontSize: 11, color: MUT }}>Se a pessoa também tem cadastro no Arco Real, vincule aqui para ela ver "Meus Dados" lá.</div>
            </div>
          )}
        </>
      )}

      {aba === 'perm' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {ente ? (
            <div style={{ fontSize: 13, color: MUT }}>🏛️ Ente público não usa permissões por módulo: acessa apenas o Comodato, somente leitura.</div>
          ) : (
            <>
              {!externo && (
                <PermissoesModulos valor={f.permissoes || {}} onChange={(mapa) => set('permissoes', mapa)} acessoTotal={total}
                  tesoureiro={String(f.cargo || '').includes('tesoureiro')} onAplicarModelo={() => set('permissoes', modeloDoCargo(f.cargo))} />
              )}
              {externo && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>🔐 Permissões</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{FLAGS_ARCO_EXTERNO.map(linhaFlag)}</div>
                </div>
              )}
              <PermissoesArcoReal valor={f.permissoes_arco_real} onChange={(m) => set('permissoes_arco_real', m)} legado={legadoDoForm()} acessoTotal={total}
                temAcessoModulo={externo ? null : (limparMapa(f.permissoes).arco_real === 'ver')} />
            </>
          )}
        </div>
      )}
    </Folha>
  );
}

// ───────────── Acessos (log somente leitura)
const ICONE = { login: '🔓', logout: '🔒', criar: '➕', editar: '✏️', excluir: '🗑️', visualizar: '👁️', exportar: '📥', acessar_tela: '🧭' };
const ACOES_SIMPLES = ['acesso_sistema', 'login', 'logout', 'acessar_tela'];
const fmtDH = (s) => { const d = new Date(s); return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };

function AbaAcessos({ usuarios, showError }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [periodo, setPeriodo] = useState('7'); // 1 | 7 | 30 | 0
  const [usuarioId, setUsuarioId] = useState('');
  const [acao, setAcao] = useState('');
  const [soAlteracoes, setSoAlteracoes] = useState(true);
  const [abertos, setAbertos] = useState({});

  useEffect(() => {
    let vivo = true;
    (async () => {
      setLoading(true);
      try {
        let q = supabase.from('logs_acesso').select('*').order('created_at', { ascending: false }).limit(1000);
        if (periodo !== '0') { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (Number(periodo) - 1)); q = q.gte('created_at', d.toISOString()); }
        if (usuarioId) q = q.eq('usuario_id', usuarioId);
        if (acao) q = q.eq('acao', acao);
        const { data, error } = await q;
        if (error) throw error;
        if (vivo) setLogs(data || []);
      } catch (e) { console.error(e); showError?.('Erro ao carregar logs de acesso'); }
      if (vivo) setLoading(false);
    })();
    return () => { vivo = false; };
  }, [periodo, usuarioId, acao]); // eslint-disable-line

  const nomeDe = (id) => (usuarios || []).find(u => u.id === id)?.nome || 'Usuário não encontrado';
  const exibidos = useMemo(() => (soAlteracoes && !acao ? logs.filter(l => !ACOES_SIMPLES.includes(l.acao)) : logs), [logs, soAlteracoes, acao]);
  const hojeStr = new Date().toDateString();
  const stats = useMemo(() => ({
    total: logs.length,
    usuarios: new Set(logs.map(l => l.usuario_id)).size,
    hoje: logs.filter(l => new Date(l.created_at).toDateString() === hojeStr).length,
  }), [logs]); // eslint-disable-line
  const grupos = useMemo(() => {
    const m = new Map();
    exibidos.forEach(l => { const k = l.usuario_id || '—'; if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
    return [...m.entries()].map(([id, itens]) => ({ id, nome: nomeDe(id), itens })).sort((a, b) => new Date(b.itens[0].created_at) - new Date(a.itens[0].created_at));
  }, [exibidos, usuarios]); // eslint-disable-line

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }} className="m-keep">
        {[[stats.total, 'Registros'], [stats.usuarios, 'Usuários'], [stats.hoje, 'Hoje']].map(([v, t]) => (
          <div key={t} style={{ ...css.card, padding: '0.5rem 0.6rem' }}><div style={{ fontSize: 20, fontWeight: 700 }}>{v}</div><div style={{ fontSize: 11, color: MUT }}>{t}</div></div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
        {[['1', 'Hoje'], ['7', '7 dias'], ['30', '30 dias'], ['0', 'Tudo']].map(([k, t]) => <Chip key={k} on={periodo === k} onClick={() => setPeriodo(k)}>{t}</Chip>)}
      </div>
      <select style={css.input} value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)}>
        <option value="">Todos os usuários</option>
        {[...(usuarios || [])].sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR')).map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}
      </select>
      <select style={css.input} value={acao} onChange={(e) => setAcao(e.target.value)}>
        <option value="">Todas as ações</option>
        {[['login', 'Login'], ['logout', 'Logout'], ['criar', 'Criar'], ['editar', 'Editar'], ['excluir', 'Excluir'], ['visualizar', 'Visualizar'], ['exportar', 'Exportar'], ['acessar_tela', 'Acessar tela']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13 }}>
        <input type="checkbox" checked={soAlteracoes} onChange={(e) => setSoAlteracoes(e.target.checked)} style={{ width: 20, height: 20 }} /> Ocultar acessos simples (login, logout, navegação)
      </label>
      {loading && <div style={{ padding: 20, textAlign: 'center', color: MUT }}>Carregando…</div>}
      {!loading && grupos.length === 0 && <div style={{ padding: '1.5rem', textAlign: 'center', color: MUT }}>Nenhum registro no período.</div>}
      {!loading && grupos.map(g => {
        const aberto = !!abertos[g.id]; const itens = aberto ? g.itens : g.itens.slice(0, 3);
        return (
          <div key={g.id} style={css.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{g.nome}</b><span style={{ fontSize: 12, color: MUT, whiteSpace: 'nowrap' }}>{g.itens.length} registro(s)</span></div>
            {itens.map(l => (
              <div key={l.id} style={{ borderTop: `1px solid ${BRD}`, padding: '5px 0', marginTop: 5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}><span>{ICONE[l.acao] || '📋'} {String(l.acao || '').replace(/_/g, ' ')}</span><span style={{ fontSize: 12, color: MUT, whiteSpace: 'nowrap' }}>{fmtDH(l.created_at)}</span></div>
                {l.detalhes && <div style={{ fontSize: 12, color: MUT, overflowWrap: 'anywhere' }}>{l.detalhes}</div>}
              </div>
            ))}
            {g.itens.length > 3 && (
              <button type="button" onClick={() => setAbertos(a => ({ ...a, [g.id]: !a[g.id] }))} style={{ width: '100%', marginTop: 6, minHeight: '2.25rem', background: 'transparent', border: `1px dashed ${BRD2}`, borderRadius: 8, color: ACC, fontWeight: 700, fontSize: '0.8rem' }}>
                {aberto ? '▴ Recolher' : `▾ Ver mais ${g.itens.length - 3} registro(s)`}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}
