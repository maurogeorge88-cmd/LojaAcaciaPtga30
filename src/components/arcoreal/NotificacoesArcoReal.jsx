// supabase/functions/enviar-avisos-arcoreal/index.ts
// Avisos (push) do Arco Real. Mesmo molde da enviar-push da Loja, mas separada dela:
// usa os mesmos aparelhos (push_subscriptions) e as mesmas chaves VAPID, e lê as regras
// da tabela arco_real_notificacoes_config (tela Arco Real → Avisos e Notificações).
//
// Quem pode chamar:
//   • o agendamento do banco (pg_cron / pg_net) com o cabeçalho x-push-secret (= PUSH_SECRET);
//   • a tela, pelo botão "Enviar agora", com o login do usuário: só Administrador e 1º Principal
//     (conferido pela função SQL ar_pode_gerir_avisos).
// Corpo:
//   { acao: 'disparar', tipo: 'ar_sessao_proxima' | 'ar_sessao_hoje' | 'ar_licenca_vencendo' | 'ar_aniversariantes' | 'ar_pendencias', manual?: true }
//   { acao: 'avulso', titulo, mensagem, url, destinatarios: [{ membro_id, nome, email }] }
// Publicar com:  supabase functions deploy enviar-avisos-arcoreal --no-verify-jwt
// Secrets (os mesmos da enviar-push): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PUSH_SECRET
// E-mail: ainda não sai por esta função (fica para a próxima etapa).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-push-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const norm = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
const CARGO_ADMIN = 'Administrador'
const curto = (n: string) => String(n || '').trim().split(/\s+/).slice(0, 2).join(' ')
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
// Hoje em Cuiabá (UTC-4)
const hojeCuiaba = () => new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10)
const maisDias = (iso: string, n: number) =>
  new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n)).toISOString().slice(0, 10)
const elegivel = (m: any) =>
  !!m && m.ativo !== false && !m.homenagem && ['regular', 'licenciado'].includes(String(m.situacao || '').trim().toLowerCase())
const ehAdmin = (u: any) => u?.ativo !== false && (u?.nivel_acesso === 'admin' || norm(u?.cargo) === 'administrador')

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  const URL_SB = Deno.env.get('SUPABASE_URL') ?? ''
  const sb = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')

  // ── Quem está chamando ──
  const porAgendamento = req.headers.get('x-push-secret') === Deno.env.get('PUSH_SECRET')
  if (!porAgendamento) {
    const auth = req.headers.get('Authorization') || ''
    if (!auth) return json({ ok: false, erro: 'não autorizado' }, 401)
    const usr = createClient(URL_SB, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: auth } } })
    const { data: pode, error } = await usr.rpc('ar_pode_gerir_avisos')
    if (error || pode !== true) return json({ ok: false, erro: 'Somente Administrador e 1º Principal podem enviar avisos do Arco Real.' }, 403)
  }

  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com',
    Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
  )

  const corpo = await req.json().catch(() => ({}))
  const acao = corpo.acao || 'disparar'
  const manual = !porAgendamento || corpo.manual === true
  const hoje = hojeCuiaba()

  // ── Dados base: companheiros, administradores e cargos da gestão atual ──
  const [{ data: membros }, { data: usuarios }, { data: corpoAdm }] = await Promise.all([
    sb.from('arco_real_membros').select('id, nome, email, situacao, ativo, homenagem, data_nascimento'),
    sb.from('usuarios').select('nome, email, nivel_acesso, cargo, ativo'),
    sb.from('arco_real_corpo_administrativo').select('cargo, ano_exercicio, membro_id'),
  ])
  const porId = new Map((membros || []).map((m: any) => [String(m.id), m]))
  const admins = (usuarios || []).filter((u: any) => ehAdmin(u) && u.email)
  const anos = [...new Set((corpoAdm || []).map((r: any) => String(r.ano_exercicio)))].sort((a, b) => b.localeCompare(a))
  const anoGestao = anos.find((a) => a <= hoje.slice(0, 4)) || anos[0]
  const gestao = (corpoAdm || []).filter((r: any) => String(r.ano_exercicio) === anoGestao)
  // Trava final: só companheiros ativos, regulares e licenciados (sem o de homenagem) e os administradores
  const permitidos = new Set<string>([
    ...(membros || []).filter((m: any) => elegivel(m) && m.email).map((m: any) => String(m.email).toLowerCase()),
    ...admins.map((a: any) => String(a.email).toLowerCase()),
  ])

  const registrar = async (tipo: string, extra: Record<string, unknown>) => {
    try { await sb.from('arco_real_notificacoes_log').insert([{ tipo, canal: 'push', ...extra }]) } catch (_) { /* ignora */ }
  }
  const jaEnviado = async (tipo: string, referencia: string) => {
    const { data } = await sb.from('arco_real_notificacoes_log').select('id').eq('tipo', tipo).eq('canal', 'ref').eq('referencia', referencia).limit(1)
    return !!data?.length
  }

  // Envia uma mensagem para uma lista de e-mails (todos os aparelhos de cada um)
  const enviarPara = async (emails: string[], msg: Record<string, unknown>) => {
    const lista = [...new Set(emails.map((e) => String(e).toLowerCase()))].filter((e) => permitidos.has(e))
    if (!lista.length) return { pessoas: 0, aparelhos: 0, enviados: 0 }
    const { data: subs } = await sb.from('push_subscriptions').select('endpoint, p256dh, auth, email').in('email', lista)
    let enviados = 0; const mortos: string[] = []
    await Promise.all((subs || []).map(async (s: any) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 3600, urgency: 'high' })
        enviados++
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) mortos.push(s.endpoint)
        else console.error('push falhou:', e?.statusCode, e?.body)
      }
    }))
    if (mortos.length) await sb.from('push_subscriptions').delete().in('endpoint', mortos)
    return { pessoas: lista.length, aparelhos: (subs || []).length, enviados }
  }

  // ── Aviso avulso (aba "Enviar agora") ──
  if (acao === 'avulso') {
    const titulo = String(corpo.titulo || '').trim().slice(0, 80)
    if (!titulo) return json({ ok: false, erro: 'Informe o título.' }, 400)
    const mensagem = String(corpo.mensagem || '').trim().slice(0, 600)
    const url = /^\/\?area=arco_real&tela=ar-[a-z-]+$/.test(String(corpo.url || '')) ? corpo.url : '/?area=arco_real&tela=ar-dashboard'
    const emails = (corpo.destinatarios || []).map((d: any) => d?.email).filter(Boolean)
    const r = await enviarPara(emails, { title: `Arco Real · ${titulo}`, body: mensagem || titulo, tag: `ar-avulso-${Date.now()}`, url })
    await registrar('ar_avulso', { enviados: r.enviados, detalhe: `${titulo} (${r.pessoas} pessoa(s), ${r.aparelhos} aparelho(s))`.slice(0, 200) })
    return json({ ok: true, push: r.enviados, pessoas: r.pessoas })
  }

  // ── Avisos configurados ──
  const tipo = String(corpo.tipo || '')
  const { data: cfg } = await sb.from('arco_real_notificacoes_config').select('*').eq('tipo', tipo).maybeSingle()
  if (!cfg) return json({ ok: false, erro: 'Aviso não encontrado.' }, 400)
  if (!cfg.ativo && !manual) return json({ ok: true, ignorado: true, desativado: true })
  if (!(cfg.canais || []).includes('push')) return json({ ok: true, nada: true, detalhe: 'Push desligado neste aviso' })

  // Destinatários pela regra da tela (mesma conta da tela)
  const destinatarios = (): string[] => {
    const set = new Set<string>()
    const addMembro = (id: unknown) => { const m = porId.get(String(id)); if (elegivel(m) && m.email) set.add(String(m.email).toLowerCase()) }
    ;(cfg.cargos || []).forEach((cargo: string) => {
      if (cargo === CARGO_ADMIN) admins.forEach((a: any) => set.add(String(a.email).toLowerCase()))
      else gestao.filter((r: any) => r.cargo === cargo).forEach((r: any) => addMembro(r.membro_id))
    })
    const sit = (cfg.situacoes || []).map((s: string) => String(s).toLowerCase())
    if (sit.length) (membros || []).filter((m: any) => elegivel(m) && sit.includes(String(m.situacao).toLowerCase())).forEach((m: any) => addMembro(m.id))
    ;(cfg.incluir_ids || []).forEach((id: string) => addMembro(id))
    ;(cfg.excluir_ids || []).forEach((id: string) => { const m = porId.get(String(id)); if (m?.email) set.delete(String(m.email).toLowerCase()) })
    return [...set]
  }
  // Referência para não repetir o mesmo aviso (só no automático; o manual sempre envia)
  const filtrarNovos = async <T>(itens: T[], ref: (x: T) => string) => {
    if (manual) return itens
    const out: T[] = []
    for (const x of itens) if (!(await jaEnviado(tipo, ref(x)))) out.push(x)
    return out
  }
  const fim = async (detalhe: string, extra: Record<string, unknown> = {}) => {
    if (manual) await registrar(tipo, { enviados: 0, detalhe })   // no automático não enche o histórico
    return json({ ok: true, nada: true, detalhe, ...extra })
  }

  let msg: Record<string, unknown> | null = null
  let referencias: string[] = []
  let pessoais = 0

  if ((tipo === 'ar_sessao_proxima' || tipo === 'ar_sessao_hoje') && manual && corpo.evento_id) {
    // Botão "Enviar agora" com a sessão escolhida na tela (qualquer data futura, sem olhar o prazo)
    const { data: e } = await sb.from('arco_real_cronograma').select('id, titulo, data_evento, hora_inicio, status').eq('id', corpo.evento_id).maybeSingle()
    if (!e || e.status === 'cancelado') return await fim('Sessão não encontrada ou cancelada')
    const iso = String(e.data_evento).slice(0, 10)
    const n = Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(+hoje.slice(0, 4), +hoje.slice(5, 7) - 1, +hoje.slice(8, 10))) / 86400000)
    const quando = n <= 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`
    const padrao = `${e.titulo || 'Sessão'}: ${dm(iso)}${e.hora_inicio ? ` às ${String(e.hora_inicio).slice(0, 5)}` : ''}.`
    msg = {
      title: `Arco Real · ${e.titulo || 'Sessão'} ${quando}`,
      body: String(corpo.mensagem || '').trim().slice(0, 300) || padrao,
      tag: `ar-sessao-${e.id}-manual-${Date.now()}`, url: '/?area=arco_real&tela=ar-cronograma',
    }
  } else if (tipo === 'ar_sessao_proxima' || tipo === 'ar_sessao_hoje') {
    const dias: number[] = tipo === 'ar_sessao_hoje' ? [0] : (cfg.dias_antes || []).filter((d: number) => d >= 0)
    if (!dias.length) return await fim('Nenhum prazo marcado')
    const datas = dias.map((d) => ({ d, data: maisDias(hoje, d) }))
    const { data: evs } = await sb.from('arco_real_cronograma').select('id, titulo, tipo, data_evento, hora_inicio, status')
      .in('data_evento', datas.map((x) => x.data)).neq('status', 'cancelado').neq('tipo', 'feriado').order('data_evento')
    const itens = (evs || []).map((e: any) => ({ e, d: datas.find((x) => x.data === String(e.data_evento).slice(0, 10))!.d }))
    const novos = await filtrarNovos(itens, (x) => `${x.e.id}|${tipo === 'ar_sessao_hoje' ? 'hoje' : x.d}`)
    if (!novos.length) return await fim(tipo === 'ar_sessao_hoje' ? 'Sem sessão hoje' : 'Nenhuma sessão nos prazos marcados')
    referencias = novos.map((x) => `${x.e.id}|${tipo === 'ar_sessao_hoje' ? 'hoje' : x.d}`)
    const hora = (e: any) => (e.hora_inicio ? ` às ${String(e.hora_inicio).slice(0, 5)}` : '')
    const quando = (d: number) => (d === 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`)
    const primeiro = novos[0]
    msg = {
      title: tipo === 'ar_sessao_hoje' ? 'Arco Real · Sessão hoje' : `Arco Real · ${primeiro.e.titulo || 'Sessão'} ${quando(primeiro.d)}`,
      body: novos.slice(0, 3).map((x) => `${x.e.titulo || 'Sessão'}: ${dm(String(x.e.data_evento))}${hora(x.e)}`).join('; ') + (novos.length > 3 ? ` e mais ${novos.length - 3}` : ''),
      tag: `ar-sessao-${tipo}-${hoje}`, url: '/?area=arco_real&tela=ar-cronograma',
    }
  } else if (tipo === 'ar_licenca_vencendo') {
    const dias: number[] = cfg.dias_antes || []
    const datas = dias.filter((d) => d >= 0).map((d) => ({ d, data: maisDias(hoje, d) }))
    const { data: sits } = await sb.from('arco_real_situacoes').select('id, membro_id, tipo_situacao, data_fim, status').not('data_fim', 'is', null)
    const abertas = (sits || []).filter((s: any) => (s.status || 'ativa') === 'ativa' && porId.get(String(s.membro_id)))
    const itens: { s: any; d: number }[] = []
    abertas.forEach((s: any) => {
      const df = String(s.data_fim).slice(0, 10)
      const alvo = datas.find((x) => x.data === df)
      if (alvo) itens.push({ s, d: alvo.d })
      else if (dias.includes(-1) && df < hoje) itens.push({ s, d: -1 })
    })
    // vencida não encerrada: avisa uma vez (no automático)
    const novos = await filtrarNovos(itens, (x) => `${x.s.id}|${x.d}|${x.s.data_fim}`)
    if (!novos.length) return await fim('Nenhuma licença vencendo nos prazos marcados')
    referencias = novos.map((x) => `${x.s.id}|${x.d}|${x.s.data_fim}`)
    novos.sort((a, b) => a.d - b.d)
    const NOMES: Record<string, string> = { licenciado: 'licença', suspenso: 'suspensão' }
    const nomeTipo = (t: string) => NOMES[t] || t
    const quando = (d: number) => (d === -1 ? 'venceu e não foi encerrada' : d === 0 ? 'vence hoje' : `vence em ${d} dias`)
    // Aviso ao próprio companheiro
    if (cfg.proprio_membro) {
      for (const x of novos) {
        const m = porId.get(String(x.s.membro_id))
        if (!m?.email || x.d === -1) continue
        const r = await enviarPara([m.email], {
          title: x.d === 0 ? `Sua ${nomeTipo(x.s.tipo_situacao)} vence hoje` : `Sua ${nomeTipo(x.s.tipo_situacao)} vence em ${x.d} dias`,
          body: `Comp∴ ${curto(m.nome)}, sua ${nomeTipo(x.s.tipo_situacao)} no Arco Real ${quando(x.d)} (${dm(String(x.s.data_fim))}). Em caso de dúvida, procure o Escriba.`,
          tag: `ar-licenca-pessoal-${x.s.id}-${x.d}`, url: '/?area=arco_real&tela=ar-dashboard',
        })
        pessoais += r.enviados
      }
    }
    msg = {
      title: novos.some((x) => x.d === 0) ? 'Arco Real · Licença vence hoje' : 'Arco Real · Licença vencendo',
      body: novos.slice(0, 3).map((x) => `Comp∴ ${curto(porId.get(String(x.s.membro_id))?.nome)}: ${nomeTipo(x.s.tipo_situacao)} ${quando(x.d)} (${dm(String(x.s.data_fim))})`).join('; ')
        + (novos.length > 3 ? ` e mais ${novos.length - 3}` : ''),
      tag: `ar-licencas-${hoje}`, url: '/?area=arco_real&tela=ar-licencas',
    }
  } else if (tipo === 'ar_aniversariantes') {
    const md = hoje.slice(5, 10)
    const lista = (membros || []).filter((m: any) => elegivel(m) && m.data_nascimento && String(m.data_nascimento).slice(5, 10) === md)
    const novos = await filtrarNovos(lista.length ? [hoje] : [], (x) => x)
    if (!novos.length) return await fim(lista.length ? 'Já avisado hoje' : 'Sem aniversariantes hoje')
    referencias = [hoje]
    msg = {
      title: 'Arco Real · Aniversariante de hoje',
      body: lista.slice(0, 3).map((m: any) => `Comp∴ ${curto(m.nome)}`).join(', ') + (lista.length > 3 ? ` e mais ${lista.length - 3}` : '') + ' 🎂',
      tag: `ar-aniv-${md}`, url: '/?area=arco_real&tela=ar-dashboard',
    }
  } else if (tipo === 'ar_pendencias') {
    const { data: lan } = await sb.from('arco_real_lancamentos').select('origem_membro_id, valor, tipo, data_vencimento')
      .eq('status', 'pendente').eq('tipo', 'receita').not('origem_membro_id', 'is', null).lt('data_vencimento', hoje)
    const porMembro = new Map<string, number>()
    ;(lan || []).forEach((l: any) => porMembro.set(String(l.origem_membro_id), (porMembro.get(String(l.origem_membro_id)) || 0) + Number(l.valor || 0)))
    if (!porMembro.size) return await fim('Nenhuma pendência vencida')
    const total = [...porMembro.values()].reduce((a, b) => a + b, 0)
    const ref = hoje.slice(0, 7)
    const novos = await filtrarNovos([ref], (x) => x)
    if (!novos.length) return await fim('Já avisado neste mês')
    referencias = [ref]
    msg = {
      title: 'Arco Real · Pendências financeiras',
      body: `${porMembro.size} companheiro(s) com valores vencidos, total de R$ ${total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
      tag: `ar-pendencias-${ref}`, url: '/?area=arco_real&tela=ar-inadimplentes',
    }
  } else {
    return json({ ok: false, erro: 'tipo inválido' }, 400)
  }

  const r = await enviarPara(destinatarios(), msg!)
  const detalhe = `${String(msg!.body).slice(0, 150)}${manual ? ' · manual' : ''}${pessoais ? ` · ${pessoais} aviso(s) pessoal(is)` : ''}`
  await registrar(tipo, { enviados: r.enviados + pessoais, detalhe })
  // marcas para não repetir o mesmo aviso (canal 'ref' não aparece no histórico)
  if (referencias.length) {
    try { await sb.from('arco_real_notificacoes_log').insert(referencias.map((ref) => ({ tipo, canal: 'ref', referencia: ref }))) } catch (_) { /* ignora */ }
  }
  return json({ ok: true, push: r.enviados + pessoais, pessoas: r.pessoas })
})
