import { MODULE_PARENT, type ModuleKey } from '@/lib/modules'
import { refreshCompanyAccess } from '@/lib/use-company-access'

/**
 * Włączenie / wyłączenie modułu z ekranu (Ustawienia programu i okienko „Moduł jest wyłączony”).
 * Moduł podrzędny włącza też nadrzędny, bo bez niego i tak byłby wyłączony (np. Legalizacja → Kadry).
 * Zwraca zmienione moduły; po zapisie menu i ekrany wczytują dostęp ponownie. Błąd = wyjątek z komunikatem.
 */
export async function saveModule(
  companyId: string,
  key: ModuleKey,
  on: boolean,
): Promise<Partial<Record<ModuleKey, boolean>>> {
  const parent = MODULE_PARENT[key]
  const modules: Partial<Record<ModuleKey, boolean>> = { [key]: on, ...(on && parent ? { [parent]: true } : {}) }
  const r = await fetch('/api/company-modules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId, modules }),
    signal: AbortSignal.timeout(20_000),
  })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(d?.error || 'Nie udało się zapisać')
  refreshCompanyAccess(companyId)
  return modules
}

/** Chowa albo pokazuje moduł tylko w menu tej osoby („Moduły w moim menu”). W firmie nic się nie zmienia. */
export async function setHiddenInMyMenu(companyId: string, key: ModuleKey, hidden: boolean): Promise<void> {
  const r = await fetch('/api/company-modules/moje', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId, hidden: { [key]: hidden } }),
    signal: AbortSignal.timeout(20_000),
  })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(d?.error || 'Nie udało się zapisać')
  refreshCompanyAccess(companyId)
}
