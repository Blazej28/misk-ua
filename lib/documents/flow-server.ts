import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  canSetFlowStatus,
  docFlowStatus,
  flowSourceOf,
  ksefFlowStatus,
  ksefReviewFor,
  type FlowItem,
  type FlowSource,
  type FlowStatus,
} from './flow'
import { FLOW_NOTIFY, FLOW_TEXTS, MANUAL_E_INVOICE_BOOKING } from './flow-texts'
import { allRows, firstRows } from '@/lib/supabase/fetch-all'

/**
 * Serwer przepływu dokumentów klient → księgowa: lista „Wszystkie dokumenty”, zmiana statusu
 * (z zapisem do faktury z KSeF) i powiadomienia dla księgowej / klienta.
 */

export const ACCOUNTANT_ROLES = ['accountant', 'accountant_admin']
export const OWNER_ROLES = ['company_owner', 'company_admin']
/** Ile wierszy z każdej tabeli czytamy do policzenia statusów (najnowsze). */
const SCAN_LIMIT = 2000

type Row = Record<string, unknown>
const s = (v: unknown) => (v === null || v === undefined ? null : String(v))
const n = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))

const DOC_COLUMNS =
  'id, company_id, file_name, document_type, source, status, status_note, status_changed_at, verification_status, amount, currency, doc_date, created_at, file_url, mime_type, ksef_invoice_id, uploaded_by'
// Baza bez migracji 173 nie zna status_note / status_changed_at
const DOC_COLUMNS_OLD =
  'id, company_id, file_name, document_type, source, status, verification_status, amount, currency, doc_date, created_at, file_url, mime_type, ksef_invoice_id, uploaded_by'
const KSEF_COLUMNS =
  'id, company_id, invoice_number, seller_name, gross_amount, currency, issue_date, imported_at, review_status, booking_type, photo_review_status, booked_at'

export interface FlowListResult {
  items: FlowItem[]
  /** Czy listę skrócono (najnowsze SCAN_LIMIT z każdej tabeli). */
  truncated: boolean
}

/**
 * Dokumenty firm (documents bez dubli i plików zbiorczych) + faktury zakupu z KSeF, których nie ma
 * jeszcze jako dokument (bez ukrytych). ownerOnly = Pracownik: tylko jego dokumenty, bez faktur z KSeF.
 */
export async function listFlowItems(opts: {
  companyIds: string[]
  ksefCompanyIds: string[]
  ownerOnly?: string | null
}): Promise<FlowListResult> {
  const supabase = createServiceRoleClient()
  if (!opts.companyIds.length) return { items: [], truncated: false }

  const docsQuery = (cols: string) => {
    return firstRows(
      supabase
        .from('documents')
        .select(cols)
        .in('company_id', opts.companyIds)
        .is('duplicate_of', null)
        .or('bundle_status.is.null,bundle_status.neq.parent')
        .order('created_at', { ascending: false })
        // zwykły pracownik widzi tylko swoje pliki
        .match(opts.ownerOnly ? { uploaded_by: opts.ownerOnly } : {}) as unknown as PromiseLike<{
        data: Row[] | null
        error: { message: string } | null
      }>,
      SCAN_LIMIT,
    )
  }
  let docsRes = await docsQuery(DOC_COLUMNS)
  if (docsRes.error) docsRes = await docsQuery(DOC_COLUMNS_OLD)
  if (docsRes.error) throw new Error(docsRes.error.message)
  const docs = (docsRes.data ?? []) as unknown as Row[]

  const ksefIds = opts.ownerOnly ? [] : opts.ksefCompanyIds.filter(id => opts.companyIds.includes(id))
  const ksefRes = ksefIds.length
    ? await firstRows(
        supabase
          .from('ksef_imported_invoices')
          .select(KSEF_COLUMNS)
          .in('company_id', ksefIds)
          .eq('subject_type', 'Subject2')
          .neq('review_status', 'hidden')
          .order('imported_at', { ascending: false }) as unknown as PromiseLike<{
          data: Row[] | null
          error: { message: string } | null
        }>,
        SCAN_LIMIT,
      )
    : { data: [] as Row[], more: false, error: null }
  const invoices = (ksefRes.data ?? []) as unknown as Row[]

  // Faktury powiązane z dokumentami (zdjęcie + KSeF): status z faktury
  const linkedIds = [...new Set(docs.map(d => s(d.ksef_invoice_id)).filter((x): x is string => !!x))]
  const linked = new Map<string, Row>()
  for (const inv of invoices) linked.set(String(inv.id), inv)
  const missing = linkedIds.filter(id => !linked.has(id))
  for (let i = 0; i < missing.length; i += 150) {
    const { data } = await supabase
      .from('ksef_imported_invoices')
      .select(KSEF_COLUMNS)
      .in('id', missing.slice(i, i + 150))
    for (const inv of (data ?? []) as unknown as Row[]) linked.set(String(inv.id), inv)
  }

  const companyNames = new Map<string, string>()
  const allCompanyIds = [...new Set([...docs, ...invoices].map(r => String(r.company_id)))]
  if (allCompanyIds.length) {
    const { data } = await supabase.from('companies').select('id, name').in('id', allCompanyIds)
    for (const c of data ?? []) companyNames.set(String(c.id), String(c.name ?? ''))
  }

  const items: FlowItem[] = []
  const linkedSet = new Set(linkedIds)
  for (const d of docs) {
    const kid = s(d.ksef_invoice_id)
    items.push({
      kind: 'document',
      id: String(d.id),
      company_id: String(d.company_id),
      company_name: companyNames.get(String(d.company_id)) ?? null,
      name: String(d.file_name ?? FLOW_TEXTS.fallbackDocument),
      document_type: s(d.document_type),
      source: flowSourceOf(s(d.source)),
      status: docFlowStatus(
        { status: s(d.status), verification_status: s(d.verification_status), ksef_invoice_id: kid },
        kid ? ((linked.get(kid) as never) ?? null) : null,
      ),
      status_note: s(d.status_note),
      status_changed_at: s(d.status_changed_at),
      amount: n(d.amount),
      currency: s(d.currency),
      doc_date: s(d.doc_date),
      created_at: String(d.created_at),
      file_url: s(d.file_url),
      mime_type: s(d.mime_type),
      ksef_invoice_id: kid,
    })
  }
  for (const inv of invoices) {
    if (linkedSet.has(String(inv.id))) continue
    items.push({
      kind: 'ksef',
      id: String(inv.id),
      company_id: String(inv.company_id),
      company_name: companyNames.get(String(inv.company_id)) ?? null,
      name: [s(inv.invoice_number), s(inv.seller_name)].filter(Boolean).join(' – ') || FLOW_TEXTS.fallbackInvoice,
      document_type: 'cost_invoice',
      source: 'ksef',
      status: ksefFlowStatus({
        review_status: s(inv.review_status),
        booking_type: s(inv.booking_type),
        photo_review_status: s(inv.photo_review_status),
        booked_at: s(inv.booked_at),
      }),
      status_note: null,
      status_changed_at: null,
      amount: n(inv.gross_amount),
      currency: s(inv.currency),
      doc_date: s(inv.issue_date),
      created_at: String(inv.imported_at ?? inv.issue_date ?? ''),
      file_url: null,
      mime_type: null,
      ksef_invoice_id: String(inv.id),
    })
  }

  // Pytanie / odpowiedź przy fakturach z KSeF jest w historii statusów
  const needNotes = items
    .filter(i => i.kind === 'ksef' && (i.status === 'to_clarify' || i.status === 'to_verify'))
    .map(i => i.id)
  if (needNotes.length) {
    const { data } = await allRows(
      supabase
        .from('document_status_history')
        .select('ksef_invoice_id, note, created_at')
        .in('ksef_invoice_id', needNotes.slice(0, 300))
        .order('created_at', { ascending: false }),
    )
    const last = new Map<string, Row>()
    for (const h of (data ?? []) as Row[])
      if (!last.has(String(h.ksef_invoice_id))) last.set(String(h.ksef_invoice_id), h)
    for (const i of items) {
      const h = i.kind === 'ksef' ? last.get(i.id) : undefined
      if (h) {
        i.status_note = s(h.note)
        i.status_changed_at = s(h.created_at)
      }
    }
  }

  items.sort((a, b) => b.created_at.localeCompare(a.created_at))
  return { items, truncated: docsRes.more || ksefRes.more }
}

export type SetStatusError = 'not_found' | 'only_accountant' | 'booked_in_books' | 'same' | 'save_failed'

/**
 * Zmienia status dokumentu albo faktury z KSeF. Dokument powiązany z fakturą: status zapisuje się
 * w obu (documents.status i review_status faktury), żeby „Moje dokumenty”, „Wszystkie dokumenty”
 * i „Faktury z KSeF” pokazywały to samo. Zapisuje historię i wysyła powiadomienia.
 */
export async function setFlowStatus(opts: {
  kind: 'document' | 'ksef'
  id: string
  companyId: string
  status: FlowStatus
  note: string | null
  actorId: string
  reviewer: boolean
  /** Pracownik: tylko dokumenty, które sam dodał */
  ownOnly?: boolean
}): Promise<{ ok: true; status: FlowStatus } | { ok: false; error: SetStatusError }> {
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  let doc: Row | null = null
  let inv: Row | null = null
  if (opts.kind === 'document') {
    const { data } = await supabase
      .from('documents')
      .select('id, company_id, file_name, status, verification_status, ksef_invoice_id, uploaded_by')
      .eq('id', opts.id)
      .eq('company_id', opts.companyId)
      .maybeSingle()
    doc = (data as Row | null) ?? null
    if (!doc) return { ok: false, error: 'not_found' }
    if (opts.ownOnly && String(doc.uploaded_by ?? '') !== opts.actorId) return { ok: false, error: 'not_found' }
    const kid = s(doc.ksef_invoice_id)
    if (kid) {
      const { data: i } = await supabase.from('ksef_imported_invoices').select(KSEF_COLUMNS).eq('id', kid).maybeSingle()
      inv = (i as Row | null) ?? null
    }
  } else {
    const { data } = await supabase
      .from('ksef_imported_invoices')
      .select(KSEF_COLUMNS)
      .eq('id', opts.id)
      .eq('company_id', opts.companyId)
      .maybeSingle()
    inv = (data as Row | null) ?? null
    if (!inv) return { ok: false, error: 'not_found' }
  }

  const current = doc
    ? docFlowStatus(
        {
          status: s(doc.status),
          verification_status: s(doc.verification_status),
          ksef_invoice_id: s(doc.ksef_invoice_id),
        },
        inv as never,
      )
    : ksefFlowStatus(inv as never)
  const check = canSetFlowStatus({
    reviewer: opts.reviewer,
    current,
    next: opts.status,
    kind: inv ? 'ksef' : 'document',
    manualKsefBooking: MANUAL_E_INVOICE_BOOKING,
  })
  if (!check.ok) return { ok: false, error: check.reason }

  if (doc) {
    const patch: Row = {
      status: opts.status,
      updated_at: now,
      status_note: opts.note,
      status_changed_at: now,
      status_changed_by: opts.actorId,
    }
    // Księgowa potwierdziła dokument: znika ostrzeżenie AI „do weryfikacji”
    if (opts.status === 'approved' || opts.status === 'booked')
      patch.verification_status = s(doc.verification_status) === 'to_verify' ? 'ok' : doc.verification_status
    if (opts.status === 'approved') Object.assign(patch, { approved_by: opts.actorId, approved_at: now })
    let { error } = await supabase
      .from('documents')
      .update(patch)
      .eq('id', doc.id as string)
    // Baza bez migracji 173: zapisujemy sam status
    if (error)
      ({ error } = await supabase
        .from('documents')
        .update({ status: opts.status, updated_at: now })
        .eq('id', doc.id as string))
    if (error) return { ok: false, error: 'save_failed' }
  }
  if (inv) {
    const review = ksefReviewFor(opts.status)
    const patch: Row = {}
    if (review && review !== s(inv.review_status))
      Object.assign(patch, { review_status: review, reviewed_by: opts.actorId, reviewed_at: now })
    // SK / UA: „Zaksięgowany” przy fakturze zapisuje księgowa ręcznie (booked_at, bez kategorii KPiR)
    if (MANUAL_E_INVOICE_BOOKING && (!inv.booking_type || inv.booking_type === 'none')) {
      if (opts.status === 'booked')
        Object.assign(patch, {
          booked_at: now,
          booked_by: opts.actorId,
          review_status: 'accepted',
          reviewed_by: opts.actorId,
          reviewed_at: now,
        })
      else if (current === 'booked') Object.assign(patch, { booked_at: null, booked_by: null })
    }
    if (Object.keys(patch).length) {
      const { error } = await supabase
        .from('ksef_imported_invoices')
        .update(patch)
        .eq('id', inv.id as string)
      if (error) return { ok: false, error: 'save_failed' }
    }
  }

  await supabase
    .from('document_status_history')
    .insert({
      company_id: opts.companyId,
      document_id: doc ? (doc.id as string) : null,
      ksef_invoice_id: inv ? (inv.id as string) : null,
      status: opts.status,
      previous_status: current,
      note: opts.note,
      changed_by: opts.actorId,
    })
    .then(({ error }) => error && console.warn('[documents/flow] historia statusu:', error.message))

  const name = doc
    ? String(doc.file_name ?? FLOW_TEXTS.fallbackDocument)
    : [s(inv?.invoice_number), s(inv?.seller_name)].filter(Boolean).join(' – ') || FLOW_TEXTS.fallbackInvoice
  const link = doc ? `/client/documents?doc=${doc.id}` : `/all-documents`
  try {
    if (opts.status === 'to_clarify') {
      // Pytanie księgowej → osoba, która dodała dokument (albo Właściciel / Administrator firmy)
      const uploader = doc ? s(doc.uploaded_by) : null
      const to =
        uploader && uploader !== opts.actorId
          ? [uploader]
          : await companyUsers(opts.companyId, OWNER_ROLES, opts.actorId)
      await notifyUsers(opts.companyId, to, {
        title: FLOW_NOTIFY.clarifyTitle(name),
        body: FLOW_NOTIFY.clarifyBody(opts.note ?? ''),
        link,
        kind: 'document_flow',
        ref: doc ? { document_id: doc.id } : { ksef_invoice_id: inv!.id },
      })
    } else if (opts.status === 'to_verify' && current === 'to_clarify' && !opts.reviewer) {
      // Odpowiedź klienta → księgowe firmy
      const to = await companyUsers(opts.companyId, ACCOUNTANT_ROLES, opts.actorId)
      await notifyUsers(opts.companyId, to, {
        title: FLOW_NOTIFY.answerTitle(name, await companyName(opts.companyId)),
        body: opts.note ?? '',
        link: '/all-documents',
        kind: 'document_flow',
        ref: doc ? { document_id: doc.id } : { ksef_invoice_id: inv!.id },
      })
    }
  } catch (e) {
    console.error('[documents/flow] powiadomienie:', (e as Error).message)
  }
  return { ok: true, status: opts.status }
}

export async function companyUsers(companyId: string, roles: string[], except?: string | null): Promise<string[]> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('user_id')
    .eq('company_id', companyId)
    .in('role', roles)
  return [...new Set((data ?? []).map(r => String(r.user_id)))].filter(id => id !== except)
}

export async function companyName(companyId: string): Promise<string> {
  const { data } = await createServiceRoleClient().from('companies').select('name').eq('id', companyId).maybeSingle()
  return String(data?.name ?? '')
}

export async function notifyUsers(
  companyId: string,
  userIds: string[],
  n: { title: string; body: string; link: string; kind: string; ref: Row },
): Promise<void> {
  if (!userIds.length) return
  const supabase = createServiceRoleClient()
  await supabase.from('client_notifications').insert(
    userIds.map(u => ({
      company_id: companyId,
      title: n.title.slice(0, 200),
      body: n.body.slice(0, 2000),
      type: 'document_received',
      status: 'unread',
      assigned_to: u,
      metadata: { kind: n.kind, link: n.link, ...n.ref },
    })),
  )
  const { sendPushToUser } = await import('@/lib/push/send')
  await Promise.all(
    userIds.map(u =>
      sendPushToUser(u, {
        title: n.title.slice(0, 120),
        body: n.body.slice(0, 200),
        url: n.link,
        companyId,
        tag: `doc-flow-${companyId}`,
      }).catch(() => 0),
    ),
  )
}

/** Okno, w którym kolejne dokumenty tej samej firmy dopisują się do jednego powiadomienia (zamiast 20 osobnych). */
const BATCH_MS = 30 * 60 * 1000

/**
 * Nowe dokumenty od klienta → powiadomienie w dzwonku (i push) dla każdej księgowej firmy.
 * Kilka plików w krótkim czasie = jedno powiadomienie z licznikiem. Osoba, która dodała dokument,
 * nie dostaje powiadomienia (księgowa wgrywająca sama sobie).
 */
export async function notifyAccountantsNewDocuments(opts: {
  companyId: string
  actorId?: string | null
  source: FlowSource
  count?: number
  name?: string | null
}): Promise<void> {
  try {
    const count = Math.max(1, opts.count ?? 1)
    const accountants = await companyUsers(opts.companyId, ACCOUNTANT_ROLES, opts.actorId ?? null)
    if (!accountants.length) return
    const supabase = createServiceRoleClient()
    const company = await companyName(opts.companyId)
    const kind = opts.source === 'ksef' ? 'ksef_new' : 'document_new'
    const since = new Date(Date.now() - BATCH_MS).toISOString()
    const { data: open } = await supabase
      .from('client_notifications')
      .select('id, assigned_to, metadata')
      .eq('company_id', opts.companyId)
      .eq('status', 'unread')
      .eq('metadata->>kind', kind)
      .in('assigned_to', accountants)
      .gte('created_at', since)
    const fresh: string[] = []
    for (const u of accountants) {
      const prev = (open ?? []).find(o => String(o.assigned_to) === u)
      const total = count + (prev ? Number((prev.metadata as Row | null)?.count ?? 1) : 0)
      const title =
        opts.source === 'ksef' ? FLOW_NOTIFY.ksefTitle(total, company) : FLOW_NOTIFY.newTitle(total, company)
      const body =
        opts.source === 'ksef' ? FLOW_NOTIFY.ksefBody : FLOW_NOTIFY.newBody(opts.source, opts.name ?? null, total)
      const metadata = { kind, link: '/all-documents', count: total, source: opts.source }
      if (prev) {
        await supabase
          .from('client_notifications')
          .update({ title: title.slice(0, 200), body, metadata })
          .eq('id', prev.id)
      } else {
        await supabase.from('client_notifications').insert({
          company_id: opts.companyId,
          title: title.slice(0, 200),
          body,
          type: 'document_received',
          status: 'unread',
          assigned_to: u,
          metadata,
        })
        fresh.push(u)
      }
    }
    // Push tylko przy pierwszym dokumencie w oknie (kolejne tylko podbijają licznik w dzwonku)
    if (fresh.length) {
      const { sendPushToUser } = await import('@/lib/push/send')
      const title =
        opts.source === 'ksef' ? FLOW_NOTIFY.ksefTitle(count, company) : FLOW_NOTIFY.newTitle(count, company)
      await Promise.all(
        fresh.map(u =>
          sendPushToUser(u, {
            title: title.slice(0, 120),
            body: opts.source === 'ksef' ? FLOW_NOTIFY.ksefPushBody : FLOW_NOTIFY.newPushBody(opts.source),
            url: '/all-documents',
            companyId: opts.companyId,
            tag: `doc-new-${opts.companyId}`,
          }).catch(() => 0),
        ),
      )
    }
  } catch (e) {
    console.error('[documents/flow] powiadomienie o nowych dokumentach:', (e as Error).message)
  }
}
