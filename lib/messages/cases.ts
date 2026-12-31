import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendPushToUser } from '@/lib/push/send'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { addMessage } from '@/lib/messages/service'
import {
  aiMayAnswer,
  caseAfterMessage,
  formatWaiting,
  isCaseStaff,
  isWaiting,
  manualStatusChange,
  needsReminder,
  STAFF_ROLES,
  waitingMinutes,
  whatsappWindowOpen,
  type AuthorKind,
  type CaseChannel,
  type CaseStatus,
} from '@/lib/messages/case-core'
import { CASE_NOTIFY, CASE_STATUS_LABELS, CASE_SYSTEM, CASE_TIME_UNITS } from '@/lib/messages/case-texts'

/**
 * Sprawy w Wiadomościach (serwer): status, przejęcie przez księgową, licznik oczekiwania, przypomnienia.
 * Sprawa = rozmowa (message_threads) z kolumnami case_* z migracji 218. Bez migracji wszystko działa
 * jak wcześniej – funkcje po cichu nic nie robią.
 */

type Db = ReturnType<typeof createServiceRoleClient>

export const CASE_COLUMNS =
  'id, company_id, subject, created_by, case_status, case_channel, client_user_id, assigned_to, taken_over_by, taken_over_at, waiting_since, first_response_at, reminded_at, status_changed_at, closed_at'

export interface CaseRow {
  id: string
  company_id: string
  subject: string
  created_by: string | null
  case_status: CaseStatus | null
  case_channel: CaseChannel | null
  client_user_id: string | null
  assigned_to: string | null
  taken_over_by: string | null
  taken_over_at: string | null
  waiting_since: string | null
  first_response_at: string | null
  reminded_at: string | null
  status_changed_at: string | null
  closed_at: string | null
}

const missingColumn = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === '42703' || e.code === 'PGRST204' || /case_|author_kind|column/i.test(e.message ?? ''))

/** Sprawa po id rozmowy; null, gdy rozmowy nie ma albo baza nie ma jeszcze kolumn spraw. */
export async function loadCase(threadId: string, db: Db = createServiceRoleClient()): Promise<CaseRow | null> {
  const { data, error } = await db.from('message_threads').select(CASE_COLUMNS).eq('id', threadId).maybeSingle()
  if (error || !data) return null
  return data as unknown as CaseRow
}

/** Role osób w firmie (user_id → role). */
async function rolesIn(db: Db, companyId: string): Promise<Map<string, string[]>> {
  const { data } = await db.from('company_users').select('user_id, role').eq('company_id', companyId)
  const out = new Map<string, string[]>()
  for (const r of (data ?? []) as { user_id: string; role: string }[])
    out.set(r.user_id, [...(out.get(r.user_id) ?? []), r.role])
  return out
}

/** Księgowe firmy; główna (zaproszona przez właściciela, bez shared_by) pierwsza. */
export async function companyStaff(companyId: string, db: Db = createServiceRoleClient()): Promise<string[]> {
  let rows: { user_id: string; shared_by?: string | null }[] = []
  const withShare = await db
    .from('company_users')
    .select('user_id, shared_by')
    .eq('company_id', companyId)
    .in('role', [...STAFF_ROLES])
  if (!withShare.error) rows = (withShare.data ?? []) as typeof rows
  else {
    const plain = await db
      .from('company_users')
      .select('user_id')
      .eq('company_id', companyId)
      .in('role', [...STAFF_ROLES])
    rows = (plain.data ?? []) as typeof rows
  }
  rows.sort((a, b) => Number(!!a.shared_by) - Number(!!b.shared_by))
  return [...new Set(rows.map(r => r.user_id).filter(Boolean))]
}

/** Klient czy księgowa – wg roli nadawcy w firmie. */
export async function authorKindFor(
  companyId: string,
  senderId: string | null,
  db: Db = createServiceRoleClient(),
): Promise<AuthorKind> {
  if (!senderId) return 'system'
  const roles = (await rolesIn(db, companyId)).get(senderId) ?? []
  return isCaseStaff(roles) ? 'accountant' : 'client'
}

/**
 * Rozmowa staje się sprawą (gdy jeszcze nie jest): kanał, klient, przypisana księgowa (główna),
 * a księgowe firmy, których brakuje w rozmowie, dochodzą jako uczestniczki (widzą ją zgodnie z uprawnieniami).
 */
export async function ensureCase(
  threadId: string,
  opts: { companyId: string; clientUserId: string; channel: CaseChannel },
  db: Db = createServiceRoleClient(),
) {
  const c = await loadCase(threadId, db)
  if (!c) return
  const staff = await companyStaff(opts.companyId, db)
  if (!c.case_status) {
    const { error } = await db
      .from('message_threads')
      .update({
        case_status: 'new',
        case_channel: opts.channel,
        client_user_id: opts.clientUserId,
        assigned_to: staff[0] ?? null,
        status_changed_at: new Date().toISOString(),
      })
      .eq('id', threadId)
      .is('case_status', null)
    if (error && !missingColumn(error)) console.error('[messages/cases] nowa sprawa:', error.message)
  }
  if (staff.length) {
    const { data: members } = await db.from('message_thread_members').select('user_id').eq('thread_id', threadId)
    const have = new Set((members ?? []).map(m => m.user_id as string))
    const add = staff.filter(id => !have.has(id))
    if (add.length)
      await db.from('message_thread_members').insert(add.map(user_id => ({ thread_id: threadId, user_id })))
  }
}

/** Po zapisaniu wiadomości: status, licznik czasu, pierwsza odpowiedź; powiadomienie, gdy sprawa zaczyna czekać. */
export async function applyMessageToCase(input: {
  threadId: string
  companyId: string
  kind: AuthorKind
  at: string
  body: string
  senderId: string | null
  channel?: CaseChannel | null
  /** bez dzwonka „nowa sprawa” (pytanie przekazane przez MiSKę ma już powiadomienie z Centrum AI) */
  quiet?: boolean
}) {
  const db = createServiceRoleClient()
  const c = await loadCase(input.threadId, db)
  if (!c) return
  // Rozmowa między osobami firmy bez księgowej (albo zwykła rozmowa księgowej) staje się sprawą,
  // gdy klient pisze do księgowej – wtedy liczymy czas i pokazujemy status
  if (!c.case_status) {
    if (input.kind !== 'client' || !input.senderId) return
    const staff = await companyStaff(input.companyId, db)
    const { data: members } = await db.from('message_thread_members').select('user_id').eq('thread_id', input.threadId)
    const hasStaff = (members ?? []).some(m => staff.includes(m.user_id as string))
    if (!hasStaff) return
    const assigned = staff.find(id => (members ?? []).some(m => m.user_id === id)) ?? null
    const { error } = await db
      .from('message_threads')
      .update({
        case_status: 'new',
        case_channel: input.channel ?? 'app',
        client_user_id: input.senderId,
        assigned_to: assigned,
      })
      .eq('id', input.threadId)
    if (error) return
    c.case_status = 'new'
    c.client_user_id = input.senderId
    c.assigned_to = assigned
  }
  // W sprawie liczy się klient tej sprawy; inne osoby firmy (np. drugi właściciel) też czekają na księgową
  const patch = caseAfterMessage(c, input.kind, input.at)
  if (!Object.keys(patch).length) return
  // Sprawa zaczyna czekać na księgową (nowa, odpowiedziana albo zamknięta → klient pisze) – wtedy powiadomienie
  const becameWaiting = input.kind === 'client' && (c.case_status === 'new' || !isWaiting(c.case_status))
  const { error } = await db.from('message_threads').update(patch).eq('id', input.threadId)
  if (error) {
    if (!missingColumn(error)) console.error('[messages/cases] status:', error.message)
    return
  }
  if (becameWaiting && !input.quiet)
    await notifyNewCase(db, { ...c, ...patch } as CaseRow, input.body, input.senderId).catch(e =>
      console.error('[messages/cases] powiadomienie:', (e as Error).message),
    )
  // Odpowiedź księgowej w rozmowie WhatsApp zamyka też pytania tego klienta czekające w Centrum AI (bez drugiej odpowiedzi)
  if (input.kind === 'accountant' && c.case_channel === 'whatsapp' && c.client_user_id) {
    await db
      .from('ai_assistant_answers')
      .update({
        accountant_reply: input.body.slice(0, 4000),
        accountant_replied_at: input.at,
        accountant_replied_by: input.senderId,
        proposal_verdict: 'edited',
      })
      .eq('company_id', input.companyId)
      .eq('user_id', c.client_user_id)
      .not('forwarded_at', 'is', null)
      .is('accountant_replied_at', null)
      .then(({ error: e }) => e && !missingColumn(e) && console.error('[messages/cases] Centrum AI:', e.message))
  }
}

/** Dzwonek (i push) dla księgowej: nowa sprawa czeka na odpowiedź. */
async function notifyNewCase(db: Db, c: CaseRow, body: string, senderId: string | null) {
  const staff = c.taken_over_by
    ? [c.taken_over_by]
    : c.assigned_to
      ? [c.assigned_to]
      : await companyStaff(c.company_id, db)
  if (!staff.length) return
  const [{ data: company }, { data: client }] = await Promise.all([
    db.from('companies').select('name').eq('id', c.company_id).maybeSingle(),
    senderId
      ? db.from('users').select('name, email').eq('id', senderId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const companyName = (company?.name as string) ?? ''
  const who = (client?.name as string) || (client?.email as string) || 'Klient'
  const preview = body.replace(/\s+/g, ' ').trim().slice(0, 200)
  const link = `/messages?rozmowa=${c.id}`
  const { error } = await db.from('client_notifications').insert(
    staff.map(id => ({
      company_id: c.company_id,
      user_id: id,
      assigned_to: id,
      title: CASE_NOTIFY.newTitle,
      body: CASE_NOTIFY.newBody(who, companyName, preview),
      type: 'system',
      status: 'unread',
      metadata: { kind: 'message_case_new', thread_id: c.id, link },
    })),
  )
  if (error) console.error('[messages/cases] dzwonek:', error.message)
}

/** Otwarta sprawa klienta na WhatsAppie w tej firmie (najnowsza). */
export async function openWhatsAppCase(
  companyId: string,
  clientUserId: string,
  db: Db = createServiceRoleClient(),
): Promise<CaseRow | null> {
  const { data, error } = await db
    .from('message_threads')
    .select(CASE_COLUMNS)
    .eq('company_id', companyId)
    .eq('client_user_id', clientUserId)
    .eq('case_channel', 'whatsapp')
    .in('case_status', ['new', 'waiting_accountant', 'in_progress', 'answered'])
    .order('last_message_at', { ascending: false })
    .limit(1)
  if (error || !data?.length) return null
  return data[0] as unknown as CaseRow
}

/**
 * Wiadomość klienta z WhatsAppa, gdy księgowa przejęła rozmowę: idzie do sprawy zamiast do MiSKi.
 * Zwraca sprawę, gdy wiadomość została tam zapisana (MiSKa wtedy nie odpowiada); null = normalnie odpowiada MiSKa.
 */
export async function routeToTakenOverCase(input: {
  companyId: string
  userId: string
  body: string
}): Promise<CaseRow | null> {
  const c = await openWhatsAppCase(input.companyId, input.userId)
  if (!c || aiMayAnswer(c)) return null
  const r = await addMessage({
    companyId: input.companyId,
    threadId: c.id,
    senderId: input.userId,
    body: input.body.slice(0, 10000),
    files: [],
    needsSignature: false,
    skipWhatsAppForward: true,
    authorKind: 'client',
    channel: 'whatsapp',
  })
  return 'error' in r ? null : c
}

/** Pytanie z WhatsAppa i odpowiedź MiSKi trafiają do historii sprawy, która czeka na księgową (księgowa widzi, co odpisała MiSKa). */
export async function mirrorAiTurn(input: { companyId: string; userId: string; question: string; answer: string }) {
  if (!input.answer.trim()) return
  const c = await openWhatsAppCase(input.companyId, input.userId)
  if (!c || !isWaiting(c.case_status)) return
  const base = {
    companyId: input.companyId,
    threadId: c.id,
    files: [],
    needsSignature: false,
    skipWhatsAppForward: true,
    channel: 'whatsapp' as const,
  }
  await addMessage({ ...base, senderId: input.userId, body: input.question.slice(0, 10000), authorKind: 'client' })
  await addMessage({ ...base, senderId: null, body: input.answer.slice(0, 10000), authorKind: 'ai', skipPush: true })
}

/**
 * MiSKa nie znała odpowiedzi i przekazała pytanie księgowej (Centrum AI): pytanie, informacja systemowa
 * i propozycja MiSKi (notatka wewnętrzna – klient jej nie widzi) trafiają do sprawy „WhatsApp: osoba”.
 */
export async function escalationToCase(input: {
  companyId: string
  user: { id: string; name: string }
  question: string
  proposal: string | null
  answerId: string | null
}) {
  const { whatsappThreadFor } = await import('@/lib/whatsapp/actions/message')
  const threadId = await whatsappThreadFor(input.companyId, input.user)
  if (!threadId) return
  const base = {
    companyId: input.companyId,
    threadId,
    files: [],
    needsSignature: false,
    skipWhatsAppForward: true,
    channel: 'whatsapp' as const,
    aiAnswerId: input.answerId,
  }
  await addMessage({ ...base, senderId: input.user.id, body: input.question.slice(0, 10000), authorKind: 'client' })
  await addMessage({ ...base, senderId: null, body: CASE_SYSTEM.forwardedByAi, authorKind: 'system', skipPush: true })
  if (input.proposal?.trim()) {
    await addMessage({
      ...base,
      senderId: null,
      body: CASE_SYSTEM.proposal(input.proposal.trim()),
      authorKind: 'ai',
      internal: true,
      skipPush: true,
    })
  }
}

/** Odpowiedź księgowej wysłana z Centrum AI → Pytania klientów trafia też do historii sprawy. */
export async function recordAiCenterReply(input: {
  companyId: string
  clientUserId: string | null
  replierId: string
  body: string
  delivery: string | null
  answerId: string
}) {
  if (!input.clientUserId) return
  const c = await openWhatsAppCase(input.companyId, input.clientUserId)
  if (!c) return
  await addMessage({
    companyId: input.companyId,
    threadId: c.id,
    senderId: input.replierId,
    body: input.body,
    files: [],
    needsSignature: false,
    skipWhatsAppForward: true,
    authorKind: 'accountant',
    channel: 'whatsapp',
    delivery: input.delivery,
    aiAnswerId: input.answerId,
    skipPush: false,
  })
}

export type CaseAction =
  | { action: 'take_over' }
  | { action: 'release' }
  | { action: 'status'; status: CaseStatus }
  | { action: 'move'; companyId: string }

/** Przejęcie, oddanie, zmiana statusu i przeniesienie sprawy przez księgową. Dostęp sprawdza trasa API. */
export async function runCaseAction(
  c: CaseRow,
  a: CaseAction,
  me: { id: string; name: string },
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const db = createServiceRoleClient()
  const now = new Date().toISOString()
  let patch: Record<string, unknown> | null = null
  let note: string | null = null
  if (a.action === 'take_over') {
    if (c.taken_over_by === me.id && c.case_status === 'in_progress') return { ok: true }
    patch = {
      taken_over_by: me.id,
      taken_over_at: now,
      assigned_to: me.id,
      case_status: 'in_progress',
      status_changed_at: now,
      closed_at: null,
    }
    note = CASE_SYSTEM.takenOver(me.name)
  } else if (a.action === 'release') {
    if (!c.taken_over_by) return { ok: true }
    patch = {
      taken_over_by: null,
      taken_over_at: null,
      ...(c.case_status === 'in_progress'
        ? { case_status: c.waiting_since ? 'waiting_accountant' : 'answered', status_changed_at: now }
        : {}),
    }
    note = CASE_SYSTEM.released(me.name)
  } else if (a.action === 'status') {
    patch = manualStatusChange(c, a.status, me.id, now)
    if (!patch) return { ok: true }
    note =
      a.status === 'closed' ? CASE_SYSTEM.closed(me.name) : CASE_SYSTEM.status(me.name, CASE_STATUS_LABELS[a.status])
  } else if (a.action === 'move') {
    return moveCase(c, a.companyId, me)
  }
  if (!patch) return { ok: false, status: 400, error: 'Nieznana operacja' }
  // Warunek na aktualny stan: dwie księgowe naraz nie przejmą tej samej rozmowy
  let q = db.from('message_threads').update(patch).eq('id', c.id)
  if (a.action === 'take_over')
    q = c.taken_over_by ? q.eq('taken_over_by', c.taken_over_by) : q.is('taken_over_by', null)
  const { data, error } = await q.select('id')
  if (error)
    return {
      ok: false,
      status: missingColumn(error) ? 503 : 500,
      error: missingColumn(error) ? 'Statusy spraw nie są jeszcze włączone w bazie (migracja 218)' : 'Błąd bazy',
    }
  if (!data?.length)
    return { ok: false, status: 409, error: 'Ktoś właśnie zmienił tę rozmowę. Odśwież i spróbuj ponownie.' }
  if (note)
    await addMessage({
      companyId: c.company_id,
      threadId: c.id,
      senderId: null,
      body: note,
      files: [],
      needsSignature: false,
      skipWhatsAppForward: true,
      authorKind: 'system',
      skipPush: true,
      skipCase: true,
    })
  return { ok: true }
}

/** Firmy, do których księgowa może przenieść rozmowę: klient i księgowa należą do obu. */
export async function moveTargets(c: CaseRow, meId: string): Promise<{ id: string; name: string }[]> {
  if (!c.client_user_id) return []
  const db = createServiceRoleClient()
  const [{ data: mine }, { data: client }] = await Promise.all([
    db
      .from('company_users')
      .select('company_id, role')
      .eq('user_id', meId)
      .in('role', [...STAFF_ROLES]),
    db.from('company_users').select('company_id').eq('user_id', c.client_user_id),
  ])
  const clientIds = new Set((client ?? []).map(r => r.company_id as string))
  const ids = [...new Set((mine ?? []).map(r => r.company_id as string))].filter(
    id => id !== c.company_id && clientIds.has(id),
  )
  if (!ids.length) return []
  const { data: companies } = await db.from('companies').select('id, name').in('id', ids).is('deleted_at', null)
  return ((companies ?? []) as { id: string; name: string }[]).sort((a, b) => a.name.localeCompare(b.name))
}

async function moveCase(
  c: CaseRow,
  targetId: string,
  me: { id: string; name: string },
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const targets = await moveTargets(c, me.id)
  const target = targets.find(t => t.id === targetId)
  if (!target) return { ok: false, status: 403, error: 'Nie możesz przenieść rozmowy do tej firmy' }
  const db = createServiceRoleClient()
  const { error } = await db.from('message_threads').update({ company_id: targetId }).eq('id', c.id)
  if (error) return { ok: false, status: 500, error: 'Nie udało się przenieść rozmowy' }
  await Promise.all([
    db.from('messages').update({ company_id: targetId }).eq('thread_id', c.id),
    db.from('message_attachments').update({ company_id: targetId }).eq('thread_id', c.id),
  ])
  // Uczestnicy spoza nowej firmy tracą dostęp (requireThreadMember sprawdza firmę), księgowe nowej firmy dochodzą
  await ensureCase(
    c.id,
    { companyId: targetId, clientUserId: c.client_user_id ?? me.id, channel: c.case_channel ?? 'app' },
    db,
  )
  await addMessage({
    companyId: targetId,
    threadId: c.id,
    senderId: null,
    body: CASE_SYSTEM.moved(me.name, target.name),
    files: [],
    needsSignature: false,
    skipWhatsAppForward: true,
    authorKind: 'system',
    skipPush: true,
    skipCase: true,
  })
  return { ok: true }
}

/**
 * Co godzinę (cron whatsapp-queue): sprawy czekające dłużej niż CASE_OVERDUE_HOURS → dzwonek i push
 * dla księgowej prowadzącej / przypisanej (albo wszystkich księgowych firmy). Najwyżej raz na 24 h na sprawę.
 */
export async function remindOverdueCases(now = Date.now()): Promise<{ checked: number; reminded: number }> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('message_threads')
    .select(CASE_COLUMNS)
    .in('case_status', ['new', 'waiting_accountant', 'in_progress'])
    .not('waiting_since', 'is', null)
    .order('waiting_since', { ascending: true })
    .limit(300)
  if (error) return { checked: 0, reminded: 0 }
  const rows = (data ?? []) as unknown as CaseRow[]
  let reminded = 0
  for (const c of rows) {
    if (!needsReminder(c, now)) continue
    const staff = c.taken_over_by
      ? [c.taken_over_by]
      : c.assigned_to
        ? [c.assigned_to]
        : await companyStaff(c.company_id, db)
    if (!staff.length) continue
    const [{ data: company }, { data: client }] = await Promise.all([
      db.from('companies').select('name').eq('id', c.company_id).maybeSingle(),
      c.client_user_id
        ? db.from('users').select('name, email').eq('id', c.client_user_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    const who = (client?.name as string) || (client?.email as string) || 'Klient'
    const waited = formatWaiting(waitingMinutes(c.waiting_since, now), CASE_TIME_UNITS)
    const body = CASE_NOTIFY.overdueBody(who, (company?.name as string) ?? '', waited)
    const link = `/messages?rozmowa=${c.id}`
    await db.from('client_notifications').insert(
      staff.map(id => ({
        company_id: c.company_id,
        user_id: id,
        assigned_to: id,
        title: CASE_NOTIFY.overdueTitle,
        body,
        type: 'system',
        status: 'unread',
        metadata: { kind: 'message_case_overdue', thread_id: c.id, link },
      })),
    )
    for (const id of staff)
      await sendPushToUser(id, {
        title: CASE_NOTIFY.overdueTitle,
        body,
        url: link,
        companyId: c.company_id,
        tag: `case-${c.id}`,
        urgent: true,
      }).catch(() => 0)
    await db
      .from('message_threads')
      .update({ reminded_at: new Date(now).toISOString() })
      .eq('id', c.id)
    reminded++
  }
  return { checked: rows.length, reminded }
}

/** Okno 24 h WhatsApp klienta: czy napisał do MiSKi w ostatniej dobie (null = brak numeru przy koncie). */
export async function clientWhatsAppWindowOpen(userId: string): Promise<boolean | null> {
  const db = createServiceRoleClient()
  const { data: u } = await db.from('users').select('phone').eq('id', userId).maybeSingle()
  const phone = u?.phone ? normalizePhone(u.phone as string) : null
  if (!phone) return null
  const { data } = await db
    .from('whatsapp_messages')
    .select('created_at')
    .eq('direction', 'incoming')
    .in('user_phone', phoneVariants(phone))
    .order('created_at', { ascending: false })
    .limit(1)
  return whatsappWindowOpen((data?.[0]?.created_at as string | undefined) ?? null)
}
