'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { ErrorScreen } from '@/components/errors/error-screen'

/** Nieoczekiwany błąd ekranu: po polsku, z „Spróbuj ponownie” i kodem zdarzenia (digest) do zgłoszenia. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[misk] błąd ekranu', error.digest ?? '', error.message)
  }, [error])
  return (
    <ErrorScreen
      code="Błąd"
      title="Coś poszło nie tak"
      text="Ten ekran nie wczytał się poprawnie. Twoje dane są bezpieczne – nic nie zostało zapisane ani wysłane przez ten błąd. Spróbuj ponownie za chwilę."
      reference={error.digest}
      actions={
        <>
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Spróbuj ponownie
          </button>
          <Link
            href="/"
            className="inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-5 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Strona główna
          </Link>
        </>
      }
    />
  )
}
