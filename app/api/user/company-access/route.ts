import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { accessLevelFor, canView, effectiveModuleLevel, PERSON_MODULES, type ModuleLevel } from '@/lib/team'
import { MODULE_KEYS, moduleFlags, type ModuleKey } from '@/lib/modules'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { getCompanyModules, getCompanyScopeOn, getHiddenModules, getHiddenTabs } from '@/lib/modules/server'
import { isForeman } from '@/lib/hr/timesheets/server'
import { canSeeOwnCost } from '@/lib/billing/own-cost'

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
  if (!companyModules) return apiError(400, 'company_missing')
  // Moduły ustawione tej osobie w Dostępach firmy: „Brak dostępu” znika z menu jak moduł wyłączony w firmie
  const levels = access.moduleLevels ?? {}
  const personal: Partial<Record<ModuleKey, ModuleLevel>> = {}
  for (const k of MODULE_KEYS) {
    const l = access.isSuperAdmin ? undefined : accessLevelFor(access.role, levels, k)
    if (l) personal[k] = l
  }
  // Księgowa firmy widzi moduły wyłączone przez właściciela (decyzja 17.12.2026); moduły użytkowe właściciela chowa menu osobno
  const modules = isCompanyAccountantRole(access.role) ? moduleFlags([]) : { ...companyModules }
  for (const [k, l] of Object.entries(personal)) if (l === 'none') modules[k as ModuleKey] = false
  // Pojedyncze zakładki ukryte w menu: przez tę osobę i przez Właściciela w całej firmie (nie dotyczy księgowej, jak moduły)
  const tabs = await getHiddenTabs(companyId!, access.user.id)
  // „Moje dostępy”: faktyczny dostęp do każdego modułu, który da się ustawić osobno
  const myModules = Object.fromEntries(
    PERSON_MODULES.filter(m => isCompanyAccountantRole(access.role) || companyModules[m.key]).map(m => [
      m.key,
      access.isSuperAdmin ? 'full' : effectiveModuleLevel(role ?? '', p, levels, m.key),
    ]),
  )
  return NextResponse.json(
    {
      role: access.role,
      isSuperAdmin: access.isSuperAdmin,
      permissions: p,
      ownOnly: access.ownOnly && !access.agencyOnly,
      // Osoba tylko od agencji: program pokazuje jej samą agencję (components/work-agency/agency-shell.tsx)
      agencyOnly: !!access.agencyOnly,
      agencyRole: access.agency?.role ?? null,
      // Superadmin w trybie „Podgląd jako”: czyje uprawnienia są teraz liczone
      preview: access.previewBy
        ? { userId: access.user.id, name: access.user.name || access.user.email, role: access.role }
        : null,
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
      // Zakładka „Koszt MiSK” (koszt własny całego MiSK): tylko w firmie z ustawień, dla Właściciela / Administratora
      // Moduły ukryte tylko w menu tej osoby (Ustawienia programu → „Moduły w moim menu”) – dostęp zostaje
      hiddenModules: access.isSuperAdmin ? [] : await getHiddenModules(companyId!, access.user.id),
      hiddenTabs: access.isSuperAdmin ? [] : tabs.mine,
      companyHiddenTabs: isCompanyAccountantRole(access.role) ? [] : tabs.company,
      ownCost: await canSeeOwnCost(companyId, access.role, access.isSuperAdmin).catch(() => false),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
