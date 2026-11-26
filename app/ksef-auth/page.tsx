'use client'

import { KSEF_GRANT_TARGET } from '@/lib/ksef/grant-target'
import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { ArrowLeft, Shield, FileKey, CheckCircle2, Loader2, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'

export default function KsefAuthPage() {
  const [step, setStep] = useState<'form' | 'confirm' | 'success' | 'error'>('form')
  const [companyNip, setCompanyNip] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [successData, setSuccessData] = useState<{
    nip: string
    firmName: string
    sessionId: string
  } | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // Validate NIP format (Poland: 10 digits)
    if (!companyNip || !/^\d{10}$/.test(companyNip.replace(/\D/g, ''))) {
      setErrorMessage('Podaj prawidłowy NIP (10 cyfr)')
      return
    }

    setIsLoading(true)
    setErrorMessage('')

    try {
      // Call API to initiate KSeF authentication
      const response = await fetch('/api/ksef-auth/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nip: companyNip.replace(/\D/g, '') }),
      })

      const data = await response.json()

      if (!response.ok) {
        setErrorMessage(data.error || 'Błąd inicjacji autoryzacji KSeF')
        setStep('error')
        return
      }

      // Show confirmation with challenge and instructions
      setSuccessData({
        nip: data.nip,
        firmName: data.firmName,
        sessionId: data.sessionId,
      })
      setStep('confirm')
    } catch (error) {
      console.error('Error initiating KSeF auth:', error)
      setErrorMessage('Błąd komunikacji z serwerem. Spróbuj ponownie.')
      setStep('error')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-blue-50 flex items-center justify-center p-4">
      {/* Header */}
      <Link href="/" className="absolute top-4 left-4">
        <Button variant="ghost" size="sm">
          <ArrowLeft className="h-4 w-4 mr-2" />
          Wróć
        </Button>
      </Link>

      <div className="w-full max-w-2xl">
        {/* Logo/Title */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-100 rounded-xl mb-4">
            <Shield className="h-8 w-8 text-blue-600" />
          </div>
          <h1 className="text-4xl font-bold text-gray-900 mb-2">Autoryzacja KSeF</h1>
          <p className="text-lg text-gray-600">
            Udziel uprawnień biuru rachunkowego do dostępu do Twoich faktur
          </p>
        </div>

        {/* Form Step */}
        {step === 'form' && (
          <Card className="shadow-lg border-0">
            <CardHeader className="space-y-2">
              <CardTitle>Podaj swój NIP</CardTitle>
              <CardDescription>
                Aby rozpocząć proces autoryzacji, wpisz NIP Twojej firmy
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="space-y-2">
                  <label htmlFor="nip" className="block text-sm font-medium text-gray-700">
                    NIP firmy
                  </label>
                  <Input
                    id="nip"
                    type="text"
                    placeholder="np. 1234567890"
                    value={companyNip}
                    onChange={(e) => {
                      // Allow only digits
                      const digits = e.target.value.replace(/\D/g, '')
                      setCompanyNip(digits.slice(0, 10))
                      setErrorMessage('')
                    }}
                    className="text-lg p-3"
                    maxLength={10}
                    disabled={isLoading}
                  />
                  <p className="text-xs text-gray-500">10 cyfr bez spacji i separatorów</p>
                </div>

                {errorMessage && (
                  <Alert className="border-red-200 bg-red-50">
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                    <AlertDescription className="text-red-800">{errorMessage}</AlertDescription>
                  </Alert>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <Link href="/">
                    <Button type="button" variant="outline" className="w-full">
                      Anuluj
                    </Button>
                  </Link>
                  <Button type="submit" disabled={isLoading || companyNip.length !== 10} className="w-full">
                    {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                    {isLoading ? 'Poczekaj...' : 'Dalej'}
                  </Button>
                </div>

                <div className="pt-4 border-t space-y-3">
                  <p className="text-sm text-gray-600 font-medium">Jak to działa?</p>
                  <ol className="text-sm text-gray-600 space-y-2">
                    <li className="flex gap-3">
                      <span className="flex-shrink-0 w-5 h-5 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-xs font-bold">1</span>
                      <span>Podaj NIP swojej firmy</span>
                    </li>
                    <li className="flex gap-3">
                      <span className="flex-shrink-0 w-5 h-5 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-xs font-bold">2</span>
                      <span>Zaloguj się do KSeF i potwierdź dostęp biura rachunkowego</span>
                    </li>
                    <li className="flex gap-3">
                      <span className="flex-shrink-0 w-5 h-5 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-xs font-bold">3</span>
                      <span>Biuro otrzyma dostęp do Twoich faktur</span>
                    </li>
                  </ol>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Confirmation Step */}
        {step === 'confirm' && successData && (
          <Card className="shadow-lg border-0">
            <CardHeader className="space-y-2">
              <CardTitle className="flex items-center gap-2">
                <FileKey className="h-5 w-5 text-blue-600" />
                Potwierdzenie autoryzacji
              </CardTitle>
              <CardDescription>Następne kroki do ukończenia procesu</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Company Info */}
              <div className="p-4 bg-blue-50 rounded-lg border border-blue-200">
                <p className="text-sm text-gray-600 mb-1">Autoryzujesz dostęp dla:</p>
                <p className="text-lg font-semibold text-gray-900">NIP: {successData.nip}</p>
              </div>

              {/* Instructions */}
              <div className="space-y-4">
                <p className="text-sm font-medium text-gray-900">Aby ukończyć autoryzację:</p>
                <ol className="space-y-3">
                  <li className="flex gap-3">
                    <span className="flex-shrink-0 w-6 h-6 bg-blue-600 text-white rounded-full flex items-center justify-center text-sm font-bold">1</span>
                    <div className="text-sm">
                      <p className="font-medium text-gray-900">Zaloguj się do KSeF</p>
                      <p className="text-gray-600">Przejdź na <a href="https://ap.ksef.mf.gov.pl/web/" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">ap.ksef.mf.gov.pl/web</a> i się zaloguj</p>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <span className="flex-shrink-0 w-6 h-6 bg-blue-600 text-white rounded-full flex items-center justify-center text-sm font-bold">2</span>
                    <div className="text-sm">
                      <p className="font-medium text-gray-900">Przejdź do "Uprawnienia" → "Nadaj uprawnienie"</p>
                      <p className="text-gray-600">Rodzaj uprawnienia: <strong>„Osobie fizycznej do pracy w KSeF”</strong>, identyfikator PESEL: <strong>{KSEF_GRANT_TARGET.pesel}</strong>, imię i nazwisko: <strong>{KSEF_GRANT_TARGET.name}</strong></p>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <span className="flex-shrink-0 w-6 h-6 bg-blue-600 text-white rounded-full flex items-center justify-center text-sm font-bold">3</span>
                    <div className="text-sm">
                      <p className="font-medium text-gray-900">Udziel dostępu</p>
                      <p className="text-gray-600">Zaznacz "przeglądania faktur" i "wystawiania faktur", potem "Nadaj uprawnienia"</p>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <span className="flex-shrink-0 w-6 h-6 bg-blue-600 text-white rounded-full flex items-center justify-center text-sm font-bold">4</span>
                    <div className="text-sm">
                      <p className="font-medium text-gray-900">Potwierdź certyfikatem</p>
                      <p className="text-gray-600">Podpisz autoryzację posiadanym certyfikatem KSeF lub pieczęcią elektroniczną</p>
                    </div>
                  </li>
                </ol>
              </div>

              {/* Important Note */}
              <Alert className="border-blue-200 bg-blue-50">
                <Shield className="h-4 w-4 text-blue-600" />
                <AlertDescription className="text-blue-900">
                  <strong>Ważne:</strong> Po udzieleniu uprawnień, biuro rachunkowe będzie mogło pobierać Twoje faktury zakupowe z systemu KSeF.
                </AlertDescription>
              </Alert>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-3 pt-4 border-t">
                <Button
                  onClick={() => {
                    setStep('form')
                    setCompanyNip('')
                    setSuccessData(null)
                  }}
                  variant="outline"
                  className="w-full"
                >
                  Zmień NIP
                </Button>
                <a href="https://ap.ksef.mf.gov.pl/web/" target="_blank" rel="noopener noreferrer" className="w-full">
                  <Button className="w-full">
                    Otwórz KSeF
                    <ArrowLeft className="h-4 w-4 ml-2 -scale-x-100" />
                  </Button>
                </a>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Error Step */}
        {step === 'error' && (
          <Card className="shadow-lg border-red-200 bg-red-50">
            <CardHeader className="space-y-2">
              <CardTitle className="text-red-700 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" />
                Błąd autoryzacji
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Alert className="border-red-200 bg-white">
                <AlertDescription className="text-red-800">{errorMessage}</AlertDescription>
              </Alert>

              <div className="grid grid-cols-2 gap-3">
                <Link href="/">
                  <Button variant="outline" className="w-full">
                    Wróć na stronę główną
                  </Button>
                </Link>
                <Button
                  onClick={() => {
                    setStep('form')
                    setErrorMessage('')
                    setCompanyNip('')
                  }}
                  className="w-full"
                >
                  Spróbuj ponownie
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Footer */}
        <div className="text-center mt-8 text-sm text-gray-600">
          <p>Potrzebujesz pomocy? <a href="mailto:support@twojasuper.pl" className="text-blue-600 hover:underline">Skontaktuj się z nami</a></p>
        </div>
      </div>
    </div>
  )
}
