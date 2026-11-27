'use client'

import { useState } from 'react'
import { 
  MessageSquare, 
  Send, 
  Settings, 
  CheckCircle2, 
  XCircle,
  Copy,
  ExternalLink,
  Smartphone
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'sonner'
import { sendWhatsAppMessage, formatPhoneNumber } from '@/lib/whatsapp'

export default function WhatsAppSettingsPage() {
  const [testPhone, setTestPhone] = useState('')
  const [testMessage, setTestMessage] = useState('Testowa wiadomość z MiSKA')
  const [isSending, setIsSending] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState<'unknown' | 'connected' | 'error'>('unknown')
  
  // Check if environment variables are set
  const checkConnection = async () => {
    try {
      const response = await fetch('/api/whatsapp/webhook')
      if (response.ok) {
        setConnectionStatus('connected')
        toast.success('Połączenie z Twilio działa!')
      } else {
        setConnectionStatus('error')
        toast.error('Problem z połączeniem')
      }
    } catch {
      setConnectionStatus('error')
      toast.error('Nie można połączyć z API')
    }
  }
  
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
      message: testMessage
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
  
  const webhookUrl = typeof window !== 'undefined' 
    ? `${window.location.origin}/api/whatsapp/webhook`
    : '/api/whatsapp/webhook'

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
          <MessageSquare className="h-6 w-6 text-primary" />
          Integracja WhatsApp
        </h1>
        <p className="text-muted-foreground">
          Konfiguracja i testowanie integracji z WhatsApp Business API (Twilio)
        </p>
      </div>
      
      <Tabs defaultValue="setup" className="space-y-4">
        <TabsList>
          <TabsTrigger value="setup">Konfiguracja</TabsTrigger>
          <TabsTrigger value="test">Testowanie</TabsTrigger>
          <TabsTrigger value="sandbox">Sandbox</TabsTrigger>
        </TabsList>
        
        {/* Setup Tab */}
        <TabsContent value="setup" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings className="h-5 w-5" />
                Status połączenia
              </CardTitle>
              <CardDescription>
                Sprawdź, czy zmienne środowiskowe WhatsApp (Meta Cloud API albo Twilio) są skonfigurowane
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4">
                <Button onClick={checkConnection}>
                  Sprawdź połączenie
                </Button>
                {connectionStatus === 'connected' && (
                  <Badge className="bg-green-500">
                    <CheckCircle2 className="h-3 w-3 mr-1" />
                    Połączono
                  </Badge>
                )}
                {connectionStatus === 'error' && (
                  <Badge variant="destructive">
                    <XCircle className="h-3 w-3 mr-1" />
                    Błąd
                  </Badge>
                )}
              </div>
              
              <Alert>
                <Settings className="h-4 w-4" />
                <AlertTitle>Wymagane zmienne środowiskowe</AlertTitle>
                <AlertDescription className="mt-2 space-y-2">
                  <p>Meta Cloud API (zalecane) – zmienne w Vercel:</p>
                  <ul className="list-disc list-inside text-sm space-y-1">
                    <li><code className="bg-muted px-1 rounded">WHATSAPP_PROVIDER</code> - meta</li>
                    <li><code className="bg-muted px-1 rounded">META_WA_PHONE_NUMBER_ID</code> - Phone Number ID z WhatsApp Manager</li>
                    <li><code className="bg-muted px-1 rounded">META_WA_ACCESS_TOKEN</code> - stały token użytkownika systemu</li>
                    <li><code className="bg-muted px-1 rounded">META_WA_APP_SECRET</code> - tajny klucz aplikacji (podpis webhooka)</li>
                    <li><code className="bg-muted px-1 rounded">META_WA_VERIFY_TOKEN</code> - tekst weryfikacji adresu webhooka</li>
                  </ul>
                  <p>Twilio (zapas, gdy WHATSAPP_PROVIDER nie jest ustawione):</p>
                  <ul className="list-disc list-inside text-sm space-y-1">
                    <li><code className="bg-muted px-1 rounded">TWILIO_ACCOUNT_SID</code> - Account SID z Twilio Console</li>
                    <li><code className="bg-muted px-1 rounded">TWILIO_AUTH_TOKEN</code> - Auth Token z Twilio Console</li>
                    <li><code className="bg-muted px-1 rounded">TWILIO_WHATSAPP_NUMBER</code> - np. whatsapp:+14155238886</li>
                  </ul>
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
          
          <Card>
            <CardHeader>
              <CardTitle>Webhook URL</CardTitle>
              <CardDescription>
                Skopiuj ten URL i wklej w konfiguracji Twilio Sandbox
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2">
                <Input 
                  value={webhookUrl} 
                  readOnly 
                  className="font-mono text-sm"
                />
                <Button 
                  variant="outline" 
                  size="icon"
                  onClick={() => copyToClipboard(webhookUrl)}
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Ustaw jako &quot;WHEN A MESSAGE COMES IN&quot; w Twilio Sandbox Settings
              </p>
              <p className="text-xs text-muted-foreground mt-2">
                Meta Cloud API: adres <code className="bg-muted px-1 rounded">/api/whatsapp/meta-webhook</code> (WhatsApp → Konfiguracja → Webhook, pole „messages”)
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
              <CardDescription>
                Przetestuj wysyłanie wiadomości WhatsApp
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="phone">Numer telefonu odbiorcy</Label>
                <Input
                  id="phone"
                  placeholder="+48 731 282 923 lub 731282923"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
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
                  onChange={(e) => setTestMessage(e.target.value)}
                  rows={3}
                />
              </div>
              
              <Button 
                onClick={handleSendTest} 
                disabled={isSending || !testPhone}
                className="w-full"
              >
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
                Twilio Sandbox - Instrukcja
              </CardTitle>
              <CardDescription>
                Jak połączyć się z WhatsApp Sandbox do testów
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Alert>
                <MessageSquare className="h-4 w-4" />
                <AlertTitle>Krok 1: Znajdź kod Sandbox</AlertTitle>
                <AlertDescription>
                  <ol className="list-decimal list-inside mt-2 space-y-1">
                    <li>Zaloguj się do <a href="https://console.twilio.com" target="_blank" rel="noopener noreferrer" className="text-primary underline">Twilio Console</a></li>
                    <li>Przejdź do: Messaging &gt; Try it out &gt; Send a WhatsApp message</li>
                    <li>Skopiuj kod połączenia (np. &quot;join example-word&quot;)</li>
                  </ol>
                </AlertDescription>
              </Alert>
              
              <Alert>
                <Smartphone className="h-4 w-4" />
                <AlertTitle>Krok 2: Połącz swój telefon</AlertTitle>
                <AlertDescription>
                  <ol className="list-decimal list-inside mt-2 space-y-1">
                    <li>Zapisz numer Twilio Sandbox w kontaktach (np. +1 415 523 8886)</li>
                    <li>Otwórz WhatsApp i wyślij wiadomość: <code className="bg-muted px-1 rounded">join [twój-kod]</code></li>
                    <li>Poczekaj na potwierdzenie połączenia</li>
                    <li>Teraz możesz wysyłać/odbierać wiadomości testowe!</li>
                  </ol>
                </AlertDescription>
              </Alert>
              
              <Alert>
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>Krok 3: Ustaw Webhook</AlertTitle>
                <AlertDescription>
                  <ol className="list-decimal list-inside mt-2 space-y-1">
                    <li>W Twilio Console, w sekcji Sandbox Settings</li>
                    <li>W polu &quot;WHEN A MESSAGE COMES IN&quot; wklej:</li>
                    <li><code className="bg-muted px-1 rounded text-xs break-all">{webhookUrl}</code></li>
                    <li>Metoda: HTTP POST</li>
                    <li>Zapisz ustawienia</li>
                  </ol>
                </AlertDescription>
              </Alert>
              
              <Button asChild className="w-full">
                <a 
                  href="https://console.twilio.com/us1/develop/sms/try-it-out/whatsapp-learn" 
                  target="_blank" 
                  rel="noopener noreferrer"
                >
                  Otwórz Twilio Sandbox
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
