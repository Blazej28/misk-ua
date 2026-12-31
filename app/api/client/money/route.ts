import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canSeeBankBalance, guardCompany } from '@/lib/invoicing/api-guard'
import { loadMoney } from '@/lib/client/money-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/client/money?company_id=…
 * Kafel „Pieniądze” na Panelu klienta: saldo każdego rachunku i suma (saldo z banku albo suma operacji w MiSK).
 * Lekko: bez synchronizacji rachunków i bez wczytywania operacji (sumy liczy baza, funkcja z migracji 426).
 * Saldo widzi Właściciel i osoba z uprawnieniem „Saldo rachunku” – tak jak w Pieniądze → Rachunki firmy.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  if (!(await canSeeBankBalance(companyId))) return NextResponse.json({ hidden: true })

  const db = createServiceRoleClient()
  const { data, error } = await loadMoney(db, companyId!, g.access)
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json({ hidden: false, ...data })
}
