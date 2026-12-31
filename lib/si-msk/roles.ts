/**
 * Kto może używać MiSKi – bez żadnych importów, bo czytają to komponenty klienta (menu).
 * scope.ts importuje cały opis aplikacji (~500 KB); import z niego w 'use client' groził wciągnięciem go do
 * paczki przeglądarki (przegląd architektury F-10).
 */
export const SI_MSK_ROLES = ['company_owner', 'company_admin', 'accountant'] as const

export function canUseSiMsk(role: string | null | undefined, isSuperAdmin = false): boolean {
  return isSuperAdmin || (SI_MSK_ROLES as readonly string[]).includes(role ?? '')
}
