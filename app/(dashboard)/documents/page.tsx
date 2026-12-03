import { redirect } from 'next/navigation'

/** Dawny ekran dokumentów na danych testowych — dokumenty firmy są w Dokumentach firmy. */
export default function Page() {
  redirect('/client/documents')
}
