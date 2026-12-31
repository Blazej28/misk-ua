/**
 * Teczki dokumentów (Moje dokumenty → kolumna „Teczka”).
 * Teczka to kategoria umów, „Polisy”, „Faktury i paragony”, „Podatki i ZUS”, „Wyciągi bankowe”
 * albo własna teczka firmy ('f:<uuid>'). Część dokumentów ma teczkę z automatu (np. faktura, polisa),
 * resztę przypisuje się ręcznie; dokument przypięty do umowy ląduje w teczce jej kategorii.
 */
import { CONTRACT_CATEGORIES } from './categories'
import { LT } from '@/lib/licenses/texts'

export const AUTO_FOLDERS = [
  { key: 'policy', label: 'Polisy' },
  { key: 'licenses', label: LT.tab },
  { key: 'invoices', label: 'Faktury i paragony' },
  { key: 'taxes', label: 'Податки та ЄСВ' },
  { key: 'bank', label: 'Wyciągi bankowe' },
] as const

/** Stałe teczki w kolejności wyświetlania: najpierw kategorie umów, potem pozostałe. */
export const FIXED_FOLDERS: { key: string; label: string }[] = [
  ...CONTRACT_CATEGORIES.map(c => ({ key: c.key as string, label: c.label as string })),
  ...AUTO_FOLDERS.map(f => ({ key: f.key as string, label: f.label as string })),
]
export const FIXED_FOLDER_KEYS = FIXED_FOLDERS.map(f => f.key)

/** Teczki widoczne też w „Umowy” (kategorie umów, polisy i własne teczki). */
export const isContractsFolder = (key: string | null | undefined) =>
  !!key && (CONTRACT_CATEGORIES.some(c => c.key === key) || key === 'policy' || key.startsWith('f:'))

export interface CustomFolder {
  id: string
  name: string
}

export const customFolderKey = (id: string) => `f:${id}`

export function folderLabel(key: string | null | undefined, custom: CustomFolder[] = []): string | null {
  if (!key) return null
  if (key.startsWith('f:')) return custom.find(f => customFolderKey(f.id) === key)?.name ?? 'Własna teczka'
  return FIXED_FOLDERS.find(f => f.key === key)?.label ?? null
}

/** Czy klucz teczki ma poprawną postać (stała teczka albo 'f:<uuid>'). */
export function validFolderKey(key: unknown): key is string {
  if (typeof key !== 'string') return false
  return FIXED_FOLDER_KEYS.includes(key) || /^f:[0-9a-f-]{36}$/i.test(key)
}

const INVOICE_TYPES = new Set([
  'invoice',
  'receipt',
  'cash_report',
  'cost_invoice',
  'sales_invoice',
  'purchase_invoice',
])

/**
 * Teczka dokumentu: przypisana ręcznie, a bez niej wyliczona z rodzaju dokumentu.
 * `auto` = teczka nadana automatycznie (nie trzeba nic klikać).
 */
export function effectiveFolder(d: {
  folderKey?: string | null
  type?: string | null
  policyId?: string | null
  taxAuthority?: string | null
  hasInvoiceLink?: boolean
  bank?: boolean
}): { key: string; auto: boolean } | null {
  if (d.folderKey) return { key: d.folderKey, auto: false }
  if (d.bank || d.type === 'bank_statement') return { key: 'bank', auto: true }
  if (d.policyId || d.type === 'policy') return { key: 'policy', auto: true }
  if (d.type === 'license') return { key: 'licenses', auto: true }
  if (d.taxAuthority) return { key: 'taxes', auto: true }
  if (d.hasInvoiceLink || (d.type && INVOICE_TYPES.has(d.type))) return { key: 'invoices', auto: true }
  return null
}
