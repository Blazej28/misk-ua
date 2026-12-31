/**
 * Diagnostyka płatności (PIS) w Enable Banking: co bank naprawdę udostępnia przez API (GET /aspsps?service=PIS).
 * Tylko odczyt – nic tu nie tworzy płatności. Pola możliwości wg dokumentacji EB (API reference → ASPSP).
 */

export interface PisPaymentCapability {
  payment_type: string
  psu_type: string | null
  max_transactions: number | null
  currencies: string[]
  debtor_account_required: boolean | null
  remittance_information_required: boolean | null
  remittance_information_lines: unknown
  requested_execution_date_supported: boolean | null
  deferred_submission_supported: boolean | null
  regulatory_reporting_code_required: boolean | null
  reference_number_supported: boolean | null
  final_statuses: string[]
  /** wszystkie pola z API – na wypadek nowych, których tu nie nazwaliśmy */
  raw: Record<string, unknown>
}

export interface PisBank {
  name: string
  country: string
  psu_types: string[]
  beta: boolean
  payments: PisPaymentCapability[]
}

const bool = (v: unknown) => (typeof v === 'boolean' ? v : null)
const strs = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])

/** Lista możliwości z odpowiedzi API; bank bez listy płatności zostaje z pustą listą (PIS niedostępny). */
export function toPisBanks(aspsps: Record<string, unknown>[]): PisBank[] {
  return aspsps
    .map(a => {
      const list = (Array.isArray(a.payments) ? a.payments : []) as Record<string, unknown>[]
      return {
        name: String(a.name ?? ''),
        country: String(a.country ?? ''),
        psu_types: strs(a.psu_types),
        beta: a.beta === true,
        payments: list.map(p => ({
          payment_type: String(p.payment_type ?? '?'),
          psu_type: p.psu_type != null ? String(p.psu_type) : null,
          max_transactions: typeof p.max_transactions === 'number' ? p.max_transactions : null,
          currencies: strs(p.currencies),
          debtor_account_required: bool(p.debtor_account_required),
          remittance_information_required: bool(p.remittance_information_required),
          remittance_information_lines: p.remittance_information_lines ?? null,
          requested_execution_date_supported: bool(p.requested_execution_date_supported),
          deferred_submission_supported: bool(p.deferred_submission_supported),
          regulatory_reporting_code_required: bool(p.regulatory_reporting_code_required),
          reference_number_supported: bool(p.reference_number_supported),
          final_statuses: strs(p.final_statuses ?? p.final_status),
          raw: p,
        })),
      }
    })
    .sort((x, y) => x.name.localeCompare(y.name, 'pl'))
}
