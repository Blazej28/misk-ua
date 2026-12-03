import { redirect } from 'next/navigation'

/** Dawny ekran podatków na danych testowych — podatki i ZUS firmy są w Zobowiązaniach podatkowych. */
export default function Page() {
  redirect('/tax-obligations')
}
