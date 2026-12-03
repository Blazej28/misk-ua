import { redirect } from 'next/navigation'

/** Dawna lista towarów (dane testowe) — stany są w Magazynie z faktur zakupu. */
export default function Page() {
  redirect('/invoices/warehouse')
}
