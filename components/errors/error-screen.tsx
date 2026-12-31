import Link from 'next/link'
import type { ReactNode } from 'react'
import { MiskLogo } from '@/components/brand/misk-logo'

/**
 * Wspólny ekran błędu i „nie znaleziono” w stylu MiSK (zamiast angielskiej strony Next.js „404 | This page could not be found”).
 * Bez danych użytkownika i bez szczegółów technicznych – tylko kod zdarzenia do zgłoszenia.
 */
export function ErrorScreen({
  code,
  title,
  text,
  actions,
  reference,
}: {
  code: string
  title: string
  text: string
  actions?: ReactNode
  reference?: string
}) {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md text-center">
        <MiskLogo className="mx-auto mb-8 w-40" />
        <p className="text-sm font-semibold tracking-widest text-primary">{code}</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{title}</h1>
        <p className="mt-3 text-base text-muted-foreground">{text}</p>
        <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          {actions ?? (
            <Link
              href="/"
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Przejdź na stronę główną
            </Link>
          )}
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          Potrzebujesz pomocy? Napisz na{' '}
          <a
            className="font-medium text-primary underline-offset-4 hover:underline"
            href="mailto:kontakt@mojasuperksiegowa.pl"
          >
            kontakt@mojasuperksiegowa.pl
          </a>
          {reference ? (
            <>
              {' '}
              i podaj kod zdarzenia <span className="font-mono text-foreground">{reference}</span>.
            </>
          ) : (
            '.'
          )}
        </p>
      </div>
    </main>
  )
}
