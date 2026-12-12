import { startPendingPurchaseApprovalsQuietly } from '@/lib/approvals/server'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { claimPhotoInvoices } from '@/lib/documents/photo-purchase'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import { fetchAllInvoiceMetadata, splitRange, KsefRateLimitError, KSEF_START_DATE } from '@/lib/ksef/metadata'
import type { InvoicingMode } from '@/lib/ksef/inbox-types'
import { isOtherRole, normalizeSubjects, KSEF_OTHER_ROLES, KSEF_SUBJECT_LABEL, type KsefSubject } from '@/lib/ksef/subjects'
import { openKsefTokens, sealKsefTokens } from '@/lib/ksef/token-at-rest'

/**
 * Pobieranie faktur z KSeF dla jednej firmy (etap 1).
 * Używane przez cron (/api/cron/ksef-sync) i przycisk „Pobierz teraz”.
 *
 * Uwierzytelnianie bez zmian: certyfikat XAdES z env, kontekst = NIP firmy
 * (ksef-client.authenticateXades): token firmy, certyfikat księgowej (certyfikat platformy wyłączony od 3.12.2026).
 */

export const KSEF_PERMISSIONS_URL = 'https://ap.ksef.mf.gov.pl/web/'
export const NO_PERMISSION_MESSAGE =
  `Brak uprawnień w KSeF dla tej firmy. Firma musi połączyć się własnym tokenem: „Połącz z KSeF” w kreatorze KSeF (Profil Zaufany) albo token wygenerowany w Aplikacji Podatnika KSeF (${KSEF_PERMISSIONS_URL}, „Tokeny”) i wklejony w Integracje → KSeF → „Kto ma jaki dostęp do KSeF”. Może też poprosić księgową o podłączenie jej certyfikatu. Sprawdź też, czy NIP firmy w aplikacji jest poprawny.`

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
    environment: 'production',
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
  /** Gdy zabrakło czasu: od tej daty trzeba kontynuować. */
  resumeFrom?: string
}

/** Faktury danego typu: podmiot inny / upoważniony po roli (mogły zostać przeniesione do zakupów), reszta bez nich. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function bySubject(q: any, subjectType: string) {
  return isOtherRole(subjectType) ? q.eq('ksef_role', subjectType) : q.eq('subject_type', subjectType).is('ksef_role', null)
}

/** Data, od której pobieramy „ostatnie” dla danego typu faktur. */
async function recentStart(supabase: Supa, companyId: string, subjectType: string, startDate: Date | null): Promise<Date> {
  const { data: byStorage } = await bySubject(
    supabase.from('ksef_imported_invoices').select('permanent_storage_date').eq('company_id', companyId),
    subjectType,
  )
    .not('permanent_storage_date', 'is', null)
    .order('permanent_storage_date', { ascending: false })
    .limit(1)
  const last = byStorage?.[0]?.permanent_storage_date
  if (last) return new Date(new Date(last).getTime() - 60 * 60 * 1000)

  const { data: byIssue } = await bySubject(
    supabase.from('ksef_imported_invoices').select('issue_date').eq('company_id', companyId),
    subjectType,
  )
    .order('issue_date', { ascending: false })
    .limit(1)
  const lastIssue = byIssue?.[0]?.issue_date
  if (lastIssue) return new Date(new Date(lastIssue).getTime() - 7 * 86400000)
  // Nic jeszcze nie pobrano: od daty startu z kreatora, inaczej ostatnie 30 dni
  return startDate ?? new Date(Date.now() - 30 * 86400000)
}

export async function syncCompanyInvoices(
  supabase: Supa,
  companyId: string,
  opts: SyncOptions = { trigger: 'cron' },
): Promise<SyncResultExt> {
  const started = Date.now()
  const budget = opts.timeBudgetMs ?? 50_000
  const { data: company } = await supabase
    .from('companies')
    .select('id, nip, invoicing_mode')
    .eq('id', companyId)
    .maybeSingle()
  if (!company?.nip) return { companyId, status: 'skipped', fetched: 0, created: 0, message: 'Firma bez NIP' }

  const { data: integration } = await supabase
    .from('ksef_integrations')
    .select('*')
    .eq('company_id', companyId)
    .maybeSingle()
  if (!integration) {
    return { companyId, status: 'skipped', fetched: 0, created: 0, message: 'KSeF nie jest skonfigurowany' }
  }

  const mode = opts.mode ?? 'days'
  // Typy faktur: sprzedaż/zakupy wg trybu fakturowania, do tego podmiot inny i upoważniony;
  // wybór z kreatora KSeF (sync_subject_types) zawęża listę. Kolejność ma znaczenie: przy tej samej
  // fakturze w dwóch rolach zostaje pierwsza (zakup przed podmiotem innym).
  const base: KsefSubject[] =
    opts.subjects === 'both' ? ['Subject1', 'Subject2'] : subjectsFor(company.invoicing_mode)
  const chosen = normalizeSubjects(integration.sync_subject_types)
  const subjects: KsefSubject[] = [...base, ...KSEF_OTHER_ROLES].filter(s => !chosen || chosen.includes(s))
  // Data startu z kreatora: starszych faktur nie pobieramy automatycznie (zadany okres „od–do” jej nie podlega)
  const startDate: Date | null = integration.sync_start_date ? new Date(`${integration.sync_start_date}T00:00:00Z`) : null
  const now = new Date()

  // Okres dla każdego typu faktur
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
    if (mode !== 'range' && startDate && from < startDate) from = startDate
    if (from < to) plan.push({ subjectType, from, to })
  }
  const planFrom = plan.length ? new Date(Math.min(...plan.map(p => p.from.getTime()))) : now
  const planTo = plan.length ? new Date(Math.max(...plan.map(p => p.to.getTime()))) : now

  const { data: run } = await supabase
    .from('ksef_sync_runs')
    .insert({
      company_id: companyId,
      trigger: opts.trigger,
      triggered_by: opts.userId ?? null,
      date_from: planFrom.toISOString(),
      date_to: planTo.toISOString(),
    })
    .select('id')
    .maybeSingle()

  let fetched = 0
  let created = 0
  // Nowe faktury zakupu (Subject2) – powiadomienie dla księgowej
  let newPurchases = 0
  let newSales = 0
  const errors: string[] = []
  let rateLimited: KsefRateLimitError | null = null
  let noPermission = false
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
            const { data: existing } = await supabase
              .from('ksef_imported_invoices')
              .select('ksef_number')
              .eq('company_id', companyId)
              .in('ksef_number', part.map(r => r.ksef_number))
            const have = new Set((existing ?? []).map((e: { ksef_number: string }) => e.ksef_number))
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
    } else {
      errors.push(`Nie udało się zalogować do KSeF: ${err?.message ?? 'błąd'}`)
    }
  }

  if (rateLimited) errors.push(rateLimited.message)
  const status: SyncResult['status'] = errors.length === 0 ? 'ok' : created > 0 || fetched > 0 ? 'partial' : 'error'
  const message = errors.length ? errors.join('; ').slice(0, 900) : `Pobrano ${fetched}, nowych ${created}`

  // Pobieranie zakresu wstecz (mode 'range', np. cały rok przy podłączeniu KSeF) nie powiadamia – to nie są nowe dokumenty
  if (newPurchases > 0 && mode !== 'range') {
    const { notifyAccountantsNewDocuments } = await import('@/lib/documents/flow-server')
    await notifyAccountantsNewDocuments({ companyId, actorId: opts.userId ?? null, source: 'ksef', count: newPurchases })
  }

  // Nowe faktury sprzedaży z KSeF: kontrola ciągłości numeracji (luki, duplikaty) z powiadomieniem właściciela i księgowej
  if (newSales > 0) {
    const { runNumberingCheckQuietly } = await import('@/lib/invoicing/numbering-check-server')
    await runNumberingCheckQuietly({ companyId, trigger: 'ksef', actorId: opts.userId ?? null })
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
      .update({ finished_at: new Date().toISOString(), status, fetched_count: fetched, created_count: created, message })
      .eq('id', run.id)
  }
  await supabase
    .from('ksef_integrations')
    .update({
      last_auto_sync_at: new Date().toISOString(),
      last_auto_sync_status: status,
      last_auto_sync_message: message,
      ...(status !== 'error' ? { last_sync_at: new Date().toISOString() } : {}),
    })
    .eq('company_id', companyId)
  // Faktury w walutach obcych: kurs NBP z dnia roboczego przed wystawieniem (kwoty w PLN liczy baza)
  if (created) await ensureKsefExchangeRatesQuietly(companyId, 3000)
  // Nowe faktury zakupu: na pasującą ścieżkę akceptacji (Ustawienia faktur → Akceptacja)
  if (created) await startPendingPurchaseApprovalsQuietly(companyId)

  return {
    companyId,
    status,
    fetched,
    created,
    message,
    ...(rateLimited ? { rateLimited: true, retryAfter: rateLimited.retryAfter } : {}),
    ...(noPermission ? { noPermission: true } : {}),
    ...(resumeFrom ? { resumeFrom } : {}),
  }
}
