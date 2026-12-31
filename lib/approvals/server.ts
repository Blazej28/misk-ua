import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendPushToUser } from '@/lib/push/send'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { appBaseUrl } from '@/lib/invoicing/invoice-email'
import { withCompany } from '@/lib/company-link'
import { cleanSteps, matchPath, nextState, type ApprovalKind, type ApprovalPath, type ApprovalTarget } from './core'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Ścieżki akceptacji – serwer: start akceptacji, decyzje na etapach, powiadomienia akceptujących
 * i blokada wysyłki do KSeF faktury sprzedaży bez akceptacji.
 * target 'ksef' = ksef_imported_invoices (faktury zakupu), 'sale' = sales_invoices.
 */

const TABLE: Record<ApprovalTarget, string> = { ksef: 'ksef_imported_invoices', sale: 'sales_invoices' }
const KIND: Record<ApprovalTarget, ApprovalKind> = { ksef: 'purchase', sale: 'sale' }

export interface InvoiceApprovalRow {
  id: string
  company_id: string
  number: string | null
  counterparty: string | null
  gross: number
  category_id: string | null
  approval_path_id: string | null
  approval_step: number | null
  approval_status: string | null
}

function normalizePath(r: Record<string, unknown>): ApprovalPath {
  return {
    id: String(r.id),
    company_id: String(r.company_id),
    kind: r.kind as ApprovalKind,
    name: String(r.name ?? ''),
    min_amount: r.min_amount === null || r.min_amount === undefined ? null : Number(r.min_amount),
    max_amount: r.max_amount === null || r.max_amount === undefined ? null : Number(r.max_amount),
    category_id: (r.category_id as string | null) ?? null,
    steps: cleanSteps(r.steps),
    active: r.active !== false,
    created_at: String(r.created_at ?? ''),
  }
}

export async function loadPaths(
  companyId: string,
  kind?: ApprovalKind,
  opts: { strict?: boolean } = {},
): Promise<ApprovalPath[]> {
  let q = createServiceRoleClient().from('approval_paths').select('*').eq('company_id', companyId).order('created_at')
  if (kind) q = q.eq('kind', kind)
  const { data, error } = await q
  if (error) {
    // Tabela jeszcze nie istnieje (przed uruchomieniem 108): akceptacje wyłączone
    const missing = /does not exist|schema cache/i.test(error.message)
    if (!missing) console.error('[approvals] paths:', error.message)
    // Bramka przed KSeF: błąd bazy nie może wyglądać jak „firma bez ścieżek akceptacji”
    if (!missing && opts.strict) throw new Error(error.message)
    return []
  }
  return (data ?? []).map(r => normalizePath(r as Record<string, unknown>))
}

export async function loadPath(id: string | null): Promise<ApprovalPath | null> {
  if (!id) return null
  const { data } = await createServiceRoleClient().from('approval_paths').select('*').eq('id', id).maybeSingle()
  return data ? normalizePath(data as Record<string, unknown>) : null
}

export async function loadInvoice(
  target: ApprovalTarget,
  id: string,
  opts: { strict?: boolean } = {},
): Promise<InvoiceApprovalRow | null> {
  const sb = createServiceRoleClient()
  if (target === 'ksef') {
    const { data } = await sb
      .from('ksef_imported_invoices')
      .select(
        'id, company_id, invoice_number, seller_name, gross_amount, gross_pln, category_id, approval_path_id, approval_step, approval_status',
      )
      .eq('id', id)
      .maybeSingle()
    if (!data) return null
    return {
      id: data.id,
      company_id: data.company_id,
      number: data.invoice_number,
      counterparty: data.seller_name,
      gross: Number(data.gross_pln ?? data.gross_amount ?? 0),
      category_id: data.category_id ?? null,
      approval_path_id: data.approval_path_id ?? null,
      approval_step: data.approval_step ?? null,
      approval_status: data.approval_status ?? null,
    }
  }
  const { data, error } = await sb
    .from('sales_invoices')
    .select(
      'id, company_id, number, buyer_name, gross_total, gross_pln, approval_path_id, approval_step, approval_status',
    )
    .eq('id', id)
    .maybeSingle()
  if (error && opts.strict && !/does not exist|schema cache/i.test(error.message)) throw new Error(error.message)
  if (!data) return null
  return {
    id: data.id,
    company_id: data.company_id,
    number: data.number,
    counterparty: data.buyer_name,
    gross: Number(data.gross_pln ?? data.gross_total ?? 0),
    category_id: null,
    approval_path_id: data.approval_path_id ?? null,
    approval_step: data.approval_step ?? null,
    approval_status: data.approval_status ?? null,
  }
}

export function invoiceLink(target: ApprovalTarget, id: string): string {
  return target === 'ksef' ? `/ksef/${id}` : `/invoices/sales/${id}`
}

/**
 * Osoby z firmy, które mogą akceptować (jak lista „people” w GET /api/approvals/paths: bez „Tylko podgląd” i Kadr).
 * Akceptujący spoza firmy nie dostaje powiadomień ani nie jest pokazywany z imienia.
 */
export async function approverMembers(companyId: string, ids: string[], anyRole = false): Promise<Set<string>> {
  const uniq = [...new Set(ids.filter(Boolean).map(String))]
  if (!uniq.length) return new Set()
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('user_id, role')
    .eq('company_id', companyId)
    .in('user_id', uniq)
  return new Set(
    ((data ?? []) as { user_id: string; role: string }[])
      .filter(r => anyRole || (r.role !== 'viewer' && r.role !== 'hr'))
      .map(r => String(r.user_id)),
  )
}

/** Ścieżka może wskazywać tylko osoby i kategorię kosztów tej firmy. null = w porządku, inaczej komunikat błędu. */
export async function invalidPathRefs(
  companyId: string,
  p: { steps: { approver_ids: string[] }[]; category_id?: string | null },
): Promise<string | null> {
  const ids = p.steps.flatMap(s => s.approver_ids)
  const ok = await approverMembers(companyId, ids)
  if (ids.some(id => !ok.has(id))) return 'Osoba akceptująca musi należeć do firmy (bez ról „Tylko podgląd” i „Kadry”)'
  if (p.category_id) {
    const { data: cat } = await createServiceRoleClient()
      .from('invoice_categories')
      .select('id')
      .eq('id', p.category_id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!cat) return 'Nieznana kategoria kosztów'
  }
  return null
}

/** Imiona osób (companyId podane = tylko osoby z tej firmy). */
export async function userNames(ids: string[], companyId?: string | null): Promise<Record<string, string>> {
  let uniq = [...new Set(ids.filter(Boolean))]
  if (companyId) {
    const members = await approverMembers(companyId, uniq, true)
    uniq = uniq.filter(id => members.has(id))
  }
  if (!uniq.length) return {}
  const { data } = await createServiceRoleClient().from('users').select('id, name, email').in('id', uniq)
  return Object.fromEntries((data ?? []).map(u => [String(u.id), String(u.name || u.email || 'Użytkownik')]))
}

async function logEvent(e: {
  company_id: string
  target: ApprovalTarget
  target_id: string
  path_id: string | null
  step: number | null
  action: 'started' | 'approved' | 'rejected' | 'cancelled'
  user?: { id: string; name?: string | null } | null
  note?: string | null
}) {
  const { error } = await createServiceRoleClient()
    .from('approval_events')
    .insert({
      company_id: e.company_id,
      target_type: e.target,
      target_id: e.target_id,
      path_id: e.path_id,
      step: e.step,
      action: e.action,
      user_id: e.user?.id ?? null,
      user_name: e.user?.name ?? null,
      note: e.note?.trim() ? e.note.trim().slice(0, 1000) : null,
    })
  if (error) console.error('[approvals] event:', error.message)
}

/** Powiadamia akceptujących etapu (push na telefon + e-mail), jedną wiadomością na osobę. */
export async function notifyApprovers(
  companyId: string,
  approverIds: string[],
  items: { target: ApprovalTarget; id: string; number: string | null; counterparty: string | null; gross: number }[],
) {
  if (!approverIds.length || !items.length) return
  // Powiadomienia tylko do osób z tej firmy
  const members = await approverMembers(companyId, approverIds)
  approverIds = approverIds.filter(id => members.has(id))
  if (!approverIds.length) return
  const one = items.length === 1 ? items[0] : null
  const title = one ? `Faktura do akceptacji: ${one.number ?? 'bez numeru'}` : `Faktury do akceptacji: ${items.length}`
  const body = one
    ? `${one.counterparty ?? ''} · ${one.gross.toLocaleString('uk-UA', { minimumFractionDigits: 2 })} грн`.trim()
    : items
        .slice(0, 5)
        .map(i => `${i.number ?? 'bez numeru'} – ${i.counterparty ?? ''}`)
        .join('\n')
  const url = one
    ? invoiceLink(one.target, one.id)
    : '/invoices?tab=' + (items[0].target === 'sale' ? 'sales' : 'purchases')
  const sb = createServiceRoleClient()
  const { data: users } = await sb.from('users').select('id, email').in('id', approverIds)
  await Promise.all(
    (users ?? []).map(async u => {
      try {
        await sendPushToUser(String(u.id), { title, body, url, companyId, tag: `approval-${companyId}`, urgent: true })
      } catch (e) {
        console.error('[approvals] push:', (e as Error).message)
      }
      if (emailConfigured() && u.email) {
        const link = appBaseUrl() + withCompany(url, companyId)
        await sendEmail({
          to: [String(u.email)],
          subject: title,
          html: notificationEmailHtml(title, `${body}\n\nOtwórz w aplikacji i kliknij „Akceptuj” albo „Odrzuć”.`, {
            label: 'Otwórz w aplikacji',
            url: link,
          }),
          text: `${body}\n\n${link}`,
        }).catch(() => null)
      }
    }),
  )
}

/** Ustawia fakturę na pierwszym etapie ścieżki i powiadamia akceptujących. */
export async function startApproval(
  target: ApprovalTarget,
  inv: InvoiceApprovalRow,
  path: ApprovalPath,
  user?: { id: string; name?: string | null } | null,
  opts: { notify?: boolean } = {},
) {
  const { error } = await createServiceRoleClient()
    .from(TABLE[target])
    .update({ approval_path_id: path.id, approval_step: 0, approval_status: 'pending' })
    .eq('id', inv.id)
  if (error) throw new Error(error.message)
  await logEvent({
    company_id: inv.company_id,
    target,
    target_id: inv.id,
    path_id: path.id,
    step: 0,
    action: 'started',
    user,
  })
  if (opts.notify !== false) await notifyApprovers(inv.company_id, path.steps[0].approver_ids, [{ target, ...inv }])
}

/**
 * Nowe faktury zakupu firmy (status „Nowa”, pobrane po utworzeniu ścieżki) trafiają na pasującą ścieżkę.
 * Wywoływane po pobraniu z KSeF, po dodaniu faktury ze zdjęcia / maila i przy otwarciu listy zakupów.
 */
export async function startPendingPurchaseApprovals(companyId: string): Promise<number> {
  const paths = (await loadPaths(companyId, 'purchase')).filter(p => p.active && p.steps.length)
  if (!paths.length) return 0
  const since = paths.map(p => p.created_at).sort()[0]
  const sb = createServiceRoleClient()
  const { data, error } = await sb
    .from('ksef_imported_invoices')
    .select('id, company_id, invoice_number, seller_name, gross_amount, gross_pln, category_id, imported_at')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('review_status', 'new')
    .is('approval_status', null)
    .gte('imported_at', since)
    .limit(200)
  if (error || !data?.length) return 0
  const byApprovers = new Map<string, { ids: string[]; items: Parameters<typeof notifyApprovers>[2] }>()
  let started = 0
  for (const r of data) {
    const inv: InvoiceApprovalRow = {
      id: r.id,
      company_id: r.company_id,
      number: r.invoice_number,
      counterparty: r.seller_name,
      gross: Number(r.gross_pln ?? r.gross_amount ?? 0),
      category_id: r.category_id ?? null,
      approval_path_id: null,
      approval_step: null,
      approval_status: null,
    }
    const path = matchPath(
      paths.filter(p => p.created_at <= String(r.imported_at ?? '')),
      inv,
    )
    if (!path) continue
    try {
      await startApproval('ksef', inv, path, null, { notify: false })
      started++
      const key = path.steps[0].approver_ids.slice().sort().join(',')
      const g = byApprovers.get(key) ?? { ids: path.steps[0].approver_ids, items: [] }
      g.items.push({ target: 'ksef', id: inv.id, number: inv.number, counterparty: inv.counterparty, gross: inv.gross })
      byApprovers.set(key, g)
    } catch (e) {
      console.error('[approvals] start:', (e as Error).message)
    }
  }
  for (const g of byApprovers.values()) await notifyApprovers(companyId, g.ids, g.items)
  return started
}

/** To samo bez rzucania błędów – do wywołań „przy okazji” (after()). */
export async function startPendingPurchaseApprovalsQuietly(companyId: string) {
  try {
    await startPendingPurchaseApprovals(companyId)
  } catch (e) {
    console.error('[approvals] auto-start:', (e as Error).message)
  }
}

export type ActResult = { ok: true; status: string; message: string } | { ok: false; error: string }

/** Decyzja na bieżącym etapie: akceptuj (następny etap albo koniec) lub odrzuć. */
export async function decide(
  target: ApprovalTarget,
  inv: InvoiceApprovalRow,
  path: ApprovalPath,
  action: 'approve' | 'reject',
  user: { id: string; name?: string | null },
  note?: string | null,
): Promise<ActResult> {
  const step = inv.approval_step ?? 0
  const next = nextState(path, step, action)
  const sb = createServiceRoleClient()
  const update: Record<string, unknown> = { approval_status: next.status, approval_step: next.step }
  if (target === 'ksef') {
    const { data: cur } = await sb.from('ksef_imported_invoices').select('review_status').eq('id', inv.id).maybeSingle()
    if (next.status === 'approved' && ['new', 'to_clarify'].includes(cur?.review_status ?? 'new')) {
      Object.assign(update, { review_status: 'accepted', reviewed_by: user.id, reviewed_at: new Date().toISOString() })
    }
    if (next.status === 'rejected')
      Object.assign(update, {
        review_status: 'to_clarify',
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      })
  }
  // Warunek na etap: dwie osoby klikające naraz nie przeskoczą dwóch etapów
  const { data: upd, error } = await sb
    .from(TABLE[target])
    .update(update)
    .eq('id', inv.id)
    .eq('approval_status', 'pending')
    .eq('approval_step', step)
    .select('id')
  if (error) return { ok: false, error: safeErrorText(error.message) }
  if (!upd?.length) return { ok: false, error: 'Ktoś już zdecydował na tym etapie – odśwież stronę' }
  await logEvent({
    company_id: inv.company_id,
    target,
    target_id: inv.id,
    path_id: path.id,
    step,
    action: action === 'approve' ? 'approved' : 'rejected',
    user,
    note,
  })

  if (next.status === 'pending') {
    await notifyApprovers(inv.company_id, path.steps[next.step].approver_ids, [{ target, ...inv }])
    return {
      ok: true,
      status: 'pending',
      message: `Zaakceptowano etap „${path.steps[step].name}”. Teraz: „${path.steps[next.step].name}”.`,
    }
  }
  if (next.status === 'rejected')
    return { ok: true, status: 'rejected', message: 'Odrzucono. Faktura ma status „Do wyjaśnienia”.' }

  // Sprzedaż: po akceptacji końcowej wysyłamy do KSeF (gdy firma ma połączenie)
  if (target === 'sale') {
    const { data: s } = await sb
      .from('sales_invoices')
      .select('status, kind, ksef_status')
      .eq('id', inv.id)
      .maybeSingle()
    const { data: integ } = await sb
      .from('ksef_integrations')
      .select('id')
      .eq('company_id', inv.company_id)
      .maybeSingle()
    if (
      s?.status === 'issued' &&
      s.kind !== 'PRO' &&
      integ &&
      !['accepted', 'processing', 'sending'].includes(String(s.ksef_status))
    ) {
      const { sendInvoicesToKsef } = await import('@/lib/ksef/send-invoices')
      try {
        const [res] = await sendInvoicesToKsef(inv.company_id, [inv.id], { actorUserId: user.id })
        if (res?.status === 'accepted')
          return {
            ok: true,
            status: 'approved',
            message: `Zaakceptowano i wysłano. KSeF przyjął fakturę: ${res.ksef_number}`,
          }
        if (res?.status === 'processing')
          return { ok: true, status: 'approved', message: 'Zaakceptowano i wysłano do KSeF – czeka na przyjęcie.' }
        return {
          ok: true,
          status: 'approved',
          message: `Zaakceptowano, ale KSeF: ${res?.message ?? 'nie udało się wysłać'}`,
        }
      } catch (e) {
        return {
          ok: true,
          status: 'approved',
          message: `Zaakceptowano, ale nie udało się wysłać do KSeF: ${(e as Error).message}`,
        }
      }
    }
    return { ok: true, status: 'approved', message: 'Zaakceptowano. Fakturę można wysłać do KSeF.' }
  }
  return { ok: true, status: 'approved', message: 'Faktura zaakceptowana.' }
}

/** Anulowanie akceptacji (administrator) – faktura wraca do stanu bez ścieżki. */
export async function cancelApproval(
  target: ApprovalTarget,
  inv: InvoiceApprovalRow,
  user: { id: string; name?: string | null },
) {
  const { error } = await createServiceRoleClient()
    .from(TABLE[target])
    .update({ approval_path_id: null, approval_step: null, approval_status: null })
    .eq('id', inv.id)
  if (error) throw new Error(error.message)
  await logEvent({
    company_id: inv.company_id,
    target,
    target_id: inv.id,
    path_id: inv.approval_path_id,
    step: inv.approval_step,
    action: 'cancelled',
    user,
  })
}

/**
 * Blokada wysyłki faktury sprzedaży do KSeF. null = można wysłać.
 * Faktura bez akceptacji, a pasuje do ścieżki „sprzedaż” → zaczynamy akceptację i zwracamy komunikat.
 */
export async function saleKsefGate(companyId: string, invoiceId: string): Promise<string | null> {
  // Błąd odczytu ścieżek albo faktury zatrzymuje wysyłkę tej faktury (audyt architektury 20.12.2026, AR3-N08):
  // przy awarii bazy faktura wymagająca akceptacji nie może pójść do KSeF bez niej
  let paths: ApprovalPath[]
  let inv: InvoiceApprovalRow | null
  try {
    paths = (await loadPaths(companyId, 'sale', { strict: true })).filter(p => p.active && p.steps.length)
    inv = await loadInvoice('sale', invoiceId, { strict: true })
  } catch {
    return GATE_UNAVAILABLE
  }
  if (!inv) return null
  if (inv.approval_status === 'approved') return null
  if (inv.approval_status === 'pending') {
    const path = await loadPath(inv.approval_path_id)
    const step = path?.steps[inv.approval_step ?? 0]
    if (!path || !step) return null
    const names = Object.values(await userNames(step.approver_ids, companyId)).join(', ')
    return `Faktura czeka na akceptację przed wysyłką do KSeF (etap „${step.name}”: ${names}). Wyślemy ją po akceptacji.`
  }
  if (!paths.length) return null
  if (inv.approval_status === 'rejected')
    return 'Faktura została odrzucona w akceptacji. Popraw ją i kliknij „Wyślij do akceptacji”.'
  const path = matchPath(paths, inv)
  if (!path) return null
  await startApproval('sale', inv, path)
  const names = Object.values(await userNames(path.steps[0].approver_ids, companyId)).join(', ')
  return `Faktura wymaga akceptacji przed wysyłką do KSeF – wysłano do akceptacji (${names}). Po akceptacji trafi do KSeF.`
}

const GATE_UNAVAILABLE =
  'Nie udało się sprawdzić, czy faktura wymaga akceptacji (chwilowy błąd bazy) – nie wysłano jej do KSeF. Spróbuj ponownie za chwilę.'

/** Faktury czekające na decyzję danej osoby w firmie (karta „Czekają na Twoją akceptację”). */
export async function pendingForUser(companyId: string, userId: string, isAdmin: boolean) {
  const paths = await loadPaths(companyId)
  const sb = createServiceRoleClient()
  const out: {
    target: ApprovalTarget
    id: string
    number: string | null
    counterparty: string | null
    gross: number
    currency: string
    issue_date: string | null
    path_name: string
    step_name: string
    step: number
    steps: number
    mine: boolean
  }[] = []
  for (const target of ['ksef', 'sale'] as ApprovalTarget[]) {
    const pathIds = paths.filter(p => p.kind === KIND[target]).map(p => p.id)
    if (!pathIds.length) continue
    const cols =
      target === 'ksef'
        ? 'id, invoice_number, seller_name, gross_amount, currency, issue_date, approval_path_id, approval_step'
        : 'id, number, buyer_name, gross_total, currency, issue_date, approval_path_id, approval_step'
    const { data } = await sb
      .from(TABLE[target])
      .select(cols)
      .eq('company_id', companyId)
      .eq('approval_status', 'pending')
      .in('approval_path_id', pathIds)
      .limit(300)
    for (const r of (data ?? []) as unknown as Record<string, unknown>[]) {
      const p = paths.find(x => x.id === r.approval_path_id)
      const step = Number(r.approval_step ?? 0)
      const st = p?.steps[step]
      if (!p || !st) continue
      const mine = st.approver_ids.includes(userId)
      if (!mine && !isAdmin) continue
      out.push({
        target,
        id: String(r.id),
        number: (r.invoice_number ?? r.number ?? null) as string | null,
        counterparty: (r.seller_name ?? r.buyer_name ?? null) as string | null,
        gross: Number(r.gross_amount ?? r.gross_total ?? 0),
        currency: String(r.currency || 'UAH'),
        issue_date: (r.issue_date as string | null) ?? null,
        path_name: p.name,
        step_name: st.name,
        step,
        steps: p.steps.length,
        mine,
      })
    }
  }
  return out.sort((a, b) => Number(b.mine) - Number(a.mine) || String(b.issue_date).localeCompare(String(a.issue_date)))
}

export { TABLE as APPROVAL_TABLE, KIND as APPROVAL_KIND }
