'use client'

import { useState } from 'react'
import { MessageSquare, Send, Settings, CheckCircle2, Copy, ExternalLink, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'sonner'
import { sendWhatsAppMessage, formatPhoneNumber } from '@/lib/whatsapp'

export default function WhatsAppSettingsPage() {
  const [testPhone, setTestPhone] = useState('')
  const [testMessage, setTestMessage] = useState('Testowa wiadomość z MiSKa')
  const [isSending, setIsSending] = useState(false)

  // Send test message
  const handleSendTest = async () => {
    if (!testPhone) {
      toast.error('Podaj numer telefonu')
      return
    }

    setIsSending(true)

    const formattedPhone = formatPhoneNumber(testPhone)
    const result = await sendWhatsAppMessage({
      to: formattedPhone,
      message: testMessage,
    })

    setIsSending(false)

    if (result.success) {
      toast.success(`Wiadomość wysłana! SID: ${result.messageSid}`)
    } else {
      toast.error(`Błąd: ${result.error}`)
    }
  }

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text)
    toast.success('Skopiowano do schowka')
  }

  const webhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/whatsapp/meta-webhook` : '/api/whatsapp/meta-webhook'

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
          <MessageSquare className="h-6 w-6 text-primary" />
          Integracja WhatsApp
        </h1>
        <p className="text-muted-foreground">
          Konfiguracja i testowanie integracji z WhatsApp Business Platform (Meta Cloud API)
        </p>
      </div>

      <Tabs defaultValue="setup" className="space-y-4">
        <TabsList>
          <TabsTrigger value="setup">Konfiguracja</TabsTrigger>
          <TabsTrigger value="test">Testowanie</TabsTrigger>
          <TabsTrigger value="sandbox">Meta – instrukcja</TabsTrigger>
        </TabsList>

        {/* Setup Tab */}
        <TabsContent value="setup" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings className="h-5 w-5" />
                Status połączenia
              </CardTitle>
              <CardDescription>Zmienne środowiskowe WhatsApp (Meta Cloud API)</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Alert>
                <Settings className="h-4 w-4" />
                <AlertTitle>Wymagane zmienne środowiskowe</AlertTitle>
                <AlertDescription className="mt-2 space-y-2">
                  <p>Ustaw te zmienne w Vercel (Settings &gt; Environment Variables):</p>
                  <ul className="list-disc list-inside text-sm space-y-1">
                    <li>
                      <code className="bg-muted px-1 rounded">META_WA_PHONE_NUMBER_ID</code> - Phone Number ID z
                      WhatsApp Manager
                    </li>
                    <li>
                      <code className="bg-muted px-1 rounded">META_WA_ACCESS_TOKEN</code> - stały token użytkownika
                      systemu
                    </li>
                    <li>
                      <code className="bg-muted px-1 rounded">META_WA_APP_SECRET</code> - tajny klucz aplikacji (podpis
                      webhooka)
                    </li>
                    <li>
                      <code className="bg-muted px-1 rounded">META_WA_VERIFY_TOKEN</code> - tekst weryfikacji adresu
                      webhooka
                    </li>
                  </ul>
                  <p>
                    Opcjonalnie: <code className="bg-muted px-1 rounded">META_WA_DISPLAY_NUMBER</code> (nasz numer do
                    historii) i <code className="bg-muted px-1 rounded">META_WA_BUSINESS_ACCOUNT_ID</code>.
                  </p>
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Webhook URL</CardTitle>
              <CardDescription>Skopiuj ten URL i wklej w Meta: WhatsApp → Konfiguracja → Webhook</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2">
                <Input aria-label="Webhook URL" value={webhookUrl} readOnly className="font-mono text-sm" />
                <Button aria-label="Kopiuj" variant="outline" size="icon" onClick={() => copyToClipboard(webhookUrl)}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Token weryfikacyjny = META_WA_VERIFY_TOKEN, subskrybuj pole „messages”.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Test Tab */}
        <TabsContent value="test" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Send className="h-5 w-5" />
                Wyślij testową wiadomość
              </CardTitle>
              <CardDescription>Przetestuj wysyłanie wiadomości WhatsApp</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="phone">Numer telefonu odbiorcy</Label>
                <Input
                  id="phone"
                  placeholder="+380 50 123 45 67"
                  value={testPhone}
                  onChange={e => setTestPhone(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Odbiorca musi najpierw połączyć się z Sandbox (patrz zakładka Sandbox)
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="message">Treść wiadomości</Label>
                <Textarea
                  id="message"
                  placeholder="Twoja wiadomość..."
                  value={testMessage}
                  onChange={e => setTestMessage(e.target.value)}
                  rows={3}
                />
              </div>

              <Button onClick={handleSendTest} disabled={isSending || !testPhone} className="w-full">
                {isSending ? 'Wysyłanie...' : 'Wyślij wiadomość testową'}
                <Send className="h-4 w-4 ml-2" />
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Sandbox Tab */}
        <TabsContent value="sandbox" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Smartphone className="h-5 w-5" />
                Meta WhatsApp – instrukcja
              </CardTitle>
              <CardDescription>Jak podłączyć numer WhatsApp w Meta for Developers</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Alert>
                <MessageSquare className="h-4 w-4" />
                <AlertTitle>Krok 1: Aplikacja i numer</AlertTitle>
                <AlertDescription>
                  <ol className="list-decimal list-inside mt-2 space-y-1">
                    <li>developers.facebook.com → aplikacja MiSKa → Connect on WhatsApp</li>
                    <li>Step 1: numer testowy i odbiorcy testowi (do 5 numerów)</li>
                    <li>Step 2: własny numer firmy i metoda płatności</li>
                  </ol>
                </AlertDescription>
              </Alert>

              <Alert>
                <Smartphone className="h-4 w-4" />
                <AlertTitle>Krok 2: Token i klucz</AlertTitle>
                <AlertDescription>
                  <ol className="list-decimal list-inside mt-2 space-y-1">
                    <li>
                      Meta Business → Użytkownicy systemu → stały token (whatsapp_business_messaging,
                      whatsapp_business_management)
                    </li>
                    <li>Ustawienia aplikacji → Podstawowe → Tajny klucz aplikacji</li>
                    <li>Oba wklej w Vercel jako Sensitive</li>
                  </ol>
                </AlertDescription>
              </Alert>

              <Alert>
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>Krok 3: Webhook i publikacja</AlertTitle>
                <AlertDescription>
                  <ol className="list-decimal list-inside mt-2 space-y-1">
                    <li>
                      Adres: <code className="bg-muted px-1 rounded text-xs break-all">{webhookUrl}</code>
                    </li>
                    <li>Subskrypcja pola „messages”</li>
                    <li>Aplikacja w trybie Live – inaczej Meta nie przekazuje prawdziwych wiadomości</li>
                  </ol>
                </AlertDescription>
              </Alert>

              <Button asChild className="w-full">
                <a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">
                  Otwórz Meta for Developers
                  <ExternalLink className="h-4 w-4 ml-2" />
                </a>
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
