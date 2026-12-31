import { redirect } from 'next/navigation'

/** Dawny adres listy braków – od 16.12.2026 Lista braków jest pod /braki. */
export default function Page() {
  redirect('/braki')
}
