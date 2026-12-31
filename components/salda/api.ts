import type { Balances, ConfirmationRow } from '@/lib/salda/server'

export type { ConfirmationRow } from '@/lib/salda/server'
export interface SaldaData extends Balances {
  date: string
  today: string
  rows: ConfirmationRow[]
  canEdit: boolean
}
export interface StampOption {
  id: string
  label: string
}

export async function saldaCall<T>(url: string, method: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Nie udało się. Spróbuj ponownie.')
  return j as T
}

export const letterUrl = (companyId: string, id: string) =>
  `/api/potwierdzenia-sald/${id}?company_id=${encodeURIComponent(companyId)}`

export const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
