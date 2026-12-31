/**
 * PayPal REST API – historia transakcji (Transaction Search, GET /v1/reporting/transactions).
 * Firma tworzy w developer.paypal.com aplikację (Live) z uprawnieniem „Transaction search” i wpisuje w MiSK
 * Client ID i Secret. Zakres jednego zapytania to maks. 31 dni, więc dłuższy okres dzielimy na części.
 */

import type { OpKind, SettlementOpInput } from './types'

const base = (sandbox: boolean) => (sandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com')

async function token(clientId: string, secret: string, sandbox: boolean): Promise<string> {
  const res = await fetch(`${base(sandbox)}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(30_000),
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || typeof json.access_token !== 'string')
    throw new Error('PayPal відхилив дані застосунку (перевірте Client ID і Secret, застосунок «Live»)')
  return json.access_token
}

/** Kod zdarzenia PayPal (T-kod) → rodzaj: T00xx płatności, T11xx zwroty, T04xx wypłaty na rachunek, T01xx opłaty. */
export function paypalKind(code: string | null, amount: number): OpKind {
  const c = (code ?? '').toUpperCase()
  if (/^T04/.test(c)) return 'payout'
  if (/^T11|^T12|^T17/.test(c)) return 'refund'
  if (/^T01|^T0700|^T13/.test(c)) return 'fee'
  if (/^T00|^T03|^T05|^T06/.test(c)) return amount > 0 ? 'payment' : 'other'
  return 'other'
}

type J = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

export function mapPaypalTx(t: J): SettlementOpInput | null {
  const info = (t?.transaction_info ?? {}) as J
  const id = typeof info.transaction_id === 'string' ? info.transaction_id : null
  const at = typeof info.transaction_initiation_date === 'string' ? info.transaction_initiation_date : null
  if (!id || !at) return null
  if (info.transaction_status && !['S', 'V'].includes(String(info.transaction_status))) return null
  const amount = Number(info.transaction_amount?.value ?? 0)
  if (!Number.isFinite(amount) || amount === 0) return null
  const fee = Number(info.fee_amount?.value ?? 0)
  const kind = paypalKind(info.transaction_event_code ?? null, amount)
  const payer = (t.payer_info ?? {}) as J
  return {
    dedupeKey: `paypal:${id}:${kind}`,
    provider: 'paypal',
    kind,
    opType: info.transaction_event_code ?? null,
    occurredAt: at,
    opDate: at.slice(0, 10),
    amount: Math.round(amount * 100) / 100,
    currency: String(info.transaction_amount?.currency_code ?? 'UAH'),
    fee: fee ? -Math.abs(Math.round(fee * 100) / 100) : null,
    externalId: id,
    paymentId: info.paypal_reference_id ?? null,
    orderExternalId: info.invoice_id ?? info.custom_field ?? null,
    payoutId: kind === 'payout' ? id : null,
    wallet: null,
    participant: [payer.payer_name?.alternate_full_name, payer.email_address].filter(Boolean).join(' · ') || null,
    description: [info.transaction_subject, info.transaction_note].filter(Boolean).join(' · ') || null,
  }
}

export async function fetchPaypalOps(
  clientId: string,
  secret: string,
  from: Date,
  to: Date,
  sandbox = false,
): Promise<SettlementOpInput[]> {
  const tok = await token(clientId, secret, sandbox)
  const out: SettlementOpInput[] = []
  for (let start = new Date(from); start < to;) {
    const end = new Date(Math.min(start.getTime() + 30 * 86_400_000, to.getTime()))
    for (let page = 1; page <= 50; page++) {
      const u = new URL(`${base(sandbox)}/v1/reporting/transactions`)
      u.searchParams.set('start_date', start.toISOString().replace(/\.\d{3}Z$/, 'Z'))
      u.searchParams.set('end_date', end.toISOString().replace(/\.\d{3}Z$/, 'Z'))
      u.searchParams.set('fields', 'transaction_info,payer_info')
      u.searchParams.set('page_size', '500')
      u.searchParams.set('page', String(page))
      const res = await fetch(u, { headers: { Authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(60_000) })
      const json = (await res.json().catch(() => ({}))) as J
      if (!res.ok) throw new Error(`PayPal: ${json.message ?? json.name ?? `HTTP ${res.status}`}`)
      for (const t of (json.transaction_details ?? []) as J[]) {
        const op = mapPaypalTx(t)
        if (op) out.push(op)
      }
      if (!json.total_pages || page >= Number(json.total_pages)) break
    }
    start = end
  }
  return out
}
