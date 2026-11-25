import type { TargetLanguage } from './core'

const LANG_NAME: Record<TargetLanguage, string> = { en: 'English', de: 'German (Deutsch)', ru: 'Russian (русский)' }

/** Prompt dla SI: krótkie napisy interfejsu programu księgowego. */
export function translationPrompt(lang: TargetLanguage, texts: string[]): string {
  return [
    `Translate these user-interface strings of MiSKA, a Polish accounting and invoicing web app, from Polish to ${LANG_NAME[lang]}.`,
    'Rules:',
    '- Keep the meaning and the tone (short, friendly, imperative for buttons).',
    '- Keep Polish legal and tax acronyms and system names unchanged: KSeF, JPK, JPK_V7, NIP, REGON, KRS, PESEL, ZUS, US, PIT, CIT, VAT, BDO, PKD, KPiR, MPP, GTU, PKWiU, CEIDG, NBP, MiSKA.',
    '- Polish tax form names (e.g. PIT-36, VAT-7, ZUS DRA) stay unchanged; you may add a short explanation only if the string is a full sentence.',
    '- Keep punctuation, quotes, numbers and placeholders exactly as in the source.',
    '- A string may be a fragment of a sentence; translate it as a fragment.',
    `Return ONLY a JSON array of ${texts.length} strings in the same order, no comments.`,
    '',
    JSON.stringify(texts),
  ].join('\n')
}

export function parseTranslations(raw: string, count: number): string[] | null {
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start < 0 || end <= start) return null
  try {
    const arr = JSON.parse(raw.slice(start, end + 1)) as unknown
    if (!Array.isArray(arr) || arr.length !== count) return null
    return arr.map(v => (typeof v === 'string' ? v.trim() : ''))
  } catch {
    return null
  }
}
