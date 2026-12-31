import { accountantCompanyIds } from '@/lib/auth/company-access'
import type { SessionUser } from '@/lib/session'

/** Księgowa tej firmy (albo superadmin) – tylko ona dodaje braki, wysyła listę i oznacza „Dostarczone”. */
export async function isCompanyAccountant(user: Pick<SessionUser, 'id'> & { role?: string }, companyId: string) {
  if (user.role === 'super_admin') return true
  return (await accountantCompanyIds(user.id)).includes(companyId)
}
