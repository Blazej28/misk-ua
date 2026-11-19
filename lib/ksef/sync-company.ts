import axios from 'axios'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import type { InvoicingMode } from '@/lib/ksef/inbox-types'

/**
 * Pobieranie faktur z KSeF dla jednej firmy (etap 1).
 * Używane przez cron (/api/cron/ksef-sync) i przycisk „Pobierz teraz”.
 *
 * Uwierzytelnianie bez zmian: certyfikat XAdES z env, kontekst = NIP firmy
 * (ksef-client.authenticateXades). Ścieżka B (biuro 7712928529) jeszcze nie.
 */

const KSEF_BASE = 'https://api.ksef.mf.gov.pl/v2'
const PAGE_SIZE = 100
const MAX_PAGES = 10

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

export async function getToken(supabase: Supa, companyId: string, nip: string, integration: Record<string, string | null>) {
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
      .update({
        access_token: client.getStoredAccessToken(),
        refresh_token: client.getStoredRefreshToken(),
        token_valid_until: new Date(Date.now() + 14 * 60 * 1000).toISOString(),
      })
      .eq('company_id', companyId)
  }
  return client.getStoredAccessToken()!
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toRow(companyId: string, subjectType: string, inv: any) {
  return {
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

export async function syncCompanyInvoices(
  supabase: Supa,
  companyId: string,
  opts: { trigger: 'cron' | 'manual'; userId?: string; daysBack?: number } = { trigger: 'cron' },
): Promise<SyncResult> {
  const { data: company } = await supabase
    .from('companies')
    .select('id, nip, invoicing_mode')
    .eq('id', companyId)
    .maybeSingle()
  if (!company?.nip) return { companyId, status: 'skipped', fetched: 0, created: 0, message: 'Firma bez NIP' }

  const { data: integration } = await supabase
    .from('ksef_integrations')
    .select('access_token, refresh_token, token_valid_until, connection_status, auto_sync_days_back')
    .eq('company_id', companyId)
    .maybeSingle()
  if (!integration) {
    return { companyId, status: 'skipped', fetched: 0, created: 0, message: 'KSeF nie jest skonfigurowany' }
  }

  const days = Math.min(Math.max(opts.daysBack ?? integration.auto_sync_days_back ?? 7, 1), 90)
  const to = new Date()
  const from = new Date(to.getTime() - days * 86400000)

  const { data: run } = await supabase
    .from('ksef_sync_runs')
    .insert({
      company_id: companyId,
      trigger: opts.trigger,
      triggered_by: opts.userId ?? null,
      date_from: from.toISOString(),
      date_to: to.toISOString(),
    })
    .select('id')
    .maybeSingle()

  let fetched = 0
  let created = 0
  const errors: string[] = []

  try {
    const token = await getToken(supabase, companyId, company.nip, integration)
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

    for (const subjectType of subjectsFor(company.invoicing_mode)) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const all: any[] = []
        for (let page = 0; page < MAX_PAGES; page++) {
          const { data } = await axios.post(
            `${KSEF_BASE}/invoices/query/metadata?pageOffset=${page}&pageSize=${PAGE_SIZE}`,
            { subjectType, dateRange: { dateType: 'PermanentStorage', from: from.toISOString(), to: to.toISOString() } },
            { headers, timeout: 20000 },
          )
          all.push(...(data?.invoices ?? []))
          if (!data?.hasMore) break
        }
        fetched += all.length
        if (all.length === 0) continue

        const rows = all.filter(i => i?.ksefNumber).map(i => toRow(companyId, subjectType, i))
        const { data: existing } = await supabase
          .from('ksef_imported_invoices')
          .select('ksef_number')
          .eq('company_id', companyId)
          .in('ksef_number', rows.map(r => r.ksef_number))
        const have = new Set((existing ?? []).map((e: { ksef_number: string }) => e.ksef_number))
        const fresh = rows.filter(r => !have.has(r.ksef_number))
        if (fresh.length) {
          const { error } = await supabase.from('ksef_imported_invoices').insert(fresh)
          if (error) errors.push(`${subjectType}: ${error.message}`)
          else created += fresh.length
        }
      } catch (e: unknown) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const err = e as any
        const detail = err?.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionDescription
        errors.push(`${subjectType === 'Subject1' ? 'sprzedaż' : 'zakupy'}: ${detail ?? err?.message ?? 'błąd'}`)
      }
    }
  } catch (e: unknown) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    errors.push(`autoryzacja: ${(e as any)?.message ?? 'błąd'}`)
  }

  const status: SyncResult['status'] = errors.length === 0 ? 'ok' : created > 0 || fetched > 0 ? 'partial' : 'error'
  const message = errors.length ? errors.join('; ').slice(0, 900) : `Pobrano ${fetched}, nowych ${created}`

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

  return { companyId, status, fetched, created, message }
}
