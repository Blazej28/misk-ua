import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { todayInPoland } from '@/lib/insurance/reminders'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { escapeData } from '@/lib/si-msk/scope'
import { resolvePeriod, sellerMatches } from '@/lib/si-msk/purchases-core'
import { startCronJob } from '@/lib/cron/self-call'
import { describeLines, findLines, prefilterPattern, type LineInvoice } from '@/lib/si-msk/line-search-core'
import { allRows } from '@/lib/supabase/fetch-all'

type Row = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v ? v : null)

export interface LineQuery {
  fraza: string
  dostawca?: string | null
  od?: string | null
  do?: string | null
}

/** Pozycje faktur zakupowych firmy zawierające frazę (z treści XML z KSeF) – tekst dla MiSKi. */
export async function lineSearch(
  supabase: SupabaseClient,
  companyId: string,
  q: LineQuery,
  now = new Date(),
): Promise<string> {
  const query = q.fraza.trim().slice(0, 100)
  if (query.replace(/[^\p{L}\p{N}]/gu, '').length < 2)
    return 'Podaj słowo albo fragment nazwy towaru (co najmniej 2 litery).'
  // Domyślnie cała historia (6 lat), a nie bieżący rok – pytanie „ile pozycji z X” zwykle dotyczy wszystkiego
  const period = resolvePeriod(q.od || '2000-01-01', q.do, todayInPoland(now))
  const seller = q.dostawca?.trim().slice(0, 100) || null

  const base = () =>
    supabase
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .or('review_status.is.null,review_status.not.in.(hidden,rejected)')
      .gte('issue_date', period.from)
      .lte('issue_date', period.to)
  const [all, missing] = await Promise.all([base(), base().is('xml_content', null)])
  if (all.error) throw new Error(all.error.message)

  const rows: Row[] = []
  for (let from = 0; from < 5000; from += 200) {
    const { data, error } = await supabase
      .from('ksef_imported_invoices')
      .select(
        'id, invoice_number, seller_name, seller_nip, issue_date, currency, project_id, cost_split, review_status, xml_content',
      )
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .gte('issue_date', period.from)
      .lte('issue_date', period.to)
      .ilike('xml_content', prefilterPattern(query))
      .order('issue_date')
      .order('id')
      .range(from, from + 199)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as Row[]))
    if (!data || data.length < 200) break
  }
  const live = rows.filter(
    r =>
      r.review_status !== 'hidden' &&
      r.review_status !== 'rejected' &&
      (!seller || sellerMatches(seller, str(r.seller_name), str(r.seller_nip))),
  )

  const splitIds = live.filter(r => r.cost_split).map(r => String(r.id))
  const lineProjects = new Map<string, Map<number, string | null>>()
  for (let i = 0; i < splitIds.length; i += 200) {
    const { data } = await allRows(
      supabase
        .from('invoice_line_allocations')
        .select('invoice_id, line_no, project_id')
        .in('invoice_id', splitIds.slice(i, i + 200)),
    )
    for (const l of (data ?? []) as Row[]) {
      const k = String(l.invoice_id)
      if (!lineProjects.has(k)) lineProjects.set(k, new Map())
      lineProjects.get(k)!.set(Number(l.line_no), str(l.project_id))
    }
  }

  const invoices: LineInvoice[] = []
  for (const r of live) {
    let lines
    try {
      lines = parseFaXml(String(r.xml_content)).lines
    } catch {
      continue
    }
    invoices.push({
      id: String(r.id),
      invoice_number: str(r.invoice_number) ? escapeData(r.invoice_number) : null,
      seller_name: str(r.seller_name) ? escapeData(r.seller_name) : null,
      issue_date: String(r.issue_date),
      currency: str(r.currency),
      project_id: str(r.project_id),
      lineProjects: lineProjects.get(String(r.id)),
      lines: lines.map(l => ({ ...l, name: escapeData(l.name) })),
    })
  }

  const found = findLines(invoices, query)
  const projectIds = [...new Set(found.map(l => l.project_id).filter(Boolean))] as string[]
  const projects = new Map<string, string>()
  if (projectIds.length) {
    const { data } = await supabase.from('projects').select('id, name').in('id', projectIds)
    for (const p of (data ?? []) as Row[]) projects.set(String(p.id), escapeData(String(p.name ?? '')))
  }
  // Brakuje treści części faktur: uruchom pobieranie z KSeF w tle (chyba że już trwa – ostatni zapis < 6 min temu)
  if ((missing.count ?? 0) > 0 && process.env.CRON_SECRET) {
    const { data: last } = await supabase
      .from('ksef_imported_invoices')
      .select('xml_downloaded_at')
      .not('xml_downloaded_at', 'is', null)
      .order('xml_downloaded_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const lastAt = last?.xml_downloaded_at ? Date.parse(String(last.xml_downloaded_at)) : 0
    if (Date.now() - lastAt > 6 * 60_000)
      await startCronJob('/api/cron/ksef-xml?trigger=miska', process.env.CRON_SECRET)
  }
  // Licznik faktur bez treści nie uwzględnia filtra dostawcy (byłby dokładny tylko po pobraniu wszystkich wierszy)
  return describeLines(
    found,
    { query: escapeData(query), ...period, seller: seller ? escapeData(seller) : null },
    { invoices: all.count ?? 0, withoutContent: missing.count ?? 0 },
    projects,
  )
}

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .nullable()

/**
 * Narzędzie MiSKi „pozycje_faktur”. Firma zawsze z sesji (nie od modelu).
 * Błąd pobrania trafia do `missing` (zgłoszenie „brak danych” u superadmina).
 */
export function lineSearchTool(supabase: SupabaseClient, companyId: string, missing: string[]) {
  return tool({
    description:
      'Szuka pozycji (towarów, usług) na fakturach zakupowych tej firmy (e-faktury i zdjęcia / paragony) po fragmencie nazwy, np. „rigips”, „płyta GK”, „wkręty”, „paliwo ON”. ' +
      'Zwraca liczbę pozycji i faktur, ilości wg jednostek, netto i brutto, z podziałem na dostawców, miesiące, projekty i nazwy pozycji. ' +
      'Użyj przy pytaniach typu „policz pozycje ze słowem X”, „ile kupiliśmy X”, „na jakich fakturach był X”.',
    inputSchema: z.object({
      fraza: z
        .string()
        .min(2)
        .max(100)
        .describe('Słowo albo fragment nazwy pozycji, tak jak napisał użytkownik (np. „rigips”).'),
      dostawca: z
        .string()
        .max(100)
        .optional()
        .nullable()
        .describe('Fragment nazwy dostawcy albo NIP. Puste = wszyscy.'),
      od: dateSchema.describe('Pierwszy dzień okresu (data wystawienia), RRRR-MM-DD. Puste = cała historia.'),
      do: dateSchema.describe('Ostatni dzień okresu, RRRR-MM-DD. Puste = dziś.'),
    }),
    execute: async input => {
      try {
        return await lineSearch(supabase, companyId, input)
      } catch (e) {
        missing.push(`Pozycje faktur: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
        return 'brak danych – nie udało się przeszukać pozycji faktur'
      }
    },
  })
}
