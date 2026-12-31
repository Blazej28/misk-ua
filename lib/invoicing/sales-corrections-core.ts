import { APP_LOCALE } from '@/lib/country'
/** Частина без сервера: коригування продажу поза застосунком (див. sales-corrections.ts). */

const round2 = (n: number) => Math.round(n * 100) / 100

/** Część bez serwera: korekty sprzedaży spoza aplikacji (patrz sales-corrections.ts). */

/** Notatka wpłaty-kompensaty z korekty – klucz, żeby tej samej korekty nie liczyć dwa razy. */
export const correctionPaymentNote = (correctionNumber: string) =>
  `Коригування ${correctionNumber.trim()}`.slice(0, 500)
/** Тексти, що зберігаються при коригуванні з файлу (примітка рахунку). */
export const CORRECTION_TEXTS = {
  reason: (r: string) => `Причина коригування: ${r}`,
  fromFile: 'З файлу в «Мої документи»',
  saveFailed: (nr: string, e: string) =>
    `✅ Додано: коригування${nr} (файл у «Мої документи»). Не вдалося зберегти його як коригування: ${e}`,
  noNumber: 'Не вдалося прочитати номер коригування',
}

const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase()

/** Ten sam numer faktury (bez spacji i wielkości liter). */
export const sameNumber = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && norm(a) === norm(b)

const plMoney = (n: number) =>
  `${Math.abs(n).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
/** На скільки зменшити суму до оплати первинного рахунку (null = нічого). */
export function correctionDelta(
  original: { gross: number; paid_amount: number },
  correctionGross: number,
): number | null {
  if (!(correctionGross < 0) || !(original.gross > 0)) return null
  const remaining = round2(Math.max(0, original.gross - original.paid_amount))
  if (remaining <= 0.005) return null
  return round2(Math.min(remaining, Math.abs(correctionGross)))
}

/** Номер первинного рахунку з XML FA (NrFaKorygowanej / NrKSeFFaKorygowanej). */
export function correctedRef(xml: string | null | undefined): { number: string | null; ksef: string | null } | null {
  if (!xml) return null
  const pick = (tag: string) =>
    xml.match(new RegExp(`<(?:\\w+:)?${tag}>\\s*([^<]+?)\\s*</(?:\\w+:)?${tag}>`))?.[1] ?? null
  const number = pick('NrFaKorygowanej')
  const ksef = pick('NrKSeFFaKorygowanej')
  return number || ksef ? { number, ksef } : null
}

const money = (n: number) =>
  `${Math.abs(n).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`

/** Komunikat dla użytkownika po wgraniu pliku korekty (dokument, WhatsApp). */
export function fileCorrectionMessage(r: {
  number: string | null
  correctedNumber: string | null
  originalNumber: string | null
  reduced: number
}): string {
  const nr = r.number ? ` ${r.number}` : ''
  if (!r.correctedNumber)
    return `Коригування${nr} – збережено в Рахунки → Продаж як коригування (позначка «імпорт»). Не вдалося прочитати номер первинного рахунку.`
  if (!r.originalNumber)
    return `Коригування${nr} до рахунку ${r.correctedNumber} – збережено в Рахунки → Продаж як коригування. Рахунку ${r.correctedNumber} ще немає в застосунку: перенесіть його через Імпорт, і коригування з’єднається само.`
  return `Коригування${nr} до рахунку ${r.originalNumber} – збережено в Рахунки → Продаж як коригування${r.reduced > 0 ? `; суму до оплати рахунку ${r.originalNumber} зменшено на ${money(r.reduced)}` : ''}.`
}
