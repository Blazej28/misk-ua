import { redirect } from 'next/navigation'

/** Dawne „Produkty i usługi”: teraz jeden cennik w bazie (towary magazynowe są w Magazynie). */
export default function ProductsRedirect() {
  redirect('/invoices/price-list')
}
