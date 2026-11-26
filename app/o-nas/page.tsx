import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, Building2, ExternalLink, Phone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { COMPANY, companyRegistryLines } from '@/lib/company/info'

export const metadata: Metadata = {
  title: 'O nas – V TASK sp. z o.o. | Moja Super Księgowa',
  description:
    'MiSKA tworzy V TASK sp. z o.o., polski software house: aplikacje webowe i mobilne, eCommerce, systemy CRM i rozwiązania AI. Kontakt w sprawie pytań i wdrożeń: 731 282 923.',
}

export const dynamic = 'force-static'

const SERVICES = [
  'aplikacje webowe: platformy, portale klienta, panele administracyjne i narzędzia wewnętrzne',
  'aplikacje mobilne na iOS i Android',
  'sklepy eCommerce z integracją płatności, magazynu i kurierów',
  'strony internetowe',
  'systemy CRM dopasowane do sprzedaży',
  'rozwiązania AI: odczyt faktur i umów, chatboty na danych firmy, klasyfikacja zgłoszeń, automatyczne raporty',
  'utrzymanie i modernizacja istniejących systemów',
]

export default function AboutPage() {
  const registry = companyRegistryLines()
  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      <header className="container mx-auto px-4 py-6">
        <nav className="flex items-center justify-between gap-4">
          <Link href="/welcome" className="flex items-center gap-3">
            <div className="relative h-12 w-12 overflow-hidden rounded-lg">
              <Image src="/images/logo.png" alt="MiSKA – Moja Interaktywna Super Księgowa AI" fill className="object-cover" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-semibold leading-tight text-foreground">Moja Interaktywna</span>
              <span className="text-lg font-bold leading-tight text-primary">Super Księgowa</span>
            </div>
          </Link>
          <Button asChild>
            <Link href="/login">
              Zaloguj się
              <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        </nav>
      </header>

      <main className="container mx-auto max-w-3xl space-y-10 px-4 py-10 md:py-16">
        <section className="space-y-4">
          <p className="text-sm font-medium uppercase tracking-wide text-primary">O nas</p>
          <h1 className="text-3xl font-bold tracking-tight md:text-5xl">{COMPANY.name}</h1>
          <p className="text-lg leading-relaxed text-muted-foreground">
            Program MiSKA (Moja Interaktywna Super Księgowa AI) tworzy i rozwija {COMPANY.name}, polski software house
            realizujący projekty w całej Europie. Budujemy aplikacje webowe i mobilne, sklepy internetowe, systemy CRM
            i rozwiązania oparte na sztucznej inteligencji.
          </p>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <a
            href={COMPANY.phoneHref}
            className="flex items-start gap-4 rounded-2xl border bg-card p-5 transition hover:border-primary"
          >
            <div className="rounded-lg bg-primary/10 p-3">
              <Phone className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Pytania i wdrożenia</p>
              <p className="text-xl font-semibold">{COMPANY.phone}</p>
            </div>
          </a>
          <a
            href={COMPANY.appUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start gap-4 rounded-2xl border bg-card p-5 transition hover:border-primary"
          >
            <div className="rounded-lg bg-primary/10 p-3">
              <ExternalLink className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Nasza aplikacja</p>
              <p className="text-xl font-semibold">{COMPANY.appLabel}</p>
            </div>
          </a>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Czym się zajmujemy</h2>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {SERVICES.map(s => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <p className="text-muted-foreground">
            Naszym własnym produktem jest też{' '}
            <a href={COMPANY.appUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
              vtask
            </a>
            : marketplace pracy tymczasowej, który łączy firmy szukające ludzi do pracy na dziś z osobami gotowymi ją
            podjąć (oferty na mapie, aplikowanie jednym kliknięciem, czat z firmą).
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Zarząd</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {COMPANY.board.map(m => (
              <li key={m.name} className="rounded-xl border bg-card p-4">
                <p className="font-semibold">{m.name}</p>
                <p className="text-sm text-muted-foreground">{m.role}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <Building2 className="h-5 w-5 text-primary" />
            Dane firmy
          </h2>
          <div className="rounded-xl border bg-card p-4 text-sm leading-relaxed">
            <p className="font-semibold">{COMPANY.name}</p>
            {registry.map(l => (
              <p key={l} className="text-muted-foreground">{l}</p>
            ))}
            <p className="text-muted-foreground">
              Telefon: <a href={COMPANY.phoneHref} className="text-primary hover:underline">{COMPANY.phone}</a>
            </p>
            <p className="text-muted-foreground">
              Strona:{' '}
              <a href={COMPANY.appUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                {COMPANY.appLabel}
              </a>
            </p>
          </div>
        </section>
      </main>

      <SiteFooter />
      <VisitorChatWidget />
    </div>
  )
}

function SiteFooter() {
  return (
    <footer className="container mx-auto mt-10 border-t px-4 py-8">
      <div className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
        <p>MiSKA – Moja Interaktywna Super Księgowa AI · {COMPANY.name}</p>
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          <Link href="/welcome" className="hover:underline">Strona główna</Link>
          <Link href="/polityka-prywatnosci" className="hover:underline">Polityka prywatności</Link>
          <Link href="/login" className="hover:underline">Zaloguj się</Link>
        </p>
      </div>
    </footer>
  )
}
