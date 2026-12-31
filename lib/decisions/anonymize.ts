import { personalDataHits } from '@/lib/si-msk/answer-quality-core'

/**
 * Kontrola anonimizacji wiedzy, która ma działać dla wielu firm (propozycja reguły ogólnej, przypadek referencyjny):
 * bez e-maili, telefonów, IBAN, NIP/PESEL i innych długich numerów, numerów dokumentów, nazw firm, kwot co do grosza
 * i dat konkretnych zdarzeń (RRRR-MM-DD). Progi i kwoty z ustaw w zaokrągleniu („100 000 zł”) są dozwolone.
 */
export const ANONYMIZE_LABEL: Record<string, string> = {
  email: 'adres e-mail',
  iban: 'numer rachunku',
  phone: 'numer telefonu',
  id_number: 'NIP, PESEL albo inny długi numer',
  doc_number: 'numer dokumentu',
  name: 'nazwa firmy lub kontrahenta',
  exact_amount: 'kwota co do grosza',
  event_date: 'data konkretnego zdarzenia (RRRR-MM-DD)',
}

export function anonymizationProblems(text: string, names: (string | null | undefined)[] = []): string[] {
  const t = String(text ?? '')
  const hits = new Set(personalDataHits(t, names))
  if (/\d[\d  ]*[.,]\d{2}\s?(?:грн|₴|uah|zł|zl|pln|eur|€)/iu.test(t)) hits.add('exact_amount')
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(t)) hits.add('event_date')
  return [...hits].map(h => ANONYMIZE_LABEL[h] ?? h)
}
