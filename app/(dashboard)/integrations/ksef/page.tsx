'use client'

import { KSEF_GRANT_TARGET } from '@/lib/ksef/grant-target'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ArrowLeft, MessageCircle, Mail, SlidersHorizontal, History } from 'lucide-react'
import { useEffect, useState } from 'react'
import { InvoiceImportModal } from '@/components/ksef/invoice-import-modal'
import { OPEN_MODAL_EVENT } from '@/lib/ksef/bulk-import-store'
import { importSelectedKsefInvoices } from '@/lib/ksef/import-selected-client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { KsefStatusCard } from '@/components/ksef/ksef-status-card'
import { KsefAccessCard } from '@/components/ksef/ksef-access-card'
import { KsefPermissionsCard } from '@/components/ksef/ksef-permissions-card'
import { goBackInApp } from '@/lib/nav-back'

export default function KsefIntegrationPage() {
  const { activeCompany } = useApp()
  const router = useRouter()
  const [importOpen, setImportOpen] = useState(false)
  // /integrations/ksef?import=1 (np. zaraz po pierwszym połączeniu z KSeF) od razu otwiera import faktur
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('import') === '1') setImportOpen(true)
  }, [])
  // Kliknięcie wskaźnika „Pobieranie z KSeF” na dole ekranu, gdy już jesteśmy na tej stronie
  useEffect(() => {
    const onOpen = () => setImportOpen(true)
    window.addEventListener(OPEN_MODAL_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_MODAL_EVENT, onOpen)
  }, [])

  const importSelected = (invoices: any[]) => importSelectedKsefInvoices(activeCompany?.id, invoices)

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          aria-label="Wstecz"
          variant="ghost"
          size="icon"
          onClick={() => goBackInApp('/integrations', router.push)}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold">Integracja KSeF</h1>
          <p className="text-sm text-muted-foreground">Krajowy System e-Faktur</p>
        </div>
      </div>

      {/* Status card with active company */}
      <div data-tour="ksef-status">
        <KsefStatusCard companyId={activeCompany?.id} companyName={activeCompany?.name} nip={activeCompany?.nip} />
      </div>

      {/* Kto ma jaki dostęp: token firmy, certyfikat księgowej, dotychczasowe połączenie */}
      <div data-tour="ksef-access">
        <KsefAccessCard companyId={activeCompany?.id} companyName={activeCompany?.name} nip={activeCompany?.nip} />
      </div>

      {/* Uprawnienia w KSeF i w MiSK (właściciel / administrator) */}
      <KsefPermissionsCard companyId={activeCompany?.id} companyName={activeCompany?.name} nip={activeCompany?.nip} />

      {/* Które faktury pobierać i od kiedy (kreator, krok 3); razem z importem – jeden krok samouczka */}
      <div data-tour="ksef-import" className="space-y-4">
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-medium">Zakres pobierania faktur</p>
              <p className="text-sm text-muted-foreground">
                Typy faktur (sprzedażowe, zakupowe, podmiotu innego, podmiotu upoważnionego) i data startu pobierania.
              </p>
            </div>
            <Button asChild variant="outline">
              <Link href="/integrations/ksef/wizard">
                <SlidersHorizontal className="mr-2 h-4 w-4" />
                Ustaw zakres pobierania
              </Link>
            </Button>
          </CardContent>
        </Card>

        {/* Import okresu i całej historii (z list faktur „Pobierz z KSeF” pobiera tylko nowe) */}
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-medium">Import faktur z KSeF</p>
              <p className="text-sm text-muted-foreground">
                Pobierz wybrany okres albo całą historię od 1.02.2026, podejrzyj i wybierz faktury. Nowe faktury
                pobierają się same, a w Fakturach służy do tego „Pobierz z KSeF”.
              </p>
            </div>
            <Button variant="outline" onClick={() => setImportOpen(true)} disabled={!activeCompany?.id}>
              <History className="mr-2 h-4 w-4" />
              Importuj faktury
            </Button>
          </CardContent>
        </Card>
      </div>
      <InvoiceImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImport={importSelected}
        companyId={activeCompany?.id}
        companyName={activeCompany?.name}
      />

      {/* Jak połączyć firmę z KSeF – własny token firmy, bez uprawnień dla MiSK */}
      <Card data-tour="ksef-howto">
        <CardHeader>
          <CardTitle>Jak połączyć firmę z KSeF?</CardTitle>
          <CardDescription>
            Każda firma łączy się sama, własnym tokenem KSeF. MiSK nie dostaje w KSeF żadnych uprawnień.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
            <h4 className="mb-2 font-semibold">Sposób 1 (najprościej): „Połącz z KSeF”</h4>
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                W karcie „Status połączenia z KSeF” powyżej kliknij <strong>„Połącz z KSeF”</strong> (albo wyślij
                klientowi link do połączenia).
              </li>
              <li>Zaloguj się do KSeF: Profil Zaufany (podpisany plik), token KSeF albo certyfikat KSeF firmy.</li>
              <li>
                Aplikacja sama tworzy w KSeF <strong>token Twojej firmy</strong> (przeglądanie i wystawianie faktur;
                ważność widać w kolumnie „Ważny do”) i zapisuje go zaszyfrowany. Przy logowaniu certyfikatem KSeF
                zapisujemy sam certyfikat – działa do końca jego ważności.
              </li>
              <li>
                Gotowe: faktury pobierają się i wysyłają na ten token. Ważność tokena widać w tabeli „Kto ma jaki dostęp
                do KSeF”.
              </li>
            </ol>
          </div>
          <div className="rounded-lg border p-4 text-sm">
            <h4 className="mb-2 font-semibold">Sposób 2: token wygenerowany samodzielnie</h4>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>
                Zaloguj się do{' '}
                <a
                  href="https://ap.ksef.mf.gov.pl/web/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium underline"
                >
                  Aplikacji Podatnika KSeF
                </a>{' '}
                w kontekście NIP firmy.
              </li>
              <li>
                Wejdź w <strong>„Tokeny” → „Generuj token”</strong> i zaznacz: przeglądanie faktur oraz wystawianie
                faktur.
              </li>
              <li>
                Skopiuj token (KSeF pokazuje go tylko raz) i wklej go w tabeli „Kto ma jaki dostęp do KSeF” →{' '}
                <strong>„Wklej token KSeF”</strong>.
              </li>
            </ol>
          </div>
          <div className="rounded-lg border p-4 text-sm">
            <h4 className="mb-2 font-semibold">Księgowa z własnym certyfikatem</h4>
            <p className="text-muted-foreground">
              Księgowa może wgrać swój certyfikat KSeF w tabeli „Kto ma jaki dostęp do KSeF”. Pobiera nim faktury firm,
              które w KSeF dały uprawnienie jej lub jej biuru. Wysyła nim tylko wtedy, gdy kliknie sama. Klient, który
              chce wysyłać faktury sam, potrzebuje własnego tokena.
            </p>
          </div>
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <h4 className="mb-2 font-semibold">
              Stare uprawnienie dla {KSEF_GRANT_TARGET.office} / {KSEF_GRANT_TARGET.name}
            </h4>
            <p>
              Do 3.12.2026 firmy nadawały w KSeF uprawnienie osobie {KSEF_GRANT_TARGET.name} (MiSK). Ten sposób jest
              wyłączony. „Połącz z KSeF” usuwa takie uprawnienie sam. Jeśli nadano je ręcznie, usuń je w{' '}
              <a
                href="https://ap.ksef.mf.gov.pl/web/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium underline"
              >
                Aplikacji Podatnika KSeF
              </a>
              : <strong>„Uprawnienia” → „Zarządzaj uprawnieniami”</strong> → wiersz z tą osobą →{' '}
              <strong>„Odbierz uprawnienia”</strong>.
            </p>
          </div>
          <div className="border border-red-200 bg-red-50 rounded-lg p-4">
            <h4 className="font-semibold text-red-900 mb-2">Nie działa? Sprawdź najczęstsze błędy</h4>
            <ul className="list-disc list-inside space-y-1 text-sm text-red-900">
              <li>
                Token wygenerowano w kontekście <strong>NIP firmy</strong>, a nie z prywatnego konta (PESEL) ani z innej
                działalności wspólnika.
              </li>
              <li>
                Spółki (jawne, z o.o. itd.) logują się do KSeF dopiero po złożeniu w urzędzie skarbowym formularza{' '}
                <strong>ZAW-FA</strong> albo pieczęcią kwalifikowaną spółki.
              </li>
              <li>
                Token ma zaznaczone <strong>przeglądanie faktur</strong> (bez niego nie pobierzemy faktur), a do wysyłki
                także <strong>wystawianie faktur</strong>.
              </li>
              <li>
                Token pochodzi z portalu produkcyjnego <strong>ap.ksef.mf.gov.pl</strong>, a nie z wersji testowej lub
                demo, i nie wygasł.
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>

      {/* Section 3: Help & Support */}
      <Card className="border-amber-200 bg-amber-50">
        <CardHeader className="bg-white border-b">
          <CardTitle>Potrzebujesz pomocy?</CardTitle>
          <CardDescription>Masz pytania dotyczące integracji KSeF?</CardDescription>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="text-center space-y-6">
            <p className="text-sm text-gray-700">
              Skontaktuj się bezpośrednio ze swoją księgową. Odpowie na wszystkie Twoje pytania i pomoże w konfiguracji
              integracji KSeF.
            </p>

            <div className="flex flex-col gap-3">
              <Button asChild className="w-full bg-blue-600 hover:bg-blue-700">
                <a href="https://wa.me/" target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-4 w-4 mr-2" />
                  Napisz na WhatsApp
                </a>
              </Button>
              <Button asChild className="w-full bg-green-700 hover:bg-green-800">
                <a href="/client/messages" className="flex items-center justify-center">
                  <Mail className="h-4 w-4 mr-2" />
                  Otwórz chat
                </a>
              </Button>
            </div>

            <p className="text-xs text-gray-600">Średni czas odpowiedzi: poniżej 2 godzin</p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
