import { redirect } from 'next/navigation'

/** Dawny podgląd faktury na danych testowych — faktury otwiera się z listy Faktury (/invoices/sales/…). */
export default function Page() {
  redirect('/invoices')
}
