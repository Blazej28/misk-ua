import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canView } from '@/lib/team'
import { getCompanyModules } from '@/lib/modules/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/user/company-access?companyId=…
 * Rola i uprawnienia zalogowanej osoby w firmie oraz obszary, które może oglądać.
 * Służy tylko do ukrywania menu i sekcji; prawdziwa kontrola jest w każdej trasie API.
 */
export async function GET(request: NextRequest) {
  // ownOnly: Pracownik też musi dostać swoje obszary (widzi tylko „Moje dokumenty”)
  const g = await requireCompanyAccess(request.nextUrl.searchParams.get('companyId'), { ownOnly: true })
  if (g.error) return g.error
  const { access } = g
  const role = access.isSuperAdmin ? 'company_owner' : access.role
  const p = access.permissions
  return NextResponse.json(
    {
      role: access.role,
      isSuperAdmin: access.isSuperAdmin,
      permissions: p,
      ownOnly: access.ownOnly,
      // Superadmin w trybie „Podgląd jako”: czyje uprawnienia są teraz liczone
      preview: access.previewBy ? { userId: access.user.id, name: access.user.name || access.user.email, role: access.role } : null,
      view: {
        accounting: canView(role, p, 'accounting'),
        invoices: canView(role, p, 'invoices'),
        documents: canView(role, p, 'documents'),
        finance: canView(role, p, 'finance'),
        fleet: canView(role, p, 'fleet'),
        bank: canView(role, p, 'bank'),
        reports: canView(role, p, 'reports'),
        hr: canView(role, p, 'hr'),
        team: canView(role, p, 'team'),
        site_workers: canView(role, p, 'site_workers'),
      },
      // Moduły dodatkowe włączone w firmie (wyłączone znikają z menu i formularzy)
      modules: await getCompanyModules(request.nextUrl.searchParams.get('companyId')!),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
