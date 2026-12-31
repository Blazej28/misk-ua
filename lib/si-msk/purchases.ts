import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { todayInPoland } from '@/lib/insurance/reminders'
import { escapeData } from '@/lib/si-msk/scope'
import {
  describePurchases,
  idsByName,
  resolvePeriod,
  selectPurchases,
  sellerMatches,
  type PurchaseInvoice,
} from '@/lib/si-msk/purchases-core'
import { allRows } from '@/lib/supabase/fetch-all'

type Row = Record<string, unknown>
const num = (v: unknown) => Number(v) || 0
const str = (v: unknown) => (typeof v === 'string' && v ? v : null)

async function all(
  build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
) {
  const out: Row[] = []
  for (let from = 0; from < 30000; from += 1000) {
    const { data, error } = await build(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as Row[]))
    if (!data || data.length < 1000) break
  }
  return out
}

export interface PurchaseQuery {
  dostawca?: string | null
  od?: string | null
  do?: string | null
  kategoria?: string | null
  projekt?: string | null
}

/** Suma faktur zakupowych firmy wg dostawcy / okresu / kategorii / projektu – tekst dla MiSKi. */
export async function purchaseSummary(
  supabase: SupabaseClient,
  companyId: string,
  q: PurchaseQuery,
  now = new Date(),
): Promise<string> {
  const period = resolvePeriod(q.od, q.do, todayInPoland(now))
  const seller = q.dostawca?.trim().slice(0, 100) || null

  const [cats, prjs] = await Promise.all([
    supabase.from('invoice_categories').select('id, name').eq('company_id', companyId).limit(1000),
    allRows(supabase.from('projects').select('id, name').eq('company_id', companyId)),
  ])
  const categories = ((cats.data ?? []) as Row[]).map(c => ({ id: String(c.id), name: String(c.name ?? '') }))
  const projects = ((prjs.data ?? []) as Row[]).map(p => ({ id: String(p.id), name: String(p.name ?? '') }))

  let categoryIds: string[] | null = null
  let projectIds: string[] | null = null
  if (q.kategoria?.trim()) {
    categoryIds = idsByName(categories, q.kategoria)
    if (!categoryIds.length)
      return `Nie ma kategorii kosztów pasującej do „${escapeData(q.kategoria)}”. Kategorie firmy: ${categories.map(c => escapeData(c.name)).join(', ') || 'brak'}.`
  }
  if (q.projekt?.trim()) {
    projectIds = idsByName(projects, q.projekt)
    if (!projectIds.length)
      return `Nie ma projektu pasującego do „${escapeData(q.projekt)}”. Projekty firmy: ${
        projects
          .slice(0, 40)
          .map(p => escapeData(p.name))
          .join(', ') || 'brak'
      }.`
  }

  const rows = await all((a, b) =>
    supabase
      .from('ksef_imported_invoices')
      .select(
        'id, invoice_number, seller_name, seller_nip, issue_date, net_amount, vat_amount, gross_amount, currency, payment_status, paid_amount, category_id, project_id, cost_split, review_status, photo_review_status',
      )
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .gte('issue_date', period.from)
      .lte('issue_date', period.to)
      .order('issue_date')
      .order('id')
      .range(a, b),
  )
  // Jak lista Zakupów: szkice ze zdjęć czekające na „Zatwierdź” nie są jeszcze w kosztach (liczone osobno)
  const visible = rows.filter(r => r.review_status !== 'hidden' && r.review_status !== 'rejected' && r.issue_date)
  const live = visible.filter(r => r.photo_review_status !== 'pending')
  const drafts = visible.filter(
    r =>
      r.photo_review_status === 'pending' && (!seller || sellerMatches(seller, str(r.seller_name), str(r.seller_nip))),
  )

  const splitIds = live.filter(r => r.cost_split).map(r => String(r.id))
  const linesBy = new Map<string, PurchaseInvoice['lines']>()
  for (let i = 0; i < splitIds.length; i += 200) {
    const chunk = splitIds.slice(i, i + 200)
    const ls = await all((a, b) =>
      supabase
        .from('invoice_line_allocations')
        .select('invoice_id, line_no, net_amount, category_id, project_id')
        .in('invoice_id', chunk)
        .order('invoice_id')
        .order('line_no')
        .range(a, b),
    )
    for (const l of ls) {
      const k = String(l.invoice_id)
      if (!linesBy.has(k)) linesBy.set(k, [])
      linesBy.get(k)!.push({ net: num(l.net_amount), category_id: str(l.category_id), project_id: str(l.project_id) })
    }
  }

  const invoices: PurchaseInvoice[] = live.map(r => {
    const gross = num(r.gross_amount)
    const paid = r.payment_status === 'paid'
    return {
      id: String(r.id),
      invoice_number: str(r.invoice_number),
      seller_name: str(r.seller_name) ? escapeData(r.seller_name) : null,
      seller_nip: str(r.seller_nip) ? escapeData(r.seller_nip) : null,
      issue_date: String(r.issue_date),
      net: num(r.net_amount),
      vat: num(r.vat_amount),
      gross,
      currency: str(r.currency),
      paid,
      left: paid ? 0 : Math.max(0, gross - num(r.paid_amount)),
      category_id: str(r.category_id),
      project_id: str(r.project_id),
      lines: r.cost_split ? linesBy.get(String(r.id)) : undefined,
    }
  })

  const filter = { seller, ...period, categoryIds, projectIds }
  const parts = selectPurchases(invoices, filter)
  const label = (ids: string[] | null, list: { id: string; name: string }[]) =>
    ids
      ? list
          .filter(x => ids.includes(x.id))
          .map(x => escapeData(x.name))
          .join(', ')
      : null
  const text = describePurchases(
    parts,
    { ...filter, seller: seller ? escapeData(seller) : null },
    {
      categories: new Map(categories.map(c => [c.id, escapeData(c.name)])),
      projects: new Map(projects.map(p => [p.id, escapeData(p.name)])),
    },
    { category: label(categoryIds, categories), project: label(projectIds, projects) },
  )
  return drafts.length
    ? `${text}\n\nPoza tym ${drafts.length} szt. ze zdjęć / paragonów czeka na zatwierdzenie (Faktury → Zakupy, kafelek „Faktury i paragony ze zdjęć”) – nie są jeszcze wliczone wyżej: ${drafts
        .slice(0, 5)
        .map(
          r =>
            `${escapeData(r.seller_name ?? 'bez nazwy')} ${Number(r.gross_amount || 0).toFixed(2)} (${r.issue_date})`,
        )
        .join('; ')}`
    : text
}

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .nullable()

/**
 * Narzędzie MiSKi „suma_zakupow”. Firma zawsze z sesji (nie od modelu).
 * Błąd pobrania trafia do `missing` (zgłoszenie „brak danych” u superadmina).
 */
export function purchaseTool(supabase: SupabaseClient, companyId: string, missing: string[]) {
  return tool({
    description:
      'Sumuje faktury zakupowe tej firmy (cała lista Zakupów: e-faktury oraz zatwierdzone zakupy ze zdjęć, paragonów i e-maili): liczba faktur, netto, VAT, brutto, nieopłacone, ' +
      'z podziałem na dostawców, miesiące, kategorie kosztów i projekty. Użyj przy pytaniach typu „ile wydaliśmy na X”, ' +
      '„ile zapłaciliśmy firmie X”, „koszty w kategorii Y”, „zakupy na projekt Z”, „najwięksi dostawcy”.',
    inputSchema: z.object({
      dostawca: z
        .string()
        .max(100)
        .optional()
        .nullable()
        .describe('Fragment nazwy dostawcy (np. „toitoi”, „orlen”) albo jego NIP. Puste = wszyscy dostawcy.'),
      od: dateSchema.describe(
        'Pierwszy dzień okresu (data wystawienia faktury), RRRR-MM-DD. Puste = 1 stycznia bieżącego roku.',
      ),
      do: dateSchema.describe(
        'Ostatni dzień okresu, RRRR-MM-DD. Puste = dziś. Dla „w 2026” podaj od 2026-01-01 do 2026-12-31.',
      ),
      kategoria: z
        .string()
        .max(100)
        .optional()
        .nullable()
        .describe('Fragment nazwy kategorii kosztów (np. „paliwo”). Puste = wszystkie.'),
      projekt: z
        .string()
        .max(100)
        .optional()
        .nullable()
        .describe('Fragment nazwy projektu / budowy. Puste = wszystkie.'),
    }),
    execute: async input => {
      try {
        return await purchaseSummary(supabase, companyId, input)
      } catch (e) {
        missing.push(`Suma zakupów: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
        return 'brak danych – nie udało się pobrać faktur zakupowych'
      }
    },
  })
}
