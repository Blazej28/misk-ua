import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { clientFor, extractDueDate } from '@/lib/invoicing/purchase-due'
import { applyPaidOnSpotToInvoice } from '@/lib/invoicing/paid-on-spot'

/**
 * Prawdziwy numer KSeF (NIP-RRRRMMDD-…). Faktury zaimportowane z arkusza mają numery „ARKUSZ-…”
 * i nie istnieją w KSeF, więc nie pobieramy dla nich treści ani nie liczymy ich w postępie.
 */
export const KSEF_NUMBER_PATTERN = '^[0-9]{10}-[0-9]{8}-'

/** Po tylu nieudanych próbach faktura czeka na „Ponów błędy” w /nimda. */
export const XML_MAX_ATTEMPTS = 3

/** Treść pobieramy dla faktur zakupowych (Subject2) i sprzedażowych (Subject1, zestawienie sprzedaży). */
export const XML_SUBJECTS = ['Subject2', 'Subject1']

export interface CompanyProgress {
  downloaded: number
  failed: number
  /** KSeF zwrócił 429 w tym przebiegu */
  limited?: boolean
  /** Nie da się połączyć z KSeF dla tej firmy (np. brak NIP, wygasły certyfikat) */
  error?: string | null
  /** Opis bieżącego kroku (np. „KSeF przygotowuje paczkę…”) */
  note?: string | null
  /** Do kiedy KSeF blokuje zapytania tej firmy (ISO) */
  retry_at?: string | null
  /** Stan eksportu paczkowego (lib/ksef/xml-export.ts) */
  export?: import('@/lib/ksef/xml-export').ExportState
  /** Ile razy w tym przebiegu eksport zaczęto od nowa, bo doszły nowe faktury */
  export_rounds?: number
}

export interface BackfillProgress {
  downloaded: number
  failed: number
  companies: Record<string, CompanyProgress>
  current_company_id: string | null
}

export interface BackfillOptions {
  batch?: number
  /** Wołane co kilka sekund z bieżącym postępem; zwrócenie `false` przerywa pobieranie (np. „Zatrzymaj”). */
  onProgress?: (p: BackfillProgress) => Promise<boolean | void>
  /** Firmy pominięte w tym przebiegu (np. trwa eksport paczkowy albo KSeF je blokuje) */
  skip?: string[]
}

function errorText(e: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const err = e as any
  const detail = err?.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionDescription
  const status = err?.response?.status
  const msg = String(detail ?? err?.message ?? 'Nieznany błąd')
  return (status ? `HTTP ${status}: ${msg}` : msg).slice(0, 500)
}

/**
 * Uzupełnia treść (XML) faktur zakupowych z KSeF, których jeszcze nie pobrano.
 * Synchronizacja z KSeF zapisuje tylko nagłówki (kwoty, dostawca), a pozycje faktury są w XML –
 * bez niego MiSKa nie przeszuka pozycji (np. „ile pozycji z rigipsem”). Najnowsze faktury najpierw.
 * Działa do `deadline` (limit czasu funkcji Vercela), dalsze partie uruchamia kolejne wywołanie.
 * Przy błędzie 429 (limit KSeF) pomija firmę w tym przebiegu; gdy wszystkie mają limit, zwraca `limited`.
 * Błąd pobrania zapisuje przy fakturze (xml_error, xml_attempts).
 */
export async function runXmlBackfill(deadline: number, opts: BackfillOptions = {}) {
  const batch = opts.batch ?? 100
  const supabase = createServiceRoleClient()
  const { data: integrations } = await readChecked(
    supabase
      .from('ksef_integrations')
      .select('company_id')
      .in('connection_status', ['connected', 'permissions_granted']),
  )
  const allIds = (integrations ?? []).map(i => i.company_id as string)
  const companyIds = allIds.filter(id => !opts.skip?.includes(id))
  const out = { downloaded: 0, failed: 0, remaining: 0, limited: false, stopped: false }
  if (!companyIds.length) return out

  const progress: BackfillProgress = { downloaded: 0, failed: 0, companies: {}, current_company_id: null }
  const comp = (id: string) => (progress.companies[id] ??= { downloaded: 0, failed: 0 })
  let lastReport = Date.now()
  const report = async (force = false) => {
    if (!opts.onProgress || (!force && Date.now() - lastReport < 3_000)) return
    lastReport = Date.now()
    progress.downloaded = out.downloaded
    progress.failed = out.failed
    const go = await opts.onProgress(progress).catch(() => true)
    if (go === false) out.stopped = true
  }

  const clients = new Map<string, Awaited<ReturnType<typeof clientFor>> | null>()
  const failedIds = new Set<string>()
  const deadCompanies = new Set<string>()
  while (Date.now() < deadline && !out.limited && !out.stopped && deadCompanies.size < companyIds.length) {
    const { data, error } = await supabase
      .from('ksef_imported_invoices')
      .select('id, company_id, ksef_number, due_date, xml_attempts')
      .in(
        'company_id',
        companyIds.filter(id => !deadCompanies.has(id)),
      )
      .in('subject_type', XML_SUBJECTS)
      .is('xml_content', null)
      .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
      .lt('xml_attempts', XML_MAX_ATTEMPTS)
      .order('issue_date', { ascending: false })
      .order('id')
      .limit(batch + failedIds.size)
    if (error) throw new Error(error.message)
    const todo = (data ?? []).filter(r => !failedIds.has(r.id as string) && !deadCompanies.has(r.company_id as string))
    if (!todo.length) break
    for (const inv of todo) {
      if (Date.now() > deadline || out.stopped) break
      const companyId = inv.company_id as string
      if (deadCompanies.has(companyId)) continue
      progress.current_company_id = companyId
      if (!clients.has(companyId)) {
        let reason: string | null = null
        clients.set(companyId, await clientFor(companyId).catch(e => ((reason = errorText(e)), null)))
        if (!clients.get(companyId)) comp(companyId).error = reason ?? 'Brak NIP firmy albo integracji KSeF'
      }
      const c = clients.get(companyId)
      if (!c) {
        deadCompanies.add(companyId)
        await report(true)
        continue
      }
      try {
        const xml = await c.client.downloadInvoiceXml(c.nip, inv.ksef_number as string)
        const now = new Date().toISOString()
        await supabase
          .from('ksef_imported_invoices')
          .update({
            xml_content: xml,
            xml_downloaded_at: now,
            xml_error: null,
            xml_error_at: null,
            ...(inv.due_date ? {} : { due_date: extractDueDate(xml), due_date_checked_at: now }),
          })
          .eq('id', inv.id)
          .is('xml_content', null)
        // Zapłacono gotówką / kartą (dane z faktury): od razu oznacz jako zapłaconą
        await applyPaidOnSpotToInvoice(inv.id as string).catch(e =>
          console.error('[xml-backfill] paid-on-spot:', (e as Error).message),
        )
        out.downloaded++
        comp(companyId).downloaded++
      } catch (e) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const status = (e as any)?.response?.status
        if (status === 429) {
          // Limit KSeF dla tej firmy (np. tuż po dużej synchronizacji): pomiń ją w tym przebiegu, pozostałe firmy idą dalej
          deadCompanies.add(companyId)
          comp(companyId).limited = true
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const ra = Number((e as any)?.response?.headers?.['retry-after']) || 60
          comp(companyId).retry_at = new Date(Date.now() + ra * 1000).toISOString()
          if (deadCompanies.size >= companyIds.length) out.limited = true
          await report(true)
          continue
        }
        const reason = errorText(e)
        console.error('[xml-backfill] download failed:', reason)
        await supabase
          .from('ksef_imported_invoices')
          .update({
            xml_error: reason,
            xml_error_at: new Date().toISOString(),
            xml_attempts: Number(inv.xml_attempts ?? 0) + 1,
          })
          .eq('id', inv.id)
        failedIds.add(inv.id as string)
        out.failed++
        comp(companyId).failed++
      }
      await report()
    }
  }
  progress.current_company_id = null
  await report(true)
  console.info('[xml-backfill]', JSON.stringify({ ...out, skippedCompanies: [...deadCompanies] }))
  const { count } = await supabase
    .from('ksef_imported_invoices')
    .select('id', { count: 'exact', head: true })
    .in('company_id', allIds)
    .in('subject_type', XML_SUBJECTS)
    .is('xml_content', null)
    .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
    .lt('xml_attempts', XML_MAX_ATTEMPTS)
  out.remaining = count ?? 0
  return out
}
