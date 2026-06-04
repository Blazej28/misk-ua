'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'

export default function KsefIntegrationPage() {
  const router = useRouter()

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

      {/* Info Card */}
      <Card className="border-blue-200 bg-blue-50">
        <CardContent className="pt-6">
          <p className="text-sm text-blue-900">
            <strong>ℹ️ Informacja:</strong> Pobieranie faktur z KSeF dostępne jest w sekcji "Moje faktury". Aby korzystać z tej funkcji, należy uprzednio skonfigurować uprawnienia w systemie KSeF.
          </p>
        </CardContent>
      </Card>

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
              <li><strong>1.</strong> Zaloguj się do <a href="https://ksef.mf.gov.pl" target="_blank" rel="noopener noreferrer" className="text-blue-600 font-semibold hover:underline">portalu KSeF</a></li>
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
            <p className="text-sm font-medium text-gray-700 mb-3">Gdzie wpisać dane - Visual Guide:</p>
            <div className="border rounded-lg overflow-hidden bg-white shadow-sm">
              <Image
                src="/ksef-permissions-guide.png"
                alt="Przewodnik: Gdzie wpisać dane uprawnień KSeF"
                width={1000}
                height={700}
                className="w-full h-auto"
                priority
              />
            </div>
          </div>

          {/* Field Instructions */}
          <div className="grid gap-3">
            <div className="border-l-4 border-blue-500 bg-blue-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-blue-900">Pole 1: Rodzaj uprawnień</h5>
              <p className="text-sm text-blue-800">Wybierz opcję: <strong>"Podmiotowi do wystawiania i przeglądania faktur"</strong></p>
            </div>
            <div className="border-l-4 border-green-500 bg-green-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-green-900">Pole 2: NIP podmiotu uprawnianego</h5>
              <p className="text-sm text-green-800">Wpisz NIP Twojej firmy (bez spacji i myślników): <strong>7712928529</strong></p>
            </div>
            <div className="border-l-4 border-purple-500 bg-purple-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-purple-900">Pole 3: Pełna nazwa podmiotu</h5>
              <p className="text-sm text-purple-800">Wpisz pełną nazwę Twojej firmy: <strong>Twoja Super Księgowa</strong></p>
            </div>
            <div className="border-l-4 border-orange-500 bg-orange-50 p-3 rounded-r">
              <h5 className="font-semibold text-sm text-orange-900">Pole 4: Zakres uprawnień</h5>
              <div className="text-sm text-orange-800 mt-1">
                <p>Zaznacz oba checkboxy:</p>
                <ul className="list-disc list-inside ml-2 mt-1">
                  <li>☑ <strong>wystawiania faktur</strong></li>
                  <li>☑ <strong>przeglądania faktur</strong></li>
                </ul>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Available Features */}
      <Card>
        <CardHeader>
          <CardTitle>Co możesz robić po konfiguracji?</CardTitle>
          <CardDescription>Dostępne funkcje integracji KSeF</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <div className="flex gap-3 p-3 bg-green-50 rounded-lg border border-green-200">
              <span className="text-lg">📥</span>
              <div>
                <p className="font-medium text-sm">Pobieranie faktur</p>
                <p className="text-xs text-muted-foreground">Automatyczne pobieranie wszystkich faktur wystawionych i otrzymanych przez firmę</p>
              </div>
            </div>
            <div className="flex gap-3 p-3 bg-blue-50 rounded-lg border border-blue-200">
              <span className="text-lg">🏷️</span>
              <div>
                <p className="font-medium text-sm">Automatyczna kategoryzacja</p>
                <p className="text-xs text-muted-foreground">System automatycznie rozpoznaje typ faktury (sprzedażowa, kosztowa) na podstawie danych KSeF</p>
              </div>
            </div>
            <div className="flex gap-3 p-3 bg-purple-50 rounded-lg border border-purple-200">
              <span className="text-lg">📊</span>
              <div>
                <p className="font-medium text-sm">Pełna historia</p>
                <p className="text-xs text-muted-foreground">Dostęp do historii wszystkich pobieranych faktur z czasem i stanem synchronizacji</p>
              </div>
            </div>
            <div className="flex gap-3 p-3 bg-yellow-50 rounded-lg border border-yellow-200">
              <span className="text-lg">✓</span>
              <div>
                <p className="font-medium text-sm">Weryfikacja poprawności</p>
                <p className="text-xs text-muted-foreground">System weryfikuje poprawność pobranych danych i wyświetla ewentualne problemy</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 3: Troubleshooting */}
      <Card>
        <CardHeader>
          <CardTitle>Rozwiązywanie problemów</CardTitle>
          <CardDescription>Częste problemy i jak je rozwiązać</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            <p className="font-medium text-sm">Sprawdź następujące punkty:</p>
            <ul className="space-y-1 text-sm text-muted-foreground">
              <li>✓ Czy jesteś zalogowany do portalu KSeF właściwym kontem?</li>
              <li>✓ Czy NIP jest wpisany poprawnie (10 cyfr, bez spacji)?</li>
              <li>✓ Czy nazwa firmy zgadza się z wpisem w KRS lub CEIDG?</li>
              <li>✓ Czy wybrałeś obydwa uprawnienia (wystawiania i przeglądania)?</li>
              <li>✓ Czy masz uprawnienia administratora w systemie KSeF?</li>
              <li>✓ Czy uprawnienia zostały aktywowane na portalu KSeF?</li>
            </ul>
          </div>
        </CardContent>
      </Card>

      {/* Section 4: Help Links */}
      <Card>
        <CardHeader>
          <CardTitle>Potrzebna pomoc?</CardTitle>
          <CardDescription>Przydatne zasoby i dokumentacja</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button asChild className="w-full" variant="outline">
            <a href="https://www.podatki.gov.pl/ksef/" target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4 mr-2" />
              Oficjalny portal KSeF
            </a>
          </Button>
          <Button asChild className="w-full" variant="outline">
            <a href="https://www.podatki.gov.pl/ksef/api-ksef/" target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4 mr-2" />
              Dokumentacja API KSeF
            </a>
          </Button>
          <p className="text-xs text-muted-foreground text-center mt-4">
            Jeśli problem persystuje, skontaktuj się z zespołem wsparcia
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
