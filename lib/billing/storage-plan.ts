/**
 * Dopłaty do pakietu na fakturze MiSK:
 * - przestrzeń na dokumenty: każdy pakiet ma określoną liczbę GB w cenie (misk_packages.included_gb), a za każdą
 *   rozpoczętą paczkę GB ponad limit doliczamy stałą kwotę,
 * - WhatsApp: miesięczny limit wiadomości od MiSKi w cenie pakietu (misk_packages.included_wa; odpowiedzi
 *   i powiadomienia razem), potem opłata za każdą; marketing zawsze płatny. 1000 bezpłatnych odpowiedzi Meta jest
 *   wspólne dla numeru MiSK, więc firma ma własny limit,
 * - dokumenty i zdjęcia: miesięczne limity w cenie pakietu (misk_packages.included_docs, included_photos), potem opłata
 *   za każdy dokument i każde zdjęcie,
 * - pytania do MiSKi: miesięczny limit w cenie pakietu (misk_packages.included_questions), potem opłata za każde.
 * Czyste funkcje – bez bazy, do użycia także w komponentach klienta.
 */
import { round2 } from '@/lib/utils'

export const STORAGE_BILLING_SETTING = 'storage_billing'
export const STORAGE_GB = 1024 ** 3

export interface StorageBilling {
  /** Czy doliczamy dopłaty do faktur i pokazujemy limity firmom */
  enabled: boolean
  /** Pierwszy miesiąc z dopłatami (RRRR-MM). Regulamin: o zmianie cen informujemy co najmniej 30 dni wcześniej. */
  from_month: string
  /** Wielkość paczki, GB */
  pack_gb: number
  /** Cena paczki netto za miesiąc, zł */
  pack_price: number
  /** Cena wiadomości WhatsApp (odpowiedź albo powiadomienie) ponad limit, zł netto */
  wa_price: number
  /** Cena wiadomości marketingowej, zł netto */
  wa_marketing_price: number
  /** Cena pytania do MiSKi ponad limit, zł netto */
  question_price: number
  /** Cena dokumentu ponad limit (faktura, paragon, protokół, umowa…), zł netto */
  doc_price: number
  /** Cena zdjęcia ponad limit (np. z budowy), zł netto */
  photo_price: number
}

/**
 * Ceny z marżą 100% (koszty: lib/billing/unit-costs.ts): 10 GB kosztuje nas ok. 3,30 zł miesięcznie razem z kopiami
 * zapasowymi, wiadomość WhatsApp 0,05 zł, marketingowa 0,15 zł.
 * Dokument 0,09 zł (odczyt AI), zdjęcie ok. 0,005 zł. Pytanie do MiSKi: jak w cenniku, 50 pytań za 99 zł (kosztuje nas ok. 0,70 zł). Od grudnia 2026 (decyzja właściciela 22.12.2026).
 */
/** Wersja UA: dopłaty za przekroczenia wyłączone, dopóki nie ma cennika w hrywnach. */
export const DEFAULT_STORAGE_BILLING: StorageBilling = {
  enabled: false,
  from_month: '2026-12',
  pack_gb: 10,
  pack_price: 6.6,
  wa_price: 0.1,
  wa_marketing_price: 0.3,
  question_price: 1.98,
  doc_price: 0.18,
  photo_price: 0.01,
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** Ustawienia z formularza (błąd zamiast cichej poprawki). */
export function parseStorageBilling(raw: unknown): StorageBilling | { error: string } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const num = (v: unknown) =>
    typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : typeof v === 'number' ? v : NaN
  const from_month = String(b.from_month ?? '')
  const pack_gb = num(b.pack_gb)
  const pack_price = num(b.pack_price)
  const wa_price = num(b.wa_price)
  const wa_marketing_price = num(b.wa_marketing_price)
  const question_price = num(b.question_price)
  const doc_price = num(b.doc_price)
  const photo_price = num(b.photo_price)
  if (!MONTH.test(from_month)) return { error: 'Dopłaty: podaj miesiąc, od którego je doliczać' }
  if (!Number.isFinite(pack_gb) || pack_gb < 1 || pack_gb > 10_000)
    return { error: 'Przestrzeń: paczka musi mieć od 1 do 10 000 GB' }
  if (!Number.isFinite(pack_price) || pack_price < 0 || pack_price > 100_000)
    return { error: 'Przestrzeń: cena paczki musi być liczbą od 0' }
  if (
    ![wa_price, wa_marketing_price, question_price, doc_price, photo_price].every(
      p => Number.isFinite(p) && p >= 0 && p <= 1000,
    )
  )
    return { error: 'Dopłaty: cena wiadomości, pytania, dokumentu i zdjęcia musi być liczbą od 0' }
  return {
    enabled: b.enabled === true,
    from_month,
    pack_gb,
    pack_price: round2(pack_price),
    wa_price: round2(wa_price),
    wa_marketing_price: round2(wa_marketing_price),
    question_price: round2(question_price),
    doc_price: round2(doc_price),
    photo_price: round2(photo_price),
  }
}

/** Ustawienia z bazy (tekst JSON); brak albo uszkodzone = domyślne. */
export function storageBillingFromSetting(value: string | null | undefined): StorageBilling {
  if (!value) return DEFAULT_STORAGE_BILLING
  try {
    const r = parseStorageBilling(JSON.parse(value))
    return 'error' in r ? DEFAULT_STORAGE_BILLING : r
  } catch {
    return DEFAULT_STORAGE_BILLING
  }
}

export const storageBilledIn = (s: StorageBilling, month: string) => s.enabled && month >= s.from_month

export interface StorageCharge {
  used_gb: number
  included_gb: number
  /** Ile paczek ponad limit (rozpoczęta liczy się jako cała) */
  packs: number
  /** Dopłata netto za miesiąc, zł */
  amount: number
}

export function storageCharge(
  bytes: number,
  includedGb: number,
  s: Pick<StorageBilling, 'pack_gb' | 'pack_price'>,
): StorageCharge {
  const used = Math.max(0, bytes) / STORAGE_GB
  const over = Math.max(0, used - Math.max(0, includedGb))
  const packs = Math.ceil(over / s.pack_gb)
  return { used_gb: used, included_gb: includedGb, packs, amount: round2(packs * s.pack_price) }
}

/** Wiadomości WhatsApp wysłane przez MiSKę w miesiącu dla jednej firmy. */
export interface WhatsAppSent {
  /** Odpowiedzi w rozmowie */
  conversation: number
  /** Powiadomienia (szablony Meta) */
  notification: number
  marketing: number
}

export interface WhatsAppCharge {
  /** Odpowiedzi i powiadomienia wysłane w miesiącu, limit pakietu i liczba ponad limit */
  messages: number
  included: number
  over: number
  marketing: number
  /** Dopłata netto za miesiąc, zł */
  amount: number
}

export function whatsappCharge(
  sent: WhatsAppSent,
  included: number,
  s: Pick<StorageBilling, 'wa_price' | 'wa_marketing_price'>,
): WhatsAppCharge {
  const messages = sent.conversation + sent.notification
  const over = Math.max(0, messages - included)
  return {
    messages,
    included,
    over,
    marketing: sent.marketing,
    amount: round2(over * s.wa_price + sent.marketing * s.wa_marketing_price),
  }
}

export interface CountCharge {
  used: number
  included: number
  over: number
  /** Dopłata netto za miesiąc, zł */
  amount: number
}

/** Pytania do MiSKi, dokumenty, zdjęcia: sztuki ponad limit pakietu × cena sztuki. */
export function countCharge(used: number, included: number, price: number): CountCharge {
  const over = Math.max(0, used - included)
  return { used, included, over, amount: round2(over * price) }
}
