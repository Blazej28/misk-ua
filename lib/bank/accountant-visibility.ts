import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountingScope } from '@/lib/tax-forms'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'

/**
 * Rachunki firmy widoczne dla księgowej (rola accountant / accountant_admin w firmie klienta).
 *
 * Księgowa nie potrzebuje sald i wyciągów każdej firmy: w JDG (KPiR, ryczałt, karta) i w firmie bez wybranej
 * formy domyślnie ich nie widzi, w firmie z pełną księgowością (spółki, CIT) – widzi, bo księguje wyciągi.
 * Właściciel lub administrator zmienia to osobno dla każdego rachunku: szczegóły rachunku → „Ustawienia rachunku”
 * → „Pokaż księgowej ten rachunek” (company_bank_accounts.accountant_access, migracja 233).
 *
 * Ukryty rachunek: bez kafelka, salda, historii operacji, wyciągów, MT940 i potwierdzeń – w API, nie tylko w menu.
 * Operacje bez przypisanego rachunku podlegają ustawieniu domyślnemu firmy.
 * Właściciel, administrator, inne role i superadmin widzą wszystko jak dotąd.
 */

export interface CompanyFormLike {
  legal_form?: string | null
  tax_form?: string | null
  accounting_records?: string | null
  vat_payer?: boolean | null
}

/** Ustawienie domyślne firmy: księgowa widzi rachunki tylko przy pełnej księgowości (znana forma firmy). */
export function accountantSeesByDefault(company: CompanyFormLike | null | undefined): boolean {
  const s = accountingScope(company)
  return s.known && s.pelna
}

/** Czy księgowa widzi ten rachunek (null/undefined = ustawienie domyślne firmy). */
export function accountantSeesAccount(access: boolean | null | undefined, byDefault: boolean): boolean {
  return access === true || (access !== false && byDefault)
}

export interface BankVisibility {
  /** true = ta osoba to księgowa i część rachunków może być przed nią ukryta */
  restricted: boolean
  /** ustawienie domyślne firmy (rachunki bez wyboru właściciela i operacje bez rachunku) */
  byDefault: boolean
  /** rachunki widoczne dla księgowej */
  visibleIds: string[]
  /** rachunki ukryte przed księgową */
  hiddenIds: string[]
  /** czy operacja / rachunek o tym id jest widoczny (null = operacja bez przypisanego rachunku) */
  sees: (bankAccountId: string | null | undefined) => boolean
}

export const NO_BANK_LIMITS: BankVisibility = {
  restricted: false,
  byDefault: true,
  visibleIds: [],
  hiddenIds: [],
  sees: () => true,
}

export const ACCOUNTANT_BANK_HIDDEN = 'Власник фірми не відкрив бухгалтеру цей рахунок (залишок і виписки)'

const BALANCE_FIELDS = ['opening_balance', 'opening_balance_date', 'opening_balance_source'] as const

/** Rachunek na fakturę dla osoby, która nie widzi jego sald: numer i nazwa banku zostają, saldo otwarcia nie wychodzi. */
export function withoutBalance<A extends object>(account: A): A {
  const out = { ...account } as Record<string, unknown>
  for (const k of BALANCE_FIELDS) delete out[k]
  return out as A
}

/** Czysta reguła (testowalna): które rachunki widzi osoba o danej roli. */
export function visibilityFor(
  role: string | null | undefined,
  company: CompanyFormLike | null | undefined,
  accounts: { id: string; accountant_access?: boolean | null }[],
): BankVisibility {
  if (!isCompanyAccountantRole(role)) return NO_BANK_LIMITS
  const byDefault = accountantSeesByDefault(company)
  const visibleIds: string[] = []
  const hiddenIds: string[] = []
  for (const a of accounts) (accountantSeesAccount(a.accountant_access, byDefault) ? visibleIds : hiddenIds).push(a.id)
  const visible = new Set(visibleIds)
  return {
    restricted: true,
    byDefault,
    visibleIds,
    hiddenIds,
    sees: id => (id ? visible.has(id) : byDefault),
  }
}

/**
 * Widoczność rachunków dla osoby z dostępem do firmy (access z requireCompanyAccess / guardCompany).
 * Superadmin bez „Widoku jako” ma role = null, więc widzi wszystko.
 */
export async function bankVisibility(
  companyId: string,
  access: { role: string | null; isSuperAdmin?: boolean } | null | undefined,
): Promise<BankVisibility> {
  if (!access || access.isSuperAdmin || !isCompanyAccountantRole(access.role)) return NO_BANK_LIMITS
  const db = createServiceRoleClient()
  const [c, a] = await Promise.all([
    db.from('companies').select('*').eq('id', companyId).maybeSingle(),
    db.from('company_bank_accounts').select('*').eq('company_id', companyId),
  ])
  return visibilityFor(
    access.role,
    c.data as CompanyFormLike | null,
    (a.data ?? []) as { id: string; accountant_access?: boolean | null }[],
  )
}

/**
 * Zawęża zapytanie o bank_transactions do operacji widocznych dla księgowej (filtr w bazie, przed limitem).
 * Bez ograniczeń zwraca zapytanie bez zmian.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function filterTxQuery<Q extends { in: any; or: any }>(q: Q, v: BankVisibility, column = 'bank_account_id'): Q {
  if (!v.restricted) return q
  if (v.byDefault) {
    // Domyślnie widoczne: wszystko poza rachunkami ukrytymi (z operacjami bez rachunku)
    if (!v.hiddenIds.length) return q
    return q.or(`${column}.is.null,${column}.not.in.(${v.hiddenIds.join(',')})`) as Q
  }
  // Domyślnie ukryte: tylko rachunki udostępnione (operacje bez rachunku też ukryte)
  return q.in(column, v.visibleIds.length ? v.visibleIds : ['00000000-0000-0000-0000-000000000000']) as Q
}

/** Księgowa nie widzi rachunku tej operacji (404 jak dla nieistniejącej, żeby nie zdradzać danych). */
export async function txHiddenFromAccountant(
  companyId: string,
  access: { role: string | null; isSuperAdmin?: boolean } | null | undefined,
  bankAccountId: string | null | undefined,
): Promise<boolean> {
  const v = await bankVisibility(companyId, access)
  return !v.sees(bankAccountId)
}
