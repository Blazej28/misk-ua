import { z } from 'zod'
import type { ImportContractor, ImportInvoice, ImportProduct } from './types'
import { isVatRateCode } from '@/lib/invoicing/vat'
import { normalizeNip } from './text'

/** Walidacja danych importu po stronie serwera (dane przychodzą z przeglądarki, więc nie ufamy im). */

const s = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform(v => (v ? v : null))
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const money = z.number().finite().min(-1e11).max(1e11)

const itemSchema = z.object({
  name: z.string().trim().min(1).max(512),
  unit: s(20),
  quantity: z
    .number()
    .finite()
    .nullable()
    .optional()
    .transform(v => v ?? null),
  unit_price: z
    .number()
    .finite()
    .nullable()
    .optional()
    .transform(v => v ?? null),
  net: z
    .number()
    .finite()
    .nullable()
    .optional()
    .transform(v => v ?? null),
  vat_rate: s(10),
})

export const invoiceSchema = z.object({
  invoice_type: z.enum(['VAT', 'KOR', 'ZAL', 'ROZ', 'UPR']).catch('VAT'),
  number: z.string().trim().min(1).max(100),
  issue_date: date,
  sale_date: date
    .nullable()
    .optional()
    .transform(v => v ?? null),
  due_date: date
    .nullable()
    .optional()
    .transform(v => v ?? null),
  counterparty_name: s(500),
  counterparty_nip: s(40),
  counterparty_address: s(500),
  net_amount: money,
  vat_amount: money,
  gross_amount: money,
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/)
    .catch('UAH'),
  corrected_number: s(100),
  items: z.array(itemSchema).max(500).catch([]),
  ksef_number: s(60),
  notes: s(1000),
  payment: z
    .object({
      paid_amount: money.min(0),
      payment_date: date.nullable().catch(null),
      remaining: money.min(0).catch(0),
      method: z.enum(['transfer', 'cash', 'card', 'compensation', 'other']).nullable().catch(null),
      retention_amount: money.min(0).catch(0),
    })
    .nullable()
    .optional()
    .catch(null)
    .transform(v => v ?? null),
})

export const contractorSchema = z.object({
  name: z.string().trim().min(1).max(500),
  nip: s(20).transform(v => normalizeNip(v)),
  tax_id: s(40),
  address: s(500),
  postal_code: s(20),
  city: s(120),
  country: z.string().trim().min(1).max(60).catch('UA'),
  email: s(200).transform(v => (v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v.toLowerCase() : null)),
  phone: s(40),
})

export const productSchema = z.object({
  name: z.string().trim().min(1).max(512),
  kind: z.enum(['product', 'service']).catch('service'),
  unit: s(20),
  net_price: z
    .number()
    .finite()
    .min(0)
    .max(1e10)
    .nullable()
    .optional()
    .transform(v => v ?? null),
  vat_rate: s(10).transform(v => (v && isVatRateCode(v) ? v : null)),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/)
    .catch('UAH'),
  pkwiu: s(40),
})

export type Invalid = { ref: string; reason: string }

export function sanitizeList<T>(
  list: unknown[],
  schema: z.ZodType<T, unknown>,
  refOf: (raw: unknown, i: number) => string,
): { ok: T[]; invalid: Invalid[] } {
  const ok: T[] = []
  const invalid: Invalid[] = []
  list.forEach((raw, i) => {
    const r = schema.safeParse(raw)
    if (r.success) ok.push(r.data)
    else
      invalid.push({
        ref: refOf(raw, i),
        reason: 'Niepoprawne dane: ' + r.error.issues.map(x => x.path.join('.') || x.message).join(', '),
      })
  })
  return { ok, invalid }
}

/** Klucz faktury do wykrywania duplikatów (numer bez spacji, wielkość liter bez znaczenia). */
export const invoiceKey = (number: string) => number.replace(/\s+/g, '').toUpperCase()
/** Klucz kontrahenta: NIP, a bez NIP nazwa. */
export const contractorKey = (c: { nip: string | null; name: string }) =>
  c.nip ? `nip:${c.nip}` : `name:${c.name.toLowerCase().replace(/\s+/g, ' ').trim()}`
export const productKey = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim()

/** Pola kontrahenta, które można uzupełnić w istniejącym wpisie (tylko gdy są puste). */
export function contractorPatch(
  existing: Record<string, unknown>,
  incoming: ImportContractor,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  for (const k of ['address', 'postal_code', 'city', 'email', 'phone', 'tax_id'] as const) {
    if (!existing[k] && incoming[k]) patch[k] = incoming[k]
  }
  return patch
}

export type { ImportContractor, ImportInvoice, ImportProduct }
