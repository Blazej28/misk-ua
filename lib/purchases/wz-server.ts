import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { linesFromFa } from '@/lib/invoicing/line-allocations-core'
import { z } from 'zod'
import { extractWzNumbers, matchInvoiceLines, sameSupplier, wholeInvoiceProject, wzKey, type WzLine } from './wz-core'
import { WZ_AI_PROMPT, WZ_T } from './wz-texts'

/**
 * WZ od dostawców – część serwerowa:
 * - readWzFile: AI czyta numer, datę, dostawcę i pozycje ze zdjęcia / PDF WZ (i proponuje projekt),
 * - scanInvoices: numery WZ z faktur zakupowych (KSeF Fa/WZ, uwagi, opisy pozycji) → ksef_imported_invoices.wz_numbers,
 * - linkAndApply: wiąże WZ z fakturami po numerze i przenosi projekty z pozycji WZ na fakturę,
 * - applyWzToInvoice: przeniesienie projektów na jedną fakturę (automatycznie albo przyciskiem).
 */

type Supa = ReturnType<typeof createServiceRoleClient>

const MODELS = [process.env.DOCUMENT_AI_MODEL, 'anthropic/claude-sonnet-5.5', 'anthropic/claude-haiku-5.5'].filter(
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
  lines: { name: string; quantity: number | null; unit: string | null }[]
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
  const prompt = WZ_AI_PROMPT(opts.company, opts.projects.map(p => p.name))
  for (const model of MODELS) {
    try {
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 3_000,
        messages: [
          {
            role: 'user',
            content: [
              mime === 'application/pdf' ? { type: 'file', data: bytes, mediaType: 'application/pdf' } : { type: 'image', image: bytes, mediaType: mime },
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
      const proj = ai.project ? opts.projects.find(p => p.name.toLowerCase() === String(ai.project).toLowerCase()) : null
      return {
        number: ai.number?.trim().slice(0, 80) || null,
        issue_date: isoDate(ai.issue_date),
        supplier_name: ai.supplier_name?.trim().slice(0, 300) || null,
        supplier_nip: ai.supplier_tax_id?.replace(/[^\dA-Za-z]/g, '').slice(0, 20) || null,
        project_id: proj?.id ?? null,
        lines: ai.items
          .map(i => ({ name: (i.name ?? '').trim().slice(0, 500), quantity: qty(i.quantity), unit: i.unit?.trim().slice(0, 20) || null }))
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
    const keys = [...new Set(invoiceWzNumbers(inv).map(n => wzKey(n)).filter(Boolean))]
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
    const inv = (invoices ?? []).find(i => (i.wz_numbers as string[] | null)?.includes(n.number_key as string) && sameSupplier(i.seller_nip as string | null, n.supplier_nip as string | null))
    if (!inv) continue
    const { error: e } = await supabase.from('received_delivery_notes').update({ invoice_id: inv.id, matched_at: now, updated_at: now }).eq('id', n.id).is('invoice_id', null)
    if (!e) {
      linked++
      touched.add(inv.id as string)
    }
  }
  let applied = 0
  for (const id of touched) {
    const inv = (invoices ?? []).find(i => i.id === id)
    if (!inv || inv.wz_applied_at || inv.project_id || inv.cost_split) continue
    const r = await applyWzToInvoice(id, { force: false })
    if ('ok' in r && r.ok) applied++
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

export type ApplyResult = { ok: true; mode: 'whole' | 'split'; project_id: string | null; assigned: number; total: number } | { ok: false; error: string }

/**
 * Projekty z pozycji powiązanych WZ → faktura zakupowa.
 * Jeden projekt dla wszystkich pozycji = projekt całej faktury; różne projekty = podział na pozycje („KILKA”).
 * force = false: tylko faktura jeszcze bez projektu i bez podziału (nie nadpisujemy opisu użytkownika).
 */
export async function applyWzToInvoice(invoiceId: string, opts: { force: boolean }): Promise<ApplyResult> {
  const supabase = createServiceRoleClient()
  const { data: invoice } = await supabase
    .from('ksef_imported_invoices')
    .select('id, company_id, subject_type, xml_content, project_id, category_id, scope_id, cost_split, net_amount, gross_amount')
    .eq('id', invoiceId)
    .maybeSingle()
  if (!invoice || invoice.subject_type !== 'Subject2') return { ok: false, error: WZ_T.errNoInvoice }
  if (!opts.force && (invoice.project_id || invoice.cost_split)) return { ok: false, error: WZ_T.errAlreadyDescribed }
  const { data: notes } = await supabase.from('received_delivery_notes').select('id').eq('invoice_id', invoiceId)
  const noteIds = (notes ?? []).map(n => n.id as string)
  if (!noteIds.length) return { ok: false, error: WZ_T.errNoLinkedWz }
  const { data: wzLines } = await supabase.from('received_delivery_note_lines').select('line_no, name, quantity, unit, project_id').in('note_id', noteIds)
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
    if (error) return { ok: false, error: error.message }
    return { ok: true, mode: 'whole', project_id: whole, assigned: invLines.length, total: invLines.length }
  }

  const byLine = new Map(matches.map(m => [m.line_no, m.project_id]))
  const rows = invLines.map(l => ({
    ...l,
    company_id: invoice.company_id,
    invoice_id: invoiceId,
    project_id: byLine.get(l.line_no) ?? null,
    category_id: invoice.category_id ?? null,
    scope_id: invoice.scope_id ?? null,
    updated_at: now,
  }))
  const del = await supabase.from('invoice_line_allocations').delete().eq('invoice_id', invoiceId)
  if (del.error) return { ok: false, error: del.error.message }
  const ins = await supabase.from('invoice_line_allocations').insert(rows)
  if (ins.error) return { ok: false, error: ins.error.message }
  const { error } = await supabase
    .from('ksef_imported_invoices')
    .update({ cost_split: true, project_id: null, wz_applied_at: now, updated_at: now })
    .eq('id', invoiceId)
  if (error) return { ok: false, error: error.message }
  return { ok: true, mode: 'split', project_id: null, assigned: rows.filter(r => r.project_id).length, total: rows.length }
}
