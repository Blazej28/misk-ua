import { jsonError } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { SHOP_NO_TABLE } from '@/lib/ecommerce/server'

export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

export function shopFail(e: unknown) {
  const err = e as { code?: string; message?: string }
  return jsonError(isMissingTable(err) ? 503 : 500, isMissingTable(err) ? SHOP_NO_TABLE : err.message ?? 'Помилка')
}
