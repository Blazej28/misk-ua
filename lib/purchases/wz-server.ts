import { outOfTime } from '@/lib/cron/partial'
import { distinctValues, fetchAll, PAGE_SIZE, rowsIn } from '@/lib/supabase/fetch-all'
import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { linesFromFa } from '@/lib/invoicing/line-allocations-core'
import { z } from 'zod'
import {
  compareWzInvoice,
  extractWzNumbers,
  matchInvoiceLines,
  sameSupplier,
  splitAllocation,
  suggestWzForInvoice,
  wholeInvoiceProject,
  wzAccrualByProject,
  wzKey,
  type WzCheck,
  type WzLine,
} from './wz-core'
import { WZ_AI_PROMPT, WZ_T } from './wz-texts'
import { safeErrorText } from '@/lib/security/safe-error'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Porównuje fakturę z powiązanymi WZ (pozycje, ilości, wartości, dostawca) i zapisuje wynik (wz_check).
 * Faktura z WZ dostaje status „do zatwierdzenia” (proposed); reset = true cofa wcześniejsze zatwierdzenie,
 * bo zmieniły się WZ albo powiązania. Faktura bez WZ traci porównanie i status.
 */
export async function checkInvoiceWz(invoiceId: string, opts: { reset?: boolean } = {}): Promise<WzCheck | null> {
  const supabase = createServiceRoleClient()
  const { data: invoice } = await supabase
    .from('ksef_imported_invoices')
    .select('id, seller_nip, seller_name, net_amount, gross_amount, xml_content, wz_status')
    .eq('id', invoiceId)
    .maybeSingle()
  if (!invoice) return null
  const { data: notes } = await supabase
    .from('received_delivery_notes')
    .select(
      'number, supplier_nip, supplier_name, lines:received_delivery_note_lines(name, quantity, unit_price, net_amount)',
    )
    .eq('invoice_id', invoiceId)
  const now = new Date().toISOString()
  if (!notes?.length) {
    await supabase
      .from('ksef_imported_invoices')
      .update({ wz_check: null, wz_status: null, wz_approved_at: null, wz_approved_by: null })
      .eq('id', invoiceId)
    return null
  }
  const lines = await invoiceLinesForCompare(supabase, {
    ...invoice,
    net_amount: Number(invoice.net_amount) || 0,
    gross_amount: Number(invoice.gross_amount) || 0,
  } as never)
  const check = compareWzInvoice(
    {
      seller_nip: invoice.seller_nip as string | null,
      seller_name: invoice.seller_name as string | null,
      net_amount: Number(invoice.net_amount) || 0,
      lines,
    },
    notes.map(n => ({
      number: n.number as string,
      supplier_nip: n.supplier_nip as string | null,
      supplier_name: n.supplier_name as string | null,
      lines: (
        (n.lines ?? []) as {
          name: string
          quantity: number | null
          unit_price: number | null
          net_amount: number | null
        }[]
      ).map(l => ({
        name: l.name,
        quantity: l.quantity == null ? null : Number(l.quantity),
        unit_price: l.unit_price == null ? null : Number(l.unit_price),
        net_amount: l.net_amount == null ? null : Number(l.net_amount),
      })),
    })),
    now,
  )
  const update: Record<string, unknown> = { wz_check: check }
  if (opts.reset || !invoice.wz_status)
    Object.assign(update, { wz_status: 'proposed', wz_approved_at: null, wz_approved_by: null })
  await supabase.from('ksef_imported_invoices').update(update).eq('id', invoiceId)
  return check
}

/**
 * WZ od dostawców – część serwerowa:
 * - readWzFile: AI czyta numer, datę, dostawcę i pozycje ze zdjęcia / PDF WZ (i proponuje projekt),
 * - scanInvoices: numery WZ z faktur zakupowych (KSeF Fa/WZ, uwagi, opisy pozycji) → ksef_imported_invoices.wz_numbers,
 * - linkAndApply: wiąże WZ z fakturami po numerze i przenosi projekty z pozycji WZ na fakturę,
 * - applyWzToInvoice: przeniesienie projektów na jedną fakturę (automatycznie albo przyciskiem).
 */

type Supa = ReturnType<typeof createServiceRoleClient>

const MODELS = [process.env.DOCUMENT_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)
export const WZ_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

const WzAi = z.object({
  number: z.string().nullish().catch(null),
  issue_date: z.string().nullish().catch(null),
  supplier_name: z.string().nullish().catch(null),
  supplier_tax_id: z.string().nullish().catch(null),
  project: z.string().nullish().catch(null),
  items: z
    .array(
      z.object({
        name: z.string().nullish().catch(null),
        quantity: z.union([z.number(), z.string()]).nullish().catch(null),
        unit: z.string().nullish().catch(null),
        unit_price: z.union([z.number(), z.string()]).nullish().catch(null),
        net_amount: z.union([z.number(), z.string()]).nullish().catch(null),
      }),
    )
    .catch([]),
})

export interface WzReading {
  number: string | null
  issue_date: string | null
  supplier_name: string | null
  supplier_nip: string | null
  project_id: string | null
  lines: {
    name: string
    quantity: number | null
    unit: string | null
    unit_price: number | null
    net_amount: number | null
  }[]
}

const isoDate = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
const qty = (v: unknown) => {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

export async function readWzFile(opts: {
  bytes: Uint8Array
  mime: string
  companyId: string
  company: { name: string; nip: string | null }
  projects: { id: string; name: string }[]
}): Promise<WzReading | { error: string }> {
  const { bytes, mime } = opts
  if (!WZ_FILE_TYPES.includes(mime)) return { error: WZ_T.errFileType }
  const prompt = WZ_AI_PROMPT(
    opts.company,
    opts.projects.map(p => p.name),
  )
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 3_000,
        messages: [
          {
            role: 'user',
            content: [
              mime === 'application/pdf'
                ? { type: 'file', data: bytes, mediaType: 'application/pdf' }
                : { type: 'image', image: bytes, mediaType: mime },
              { type: 'text', text: prompt },
            ],
          },
        ],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'invoices', model: String(model), usage })
      const m = text.match(/\{[\s\S]*\}/)
      if (!m) continue
      const r = WzAi.safeParse(JSON.parse(m[0]))
      if (!r.success) continue
      const ai = r.data
      const proj = ai.project
        ? opts.projects.find(p => p.name.toLowerCase() === String(ai.project).toLowerCase())
        : null
      return {
        number: ai.number?.trim().slice(0, 80) || null,
        issue_date: isoDate(ai.issue_date),
        supplier_name: ai.supplier_name?.trim().slice(0, 300) || null,
        supplier_nip: ai.supplier_tax_id?.replace(/[^\dA-Za-z]/g, '').slice(0, 20) || null,
        project_id: proj?.id ?? null,
        lines: ai.items
          .map(i => ({
            name: (i.name ?? '').trim().slice(0, 500),
            quantity: qty(i.quantity),
            unit: i.unit?.trim().slice(0, 20) || null,
            unit_price: qty(i.unit_price),
            net_amount: qty(i.net_amount),
          }))
          .filter(i => i.name),
      }
    } catch (e) {
      console.error('[wz-read]', model, e instanceof Error ? e.message : e)
    }
  }
  return { error: WZ_T.errRead }
}

/** Teksty faktury, w których szukamy numerów WZ (z XML i z uwag w aplikacji). */
export function invoiceWzNumbers(inv: { xml_content: string | null; notes?: string | null }): string[] {
  const structured: string[] = []
  const texts: string[] = []
  if (inv.xml_content) {
    try {
      const fa = parseFaXml(inv.xml_content)
      structured.push(...fa.wz)
      texts.push(...fa.notes, fa.footer ?? '', ...fa.lines.map(l => l.name))
    } catch {
      // XML w innym formacie: szukamy w całym tekście
      texts.push(inv.xml_content.replace(/<[^>]+>/g, ' '))
    }
  }
  if (inv.notes) texts.push(inv.notes)
  return extractWzNumbers(structured, texts)
}

/** Faktury zakupowe firmy z XML jeszcze nie sprawdzone pod kątem numerów WZ → wz_numbers (klucze). */
export async function scanInvoices(supabase: Supa, companyId: string, limit = 200) {
  const { data, error } = await supabase
    .from('ksef_imported_invoices')
    .select('id, xml_content, notes')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .is('wz_scanned_at', null)
    .not('xml_content', 'is', null)
    .order('issue_date', { ascending: false })
    .limit(limit)
  if (error) {
    console.error('[wz-scan]', error.message)
    return 0
  }
  const now = new Date().toISOString()
  for (const inv of data ?? []) {
    const keys = [
      ...new Set(
        invoiceWzNumbers(inv)
          .map(n => wzKey(n))
          .filter(Boolean),
      ),
    ]
    await supabase
      .from('ksef_imported_invoices')
      .update({ wz_numbers: keys.length ? keys : null, wz_scanned_at: now })
      .eq('id', inv.id)
  }
  return data?.length ?? 0
}

/**
 * Wiąże niepowiązane WZ firmy z fakturami zakupowymi po numerze (i dostawcy, gdy oba numery podatkowe są znane),
 * a faktury jeszcze nieopisane dostają projekty z pozycji WZ. Bezpieczne do wielokrotnego wywołania.
 */
export async function linkAndApply(companyId: string, opts: { noteIds?: string[] } = {}) {
  const supabase = createServiceRoleClient()
  await scanInvoices(supabase, companyId)
  let q = supabase
    .from('received_delivery_notes')
    .select('id, number_key, supplier_nip')
    .eq('company_id', companyId)
    .is('invoice_id', null)
    // matched_at bez faktury = użytkownik odłączył WZ ręcznie; nie wiążemy jej ponownie
    .is('matched_at', null)
    .order('created_at', { ascending: false })
    .limit(300)
  if (opts.noteIds?.length) q = q.in('id', opts.noteIds)
  const { data: notes, error } = await q
  if (error || !notes?.length) return { linked: 0, applied: 0 }
  const keys = [...new Set(notes.map(n => n.number_key as string).filter(Boolean))]
  if (!keys.length) return { linked: 0, applied: 0 }
  const { data: invoices } = await supabase
    .from('ksef_imported_invoices')
    .select('id, seller_nip, wz_numbers, wz_applied_at, project_id, cost_split, issue_date')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .overlaps('wz_numbers', keys)
    .order('issue_date', { ascending: false })
    .limit(300)
  let linked = 0
  const touched = new Set<string>()
  const now = new Date().toISOString()
  for (const n of notes) {
    const inv = (invoices ?? []).find(
      i =>
        (i.wz_numbers as string[] | null)?.includes(n.number_key as string) &&
        sameSupplier(i.seller_nip as string | null, n.supplier_nip as string | null),
    )
    if (!inv) continue
    const { error: e } = await supabase
      .from('received_delivery_notes')
      .update({ invoice_id: inv.id, matched_at: now, updated_at: now })
      .eq('id', n.id)
      .is('invoice_id', null)
    if (!e) {
      linked++
      touched.add(inv.id as string)
    }
  }
  let applied = 0
  for (const id of touched) {
    const inv = (invoices ?? []).find(i => i.id === id)
    if (inv && !inv.wz_applied_at && !inv.project_id && !inv.cost_split) {
      const r = await applyWzToInvoice(id, { force: false })
      if ('ok' in r && r.ok) applied++
    }
    // Porównanie z WZ i propozycja rozliczenia do zatwierdzenia przez księgową
    await checkInvoiceWz(id, { reset: true }).catch(e => console.error('[wz-check]', (e as Error).message))
  }
  return { linked, applied }
}

/** linkAndApply bez rzucania błędów (np. baza bez migracji 162) – do wywołań w tle. */
export async function linkAndApplyQuietly(companyId: string) {
  try {
    return await linkAndApply(companyId)
  } catch (e) {
    console.error('[wz-link]', (e as Error).message)
    return { linked: 0, applied: 0 }
  }
}

export type ApplyResult =
  | { ok: true; mode: 'whole' | 'split'; project_id: string | null; assigned: number; total: number }
  | { ok: false; error: string }

/**
 * Projekty z pozycji powiązanych WZ → faktura zakupowa.
 * Jeden projekt dla wszystkich pozycji = projekt całej faktury; różne projekty = podział na pozycje („KILKA”).
 * force = false: tylko faktura jeszcze bez projektu i bez podziału (nie nadpisujemy opisu użytkownika).
 */
export async function applyWzToInvoice(invoiceId: string, opts: { force: boolean }): Promise<ApplyResult> {
  const supabase = createServiceRoleClient()
  const { data: invoice } = await supabase
    .from('ksef_imported_invoices')
    .select(
      'id, company_id, subject_type, xml_content, project_id, category_id, scope_id, cost_split, net_amount, gross_amount',
    )
    .eq('id', invoiceId)
    .maybeSingle()
  if (!invoice || invoice.subject_type !== 'Subject2') return { ok: false, error: WZ_T.errNoInvoice }
  if (!opts.force && (invoice.project_id || invoice.cost_split)) return { ok: false, error: WZ_T.errAlreadyDescribed }
  const { data: notes } = await supabase.from('received_delivery_notes').select('id').eq('invoice_id', invoiceId)
  const noteIds = (notes ?? []).map(n => n.id as string)
  if (!noteIds.length) return { ok: false, error: WZ_T.errNoLinkedWz }
  const { data: wzLines } = await rowsIn(noteIds, part =>
    supabase
      .from('received_delivery_note_lines')
      .select('line_no, name, quantity, unit, project_id, unit_price, net_amount')
      .in('note_id', part),
  )
  const lines = (wzLines ?? []) as WzLine[]
  if (!lines.some(l => l.project_id)) return { ok: false, error: WZ_T.errWzNotDescribed }

  let invLines: ReturnType<typeof linesFromFa> = []
  try {
    invLines = invoice.xml_content ? linesFromFa(parseFaXml(invoice.xml_content).lines, invoice) : []
  } catch {
    invLines = []
  }
  if (!invLines.length) invLines = linesFromFa([], invoice)
  const matches = matchInvoiceLines(invLines, lines)
  const whole = wholeInvoiceProject(matches)
  const now = new Date().toISOString()

  if (whole) {
    if (invoice.cost_split) {
      const del = await supabase.from('invoice_line_allocations').delete().eq('invoice_id', invoiceId)
      if (del.error) return { ok: false, error: del.error.message }
    }
    const { error } = await supabase
      .from('ksef_imported_invoices')
      .update({ project_id: whole, cost_split: false, wz_applied_at: now, updated_at: now })
      .eq('id', invoiceId)
    if (error) return { ok: false, error: safeErrorText(error.message) }
    return { ok: true, mode: 'whole', project_id: whole, assigned: invLines.length, total: invLines.length }
  }

  const byLine = new Map(matches.map(m => [m.line_no, m]))
  // Pozycja z towarem rozpisanym na WZ na kilka projektów dzieli się na części (numery od 20001)
  let extraNo = Math.max(20_000, ...invLines.map(l => l.line_no))
  const rows = invLines.flatMap(l => {
    const m = byLine.get(l.line_no)
    const parts = m?.parts?.length ? m.parts : [{ project_id: m?.project_id ?? null, share: 1 }]
    return splitAllocation(l, parts, () => ++extraNo).map(r => ({
      ...r,
      company_id: invoice.company_id,
      invoice_id: invoiceId,
      category_id: invoice.category_id ?? null,
      scope_id: invoice.scope_id ?? null,
      updated_at: now,
    }))
  })
  const del = await supabase.from('invoice_line_allocations').delete().eq('invoice_id', invoiceId)
  if (del.error) return { ok: false, error: del.error.message }
  const ins = await supabase.from('invoice_line_allocations').insert(rows)
  if (ins.error) return { ok: false, error: ins.error.message }
  const { error } = await supabase
    .from('ksef_imported_invoices')
    .update({ cost_split: true, project_id: null, wz_applied_at: now, updated_at: now })
    .eq('id', invoiceId)
  if (error) return { ok: false, error: safeErrorText(error.message) }
  return {
    ok: true,
    mode: 'split',
    project_id: null,
    assigned: rows.filter(r => r.project_id).length,
    total: rows.length,
  }
}

/** Pozycje faktury do porównania: zapisane (podział) albo z XML; bez XML – jedna pozycja „Cała faktura”. */
async function invoiceLinesForCompare(
  supabase: Supa,
  invoice: { id: string; xml_content: string | null; net_amount: number; gross_amount: number },
) {
  const { data: saved } = await supabase
    .from('invoice_line_allocations')
    .select('line_no, name, quantity, net_amount')
    .eq('invoice_id', invoice.id)
    .order('line_no')
  if (saved?.length) {
    // Części jednej pozycji (podział na projekty) łączymy z powrotem po nazwie, żeby porównać całą ilość
    const merged = new Map<string, { line_no: number; name: string; quantity: number | null; net_amount: number }>()
    for (const r of saved) {
      const key = String(r.name)
      const q = r.quantity == null ? null : Number(String(r.quantity).replace(',', '.'))
      const cur = merged.get(key)
      if (cur) {
        cur.quantity = cur.quantity != null && q != null && Number.isFinite(q) ? cur.quantity + q : cur.quantity
        cur.net_amount = Math.round((cur.net_amount + Number(r.net_amount)) * 100) / 100
      } else
        merged.set(key, {
          line_no: r.line_no as number,
          name: key,
          quantity: q != null && Number.isFinite(q) ? q : null,
          net_amount: Number(r.net_amount) || 0,
        })
    }
    return [...merged.values()]
  }
  try {
    if (invoice.xml_content) return linesFromFa(parseFaXml(invoice.xml_content).lines, invoice)
  } catch {
    /* XML w innym formacie */
  }
  return linesFromFa([], invoice)
}

/** Zatwierdzenie rozliczenia WZ ↔ faktura przez księgową: WZ stają się „rozliczone”. */
export async function approveInvoiceWz(invoiceId: string, userId: string) {
  const supabase = createServiceRoleClient()
  const { count } = await supabase
    .from('received_delivery_notes')
    .select('id', { count: 'exact', head: true })
    .eq('invoice_id', invoiceId)
  if (!count) return { ok: false as const, error: WZ_T.errNoLinkedWz }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('ksef_imported_invoices')
    .update({ wz_status: 'approved', wz_approved_at: now, wz_approved_by: userId })
    .eq('id', invoiceId)
  if (error) return { ok: false as const, error: safeErrorText(error.message) }
  return { ok: true as const }
}

/**
 * Propozycje WZ dla faktury, gdy faktura nie podaje numerów WZ (albo podaje numery, których nie ma w aplikacji):
 * niepowiązane WZ firmy od tego samego dostawcy z podobnymi towarami i datą przed fakturą.
 */
export async function suggestionsForInvoice(invoice: {
  id: string
  company_id: string
  seller_nip: string | null
  seller_name: string | null
  issue_date: string | null
  net_amount: number
  gross_amount: number
  xml_content: string | null
}) {
  const supabase = createServiceRoleClient()
  const { data: notes } = await supabase
    .from('received_delivery_notes')
    .select(
      'id, number, issue_date, supplier_nip, supplier_name, lines:received_delivery_note_lines(name, quantity, unit_price, net_amount)',
    )
    .eq('company_id', invoice.company_id)
    .is('invoice_id', null)
    .order('issue_date', { ascending: false })
    .limit(300)
  if (!notes?.length) return []
  const lines = await invoiceLinesForCompare(supabase, invoice)
  return suggestWzForInvoice(
    {
      seller_nip: invoice.seller_nip,
      seller_name: invoice.seller_name,
      issue_date: invoice.issue_date,
      net_amount: Number(invoice.net_amount) || 0,
      lines,
    },
    notes.map(n => ({
      id: n.id as string,
      number: n.number as string,
      issue_date: n.issue_date as string | null,
      supplier_nip: n.supplier_nip as string | null,
      supplier_name: n.supplier_name as string | null,
      lines: (
        (n.lines ?? []) as {
          name: string
          quantity: number | null
          unit_price: number | null
          net_amount: number | null
        }[]
      ).map(l => ({
        name: l.name,
        quantity: l.quantity == null ? null : Number(l.quantity),
        unit_price: l.unit_price == null ? null : Number(l.unit_price),
        net_amount: l.net_amount == null ? null : Number(l.net_amount),
      })),
    })),
  ).slice(0, 8)
}

/** Po ilu dniach WZ bez faktury trafia do przypomnienia i co ile dni je powtarzamy. */
export const WZ_REMIND_AFTER_DAYS = 14
export const WZ_REMIND_EVERY_DAYS = 7
export const WZ_REMIND_LINK = '/invoices/wz-od-dostawcow?status=open'

/**
 * Codzienny cron: WZ od dostawców bez faktury starsze niż 14 dni → jedno powiadomienie w dzwonku na firmę
 * (najwyżej raz na 7 dni dla tej samej WZ). Przed sprawdzeniem wiąże nowe faktury ze wszystkimi otwartymi WZ.
 */
export async function runWzReminders(deadline?: number) {
  const supabase = createServiceRoleClient()
  // Najpierw wiązanie WZ z fakturami, które przyszły od wczoraj (też z XML pobranym później niż faktura)
  const open = await distinctValues(after => {
    const q = supabase
      .from('received_delivery_notes')
      .select('company_id')
      .is('invoice_id', null)
      .is('matched_at', null)
      .order('company_id')
      .limit(PAGE_SIZE)
    return after ? q.gt('company_id', after) : q
  }, 'company_id')
  for (const [i, companyId] of open.entries()) {
    if (outOfTime(deadline, 'wiązanie WZ z fakturami (firmy)', open.length - i)) break
    await linkAndApplyQuietly(companyId)
  }
  const cutoff = new Date(Date.now() - WZ_REMIND_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10)
  const again = new Date(Date.now() - WZ_REMIND_EVERY_DAYS * 86_400_000).toISOString()
  const data = await fetchAll((from, to) =>
    supabase
      .from('received_delivery_notes')
      .select('id, company_id, number, issue_date, created_at, supplier_name, reminded_at')
      .is('invoice_id', null)
      .or(`issue_date.lte.${cutoff},and(issue_date.is.null,created_at.lte.${cutoff})`)
      .order('issue_date', { ascending: true })
      .order('id')
      .range(from, to),
  )
  const due = data.filter(n => !n.reminded_at || String(n.reminded_at) <= again)
  const byCompany = new Map<string, typeof due>()
  for (const n of due) byCompany.set(n.company_id as string, [...(byCompany.get(n.company_id as string) ?? []), n])
  const out = { notes: due.length, companies: byCompany.size, sent: 0 }
  for (const [i, [companyId, list0]] of [...byCompany].entries()) {
    if (outOfTime(deadline, 'przypomnienia o WZ (firmy)', byCompany.size - i)) break
    const { data: still } = await supabase
      .from('received_delivery_notes')
      .select('id')
      .in(
        'id',
        list0.map(n => n.id as string),
      )
      .is('invoice_id', null)
    const ids = new Set((still ?? []).map(n => n.id as string))
    const list = list0.filter(n => ids.has(n.id as string))
    if (!list.length) continue
    const msg = WZ_T.remindMessage(
      list.length,
      list
        .slice(0, 5)
        .map(
          n =>
            `${n.number || WZ_T.noNumber}${n.supplier_name ? ` (${n.supplier_name})` : ''}${n.issue_date ? `, ${n.issue_date}` : ''}`,
        ),
    )
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: companyId,
      title: msg.title,
      body: msg.body,
      type: 'wz_without_invoice',
      status: 'unread',
      metadata: { link: WZ_REMIND_LINK, note_ids: list.map(n => n.id) },
    })
    if (insErr) {
      console.error('[wz-remind]', insErr.message)
      continue
    }
    // Starsze nieprzeczytane przypomnienia o WZ zamykamy – w dzwonku zostaje aktualne
    await supabase
      .from('client_notifications')
      .update({ status: 'resolved' })
      .eq('company_id', companyId)
      .eq('type', 'wz_without_invoice')
      .eq('status', 'unread')
      .lt('created_at', new Date(Date.now() - 60_000).toISOString())
    await supabase
      .from('received_delivery_notes')
      .update({ reminded_at: new Date().toISOString() })
      .in(
        'id',
        list.map(n => n.id as string),
      )
    out.sent++
  }
  return out
}

/** Koszt materiału z WZ czekających na fakturę, po projektach (bez WZ już powiązanych z fakturą). */
export async function projectWzAccruals(projectIds: string[]) {
  if (!projectIds.length) return new Map<string, { net: number; lines: number; unpriced: number }>()
  const supabase = createServiceRoleClient()
  const { data } = await rowsIn(projectIds, part =>
    supabase
      .from('received_delivery_note_lines')
      .select('project_id, quantity, unit_price, net_amount, note:received_delivery_notes!inner(invoice_id)')
      .in('project_id', part)
      .is('note.invoice_id', null),
  )
  return wzAccrualByProject(
    (
      (data ?? []) as unknown as {
        project_id: string
        quantity: number | null
        unit_price: number | null
        net_amount: number | null
        note: { invoice_id: string | null }
      }[]
    ).map(r => ({
      project_id: r.project_id,
      quantity: r.quantity == null ? null : Number(r.quantity),
      unit_price: r.unit_price == null ? null : Number(r.unit_price),
      net_amount: r.net_amount == null ? null : Number(r.net_amount),
      invoice_id: r.note?.invoice_id ?? null,
    })),
  )
}
