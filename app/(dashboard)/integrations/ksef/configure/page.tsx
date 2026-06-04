'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Copy,
  Send,
  RefreshCw,
  Loader2,
  Download,
  Info,
  FileText,
} from 'lucide-react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'

// Dane biura księgowego
const ACCOUNTING_FIRM = {
  name: 'Twoja Super Księgowa',
  nip: '7712928529',
}

type ConfigStatus = 'not_started' | 'instruction_sent' | 'waiting_for_client' | 'permissions_granted' | 'connection_active' | 'error'

const STATUS_CONFIG: Record<ConfigStatus, { label: string; color: string; icon: typeof CheckCircle2; description: string }> = {
  not_started: {
    label: 'Nie rozpoczęto',
    color: 'text-gray-500',
    icon: Clock,
    description: 'Konfiguracja nie została jeszcze rozpoczęta'
  },
  instruction_sent: {
    label: 'Instrukcja wysłana',
    color: 'text-blue-600',
    icon: Send,
    description: 'Instrukcja została wysłana do klienta'
  },
  waiting_for_client: {
    label: 'Czekamy na klienta',
    color: 'text-yellow-600',
    icon: Clock,
    description: 'Oczekujemy na nadanie uprawnień przez klienta'
  },
  permissions_granted: {
    label: 'Uprawnienia nadane',
    color: 'text-green-600',
    icon: CheckCircle2,
    description: 'Klient nadał uprawnienia'
  },
  connection_active: {
    label: 'Połączenie aktywne',
    color: 'text-green-600',
    icon: CheckCircle2,
    description: 'Integracja z KSeF jest w pełni aktywna'
  },
  error: {
    label: 'Błąd',
    color: 'text-red-600',
    icon: XCircle,
    description: 'Błąd podczas konfiguracji'
  },
}

export default function KsefConfigurePage() {
  const { activeCompany, user } = useApp()
  const [status, setStatus] = useState<ConfigStatus>('not_started')
  const [isLoading, setIsLoading] = useState(false)
  const [isTesting, setIsTesting] = useState(false)

  useEffect(() => {
    if (!activeCompany) return
    // Tutaj będzie logika pobierania aktualnego statusu z API
  }, [activeCompany])

  const handleSendInstruction = async () => {
    setIsLoading(true)
    try {
      // Tutaj będzie logika wysyłania instrukcji
      toast.success('Instrukcja wysłana do klienta')
      setStatus('instruction_sent')
    } catch (error) {
      toast.error('Błąd przy wysyłaniu instrukcji')
    } finally {
      setIsLoading(false)
    }
  }

  const handleCopyFirmData = () => {
    const text = `${ACCOUNTING_FIRM.name}\nNIP: ${ACCOUNTING_FIRM.nip}`
    
    // Try using Clipboard API first
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text)
        .then(() => {
          toast.success('Dane biura skopiowane')
        })
        .catch(() => {
          // Fallback: use old method
          copyToClipboardFallback(text)
        })
    } else {
      // Fallback for non-secure context or no clipboard support
      copyToClipboardFallback(text)
    }
  }
  
  const copyToClipboardFallback = (text: string) => {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      toast.success('Dane biura skopiowane')
    } catch (error) {
      toast.error('Nie można skopiować danych. Spróbuj ręcznie.')
    }
  }

  const handlePermissionsGranted = async () => {
    setIsLoading(true)
    try {
      // Tutaj będzie logika aktualizacji statusu
      toast.success('Status zaktualizowany')
      setStatus('permissions_granted')
    } catch (error) {
      toast.error('Błąd przy aktualizacji statusu')
    } finally {
      setIsLoading(false)
    }
  }

  const handleTestConnection = async () => {
    setIsTesting(true)
    try {
      // Tutaj będzie logika testowania połączenia
      toast.success('Połączenie z KSeF jest aktywne')
      setStatus('connection_active')
    } catch (error) {
      toast.error('Błąd przy testowaniu połączenia')
      setStatus('error')
    } finally {
      setIsTesting(false)
    }
  }

  if (!activeCompany) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <Alert className="border-red-200 bg-red-50">
          <AlertTriangle className="h-4 w-4 text-red-600" />
          <AlertDescription className="text-red-800">
            Brak aktywnej firmy
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  const StatusIcon = STATUS_CONFIG[status].icon

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link href="/integrations">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold">Konfiguracja KSeF</h1>
          <p className="text-muted-foreground">Połącz firmę z systemem KSeF</p>
        </div>
      </div>

      {/* Status Card */}
      <Card>
        <CardContent className="p-6">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-muted-foreground mb-2">Status konfiguracji</p>
              <div className="flex items-center gap-3">
                <StatusIcon className={`h-6 w-6 ${STATUS_CONFIG[status].color}`} />
                <div>
                  <p className="font-semibold text-lg">{STATUS_CONFIG[status].label}</p>
                  <p className="text-sm text-muted-foreground">{STATUS_CONFIG[status].description}</p>
                </div>
              </div>
            </div>
            <Badge variant="outline">{activeCompany.nip}</Badge>
          </div>
        </CardContent>
      </Card>

      {/* Company & Access Scope */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Your Company */}
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-3 uppercase">Twoja firma</p>
            <div className="space-y-3">
              <div>
                <p className="text-xs text-muted-foreground">Nazwa</p>
                <p className="font-medium text-sm">{activeCompany.name}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">NIP</p>
                <p className="font-medium text-sm font-mono">{activeCompany.nip}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Access Scope */}
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-3 uppercase">Zakres dostępu</p>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-green-600" />
                <span className="text-sm">Pobieranie faktur z KSeF</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-gray-400" />
                <span className="text-sm text-muted-foreground">Wysyłanie faktur (dostępne wkrótce)</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Accounting Firm Data */}
      <Card>
        <CardContent className="p-6">
          <p className="text-sm font-semibold text-muted-foreground mb-4 uppercase">Dane biura do nadania uprawnień</p>
          <div className="bg-muted p-4 rounded-lg mb-4">
            <p className="font-medium text-sm mb-1">{ACCOUNTING_FIRM.name}</p>
            <p className="font-mono text-sm text-muted-foreground">NIP: {ACCOUNTING_FIRM.nip}</p>
          </div>
          <Button onClick={handleCopyFirmData} variant="outline" className="w-full">
            <Copy className="h-4 w-4 mr-2" />
            Skopiuj dane biura
          </Button>
        </CardContent>
      </Card>

      {/* Action Buttons */}
      <div className="space-y-3">
        <Button
          onClick={handleSendInstruction}
          disabled={isLoading}
          className="w-full"
        >
          {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
          Wyślij instrukcję klientowi
        </Button>

        <Button
          onClick={handlePermissionsGranted}
          disabled={isLoading || status === 'not_started'}
          variant="outline"
          className="w-full"
        >
          Oznacz, że klient nadał uprawnienia
        </Button>

        <Button
          onClick={handleTestConnection}
          disabled={isTesting || status === 'not_started'}
          variant="outline"
          className="w-full"
        >
          {isTesting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
          Testuj połączenie z KSeF
        </Button>

        {status === 'connection_active' && (
          <Link href="/invoices" className="block">
            <Button className="w-full" variant="outline">
              <Download className="h-4 w-4 mr-2" />
              Pobierz faktury z KSeF
            </Button>
          </Link>
        )}
      </div>

      {/* Instructions */}
      <Card className="bg-blue-50 border-blue-200">
        <CardContent className="p-6">
          <div className="flex gap-3 mb-4">
            <Info className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
            <h3 className="font-semibold text-blue-900">Instrukcja dla klienta</h3>
          </div>
          <div className="bg-white rounded-lg p-4 border border-blue-100 space-y-3 text-sm text-blue-900">
            <p>
              Aby połączyć firmę z KSeF, zaloguj się do <span className="font-semibold">Aplikacji Podatnika KSeF 2.0</span>, wybierz właściwy kontekst firmy, przejdź do uprawnień/certyfikatów i nadaj dostęp dla biura:
            </p>
            <div className="bg-blue-50 p-3 rounded border border-blue-200 font-mono text-xs">
              <p className="font-semibold mb-1">{ACCOUNTING_FIRM.name}</p>
              <p>NIP: {ACCOUNTING_FIRM.nip}</p>
            </div>
            <div>
              <p className="font-semibold mb-1">Zakres dostępu:</p>
              <ul className="list-disc list-inside space-y-1">
                <li>pobieranie faktur z KSeF</li>
                <li>opcjonalnie wystawianie faktur w KSeF</li>
              </ul>
            </div>
            <p className="pt-2 border-t border-blue-200">
              Po nadaniu uprawnień wróć do SuperKsięgowej i kliknij: <span className="font-semibold">„Uprawnienia nadane"</span>.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Important Note */}
      <Alert className="border-amber-200 bg-amber-50">
        <AlertTriangle className="h-4 w-4 text-amber-600" />
        <AlertDescription className="text-amber-800 text-sm">
          <strong>Ważne:</strong> Klient musi sam uwierzytelnić się w KSeF i nadać uprawnienia dla biura. System przygotowuje dane i prowadzi proces krok po kroku, ale nie może go zautomatyzować.
        </AlertDescription>
      </Alert>
    </div>
  )
}
