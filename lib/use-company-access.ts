'use client'

import { PL_ONLY_MODULES } from '@/lib/country/ua/pl-only'
import { onSessionReset } from '@/lib/session-reset'
import { useEffect, useState } from 'react'
import type { AgencyRole, ModuleLevel, Permission, ViewArea } from '@/lib/team'
import type { ModuleFlags, ModuleKey } from '@/lib/modules'

export interface MyCompanyAccess {
  role: string | null
  isSuperAdmin: boolean
  permissions: Permission[]
  /** Rola „Pracownik”: widzi tylko „Moje dokumenty”, a w nich tylko to, co sam dodał. */
  ownOnly?: boolean
  /** Jedyny dostęp to moduł „Agencja pracy”: program pokazuje samą agencję. */
  agencyOnly?: boolean
  /** Węższa rola w agencji: widzi tylko godziny swoich projektów albo tylko kandydatów */
  agencyRole?: AgencyRole | null
  view: Record<ViewArea, boolean>
  /** Superadmin w trybie „Podgląd jako”: osoba, której uprawnienia są teraz pokazywane. */
  preview?: { userId: string; name: string; role: string | null } | null
  /** Moduły dodatkowe włączone w firmie (brak = starszy serwer, wszystko włączone). */
  modules?: ModuleFlags
  /** Poziomy modułów ustawione tej osobie w Dostępach firmy (brak wpisu = wg roli). */
  personalModules?: Partial<Record<ModuleKey, ModuleLevel>>
  /** Faktyczny dostęp tej osoby do modułów ustawianych osobno („Moje dostępy”). */
  myModules?: Partial<Record<ModuleKey, ModuleLevel>>
  /** Moduły ukryte tylko w menu tej osoby (dostęp zostaje, pozycja jest w „Więcej”) */
  hiddenModules?: ModuleKey[]
  /** Pojedyncze zakładki (adresy z lib/modules/tabs.ts) ukryte tylko w menu tej osoby */
  hiddenTabs?: string[]
  /** Zakładki ukryte przez Właściciela w menu całej firmy (księgowa dostaje pustą listę) */
  companyHiddenTabs?: string[]
  /** Działy księgowości włączone w firmie ręcznie mimo formy firmy (np. 'pelna', 'vat'). */
  scopeOn?: string[]
  /** Zakładka „Koszt MiSK” (koszt własny całego MiSK) – tylko w firmie, która go prowadzi */
  ownCost?: boolean
}

const cache = new Map<string, MyCompanyAccess>()
const CHANGED = 'company-access-changed'

/**
 * Wydajność: menu, nagłówek, bramka modułów i strona pytały o to samo naraz (5–6 żądań na każde wejście).
 * Teraz jedno żądanie na firmę: równoczesne wywołania czekają na to samo, a świeża odpowiedź (do 20 s)
 * jest używana bez pytania serwera. refreshCompanyAccess i tak wymusza nowe pobranie.
 */
const FRESH_MS = 20_000
const fetchedAt = new Map<string, number>()
const inflight = new Map<string, Promise<MyCompanyAccess | null>>()
onSessionReset(() => {
  cache.clear()
  fetchedAt.clear()
  inflight.clear()
})

function loadAccess(companyId: string, force: boolean): Promise<MyCompanyAccess | null> {
  const t = fetchedAt.get(companyId)
  if (!force && cache.has(companyId) && t && Date.now() - t < FRESH_MS) return Promise.resolve(cache.get(companyId)!)
  const running = inflight.get(companyId)
  if (running) return running
  const p = fetch(`/api/user/company-access?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then((d: MyCompanyAccess | null) => {
      if (d) {
        cache.set(companyId, d)
        fetchedAt.set(companyId, Date.now())
      }
      return d
    })
    .catch(() => null)
    .finally(() => {
      inflight.delete(companyId)
    })
  inflight.set(companyId, p)
  return p
}

/** Po zmianie ustawień (np. modułów) – wszystkie miejsca z useCompanyAccess wczytują dostęp ponownie. */
export function refreshCompanyAccess(companyId: string) {
  cache.delete(companyId)
  fetchedAt.delete(companyId)
  inflight.delete(companyId)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHANGED, { detail: companyId }))
}

/**
 * Co zalogowana osoba może oglądać w danej firmie (do ukrywania menu i sekcji pulpitu).
 * Zwraca null, dopóki nie wiadomo. Serwer i tak sprawdza dostęp w każdej trasie API.
 */
export function useCompanyAccess(companyId: string | null | undefined): MyCompanyAccess | null {
  // Dostęp razem z firmą, której dotyczy: w pierwszym renderze po zmianie firmy nie może wrócić dostęp do poprzedniej,
  // bo karty nowej firmy zapytałyby o wszystko, do czego osoba w tej firmie nie ma prawa (kilkanaście odmów naraz)
  const [state, setState] = useState<{ id: string; access: MyCompanyAccess } | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!companyId) return
    const onChange = (e: Event) => {
      if ((e as CustomEvent<string>).detail === companyId) setVersion(v => v + 1)
    }
    window.addEventListener(CHANGED, onChange)
    return () => window.removeEventListener(CHANGED, onChange)
  }, [companyId])

  useEffect(() => {
    if (!companyId) return
    let cancelled = false
    loadAccess(companyId, false).then(d => {
      if (!d || cancelled) return
      setState({ id: companyId, access: d })
    })
    return () => {
      cancelled = true
    }
  }, [companyId, version])

  return accessFor(state, companyId)
}

/** Dostęp do pokazania: wczytany dla tej firmy albo zapamiętany; dostęp innej firmy = jeszcze nie wiadomo. */
export function accessFor(
  state: { id: string; access: MyCompanyAccess } | null,
  companyId: string | null | undefined,
): MyCompanyAccess | null {
  if (!companyId) return null
  return state?.id === companyId ? state.access : (cache.get(companyId) ?? null)
}

/** Czy moduł jest włączony w danym dostępie. Dopóki nie wiadomo – tak (nic nie znika przez wczytywanie). */
export function moduleOn(access: MyCompanyAccess | null | undefined, module: ModuleKey): boolean {
  if ((PL_ONLY_MODULES as readonly ModuleKey[]).includes(module)) return false
  return access?.modules?.[module] !== false
}

/** Moduł nadany tej osobie osobno (pełny dostęp albo podgląd) – widać go w menu nawet bez obszaru roli. */
export function moduleGranted(access: MyCompanyAccess | null | undefined, module: ModuleKey | null): boolean {
  const l = module ? access?.personalModules?.[module] : undefined
  return l === 'full' || l === 'view'
}

/** Czy moduł dodatkowy jest włączony w firmie. Dopóki nie wiadomo – tak. */
export function useModuleEnabled(companyId: string | null | undefined, module: ModuleKey): boolean {
  return moduleOn(useCompanyAccess(companyId), module)
}

/**
 * Moduł włączany na życzenie (np. kasa fiskalna): pokazujemy dopiero, gdy wiadomo, że jest włączony,
 * żeby wyłączona karta nie mignęła podczas wczytywania.
 */
export function useOptInModuleOn(companyId: string | null | undefined, module: ModuleKey): boolean {
  return useCompanyAccess(companyId)?.modules?.[module] === true
}

/** Pracownicy na budowach: moduł włączony w firmie i osoba ma do niego dostęp (Księgowa tylko po zaznaczeniu w Dostępach firmy). */
export function useSiteWorkersVisible(companyId: string | null | undefined): boolean {
  const a = useCompanyAccess(companyId)
  return moduleOn(a, 'site_workers') && (a?.view.site_workers ?? false)
}
