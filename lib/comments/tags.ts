/**
 * Gotowe typy opisu operacji bankowej (Rachunki firmy → historia rachunku → „Opisz dla księgowej”).
 * Klient wybiera typ jednym kliknięciem, a księgowa od razu widzi, czym jest operacja.
 * Plik krajowy: etykiety i podpowiedzi w języku wersji (kody `value` są wspólne dla PL/SK/UA).
 */
export interface CommentTagDef {
  value: string
  label: string
  /** Podpowiedź do pola opisu po wybraniu typu. */
  hint: string
}

export const BANK_TX_TAGS: CommentTagDef[] = [
  {
    value: 'refund',
    label: 'Zwrot',
    hint: 'np. zwrot błędnie wysłanej płatności od dostawcy, zwrot za fakturę…',
  },
  {
    value: 'wrong_payment',
    label: 'Błędna płatność',
    hint: 'np. przelew wysłany dwa razy albo na zły rachunek – do zwrotu',
  },
  {
    value: 'private',
    label: 'Prywatne',
    hint: 'np. wydatek prywatny opłacony z rachunku firmy',
  },
  {
    value: 'deposit',
    label: 'Kaucja / depozyt',
    hint: 'np. kaucja za najem, wadium w przetargu',
  },
  {
    value: 'bank_fee',
    label: 'Opłata bankowa',
    hint: 'np. prowizja, opłata za kartę lub prowadzenie rachunku',
  },
  {
    value: 'question',
    label: 'Pytanie do księgowej',
    hint: 'Napisz, czego nie wiesz o tej operacji',
  },
  { value: 'other', label: 'Inne', hint: 'Opisz, czego dotyczy operacja' },
]

export const BANK_TX_TAG_VALUES = BANK_TX_TAGS.map(t => t.value)

export function bankTxTagLabel(v: string | null | undefined): string | null {
  return (v && BANK_TX_TAGS.find(t => t.value === v)?.label) || null
}

export const TX_NOTE_TEXTS = {
  button: 'Opisz dla księgowej',
  buttonMore: 'Opis',
  dialogTitle: 'Opis operacji dla księgowej',
  dialogHelp:
    'Wybierz typ i dopisz kilka słów. Księgowa zobaczy opis przy tej operacji, w Wyciągach bankowych i dostanie powiadomienie. Kolejne komentarze tworzą historię.',
  typeLabel: 'Typ operacji',
} as const
