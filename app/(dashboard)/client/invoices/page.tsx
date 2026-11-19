import { redirect } from 'next/navigation'

/** Stara strona „Moje faktury” — faktury są teraz w jednym miejscu: /invoices. */
export default function ClientInvoicesRedirect() {
  redirect('/invoices')
}
