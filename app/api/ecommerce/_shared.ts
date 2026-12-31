import { jsonError } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { SHOP_NO_TABLE } from '@/lib/ecommerce/server'
import { SHOP_TEXTS } from '@/lib/ecommerce/texts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

export function shopFail(e: unknown) {
  const err = e as { code?: string; message?: string }
  return jsonError(
    isMissingTable(err) ? 503 : err.message === SHOP_TEXTS.connNotFound ? 404 : safeErrorStatus(err.message),
    isMissingTable(err) ? SHOP_NO_TABLE : safeErrorText(err.message ?? 'Помилка'),
  )
}
