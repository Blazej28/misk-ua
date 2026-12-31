import { rowsIn } from '@/lib/supabase/fetch-all'
import { readChecked, readLogged } from '@/lib/supabase/checked'
import { ksefEnvironment } from '@/lib/ksef/environment'
import { startPendingPurchaseApprovalsQuietly } from '@/lib/approvals/server'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { claimPhotoInvoices } from '@/lib/documents/photo-purchase'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import {
  fetchAllInvoiceMetadata,
  splitRange,
  KsefRateLimitError,
  KsefUnavailableError,
  isKsefUnavailable,
  KSEF_START_DATE,
  KSEF_UNAVAILABLE_MESSAGE,
} from '@/lib/ksef/metadata'
import type { InvoicingMode } from '@/lib/ksef/inbox-types'
import {
  isOtherRole,
  normalizeSubjects,
  KSEF_OTHER_ROLES,
  KSEF_SUBJECT_LABEL,
  type KsefSubject,
} from '@/lib/ksef/subjects'
import { openKsefTokens, sealKsefTokens } from '@/lib/ksef/token-at-rest'

/**
 * Pobieranie faktur z KSeF dla jednej firmy (etap 1).
 * Używane przez cron (/api/cron/ksef-sync) i przycisk „Pobierz teraz”.
 *
 * Uwierzytelnianie bez zmian: certyfikat XAdES z env, kontekst = NIP firmy
 * (ksef-client.authenticateXades): token firmy, certyfikat księgowej (certyfikat platformy wyłączony od 3.12.2026).
 */

export const KSEF_PERMISSIONS_URL = 'https://ap.ksef.mf.gov.pl/web/'
export const NO_PERMISSION_MESSAGE = `Brak uprawnień w KSeF dla tej firmy. Firma musi połączyć się własnym tokenem: „Połącz z KSeF” w kreatorze KSeF (Profil Zaufany) albo token wygenerowany w Aplikacji Podatnika KSeF (${KSEF_PERMISSIONS_URL}, „Tokeny”) i wklejony w Integracje → KSeF → „Kto ma jaki dostęp do KSeF”. Może też poprosić księgową o podłączenie jej certyfikatu. Sprawdź też, czy NIP firmy w aplikacji jest poprawny.`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

export interface SyncResult {
  companyId: string
  status: 'ok' | 'partial' | 'error' | 'skipped'
  fetched: number
  created: number
  message?: string
}

function subjectsFor(mode: InvoicingMode | null | undefined): Array<'Subject1' | 'Subject2'> {
  // Klient z własnym programem: biuro potrzebuje jego sprzedaży i zakupów.
  // Klient wystawiający w aplikacji: sprzedaż jest już u nas, pobieramy zakupy.
  return mode === 'in_app' ? ['Subject2'] : ['Subject1', 'Subject2']
}

export async function getToken(supabase: Supa, companyId: string, nip: string, stored: Record<string, string | null>) {
  const integration = openKsefTokens(stored)
  const client = createKsefClient({
    companyId,
    nip,
    environment: ksefEnvironment(),
    authMethod: 'certificate',
    canReceiveInvoices: true,
    canSendInvoices: false,
  })
  if (integration.access_token) {
    client.setTokens(
      integration.access_token,
      integration.refresh_token ?? '',
      integration.token_valid_until ?? new Date(0).toISOString(),
    )
  }
  if (!client.isTokenValid()) {
    let refreshed = false
    if (integration.refresh_token) {
      try {
        await client.refreshAccessToken()
        refreshed = true
      } catch {
        refreshed = false
      }
    }
    if (!refreshed) {
      const t = await client.authenticateXades(nip)
      client.setTokens(t.accessToken, t.refreshToken, t.validUntil)
    }
    await supabase
      .from('ksef_integrations')
      .update(
        sealKsefTokens({
          access_token: client.getStoredAccessToken(),
          refresh_token: client.getStoredRefreshToken(),
          token_valid_until: new Date(Date.now() + 14 * 60 * 1000).toISOString(),
        }),
      )
      .eq('company_id', companyId)
  }
  return client.getStoredAccessToken()!
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toRow(companyId: string, subjectType: string, inv: any) {
  // Podmiot inny / upoważniony: osobna lista w Zakupach, nie liczy się jako koszt ani VAT bez decyzji użytkownika
  const role = isOtherRole(subjectType) ? subjectType : null
  return {
    ...(role ? { ksef_role: role } : {}),
    company_id: companyId,
    ksef_number: inv.ksefNumber,
    invoice_number: inv.invoiceNumber ?? inv.ksefNumber,
    issue_date: inv.issueDate ?? null,
    invoicing_date: inv.invoicingDate ?? null,
    acquisition_date: inv.acquisitionDate ?? null,
    permanent_storage_date: inv.permanentStorageDate ?? null,
    seller_nip: inv.seller?.nip ?? null,
    seller_name: inv.seller?.name ?? null,
    buyer_identifier_type: inv.buyer?.identifier?.type ?? null,
    buyer_identifier_value: inv.buyer?.identifier?.value ?? null,
    buyer_nip: inv.buyer?.identifier?.type === 'Nip' ? inv.buyer?.identifier?.value : null,
    buyer_name: inv.buyer?.name ?? null,
    net_amount: inv.netAmount ?? 0,
    vat_amount: inv.vatAmount ?? 0,
    gross_amount: inv.grossAmount ?? 0,
    currency: inv.currency ?? 'PLN',
    invoicing_mode: inv.invoicingMode ?? null,
    invoice_type: inv.invoiceType ?? null,
    form_code: inv.formCode?.value ?? null,
    is_self_invoicing: !!inv.isSelfInvoicing,
    has_attachment: !!inv.hasAttachment,
    invoice_hash: inv.invoiceHash ?? null,
    subject_type: subjectType,
    status: 'imported',
    source: 'auto',
  }
}

export interface SyncOptions {
  trigger: 'cron' | 'manual'
  userId?: string
  /** Stary tryb: ostatnie N dni (cron, „Pobierz teraz” na stronie KSeF). */
  daysBack?: number
  /**
   * 'recent' — od ostatnio pobranej faktury (osobno sprzedaż i zakupy) do teraz.
   * 'range'  — zadany okres (from–to), dzielony na kawałki po 3 miesiące.
   */
  mode?: 'days' | 'recent' | 'range'
  from?: string
  to?: string
  /** 'both' — zawsze sprzedaż i zakupy; domyślnie wg trybu fakturowania firmy. */
  subjects?: 'both' | 'auto'
  /** Ile czasu (ms) wolno pracować w jednym wywołaniu (limit funkcji 60 s). */
  timeBudgetMs?: number
}

export interface SyncResultExt extends SyncResult {
  rateLimited?: boolean
  retryAfter?: number
  /** KSeF odrzucił logowanie w kontekście firmy: brak nadanych uprawnień (kod 415). */
  noPermission?: boolean
  /** Firma nie ma żadnego połączenia z KSeF (token firmy, token osoby, certyfikat księgowej) – trzeba ją połączyć. */
  noConnection?: boolean
  /** Gdy zabrakło czasu: od tej daty trzeba kontynuować. */
  resumeFrom?: string
  /** KSeF nie odpowiada (przekroczony czas, 5xx, zerwane połączenie) – ekran ponawia pobieranie po kilku minutach. */
  unavailable?: boolean
}

/** Faktury danego typu: podmiot inny / upoważniony po roli (mogły zostać przeniesione do zakupów), reszta bez nich. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function bySubject(q: any, subjectType: string) {
  return isOtherRole(subjectType)
    ? q.eq('ksef_role', subjectType)
    : q.eq('subject_type', subjectType).is('ksef_role', null)
}

/** Data, od której pobieramy „ostatnie” dla danego typu faktur. */
async function recentStart(
  supabase: Supa,
  companyId: string,
  subjectType: string,
  startDate: Date | null,
): Promise<Date> {
  const { data: byStorage } = await readChecked(
    bySubject(
      supabase.from('ksef_imported_invoices').select('permanent_storage_date').eq('company_id', companyId),
      subjectType,
    )
      .not('permanent_storage_date', 'is', null)
      .order('permanent_storage_date', { ascending: false })
      .limit(1),
  )
  const last = byStorage?.[0]?.permanent_storage_date
  if (last) return new Date(new Date(last).getTime() - 60 * 60 * 1000)

  const { data: byIssue } = await readChecked(
    bySubject(supabase.from('ksef_imported_invoices').select('issue_date').eq('company_id', companyId), subjectType)
      .order('issue_date', { ascending: false })
      .limit(1),
  )
  const lastIssue = byIssue?.[0]?.issue_date
  if (lastIssue) return new Date(new Date(lastIssue).getTime() - 7 * 86400000)
  // Nic jeszcze nie pobrano: od daty startu z kreatora, inaczej ostatnie 30 dni
  return startDate ?? new Date(Date.now() - 30 * 86400000)
}

/** Okres (dni) nadrabiania, gdy pobieranie jednego typu faktur stale się nie udaje – jedno zapytanie KSeF (limity MF). */
const PARTIAL_CATCHUP_DAYS = 90

/**
 * Do kiedy faktury zostały pobrane bez luk (koniec ostatniego pełnego pobrania, które styka się z poprzednimi).
 * Bez tego przerwa dłuższa niż 7 dni (wygasły token, awaria) zostawiała dziurę: automat brał ostatnie dni,
 * a „Pobierz ostatnie” zaczynało od najnowszej faktury, więc faktury z przerwy nie wracały nigdy.
 */
export function coveredUntil(
  runs: { date_from: string | null; date_to: string | null; status: string }[],
  startDate: Date | null,
): Date | null {
  const ok = runs
    .filter(r => r.status === 'ok' && r.date_from && r.date_to)
    .map(r => ({ from: Date.parse(r.date_from!), to: Date.parse(r.date_to!) }))
    .sort((a, b) => b.to - a.to)
  if (!ok.length) return null
  let from = ok[0].from
  for (const r of ok.slice(1)) {
    // Przed datą startu z kreatora świadomie nic nie pobieramy – to nie jest luka
    if (startDate && from <= startDate.getTime()) break
    if (r.to < from) return new Date(r.to)
    from = Math.min(from, r.from)
  }
  return new Date(ok[0].to)
}

async function catchupStart(
  supabase: Supa,
  companyId: string,
  startDate: Date | null,
  now: Date,
): Promise<Date | null> {
  const { data, error } = await supabase
    .from('ksef_sync_runs')
    .select('date_from, date_to, status')
    .eq('company_id', companyId)
    .in('status', ['ok', 'partial'])
    .order('date_to', { ascending: false })
    .limit(200)
  if (error) throw new Error(`Nie udało się odczytać historii pobierania z KSeF: ${error.message}`)
  const until = coveredUntil(data ?? [], startDate)
  if (!until) return null
  const from = new Date(until.getTime() - 60 * 60 * 1000)
  const floor = new Date(now.getTime() - PARTIAL_CATCHUP_DAYS * 86400000)
  return data?.[0]?.status === 'partial' && from < floor ? floor : from
}

export async function syncCompanyInvoices(
  supabase: Supa,
  companyId: string,
  opts: SyncOptions = { trigger: 'cron' },
): Promise<SyncResultExt> {
  const started = Date.now()
  const budget = opts.timeBudgetMs ?? 50_000
  const { data: company } = await readChecked(
    supabase.from('companies').select('id, nip, invoicing_mode').eq('id', companyId).maybeSingle(),
  )
  if (!company?.nip) return { companyId, status: 'skipped', fetched: 0, created: 0, message: 'Firma bez NIP' }

  const { data: integration } = await readChecked(
    supabase.from('ksef_integrations').select('*').eq('company_id', companyId).maybeSingle(),
  )
  if (!integration) {
    return {
      companyId,
      status: 'skipped',
      fetched: 0,
      created: 0,
      message: 'KSeF nie jest skonfigurowany',
      noConnection: true,
    }
  }

  const mode = opts.mode ?? 'days'
  // Typy faktur: sprzedaż/zakupy wg trybu fakturowania, do tego podmiot inny i upoważniony;
  // wybór z kreatora KSeF (sync_subject_types) zawęża listę. Kolejność ma znaczenie: przy tej samej
  // fakturze w dwóch rolach zostaje pierwsza (zakup przed podmiotem innym).
  const base: KsefSubject[] = opts.subjects === 'both' ? ['Subject1', 'Subject2'] : subjectsFor(company.invoicing_mode)
  const chosen = normalizeSubjects(integration.sync_subject_types)
  const subjects: KsefSubject[] = [...base, ...KSEF_OTHER_ROLES].filter(s => !chosen || chosen.includes(s))
  // Data startu z kreatora: starszych faktur nie pobieramy automatycznie (zadany okres „od–do” jej nie podlega)
  const startDate: Date | null = integration.sync_start_date
    ? new Date(`${integration.sync_start_date}T00:00:00Z`)
    : null
  const now = new Date()

  // Sprzedaż nigdy nie pobrana od startu KSeF (nowa firma, KSeF podłączony dziś): pierwsze pobieranie bierze całą
  // historię sprzedaży. Bez tego faktury wystawione w innym programie przed ostatnimi 30 dniami nie łączyły się
  // z wgranymi plikami (szkice i „nie wysłana / po terminie KSeF” obok „w KSeF”).
  let salesHistoryMissing = false
  if (mode !== 'range' && subjects.includes('Subject1')) {
    const { data: older } = await readChecked(
      supabase
        .from('ksef_sync_runs')
        .select('id')
        .eq('company_id', companyId)
        .lte('date_from', new Date(Date.parse(`${KSEF_START_DATE}T00:00:00Z`) + 86400000).toISOString())
        .in('status', ['ok', 'partial'])
        .limit(1),
    )
    salesHistoryMissing = !older?.length
  }

  // Okres dla każdego typu faktur
  const catchup = mode === 'range' ? null : await catchupStart(supabase, companyId, startDate, now)
  const plan: Array<{ subjectType: KsefSubject; from: Date; to: Date }> = []
  for (const subjectType of subjects) {
    let from: Date
    let to: Date = now
    if (mode === 'range') {
      from = new Date(opts.from ?? KSEF_START_DATE)
      to = opts.to ? new Date(opts.to) : now
      // „do” jako cały dzień, ale nie w przyszłości
      if (opts.to && /^\d{4}-\d{2}-\d{2}$/.test(opts.to)) to = new Date(`${opts.to}T23:59:59.999Z`)
      if (to > now) to = now
    } else if (mode === 'recent') {
      from = await recentStart(supabase, companyId, subjectType, startDate)
    } else {
      const days = Math.min(Math.max(opts.daysBack ?? integration.auto_sync_days_back ?? 7, 1), 90)
      from = new Date(now.getTime() - days * 86400000)
    }
    if (catchup && catchup < from) from = catchup
    if (salesHistoryMissing && subjectType === 'Subject1') from = new Date(`${KSEF_START_DATE}T00:00:00Z`)
    if (mode !== 'range' && startDate && from < startDate) from = startDate
    if (from < to) plan.push({ subjectType, from, to })
  }
  const planFrom = plan.length ? new Date(Math.min(...plan.map(p => p.from.getTime()))) : now
  const planTo = plan.length ? new Date(Math.max(...plan.map(p => p.to.getTime()))) : now

  const { data: run } = await readLogged(
    supabase
      .from('ksef_sync_runs')
      .insert({
        company_id: companyId,
        trigger: opts.trigger,
        triggered_by: opts.userId ?? null,
        date_from: planFrom.toISOString(),
        date_to: planTo.toISOString(),
      })
      .select('id')
      .maybeSingle(),
  )

  let fetched = 0
  let created = 0
  // Nowe faktury zakupu (Subject2) – powiadomienie dla księgowej
  let newPurchases = 0
  let newSales = 0
  const errors: string[] = []
  let rateLimited: KsefRateLimitError | null = null
  let noPermission = false
  let noConnection = false
  let unavailable = false
  let resumeFrom: string | undefined

  try {
    const token = await getToken(supabase, companyId, company.nip, integration)
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

    outer: for (const { subjectType, from, to } of plan) {
      for (const chunk of splitRange(from, to)) {
        if (Date.now() - started > budget) {
          resumeFrom = chunk.from.toISOString()
          break outer
        }
        try {
          const all = await fetchAllInvoiceMetadata(headers, subjectType, chunk.from, chunk.to)
          fetched += all.length
          if (all.length === 0) continue

          const rows = all.map(i => toRow(companyId, subjectType, i))
          for (let i = 0; i < rows.length; i += 500) {
            const part = rows.slice(i, i + 500)
            const { data: existing, error: existingError } = await rowsIn(
              part.map(r => String(r.ksef_number)),
              numbers =>
                supabase
                  .from('ksef_imported_invoices')
                  .select('ksef_number')
                  .eq('company_id', companyId)
                  .in('ksef_number', numbers),
            )
            if (existingError) throw new Error(existingError.message)
            const have = new Set((existing as { ksef_number: string }[]).map(e => e.ksef_number))
            const notHave = part.filter(r => !have.has(r.ksef_number))
            // Faktura dodana wcześniej zdjęciem: dostaje numer i dane z KSeF zamiast drugiego wiersza (opis zostaje)
            const fresh = notHave.length ? await claimPhotoInvoices(companyId, notHave) : notHave
            created += notHave.length - fresh.length
            if (fresh.length) {
              const { error } = await supabase.from('ksef_imported_invoices').insert(fresh)
              if (error) errors.push(`${subjectType}: ${error.message}`)
              else {
                created += fresh.length
                if (subjectType === 'Subject2') newPurchases += fresh.length
                if (subjectType === 'Subject1') newSales += fresh.length
              }
            }
          }
        } catch (e: unknown) {
          if (e instanceof KsefRateLimitError) {
            rateLimited = e
            resumeFrom = chunk.from.toISOString()
            break outer
          }
          if (e instanceof KsefUnavailableError || isKsefUnavailable(e)) {
            // KSeF nie odpowiada: nie czekamy na kolejne typy faktur (każdy to kolejne 25 s), ponowimy później
            unavailable = true
            resumeFrom = chunk.from.toISOString()
            console.warn('[ksef/sync] KSeF nie odpowiada:', companyId, subjectType, (e as Error).message)
            break outer
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const err = e as any
          const detail = err?.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionDescription
          errors.push(`${KSEF_SUBJECT_LABEL[subjectType].toLowerCase()}: ${detail ?? err?.message ?? 'błąd'}`)
          break
        }
      }
    }
  } catch (e: unknown) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const err = e as any
    if (err?.noPermissions || err?.statusCode === 415) {
      noPermission = true
      errors.push(NO_PERMISSION_MESSAGE)
    } else if (err?.noConnection) {
      noConnection = true
      errors.push(err.message)
    } else if (isKsefUnavailable(err)) {
      unavailable = true
      console.warn('[ksef/sync] KSeF nie odpowiada przy logowaniu:', companyId, err?.message)
    } else {
      errors.push(`Nie udało się zalogować do KSeF: ${err?.message ?? 'błąd'}`)
    }
  }

  if (rateLimited) errors.push(rateLimited.message)
  if (unavailable) errors.push(KSEF_UNAVAILABLE_MESSAGE)
  const status: SyncResult['status'] = errors.length === 0 ? 'ok' : created > 0 || fetched > 0 ? 'partial' : 'error'
  const message = errors.length ? errors.join('; ').slice(0, 900) : `Pobrano ${fetched}, nowych ${created}`

  // Pobieranie zakresu wstecz (mode 'range', np. cały rok przy podłączeniu KSeF) nie powiadamia – to nie są nowe dokumenty
  if (newPurchases > 0 && mode !== 'range') {
    const { notifyAccountantsNewDocuments } = await import('@/lib/documents/flow-server')
    await notifyAccountantsNewDocuments({
      companyId,
      actorId: opts.userId ?? null,
      source: 'ksef',
      count: newPurchases,
    })
  }

  // Nowe faktury sprzedaży z KSeF: kontrola ciągłości numeracji (luki, duplikaty) z powiadomieniem właściciela i księgowej
  if (newSales > 0) {
    const { runNumberingCheckQuietly } = await import('@/lib/invoicing/numbering-check-server')
    await runNumberingCheckQuietly({ companyId, trigger: 'ksef', actorId: opts.userId ?? null })
  }

  // Faktury sprzedaży z wgranych plików: szkice-duble faktur z KSeF znikają, zatwierdzone dostają numer KSeF
  if (created > 0 || opts.trigger === 'manual') {
    const { reconcilePhotoSalesQuietly } = await import('@/lib/invoicing/photo-sales-reconcile')
    await reconcilePhotoSalesQuietly(companyId)
  }

  // Nowe faktury z KSeF: zdjęcia tych samych faktur (WhatsApp, „Moje dokumenty”) wiążą się z nimi – wersja z KSeF jest ważniejsza
  if (created > 0) {
    try {
      const { linkInvoiceDocuments } = await import('@/lib/documents/invoice-match')
      await linkInvoiceDocuments(companyId)
    } catch (e) {
      console.error('[ksef/sync] powiązanie zdjęć faktur:', (e as Error).message)
    }
  }

  if (run?.id) {
    await supabase
      .from('ksef_sync_runs')
      .update({
        finished_at: new Date().toISOString(),
        // Przerwane na limicie czasu nie jest pełnym pobraniem: następne zacznie od tego samego miejsca
        status: status === 'ok' && resumeFrom ? 'partial' : status,
        fetched_count: fetched,
        created_count: created,
        message,
        // Przerwane pobieranie historii sprzedaży: następne zacznie ją od nowa (salesHistoryMissing), a nie od najnowszej faktury
        ...(salesHistoryMissing && resumeFrom ? { date_from: resumeFrom } : {}),
      })
      .eq('id', run.id)
  }
  await supabase
    .from('ksef_integrations')
    .update({
      // KSeF nie odpowiadał: bez znacznika czasu, żeby pobieranie w tle mogło spróbować ponownie przed upływem 15 minut
      ...(unavailable ? {} : { last_auto_sync_at: new Date().toISOString() }),
      last_auto_sync_status: status,
      last_auto_sync_message: message,
      ...(status !== 'error' ? { last_sync_at: new Date().toISOString() } : {}),
    })
    .eq('company_id', companyId)
  // Faktury w walutach obcych: kurs NBP z dnia roboczego przed wystawieniem (kwoty w PLN liczy baza)
  if (created) await ensureKsefExchangeRatesQuietly(companyId, 3000)
  // Nowe faktury zakupu: na pasującą ścieżkę akceptacji (Ustawienia faktur → Akceptacja)
  if (created) await startPendingPurchaseApprovalsQuietly(companyId)
  // Nowe faktury zakupu: powiązanie z WZ od dostawców, przeniesienie projektów i porównanie do zatwierdzenia
  if (created) {
    try {
      const { count } = await supabase
        .from('received_delivery_notes')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .is('invoice_id', null)
      if (count) {
        const { linkAndApplyQuietly } = await import('@/lib/purchases/wz-server')
        await linkAndApplyQuietly(companyId)
      }
    } catch (e) {
      console.error('[ksef/sync] powiązanie WZ:', (e as Error).message)
    }
  }
  // Nowe faktury: sprawdź nierozliczone operacje z banku (przelew mógł przyjść przed fakturą)
  if (created) {
    try {
      // Korekty do zera / in minus zmniejszają kwotę do zapłaty faktury korygowanej
      const { settlePurchaseCorrections } = await import('@/lib/bank/corrections')
      await settlePurchaseCorrections(companyId).catch(e =>
        console.error('[ksef/sync] korekty zakupów:', (e as Error).message),
      )
      const { settleSalesCorrections } = await import('@/lib/invoicing/sales-corrections')
      await settleSalesCorrections(companyId).catch(e =>
        console.error('[ksef/sync] korekty sprzedaży:', (e as Error).message),
      )
      const { rematchUnmatched } = await import('@/lib/bank/save')
      // Nowe faktury nie zmieniają przelewów między rachunkami firmy – bez ich ponownego liczenia
      await rematchUnmatched(companyId, null, { sync: false })
    } catch (e) {
      console.error('[ksef/sync] dopasowanie operacji z banku:', (e as Error).message)
    }
  }

  return {
    companyId,
    status,
    fetched,
    created,
    message,
    ...(rateLimited ? { rateLimited: true, retryAfter: rateLimited.retryAfter } : {}),
    ...(noPermission ? { noPermission: true } : {}),
    ...(noConnection ? { noConnection: true } : {}),
    ...(unavailable ? { unavailable: true } : {}),
    ...(resumeFrom ? { resumeFrom } : {}),
  }
}
