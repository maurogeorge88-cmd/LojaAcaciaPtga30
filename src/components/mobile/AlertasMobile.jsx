// Central de alertas do celular (início do app): visitas para confirmar, visitas recusadas,
// aniversariantes de hoje. Cada alerta leva à tela correspondente. Atualiza a cada 10 s, ao voltar para o app, ao chegar um aviso (push) e em tempo real.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../supabaseClient';

const hojeMD = () => { const d = new Date(); return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function useAlertasMobile({ userData, irmaos, podeConfirmar }) {
  const email = String(userData?.email || '').toLowerCase();
  const [visitas, setVisitas] = useState({ pend: 0, recus: 0 });

  useEffect(() => {
    let vivo = true;
    const buscar = async () => {
      if (document.hidden) return;
      const { data, error } = await supabase.from('visitas_externas_pendentes').select('status, solicitante_email').in('status', ['pendente', 'recusada']);
      if (!vivo || error) return;   // tabela ainda não criada: sem alerta
      setVisitas({
        pend: podeConfirmar ? (data || []).filter(x => x.status === 'pendente').length : 0,
        recus: (data || []).filter(x => x.status === 'recusada' && String(x.solicitante_email).toLowerCase() === email).length,
      });
    };
    buscar();
    const t = setInterval(buscar, 10000);
    // atualiza na hora quando o app volta para a frente / a rede volta
    const aoVoltar = () => { if (!document.hidden) buscar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', aoVoltar);
    window.addEventListener('pageshow', aoVoltar);
    window.addEventListener('online', aoVoltar);
    // push recebido com o app aberto (service worker avisa)
    const aoMensagem = (ev) => { if (ev?.data?.tipo === 'push') buscar(); };
    try { navigator.serviceWorker?.addEventListener('message', aoMensagem); } catch (e) { /* ignora */ }
    // tempo real (se a tabela estiver na publicação do Supabase; senão o intervalo cobre)
    let canal = null;
    try {
      canal = supabase.channel('alertas-visitas-pend')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'visitas_externas_pendentes' }, () => buscar())
        .subscribe();
    } catch (e) { /* ignora */ }
    return () => {
      vivo = false; clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', aoVoltar);
      window.removeEventListener('pageshow', aoVoltar);
      window.removeEventListener('online', aoVoltar);
      try { navigator.serviceWorker?.removeEventListener('message', aoMensagem); } catch (e) { /* ignora */ }
      if (canal) { try { supabase.removeChannel(canal); } catch (e) { /* ignora */ } }
    };
  }, [email, podeConfirmar]);

  const aniversariantes = useMemo(() => {
    const md = hojeMD();
    return (irmaos || []).filter(i => i?.data_nascimento && String(i.data_nascimento).slice(5, 10) === md
      && String(i.situacao || '').toLowerCase() !== 'falecido' && String(i.status || 'ativo').toLowerCase() === 'ativo');
  }, [irmaos]);

  const alertas = [];
  if (visitas.pend > 0) alertas.push({ id: 'visitas-pend', cor: '#f59e0b', titulo: 'Visita para confirmar', sub: `${visitas.pend} aguardando confirmação`, tela: 'visitas' });
  if (visitas.recus > 0) alertas.push({ id: 'visitas-recus', cor: '#ef4444', titulo: 'Visita recusada', sub: `${visitas.recus} para corrigir e reenviar`, tela: 'visitas' });
  if (aniversariantes.length > 0) alertas.push({ id: 'aniv', cor: '#3b82f6', titulo: 'Aniversariantes de hoje', sub: aniversariantes.slice(0, 3).map(i => String(i.nome || '').split(' ').slice(0, 2).join(' ')).join(', ') + (aniversariantes.length > 3 ? ` e mais ${aniversariantes.length - 3}` : ''), tela: 'aniversariantes' });
  return alertas;
}

export default function AlertasMobile({ alertas, onAbrir }) {
  if (!alertas?.length) return null;
  return (
    <div style={{ marginBottom: '0.9rem' }}>
      <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-text-muted)', margin: '0 0 0.4rem' }}>🔔 Alertas ({alertas.length})</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {alertas.map(a => (
          <button key={a.id} onClick={() => onAbrir(a.tela)} style={{ display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left', background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderLeft: `4px solid ${a.cor}`, borderRadius: 10, padding: '0.55rem 0.75rem' }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontWeight: 700, fontSize: '0.88rem' }}>{a.titulo}</span>
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{a.sub}</span>
            </span>
            <span style={{ color: 'var(--color-text-muted)', fontSize: '1.2rem' }}>›</span>
          </button>
        ))}
      </div>
    </div>
  );
}
