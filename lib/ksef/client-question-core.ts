import { APP_LOCALE } from '@/lib/country'

/** Treść wiadomości „Nie znam tej faktury → zapytaj klienta” (Wiadomości + e-mail do właściciela firmy). */
export interface QuestionInvoice {
  invoice_number: string | null
  seller_name: string | null
  seller_nip: string | null
  gross_amount: number
  currency: string
  issue_date: string | null
}

export const KSEF_QUESTION_DEFAULT = 'Co to za faktura i co mam z nią zrobić?'

function money(v: number, currency: string) {
  return `${v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency || 'PLN'}`
}

function datePl(d: string | null) {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return '—'
  const [y, m, day] = d.slice(0, 10).split('-')
  return `${day}.${m}.${y}`
}

export function ksefQuestionMessage(inv: QuestionInvoice, question: string): { subject: string; body: string } {
  const nr = inv.invoice_number?.trim() || 'bez numeru'
  const seller = inv.seller_name?.trim() || 'nieznany sprzedawca'
  const subject = `Pytanie o fakturę z KSeF ${nr} (${seller})`.slice(0, 200)
  const body = [
    'Dzień dobry,',
    '',
    'w KSeF pojawiła się faktura zakupowa na Państwa firmę, której nie umiem przypisać:',
    '',
    `Sprzedawca: ${seller}${inv.seller_nip ? ` (NIP ${inv.seller_nip})` : ''}`,
    `Numer faktury: ${nr}`,
    `Data wystawienia: ${datePl(inv.issue_date)}`,
    `Kwota brutto: ${money(inv.gross_amount, inv.currency)}`,
    '',
    `Pytanie: ${question}`,
    '',
    'Proszę odpowiedzieć na Panelu klienta w czerwonej karcie „Księgowa pyta o fakturę z KSeF”: przycisk „To nasz zakup” albo „Odrzuć dokument” (gdy to nie Wasz zakup), z krótkim opisem.',
  ].join('\n')
  return { subject, body }
}
