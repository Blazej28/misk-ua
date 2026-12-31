import { APP_LOCALE } from '@/lib/country'
import Link from 'next/link'

/** Wspólny układ stron prawnych: regulamin, umowa powierzenia (polityka prywatności ma własny). */
export function LegalPage({ title, version, children }: { title: string; version: string; children: React.ReactNode }) {
  const versionDate = new Date(version).toLocaleDateString(APP_LOCALE, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
  return (
    <main className="min-h-screen bg-background px-4 py-10">
      <article className="mx-auto max-w-3xl space-y-8">
        <header className="space-y-2">
          <p className="flex flex-wrap gap-4 text-sm">
            <Link href="/" className="text-primary hover:underline">
              ← Wróć do aplikacji
            </Link>
            <Link href="/regulamin" className="text-primary hover:underline">
              Regulamin
            </Link>
            <Link href="/polityka-prywatnosci" className="text-primary hover:underline">
              Polityka prywatności
            </Link>
            <Link href="/umowa-powierzenia" className="text-primary hover:underline">
              Umowa powierzenia
            </Link>
          </p>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground">Wersja z {versionDate}</p>
        </header>
        {children}
      </article>
    </main>
  )
}

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  )
}
