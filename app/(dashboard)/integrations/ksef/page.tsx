'use client'

import { KSEF_ENTITY_ACTIVE, KSEF_ENTITY_TARGET, KSEF_GRANT_TARGET } from '@/lib/ksef/grant-target'
import { useGrantPesel } from '@/components/ksef/use-grant-pesel'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ArrowLeft, MessageCircle, Mail, SlidersHorizontal, History } from 'lucide-react'
import { useEffect, useState } from 'react'
import { InvoiceImportModal } from '@/components/ksef/invoice-import-modal'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { KsefStatusCard } from '@/components/ksef/ksef-status-card'
import { KsefAccessCard } from '@/components/ksef/ksef-access-card'
import Image from 'next/image'

export default function KsefIntegrationPage() {
  const grantPesel = useGrantPesel() ?? '…'
  const { activeCompany } = useApp()
  const router = useRouter()
  const [importOpen, setImportOpen] = useState(false)
  // /integrations/ksef?import=1 (np. zaraz po pierwszym połączeniu z KSeF) od razu otwiera import faktur
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('import') === '1') setImportOpen(true)
  }, [])

  /** „Podejrzyj i wybierz faktury” → „Importuj”: zapis wybranych faktur. */
  const importSelected = async (invoices: any[]) => {
    const response = await fetch('/api/ksef/invoices/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyId: activeCompany?.id,
        selectedInvoices: invoices.map(inv => ({
          ksefNumber: inv.ksefNumber,
          invoiceNumber: inv.invoiceNumber,
          sellerNip: inv.sellerNip,
          sellerName: inv.sellerName,
          buyerNip: inv.buyerNip,
          buyerName: inv.buyerName,
          netAmount: inv.netAmount,
          vatAmount: inv.vatAmount,
          grossAmount: inv.grossAmount,
          currency: inv.currency,
          invoiceType: inv.invoiceType,
          subjectType: inv.subject_type,
          issueDate: inv.issueDate,
          invoicingDate: inv.invoicingDate,
        })),
      }),
    })
    if (!response.ok) throw new Error('Import failed')
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => router.back()}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold">Integracja KSeF</h1>
          <p className="text-muted-foreground">Krajowy System e-Faktur - Podręcznik konfiguracji</p>
        </div>
      </div>

      {/* Status card with active company */}
      <KsefStatusCard companyId={activeCompany?.id} />

      {/* Kto ma jaki dostęp: token firmy, certyfikat księgowej, dotychczasowe połączenie */}
      <KsefAccessCard companyId={activeCompany?.id} />

      {/* Które faktury pobierać i od kiedy (kreator, krok 3) */}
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
              Pobierz wybrany okres albo całą historię od 1.02.2026, podejrzyj i wybierz faktury. Nowe faktury pobierają się same, a w Fakturach służy do tego „Pobierz z KSeF”.
            </p>
          </div>
          <Button variant="outline" onClick={() => setImportOpen(true)} disabled={!activeCompany?.id}>
            <History className="mr-2 h-4 w-4" />
            Importuj faktury
          </Button>
        </CardContent>
      </Card>
      <InvoiceImportModal open={importOpen} onOpenChange={setImportOpen} onImport={importSelected} companyId={activeCompany?.id} />

      {/* Section 1: How to Grant Permissions */}
      <Card>
        <CardHeader>
          <CardTitle>Jak nadać uprawnienia aplikacji?</CardTitle>
          <CardDescription>Instrukcja krok po kroku dla portalu KSeF</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Steps */}
          <div className="bg-gradient-to-br from-blue-50 to-blue-100 border border-blue-200 rounded-lg p-4">
            <h4 className="font-semibold text-blue-900 mb-3">Kroki do wykonania:</h4>
            <ol className="space-y-2 text-sm text-blue-900">
              <li><strong>1.</strong> Zaloguj się do <a href="https://ap.ksef.mf.gov.pl/web/" target="_blank" rel="noopener noreferrer" className="text-blue-600 font-semibold hover:underline">portalu KSeF</a></li>
              <li><strong>2.</strong> Z menu lewego wybierz sekcję <strong>Uprawnienia</strong></li>
              <li><strong>3.</strong> Kliknij przycisk <strong>"Nadaj uprawnienie"</strong></li>
              <li><strong>4.</strong> Uzupełnij formularz zgodnie z przewodnikiem poniżej</li>
              <li><strong>5.</strong> Zaznacz wymagane uprawnienia (wystawiania i przeglądania faktur)</li>
              <li><strong>6.</strong> Kliknij <strong>"Nadaj uprawnienia"</strong> na stronie KSeF</li>
              <li><strong>7.</strong> Uprawnienia zostaną automatycznie zsynchronizowane z aplikacją</li>
            </ol>
          </div>

          {/* Guide Image */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-3">Tak ma wyglądać wypełniony formularz w KSeF:</p>
            <div className="border rounded-lg overflow-hidden bg-white shadow-sm">
              <Image
                src="/images/ksef-uprawnienia-osoba.jpg"
                alt="Formularz KSeF: Osobie fizycznej do pracy w KSeF, identyfikator PESEL, imię i nazwisko, zakres uprawnień"
                width={1404}
                height={1093}
                className="w-full h-auto"
                priority
              />
            </div>
          </div>

          {/* Field Instructions */}
          <div className="grid gap-3">
            <div className="border-l-4 border-blue-500 bg-blue-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-blue-900">Pole 1: Rodzaj uprawnienia</h5>
              {KSEF_ENTITY_ACTIVE ? (
                <p className="text-sm text-blue-800">Wybierz <strong>„Podmiotowi”</strong> (uprawnienia do obsługi faktur)</p>
              ) : (
                <p className="text-sm text-blue-800">Wybierz <strong>„Osobie fizycznej do pracy w KSeF”</strong>, a w polu „Rodzaj podmiotu uprawnianego” zaznacz <strong>„Osoba fizyczna posługująca się Profilem Zaufanym lub certyfikatem zawierającym identyfikator NIP lub PESEL”</strong></p>
              )}
            </div>
            <div className="border-l-4 border-green-500 bg-green-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-green-900">Pole 2: Identyfikator</h5>
              <p className="text-sm text-green-800">Zaznacz <strong>{KSEF_ENTITY_ACTIVE ? 'NIP' : 'PESEL'}</strong> i wpisz: <strong>{KSEF_ENTITY_ACTIVE ? KSEF_ENTITY_TARGET.nip : grantPesel}</strong></p>
            </div>
            <div className="border-l-4 border-purple-500 bg-purple-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-purple-900">{KSEF_ENTITY_ACTIVE ? 'Pole 3: Nazwa podmiotu' : 'Pole 3: Imię i Nazwisko'}</h5>
              {KSEF_ENTITY_ACTIVE ? (
                <p className="text-sm text-purple-800">Nazwa: <strong>{KSEF_ENTITY_TARGET.name}</strong></p>
              ) : (
                <p className="text-sm text-purple-800">Imię: <strong>{KSEF_GRANT_TARGET.firstName}</strong>, Nazwisko: <strong>{KSEF_GRANT_TARGET.lastName}</strong></p>
              )}
            </div>
            <div className="border-l-4 border-orange-500 bg-orange-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-orange-900">Pole 4: Zakres uprawnień</h5>
              <div className="text-sm text-orange-800 mt-1">
                <p>W sekcji „Zakres uprawnień” zaznacz:</p>
                <ul className="list-disc list-inside ml-2 mt-1">
                  <li>☑ <strong>wystawiania faktur</strong></li>
                  <li>☑ <strong>przeglądania faktur</strong></li>
                </ul>
              </div>
            </div>
          </div>

          {/* Common mistakes */}
          <div className="border border-red-200 bg-red-50 rounded-lg p-4">
            <h4 className="font-semibold text-red-900 mb-2">Nadal „brak uprawnień”? Sprawdź najczęstsze błędy</h4>
            <ul className="list-disc list-inside space-y-1 text-sm text-red-900">
              <li>Uprawnienie nadano w kontekście <strong>NIP firmy</strong>, a nie z prywatnego konta (PESEL) ani z innej działalności wspólnika. Po zalogowaniu wybierz kontekst z NIP-em firmy, którą obsługujemy.</li>
              <li>Spółki (jawne, z o.o. itd.) mogą wejść w kontekst firmy dopiero po złożeniu w urzędzie skarbowym formularza <strong>ZAW-FA</strong> albo przez osobę, której firma nadała uprawnienie do zarządzania uprawnieniami.</li>
              {KSEF_ENTITY_ACTIVE ? (
                <li>Uprawnienie nadano <strong>podmiotowi</strong> z identyfikatorem <strong>NIP {KSEF_ENTITY_TARGET.nip}</strong> ({KSEF_ENTITY_TARGET.name}).</li>
              ) : (
                <li>Uprawnienie nadano <strong>osobie</strong> z identyfikatorem <strong>PESEL {grantPesel}</strong>. Uprawnienie nadane na NIP biura nie zadziała.</li>
              )}
              <li>Zaznaczono <strong>przeglądanie faktur</strong> (bez niego nie pobierzemy faktur).</li>
              <li>Nadano w portalu produkcyjnym <strong>ap.ksef.mf.gov.pl</strong>, a nie w wersji testowej lub demo.</li>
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
              Skontaktuj się bezpośrednio ze swoją księgową. Odpowie na wszystkie Twoje pytania i pomoże w konfiguracji integracji KSeF.
            </p>
            
            <div className="flex flex-col gap-3">
              <Button asChild className="w-full bg-blue-600 hover:bg-blue-700">
                <a href="https://wa.me/" target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-4 w-4 mr-2" />
                  Napisz na WhatsApp
                </a>
              </Button>
              <Button asChild className="w-full bg-green-600 hover:bg-green-700">
                <a href="/client/messages" className="flex items-center justify-center">
                  <Mail className="h-4 w-4 mr-2" />
                  Otwórz chat
                </a>
              </Button>
            </div>

            <p className="text-xs text-gray-600">
              Średni czas odpowiedzi: poniżej 2 godzin
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
