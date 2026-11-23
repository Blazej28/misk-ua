import { redirect } from 'next/navigation'

/** /invoices/sales nie ma własnej listy — bez tej strony adres trafiał do /invoices/[id] jako faktura „sales”. */
export default function SalesInvoicesIndex() {
  redirect('/invoices?tab=sales')
}
