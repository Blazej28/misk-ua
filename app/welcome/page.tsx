import Image from 'next/image'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ArrowRight, Bot, FileText, MessageSquare, Shield, Sparkles, Users } from 'lucide-react'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { PERSONAL_PLANS, PLAN_INFO } from '@/lib/personal/plans'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'MiSKA – Moja Interaktywna Super Księgowa AI | program księgowy online',
  description:
    'Program księgowy online z asystentem AI: faktury i KSeF, dokumenty, księgowość, kadry i płace, kontakt z księgową przez WhatsApp. Tworzy V TASK sp. z o.o.',
}

export default function Home() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      {/* Header */}
      <header className="container mx-auto px-4 py-6">
        <nav className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative h-12 w-12 overflow-hidden rounded-lg">
              <Image
                src="/images/logo.png"
                alt="MiSKA – Moja Interaktywna Super Księgowa AI"
                fill
                className="object-cover"
              />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-foreground leading-tight">
                Moja Interaktywna
              </span>
              <span className="text-lg font-bold text-primary leading-tight">
                Super Księgowa
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/o-nas" className="text-sm font-medium text-muted-foreground hover:text-foreground">
              O nas
            </Link>
            <Button asChild>
              <Link href="/login">
                Zaloguj się
                <ArrowRight className="h-4 w-4 ml-2" />
              </Link>
            </Button>
          </div>
        </nav>
      </header>

      {/* Hero Section */}
      <main className="container mx-auto px-4 py-16 md:py-24">
        <div className="text-center max-w-4xl mx-auto">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 text-primary text-sm font-medium mb-6">
            <Sparkles className="h-4 w-4" />
            System księgowy z AI
          </div>
          <h1 className="text-4xl md:text-6xl font-bold tracking-tight text-foreground mb-6 text-balance">
            Nowoczesna księgowość dla Twojej firmy
          </h1>
          <p className="text-lg md:text-xl text-muted-foreground mb-8 max-w-2xl mx-auto text-pretty">
            Automatyzacja faktur, dokumentów i rozliczeń z pomocą AI. 
            Komunikacja przez WhatsApp. Pełna kontrola księgowej.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Button size="lg" asChild>
              <Link href="/register">
                Zarejestruj firmę
                <ArrowRight className="h-4 w-4 ml-2" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/login">Zaloguj się</Link>
            </Button>
          </div>
        </div>

        {/* Features */}
        <div className="grid md:grid-cols-3 gap-8 mt-20 max-w-5xl mx-auto">
          <div className="p-6 rounded-2xl bg-card border">
            <div className="p-3 rounded-lg bg-primary/10 w-fit mb-4">
              <Bot className="h-6 w-6 text-primary" />
            </div>
            <h3 className="font-semibold text-lg mb-2">AI rozpoznaje dokumenty</h3>
            <p className="text-muted-foreground text-sm">
              Automatyczne odczytywanie faktur, paragonów i dokumentów. 
              AI sugeruje, księgowa zatwierdza.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-card border">
            <div className="p-3 rounded-lg bg-secondary/10 w-fit mb-4">
              <MessageSquare className="h-6 w-6 text-secondary" />
            </div>
            <h3 className="font-semibold text-lg mb-2">WhatsApp AI</h3>
            <p className="text-muted-foreground text-sm">
              Wysyłaj dokumenty i pytaj o podatki przez WhatsApp. 
              AI odpowiada natychmiast.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-card border">
            <div className="p-3 rounded-lg bg-primary/10 w-fit mb-4">
              <Shield className="h-6 w-6 text-primary" />
            </div>
            <h3 className="font-semibold text-lg mb-2">Kontrola księgowej</h3>
            <p className="text-muted-foreground text-sm">
              AI nie księguje samodzielnie. Każda ważna czynność 
              wymaga zatwierdzenia księgowej.
            </p>
          </div>
        </div>

        {/* Additional Features */}
        <div className="grid md:grid-cols-2 gap-6 mt-12 max-w-4xl mx-auto">
          <div className="flex items-center gap-4 p-4 rounded-xl bg-muted/50">
            <FileText className="h-5 w-5 text-primary" />
            <span className="text-sm">Fakturowanie i rozliczenia miesięczne</span>
          </div>
          <div className="flex items-center gap-4 p-4 rounded-xl bg-muted/50">
            <Users className="h-5 w-5 text-primary" />
            <span className="text-sm">Uprawnienia dla wielu użytkowników i firm</span>
          </div>
        </div>
        {/* Co obejmuje program */}
        <section className="mt-20 max-w-5xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-bold text-center mb-8">Co obejmuje program</h2>
          <div className="grid gap-4 md:grid-cols-2 text-sm text-muted-foreground">
            <div className="p-5 rounded-xl border bg-card"><p className="font-semibold text-foreground mb-1">Faktury i KSeF</p>Wystawianie faktur do KSeF, korekty, proformy, faktury cykliczne. Codzienne pobieranie faktur sprzedaży i zakupu z KSeF dla biura.</div>
            <div className="p-5 rounded-xl border bg-card"><p className="font-semibold text-foreground mb-1">Dokumenty i bank</p>Zdjęcia paragonów, odczyt faktur i wyciągów przez AI, dopasowanie płatności do faktur, rejestry VAT i JPK_V7.</div>
            <div className="p-5 rounded-xl border bg-card"><p className="font-semibold text-foreground mb-1">Księgowość</p>KPiR, ryczałt i pełna księgowość: zaliczki PIT, ZUS, środki trwałe, zeznania roczne, CIT i zamknięcie roku.</div>
            <div className="p-5 rounded-xl border bg-card"><p className="font-semibold text-foreground mb-1">Kadry i płace</p>Pracownicy, umowy, listy płac ze składkami ZUS i zaliczkami PIT, PIT-11, dokumenty kadrowe.</div>
          </div>
        </section>

        {/* Cennik */}
        <section className="mt-20 max-w-5xl mx-auto" id="cennik">
          <h2 className="text-2xl md:text-3xl font-bold text-center mb-2">Cennik</h2>
          <p className="text-center text-muted-foreground mb-8 max-w-2xl mx-auto">
            Firmy i biura rachunkowe: cena ustalana indywidualnie, zależnie od liczby faktur, wiadomości WhatsApp i użycia AI, rozliczana miesięcznie.
            Zadzwoń: <a href="tel:+48731282923" className="text-primary hover:underline">731 282 923</a>. Konto prywatne (własny PIT), ceny brutto za rok:
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PERSONAL_PLANS.map(p => {
              const info = PLAN_INFO[p]
              return (
                <div key={p} className="p-5 rounded-2xl border bg-card flex flex-col gap-2">
                  <p className="font-semibold">{info.name}</p>
                  <p className="text-2xl font-bold">{info.price === 0 ? 'Bezpłatnie' : `${info.price} zł`}</p>
                  <ul className="text-sm text-muted-foreground list-disc pl-4 space-y-1">
                    {info.features.map(f => <li key={f}>{f}</li>)}
                  </ul>
                </div>
              )
            })}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="container mx-auto px-4 py-8 border-t mt-20">
        <p className="text-center text-sm text-muted-foreground">
          MiSKA – Moja Interaktywna Super Księgowa AI · Faktury, Księgowość, Kadry, Finanse, Automatyzacja
        </p>
        <p className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-center text-sm text-muted-foreground">
          <Link href="/o-nas" className="hover:underline">O nas – V TASK sp. z o.o.</Link>
          <Link href="/polityka-prywatnosci" className="hover:underline">Polityka prywatności</Link>
          <a href="tel:+48731282923" className="hover:underline">Pytania i wdrożenia: 731 282 923</a>
        </p>
      </footer>
      <VisitorChatWidget />
    </div>
  )
}
