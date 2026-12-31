import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { apiError } from '@/lib/http/api-errors'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isModuleKey, isSuperAdminOnlyModule, MODULE_KEYS } from '@/lib/modules'
import { addonStatus, modulePricing } from '@/lib/modules/addons'
import { companyAddonsView } from '@/lib/modules/addons-server'
import { getModulePlans } from '@/lib/modules/plans-server'
import { getCompanyModules, setCompanyModules } from '@/lib/modules/server'
import {
  closeRequest,
  createRequest,
  myRequests,
  NOTE_MAX,
  pendingRequests,
  settleRequests,
  withParent,
} from '@/lib/modules/requests-server'
import { noteModulesChanged } from '@/lib/onboarding/server'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { isTeamAdminRole } from '@/lib/team'

export const dynamic = 'force-dynamic'

/** Włącza moduł (i zgadza się na opłatę) tylko Właściciel albo superadmin, jak w /api/company-modules. */
const canDecide = (a: CompanyAccess) => a.isSuperAdmin || a.role === 'company_owner'
/** Tyle próśb dziennie może wysłać jedna osoba w firmie (razem z cofniętymi). */
const REQUESTS_PER_DAY = 20
const isPreview = (a: CompanyAccess) => !!(a.previewBy ?? a.user.previewBy)
const PREVIEW_TEXT = 'W podglądzie „jako użytkownik” nie można zapisywać'
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }

/**
 * Prośby o włączenie modułu (Ustawienia programu).
 * GET ?companyId=… → { mine } – moje prośby (każda osoba, także Pracownik); Właściciel i Administrator także { pending, canDecide, addonStatus }.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { ownOnly: true })
  if (g.error) return g.error
  const mine = await myRequests(companyId!, g.access.user.id)
  if (!g.access.isSuperAdmin && !isTeamAdminRole(g.access.role)) return NextResponse.json({ mine }, NO_STORE)
  const pending = await pendingRequests(companyId!)
  if (!pending.length) return NextResponse.json({ mine, pending, canDecide: canDecide(g.access) }, NO_STORE)
  // Cena przed decyzją: ten sam podpis co na liście modułów
  const [modules, addons, plans] = await Promise.all([
    getCompanyModules(companyId!),
    companyAddonsView(companyId!),
    getModulePlans().catch(() => null),
  ])
  const today = new Date().toISOString().slice(0, 10)
  return NextResponse.json(
    {
      mine,
      pending,
      canDecide: canDecide(g.access),
      plans,
      addonStatus:
        addons.failed || !plans
          ? {}
          : Object.fromEntries(
              MODULE_KEYS.filter(k => modulePricing(k, plans) === 'paid').map(k => [
                k,
                addonStatus(k, modules[k], addons, today),
              ]),
            ),
    },
    NO_STORE,
  )
}

/** POST { companyId, module, note? } – prośba do szefa. Niczego nie włącza. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  // write: false – prośba nie zmienia danych firmy, więc wyśle ją też rola „Tylko podgląd”
  const g = await requireCompanyAccess(companyId, { ownOnly: true, write: false })
  if (g.error) return g.error
  if (isPreview(g.access)) return jsonError(403, PREVIEW_TEXT)
  if (canDecide(g.access)) return jsonError(400, 'Możesz włączyć ten moduł od razu w „Moduły programu”')
  // Księgowa widzi moduły niezależnie od wyłączeń właściciela, więc nie ma o co prosić
  if (isCompanyAccountantRole(g.access.role)) return jsonError(403, 'Prośbę wysyła osoba z firmy')
  const key = body?.module
  if (!isModuleKey(key) || isSuperAdminOnlyModule(key)) return jsonError(400, 'Nieznany moduł')
  if ((await getCompanyModules(companyId!))[key]) return jsonError(409, 'Ten moduł jest już włączony w firmie')
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, NOTE_MAX) || null : null
  // Limit czekających próśb nie wystarcza: po „cofnij” można prosić od nowa, a każda prośba to mail i powiadomienie
  if (await keyRateLimited('module-request', `${companyId}:${g.access.user.id}`, REQUESTS_PER_DAY, 86_400_000))
    return jsonError(429, `Dziś wysłano już ${REQUESTS_PER_DAY} próśb o moduły. Spróbuj jutro.`)
  const r = await createRequest(companyId!, g.access.user, key, note)
  if (!r.ok) return jsonError(r.status, r.error)
  return NextResponse.json({ success: true, mine: await myRequests(companyId!, g.access.user.id) }, NO_STORE)
}

/** PATCH { companyId, id, action: 'wlacz' | 'nie-teraz' | 'cofnij' } – decyzja Właściciela albo wycofanie własnej prośby. */
export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const id = typeof body?.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null
  const action = body?.action
  const g = await requireCompanyAccess(
    companyId,
    action === 'cofnij' ? { ownOnly: true, write: false } : { write: true },
  )
  if (g.error) return g.error
  if (isPreview(g.access)) return jsonError(403, PREVIEW_TEXT)
  if (!id) return jsonError(400, 'Nieznana prośba')
  const me = g.access.user.id
  const gone = () => jsonError(409, 'Ta prośba jest już załatwiona. Odśwież stronę.')

  if (action === 'cofnij')
    return (await closeRequest(companyId!, id, 'cancelled', me, me)) ? NextResponse.json({ success: true }) : gone()
  if (action !== 'wlacz' && action !== 'nie-teraz') return apiError(400, 'unknown_action')
  if (!canDecide(g.access)) return jsonError(403, 'Moduły włącza tylko właściciel firmy')
  if (action === 'nie-teraz')
    return (await closeRequest(companyId!, id, 'declined', me)) ? NextResponse.json({ success: true }) : gone()

  const { data } = await createServiceRoleClient()
    .from('module_requests')
    .select('module_key')
    .eq('id', id)
    .eq('company_id', companyId!)
    .eq('status', 'pending')
    .maybeSingle()
  const key = (data as { module_key?: string } | null)?.module_key
  if (!isModuleKey(key)) return gone()
  const r = await setCompanyModules(companyId!, withParent(key), { isSuperAdmin: g.access.isSuperAdmin, userId: me })
  if (!r.ok) return jsonError(r.status, r.error)
  await noteModulesChanged(companyId!, me, r.modules)
  // Moduł mógł być włączony już wcześniej (np. w drugiej karcie) – prośba i tak jest spełniona
  await settleRequests(companyId!, [key], me)
  return NextResponse.json({ success: true, modules: r.modules }, NO_STORE)
}
