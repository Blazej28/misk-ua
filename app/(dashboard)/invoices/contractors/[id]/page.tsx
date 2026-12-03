import { redirect } from 'next/navigation'

/** Dawna karta kontrahenta (dane testowe) — kontrahenci są teraz na liście z prawdziwych faktur. */
export default function ContractorRedirect() {
  redirect('/invoices/contractors')
}
