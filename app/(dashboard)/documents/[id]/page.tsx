import { redirect } from 'next/navigation'

/** Dawny podgląd dokumentu (dane testowe) — dokumenty firmy są w Dokumentach firmy. */
export default function Page() {
  redirect('/client/documents')
}
