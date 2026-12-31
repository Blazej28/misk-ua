import type { Metadata } from 'next'
import { ErrorScreen } from '@/components/errors/error-screen'

export const metadata: Metadata = { title: 'Nie znaleziono strony – MiSK', robots: { index: false } }

/** Polska strona 404 (wcześniej użytkownik dostawał angielski ekran Next.js). */
export default function NotFound() {
  return (
    <ErrorScreen
      code="404"
      title="Nie znaleźliśmy tej strony"
      text="Link mógł się zmienić albo strona nie jest dostępna na Twoim koncie. Wróć na pulpit i wybierz moduł z menu."
    />
  )
}
