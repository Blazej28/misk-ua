import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canView, effectiveModuleLevel, moduleLevelFor, PERSON_MODULES, type ModuleLevel } from '@/lib/team'
import { MODULE_KEYS, type ModuleKey } from '@/lib/modules'
import { getCompanyModules, getCompanyScopeOn } from '@/lib/modules/server'
import { isForeman } from '@/lib/hr/timesheets/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/user/company-access?companyId=…
 * Rola i uprawnienia zalogowanej osoby w firmie oraz obszary, które może oglądać.
 * Służy tylko do ukrywania menu i sekcji; prawdziwa kontrola jest w każdej trasie API.
 */
export async function GET(request: NextRequest) {
  // ownOnly: Pracownik też musi dostać swoje obszary (widzi tylko „Moje dokumenty”)
  const companyId = request.nextUrl.searchParams.get('companyId')
  // Wydajność: moduły firmy pobieramy równolegle ze sprawdzeniem dostępu (wynik użyty tylko przy dostępie)
  const [g, companyModules, scopeOn] = await Promise.all([
    requireCompanyAccess(companyId, { ownOnly: true }),
    companyId ? getCompanyModules(companyId) : Promise.resolve(null),
    companyId ? getCompanyScopeOn(companyId) : Promise.resolve([]),
  ])
  if (g.error) return g.error
  const { access } = g
  const role = access.isSuperAdmin ? 'company_owner' : access.role
  const p = access.permissions
  if (!companyModules) return NextResponse.json({ error: 'Brak firmy' }, { status: 400 })
  // Moduły ustawione tej osobie w Dostępach firmy: „Brak dostępu” znika z menu jak moduł wyłączony w firmie
  const levels = access.moduleLevels ?? {}
  const personal: Partial<Record<ModuleKey, ModuleLevel>> = {}
  for (const k of MODULE_KEYS) {
    const l = moduleLevelFor(levels, k)
    if (l) personal[k] = l
  }
  const modules = { ...companyModules }
  for (const [k, l] of Object.entries(personal)) if (l === 'none') modules[k as ModuleKey] = false
  // „Moje dostępy”: faktyczny dostęp do każdego modułu, który da się ustawić osobno
  const myModules = Object.fromEntries(
    PERSON_MODULES.filter(m => companyModules[m.key]).map(m => [m.key, access.isSuperAdmin ? 'full' : effectiveModuleLevel(role ?? '', p, levels, m.key)]),
  )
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
        // Listy godzin: Kadry albo brygadzista choć jednej grupy (także z rolą Pracownik)
        timesheets: canView(role, p, 'timesheets') || (await isForeman(companyId!, access.user.id)),
      },
      // Moduły dodatkowe włączone w firmie i dostępne tej osobie (wyłączone znikają z menu i formularzy)
      modules,
      // Moduły wyłączone tylko tej osobie / tylko do podglądu / nadane osobno (Dostępy firmy → Moduły)
      personalModules: personal,
      myModules,
      // Działy księgowości włączone ręcznie mimo formy firmy (Ustawienia programu → „Księgowość wg formy firmy”)
      scopeOn,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
