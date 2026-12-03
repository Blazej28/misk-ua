import { redirect } from 'next/navigation'

/** Dawny ekran brakujących dokumentów (dane testowe) — braki pokazuje Rozliczenie miesiąca. */
export default function Page() {
  redirect('/rozliczenie')
}
