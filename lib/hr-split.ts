/**
 * Podział obsługi firmy: księgowość (rola „Księgowa”) i kadry (rola „Kadry”), także z dwóch różnych biur.
 * Właściciel ustawia w Dostępach firmy → „Kadry i księgowość”, kto co widzi. Wszystko zapisuje się w zwykłych
 * uprawnieniach osoby (company_users.permissions), więc dostęp pilnują te same reguły co dotąd:
 * - Księgowa bez uprawnienia „hr” nie widzi Kadr i płac (menu, strony, API, Panel księgowej → ZUS / Płace),
 * - Kadry bez uprawnienia „documents” widzi tylko Kadry i płace (bez faktur, wyciągów, podatków).
 * Plik bez zależności serwerowych (UI i testy).
 */
import type { Permission } from '@/lib/team'

export interface SplitMember {
  id: string
  name: string
  role: string
  permissions: string[]
  is_me?: boolean
}

export function splitMembers<M extends SplitMember>(members: M[]) {
  const accountants = members.filter(m => m.role === 'accountant')
  const hrPeople = members.filter(m => m.role === 'hr')
  return {
    accountants,
    hrPeople,
    /** Kadry prowadzi ktoś z rolą „Kadry”, a któraś księgowa nadal widzi kadry – podpowiedź dla właściciela. */
    conflict: hrPeople.length > 0 && accountants.some(a => a.permissions.includes('hr')),
    /** Kadry prowadzi kadrowa, a żadna księgowa nie widzi list płac – nie zaksięguje wynagrodzeń. */
    noPayroll:
      hrPeople.length > 0 && accountants.length > 0 && !accountants.some(a => canSeePayrollLists(a.permissions)),
  }
}

/** Uprawnienia po włączeniu / wyłączeniu jednego z nich (bez duplikatów, kolejność zachowana). */
export function togglePermission(perms: readonly string[], key: Permission, on: boolean): Permission[] {
  const rest = perms.filter(p => p !== key) as Permission[]
  return on ? [...rest, key] : rest
}

/**
 * Co biuro rachunkowe widzi z kadr:
 * - full: całe Kadry i płace (uprawnienie „hr”, jak dotąd domyślnie),
 * - payroll: tylko gotowe listy płac od kadrowej, do podglądu i księgowania („payroll_view”, bez „hr”),
 * - none: nic z kadr.
 */
export type AccountantHrMode = 'full' | 'payroll' | 'none'
export const ACCOUNTANT_HR_MODES: AccountantHrMode[] = ['full', 'payroll', 'none']

export function accountantHrMode(perms: readonly string[]): AccountantHrMode {
  if (perms.includes('hr')) return 'full'
  if (perms.includes('payroll_view')) return 'payroll'
  return 'none'
}

export function withAccountantHrMode(perms: readonly string[], mode: AccountantHrMode): Permission[] {
  const rest = perms.filter(p => p !== 'hr' && p !== 'payroll_view') as Permission[]
  if (mode === 'full') return [...rest, 'hr']
  if (mode === 'payroll') return [...rest, 'payroll_view']
  return rest
}

/** Czy osoba widzi listy płac (pełne Kadry albo sam podgląd list płac). */
export function canSeePayrollLists(perms: readonly string[]): boolean {
  return perms.includes('hr') || perms.includes('payroll_view')
}
