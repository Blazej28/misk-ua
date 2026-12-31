import { createServiceRoleClient } from '@/lib/supabase/server'
import { assertAiBudget } from '@/lib/ai/budget'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import { ensureInvoiceXml } from '@/lib/ksef/invoice-xml'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { linesFromFa } from '@/lib/invoicing/line-allocations-core'
import {
  addDays,
  buildNoticePrompt,
  daysBetween,
  evaluatePair,
  fallbackDraft,
  parseNoticeAnswer,
  planMatches,
  planSplit,
  sanitizeDraft,
  type InvoiceForMatch,
  type NoticeDraft,
  type NoticeSplit,
} from './notice-core'
import { NOTICE_LOCALE as L, NOTICE_TEXTS as T } from './notice-texts'
import { safeErrorText } from '@/lib/security/safe-error'
import { AI_MODELS } from '@/lib/ai/models'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Zapowiedzi zakupów (purchase_notices) – zapis z WhatsAppa / czatu MiSKi, dopasowanie do faktur zakupowych
 * (ksef_imported_invoices, subject_type = Subject2, dowolne źródło: KSeF, zdjęcie, mail, import), opis faktury, „Cofnij”.
 * Wspólne w PL, SK i UA; kraj tylko w notice-texts.ts.
 */

const MODELS = [process.env.NOTICE_AI_MODEL, AI_MODELS.fast, AI_MODELS.smart].filter(Boolean) as string[]

type Db = ReturnType<typeof createServiceRoleClient>

export interface NoticeRow {
  id: string
  company_id: string
  user_id: string | null
  user_name: string | null
  channel: string
  transcript: string
  seller: string | null
  gross_amount: number | string | null
  currency: string | null
  purchase_date: string
  project_id: string | null
  project_text: string | null
  splits: NoticeSplit[]
  status: 'pending' | 'suggested' | 'matched' | 'cancelled'
  invoice_id: string | null
  matched_auto: boolean
  matched_at: string | null
  match_note: string | null
  applied: Applied | null
  rejected_invoice_ids: string[]
  reminded_at: string | null
  created_at: string
}

interface Applied {
  prev_status: string | null
  prev_notes?: string | null
  prev_suggested?: string | null
  split?: boolean
  note?: string
}

export const NOTICE_COLS =
  'id, company_id, user_id, user_name, channel, transcript, seller, gross_amount, currency, purchase_date, project_id, project_text, splits, status, invoice_id, matched_auto, matched_at, match_note, applied, rejected_invoice_ids, reminded_at, created_at'

export function todayLocal(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: L.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

async function companyProjects(
  db: Db,
  companyId: string,
): Promise<{ id: string; name: string; status: string | null; hint: string | null }[]> {
  let res = await db
    .from('projects')
    .select('id, name, status, site_address')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(500)
  if (res.error)
    res = (await db
      .from('projects')
      .select('id, name, status')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(500)) as typeof res
  return ((res.data ?? []) as { id: string; name: string; status: string | null; site_address?: string | null }[]).map(
    p => ({ id: p.id, name: p.name, status: p.status, hint: p.site_address ?? null }),
  )
}

/** Odczyt zapowiedzi z wypowiedzi (AI z listą projektów; awaria → proste reguły). */
export async function readNotice(
  companyId: string,
  userId: string | null,
  text: string,
  spokenAmounts: number[],
): Promise<{ draft: NoticeDraft; projects: Map<string, string> }> {
  const db = createServiceRoleClient()
  const today = todayLocal()
  const all = await companyProjects(db, companyId)
  const open = all.filter(p => p.status !== 'settled' && p.status !== 'archived')
  const projects = new Map(all.map(p => [p.id, p.name]))
  const prompt = buildNoticePrompt({
    transcript: text,
    today,
    currency: L.currency,
    language: L.aiLanguage,
    example: L.aiExample,
    projects: open.length ? open : all,
  })
  for (const model of MODELS) {
    try {
      await assertAiBudget(companyId)
      const { text: answer, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(15_000),
        maxOutputTokens: 800,
        prompt,
      })
      await recordAiTokens({ companyId, userId, source: 'whatsapp', model: String(model), usage })
      const d = parseNoticeAnswer(answer, new Set(projects.keys()), today)
      if (d) return { draft: sanitizeDraft(d, spokenAmounts), projects }
    } catch (e) {
      console.error('[purchase-notices] AI', model, (e as Error).message?.slice(0, 160))
    }
  }
  const p = matchCompanyInText(text, open.length ? open : all)
  return { draft: sanitizeDraft(fallbackDraft(text, spokenAmounts, today, L.sellerAfter, p), spokenAmounts), projects }
}

/** Zapis zapowiedzi i od razu próba dopasowania (faktura mogła przyjść wcześniej, np. zdjęcie). */
export async function saveNotice(o: {
  companyId: string
  user: { id: string; name: string | null }
  channel: 'whatsapp' | 'app'
  text: string
  voiceIds?: string[]
  spokenAmounts: number[]
}): Promise<{ reply: string } | { error: string }> {
  const { draft, projects } = await readNotice(o.companyId, o.user.id, o.text, o.spokenAmounts)
  if (draft.gross == null) return { reply: T.missingAmount }
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('purchase_notices')
    .insert({
      company_id: o.companyId,
      user_id: o.user.id,
      user_name: o.user.name,
      channel: o.channel,
      voice_message_ids: o.voiceIds ?? [],
      transcript: o.text.slice(0, 4000),
      seller: draft.seller,
      gross_amount: draft.gross,
      currency: L.currency,
      purchase_date: draft.date,
      project_id: draft.project_id,
      project_text: draft.project_text,
      splits: draft.splits,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[purchase-notices] zapis:', error?.code, error?.message?.slice(0, 160))
    return { error: T.error }
  }
  let reply = T.saved({
    seller: draft.seller,
    gross: draft.gross,
    date: draft.date,
    project: draft.project_id ? (projects.get(draft.project_id) ?? null) : null,
    projectText: draft.project_text,
    splits: draft.splits.map(s => ({
      item: s.item,
      amount: s.amount,
      project: s.project_id ? (projects.get(s.project_id) ?? null) : null,
      projectText: s.project_text,
    })),
  })
  try {
    const r = await runNoticeMatching(o.companyId)
    const mine = r.results.find(x => x.noticeId === data.id)
    if (mine?.kind === 'sure') reply += T.alreadyMatched(mine.invoiceLabel)
    else if (mine?.kind === 'suggest') reply += T.suggestedNow
  } catch (e) {
    console.error('[purchase-notices] dopasowanie po zapisie:', (e as Error).message)
  }
  return { reply }
}

const INVOICE_COLS =
  'id, company_id, seller_name, gross_amount, net_amount, currency, issue_date, invoice_number, project_id, cost_split, description_status, notes, suggested_project_id, category_id, ksef_number, xml_content'

interface InvoiceRow extends InvoiceForMatch {
  company_id: string
  net_amount: number | string | null
  invoice_number: string | null
  project_id: string | null
  cost_split: boolean | null
  description_status: string | null
  notes: string | null
  suggested_project_id: string | null
  category_id: string | null
  ksef_number: string | null
  xml_content: string | null
}

/**
 * Dopasowanie oczekujących zapowiedzi firmy (albo wszystkich firm z zapowiedziami) do faktur zakupowych bez opisu.
 * Wołane po zapisie zapowiedzi, przyciskiem „Szukaj faktur teraz” i co godzinę (cron).
 */
export async function runNoticeMatching(
  companyId?: string,
  deadline = Date.now() + 50_000,
): Promise<{ results: { noticeId: string; invoiceId: string; kind: 'sure' | 'suggest'; invoiceLabel: string }[] }> {
  const db = createServiceRoleClient()
  let q = db
    .from('purchase_notices')
    .select(NOTICE_COLS)
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(500)
  if (companyId) q = q.eq('company_id', companyId)
  const { data, error } = await q
  if (error) {
    // baza bez migracji zapowiedzi
    if (!/purchase_notices/.test(error.message)) console.error('[purchase-notices] lista:', error.message)
    return { results: [] }
  }
  const notices = (data ?? []) as NoticeRow[]
  const byCompany = new Map<string, NoticeRow[]>()
  for (const n of notices) byCompany.set(n.company_id, [...(byCompany.get(n.company_id) ?? []), n])
  const results: { noticeId: string; invoiceId: string; kind: 'sure' | 'suggest'; invoiceLabel: string }[] = []
  for (const [cid, list] of byCompany) {
    if (Date.now() > deadline) break
    const from = addDays(
      list.reduce((m, n) => (n.purchase_date < m ? n.purchase_date : m), list[0].purchase_date),
      -3,
    )
    const to = addDays(
      list.reduce((m, n) => (n.purchase_date > m ? n.purchase_date : m), list[0].purchase_date),
      60,
    )
    const { data: invs } = await allRows(
      db
        .from('ksef_imported_invoices')
        .select(INVOICE_COLS)
        .eq('company_id', cid)
        .eq('subject_type', 'Subject2')
        .is('project_id', null)
        .gte('issue_date', from)
        .lte('issue_date', to),
    )
    const { data: linked } = await db
      .from('purchase_notices')
      .select('invoice_id')
      .eq('company_id', cid)
      .in('status', ['suggested', 'matched'])
      .not('invoice_id', 'is', null)
    const taken = new Set((linked ?? []).map(r => r.invoice_id as string))
    const candidates = ((invs ?? []) as InvoiceRow[]).filter(
      i => !i.cost_split && i.description_status !== 'described' && !taken.has(i.id),
    )
    if (!candidates.length) continue
    const invById = new Map(candidates.map(i => [i.id, i]))
    for (const m of planMatches(list, candidates, L.currency)) {
      const notice = list.find(n => n.id === m.noticeId)!
      const inv = invById.get(m.invoiceId)!
      const label = `${inv.seller_name ?? ''} ${inv.invoice_number ?? ''}`.trim()
      let kind = m.kind
      const doubts = [...m.doubts]
      if (kind === 'sure' && !notice.project_id) {
        kind = 'suggest'
        doubts.push('project')
      }
      if (kind === 'sure' && notice.splits?.length) {
        const plan = await splitFor(inv, notice).catch(() => null)
        if (!plan || !plan.sure) {
          kind = 'suggest'
          doubts.push('split')
        }
      }
      const ok =
        kind === 'sure'
          ? await applyNotice(notice, inv, { auto: true, by: null })
          : await suggestNotice(notice, inv, doubts)
      if (ok) results.push({ noticeId: notice.id, invoiceId: inv.id, kind, invoiceLabel: label })
    }
  }
  return { results }
}

async function splitFor(inv: InvoiceRow, notice: NoticeRow) {
  const xml = await ensureInvoiceXml({ ...inv, ksef_number: inv.ksef_number ?? '' })
  const lines = linesFromFa(parseFaXml(xml).lines, {
    net_amount: Number(inv.net_amount) || 0,
    gross_amount: Number(inv.gross_amount) || 0,
  })
  const plan = planSplit(lines, notice.splits ?? [], notice.project_id)
  return { ...plan, lines }
}

/** Opis faktury według zapowiedzi: projekt (albo podział pozycji), dopisek w uwagach, opis zatwierdzony. */
async function applyNotice(
  notice: NoticeRow,
  inv: InvoiceRow,
  o: { auto: boolean; by: string | null },
): Promise<boolean> {
  const db = createServiceRoleClient()
  const now = new Date().toISOString()
  // ochrona przed wyścigiem: zapowiedź nadal wolna (albo podpowiedź tej samej faktury)
  const prevStatus = notice.status === 'suggested' ? (notice.applied?.prev_status ?? null) : inv.description_status
  const { data: claimed } = await db
    .from('purchase_notices')
    .update({
      status: 'matched',
      invoice_id: inv.id,
      matched_auto: o.auto,
      matched_at: now,
      matched_by: o.by,
      updated_at: now,
    })
    .eq('id', notice.id)
    .in('status', notice.status === 'suggested' ? ['suggested'] : ['pending'])
    .select('id')
  if (!claimed?.length) return false
  let split = false
  if (notice.splits?.length) {
    const plan = await splitFor(inv, notice).catch(e => {
      console.error('[purchase-notices] pozycje faktury:', (e as Error).message)
      return null
    })
    if (plan?.split) {
      await db.from('invoice_line_allocations').delete().eq('invoice_id', inv.id)
      const rows = plan.lines.map(l => ({
        ...l,
        company_id: inv.company_id,
        invoice_id: inv.id,
        project_id: plan.projects.get(l.line_no) ?? null,
        category_id: inv.category_id ?? null,
      }))
      const { error } = await db.from('invoice_line_allocations').insert(rows)
      if (error) console.error('[purchase-notices] podział:', error.message)
      else split = true
    }
  }
  const note = T.invoiceNote({
    person: notice.user_name,
    date: notice.purchase_date,
    transcript: notice.transcript,
    channel: notice.channel,
  })
  const patch: Record<string, unknown> = {
    notes: inv.notes ? `${inv.notes}\n${note}` : note,
    description_status: 'described',
    described_by: o.by ?? notice.user_id,
    described_at: now,
    updated_at: now,
  }
  if (split) {
    patch.cost_split = true
    patch.project_id = null
  } else {
    patch.project_id = notice.project_id
    patch.project_ai = false
  }
  const { error } = await db.from('ksef_imported_invoices').update(patch).eq('id', inv.id)
  if (error) {
    console.error('[purchase-notices] opis faktury:', error.message)
    await db
      .from('purchase_notices')
      .update({
        status: notice.status,
        invoice_id: notice.invoice_id,
        matched_auto: false,
        matched_at: null,
        matched_by: null,
      })
      .eq('id', notice.id)
    return false
  }
  const applied: Applied = {
    prev_status: prevStatus,
    prev_notes: inv.notes,
    prev_suggested: notice.applied?.prev_suggested ?? null,
    split,
    note,
  }
  await db.from('purchase_notices').update({ applied, match_note: null }).eq('id', notice.id)
  return true
}

/** Niepewne dopasowanie: faktura trafia do „Do opisu” z podpowiedzią zapowiedzi. */
async function suggestNotice(notice: NoticeRow, inv: InvoiceRow, doubts: string[]): Promise<boolean> {
  const db = createServiceRoleClient()
  const now = new Date().toISOString()
  const applied: Applied = { prev_status: inv.description_status, prev_suggested: inv.suggested_project_id }
  const { data: claimed } = await db
    .from('purchase_notices')
    .update({
      status: 'suggested',
      invoice_id: inv.id,
      match_note: [...new Set(doubts)].join(','),
      applied,
      updated_at: now,
    })
    .eq('id', notice.id)
    .eq('status', 'pending')
    .select('id')
  if (!claimed?.length) return false
  const patch: Record<string, unknown> = { description_status: 'to_describe', updated_at: now }
  if (!inv.suggested_project_id && notice.project_id) patch.suggested_project_id = notice.project_id
  const { error } = await db.from('ksef_imported_invoices').update(patch).eq('id', inv.id)
  if (error) console.error('[purchase-notices] podpowiedź:', error.message)
  return true
}

async function loadInvoice(db: Db, id: string): Promise<InvoiceRow | null> {
  const { data } = await db.from('ksef_imported_invoices').select(INVOICE_COLS).eq('id', id).maybeSingle()
  return (data as InvoiceRow | null) ?? null
}

/** „Tak, to ta” – fakturzystka potwierdza podpowiedź (podział stosowany, nawet gdy niepewny – można go poprawić w pozycjach). */
export async function confirmNotice(noticeId: string, userId: string): Promise<{ ok: true } | { error: string }> {
  const db = createServiceRoleClient()
  const { data } = await db.from('purchase_notices').select(NOTICE_COLS).eq('id', noticeId).maybeSingle()
  const notice = data as NoticeRow | null
  if (!notice || notice.status !== 'suggested' || !notice.invoice_id) return { error: T.errors.notSuggested }
  const inv = await loadInvoice(db, notice.invoice_id)
  if (!inv) return { error: T.errors.invoiceNotFound }
  if (inv.project_id || inv.cost_split) {
    // ktoś już opisał fakturę ręcznie – zapowiedź tylko oznaczamy
    await db
      .from('purchase_notices')
      .update({
        status: 'matched',
        matched_by: userId,
        matched_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', notice.id)
    return { ok: true }
  }
  return (await applyNotice(notice, inv, { auto: false, by: userId }))
    ? { ok: true }
    : { error: T.errors.describeFailed }
}

/** „To nie ta” (podpowiedź) albo „Cofnij” (opis z zapowiedzi): faktura wraca do stanu sprzed, zapowiedź czeka na inną fakturę. */
export async function releaseNotice(noticeId: string): Promise<{ ok: true } | { error: string }> {
  const db = createServiceRoleClient()
  const { data } = await db.from('purchase_notices').select(NOTICE_COLS).eq('id', noticeId).maybeSingle()
  const notice = data as NoticeRow | null
  if (!notice || !notice.invoice_id || (notice.status !== 'suggested' && notice.status !== 'matched'))
    return { error: T.errors.notLinked }
  const inv = await loadInvoice(db, notice.invoice_id)
  const now = new Date().toISOString()
  if (inv) {
    const a = notice.applied ?? { prev_status: null }
    const patch: Record<string, unknown> = { updated_at: now }
    if (notice.status === 'matched') {
      if (a.split) {
        await db.from('invoice_line_allocations').delete().eq('invoice_id', inv.id)
        patch.cost_split = false
      }
      patch.project_id = null
      if (a.note && inv.notes) patch.notes = inv.notes.replace(`\n${a.note}`, '').replace(a.note, '').trim() || null
      patch.described_by = null
      patch.described_at = null
    }
    patch.description_status = a.prev_status ?? null
    if (inv.suggested_project_id === notice.project_id) patch.suggested_project_id = a.prev_suggested ?? null
    const { error } = await db.from('ksef_imported_invoices').update(patch).eq('id', inv.id)
    if (error) return { error: safeErrorText(error.message) }
  }
  await db
    .from('purchase_notices')
    .update({
      status: 'pending',
      invoice_id: null,
      matched_auto: false,
      matched_at: null,
      matched_by: null,
      applied: null,
      match_note: null,
      rejected_invoice_ids: [...new Set([...(notice.rejected_invoice_ids ?? []), notice.invoice_id])],
      updated_at: now,
    })
    .eq('id', notice.id)
  return { ok: true }
}

/** Anulowanie zapowiedzi (np. zwrot towaru). Połączoną najpierw odłączamy. */
export async function cancelNotice(noticeId: string): Promise<{ ok: true } | { error: string }> {
  const db = createServiceRoleClient()
  const { data } = await db.from('purchase_notices').select('id, status').eq('id', noticeId).maybeSingle()
  if (!data) return { error: T.errors.notFound }
  if (data.status === 'suggested' || data.status === 'matched') {
    const r = await releaseNotice(noticeId)
    if ('error' in r) return r
  }
  await db
    .from('purchase_notices')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', noticeId)
  return { ok: true }
}

/** Fakturzystka opisała ręcznie fakturę z podpowiedzią zapowiedzi → zapowiedź załatwiona. */
export async function settleSuggestedForInvoice(invoiceId: string, userId: string) {
  const db = createServiceRoleClient()
  const now = new Date().toISOString()
  await db
    .from('purchase_notices')
    .update({ status: 'matched', matched_by: userId, matched_at: now, updated_at: now })
    .eq('invoice_id', invoiceId)
    .eq('status', 'suggested')
}

/** Ocena podpowiedzi do pokazania (co się nie zgadza) – dla karty faktury. */
export function doubtsOf(notice: NoticeRow, inv: InvoiceForMatch): string[] {
  if (notice.match_note) return notice.match_note.split(',').filter(Boolean)
  return evaluatePair(notice, inv, L.currency).doubts
}

/** Przypomnienie: zapowiedź bez faktury od 14 dni (raz na zapowiedź, zbiorczo dla firmy). */
export async function runNoticeReminders(deadline: number): Promise<{ companies: number }> {
  const db = createServiceRoleClient()
  const before = addDays(todayLocal(), -14)
  const { data, error } = await db
    .from('purchase_notices')
    .select('id, company_id, user_name, seller, gross_amount, purchase_date')
    .eq('status', 'pending')
    .is('reminded_at', null)
    .lte('purchase_date', before)
    .limit(500)
  if (error || !data?.length) return { companies: 0 }
  const byCompany = new Map<string, typeof data>()
  for (const n of data) byCompany.set(n.company_id, [...(byCompany.get(n.company_id) ?? []), n])
  let companies = 0
  for (const [cid, list] of byCompany) {
    if (Date.now() > deadline) break
    const items = list
      .slice(0, 10)
      .map(
        n =>
          `${n.seller ?? '?'} ${Number(n.gross_amount ?? 0).toLocaleString(L.numberLocale, { minimumFractionDigits: 2 })} ${L.currencyLabel} (${n.user_name ?? '?'}, ${daysBetween(n.purchase_date, todayLocal())} d)`,
      )
    const { error: e } = await db.from('client_notifications').insert({
      company_id: cid,
      title: T.reminderTitle(list.length),
      body: T.reminderBody(items),
      type: 'purchase_notice_missing',
      status: 'unread',
      metadata: { link: '/invoices?tab=purchases', notice_ids: list.map(n => n.id) },
    })
    if (e) {
      console.error('[purchase-notices] przypomnienie:', e.message)
      continue
    }
    await db
      .from('purchase_notices')
      .update({ reminded_at: new Date().toISOString() })
      .in(
        'id',
        list.map(n => n.id),
      )
    companies++
  }
  return { companies }
}
