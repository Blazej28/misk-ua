import type { TargetLanguage } from './core'

const LANG_NAME: Record<TargetLanguage, string> = {
  en: 'English',
  de: 'German (Deutsch)',
  ru: 'Russian (русский)',
  uk: 'Ukrainian (українська)',
}

const RULES = (lang: TargetLanguage) => [
  `You translate the user interface of MiSKA, a Polish web app for accounting offices and their business clients (invoices, KSeF e-invoicing, taxes, HR and payroll), from Polish to ${LANG_NAME[lang]}.`,
  'Rules:',
  '- Natural, professional UI language: buttons and menu items short and imperative, messages friendly and clear. Translate EVERY Polish word; no Polish may remain except the names below.',
  '- Keep these Polish names and acronyms unchanged: KSeF, JPK, JPK_V7, NIP, REGON, KRS, PESEL, ZUS, PIT, CIT, VAT, BDO, PKD, KPiR, MPP, GTU, PKWiU, CEIDG, NBP, PFRON, MiSKA, Super Księgowa, Fachowcy. The product name „Moja Interaktywna Super Księgowa” (also with „AI”) is a brand: never translate any word of it. Tax form codes (PIT-36, PIT-11, VAT-7, ZUS DRA, IFT-2R…) stay unchanged.',
  '- Keep {n} placeholders, numbers, e-mail addresses, URLs, quotes and the end punctuation exactly as in the source.',
  '- Use the formal form of address (EN: you; DE: Sie; RU: вы; UK: ви).',
  '- Accounting terms: faktura = invoice / Rechnung / счёт-фактура (short: счёт); korekta = correction / Korrektur / корректировка; kontrahent = contractor (EN), Geschäftspartner (DE), контрагент (RU); biuro rachunkowe = accounting office / Steuerbüro / бухгалтерское бюро; księgowa = accountant / Buchhalterin / бухгалтер; zaliczka = advance payment / Anzahlung / аванс; termin płatności = payment due date / Zahlungsfrist / срок оплаты; wyciąg bankowy = bank statement / Kontoauszug / банковская выписка; kadry i płace = HR and payroll / Personal und Lohn / кадры и зарплата.',
  '- Ukrainian (UK) terms: faktura = рахунок-фактура (short: рахунок); korekta = коригування; kontrahent = контрагент; biuro rachunkowe = бухгалтерське бюро; księgowa = бухгалтер; zaliczka = аванс; termin płatności = термін оплати; wyciąg bankowy = банківська виписка; kadry i płace = кадри та зарплата. Write real Ukrainian (і, ї, є, ґ), never Russian.',
]

/** Prompt dla SI: pojedyncze napisy interfejsu. */
export function translationPrompt(lang: TargetLanguage, texts: string[]): string {
  return [
    ...RULES(lang),
    '- A string may be a fragment of a longer sentence; then translate it as a matching fragment.',
    `Return ONLY a JSON array of ${texts.length} strings in the same order, no comments.`,
    '',
    JSON.stringify(texts),
  ].join('\n')
}

/** Prompt dla SI: zdania pokazywane w kawałkach (np. przez <br/> albo pogrubienie). */
export function groupPrompt(lang: TargetLanguage, groups: { sentence: string; keys: string[] }[]): string {
  return [
    ...RULES(lang),
    '- Each item is one sentence shown on screen in separate parts ("{…}" marks a value or link inserted between parts, " / " a line break).',
    '  Translate the parts so that, shown in the same order, they read as one natural sentence in the target language. Reorder words between parts if needed, but every part needs a non-empty translation.',
    `Return ONLY a JSON array of ${groups.length} arrays; array i has exactly as many strings as item i has parts, in the same order.`,
    '',
    JSON.stringify(groups.map(g => ({ sentence: g.sentence, parts: g.keys }))),
  ].join('\n')
}

function jsonArray(raw: string): unknown[] | null {
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start < 0 || end <= start) return null
  try {
    const arr = JSON.parse(raw.slice(start, end + 1)) as unknown
    return Array.isArray(arr) ? arr : null
  } catch {
    return null
  }
}

export function parseTranslations(raw: string, count: number): string[] | null {
  const arr = jsonArray(raw)
  if (!arr || arr.length !== count) return null
  return arr.map(v => (typeof v === 'string' ? v.trim() : ''))
}

export function parseGroupTranslations(raw: string, sizes: number[]): (string[] | null)[] | null {
  const arr = jsonArray(raw)
  if (!arr || arr.length !== sizes.length) return null
  return arr.map((v, i) =>
    Array.isArray(v) && v.length === sizes[i] && v.every(x => typeof x === 'string' && x.trim())
      ? (v as string[]).map(x => x.trim())
      : null,
  )
}

/** Ślady polskiego w tłumaczeniu (do automatycznej kontroli jakości). */
const KEEP = /KSeF|Super Księgowa|Księgowa|MiSKA|Fachowcy|PKWiU|KPiR/g
export function looksUntranslated(source: string, text: string, lang: TargetLanguage): boolean {
  const t = text.replace(KEEP, '')
  if (/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(t)) return true
  if (
    (lang === 'ru' || lang === 'uk') &&
    /\p{L}{4,}/u.test(source.replace(KEEP, '')) &&
    !/[а-яёіїєґ]/i.test(t) &&
    /[a-ząćęłńóśźż]{4,}/i.test(t)
  )
    return true
  // Ukraiński nie może wyjść po rosyjsku (litery ы, э, ъ, ё są tylko w rosyjskim)
  if (lang === 'uk' && /[ыэъё]/i.test(t)) return true
  // Dłuższe zdanie zostawione bez zmian
  if (source.length > 25 && text === source) return true
  return false
}
