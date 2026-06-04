'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { CheckCircle2, AlertTriangle, FileKey, Loader2, ArrowRight } from 'lucide-react'
import { toast } from 'sonner'

type AuthStatus = 'loading' | 'ready' | 'authenticating' | 'success' | 'error' | 'expired'

export default function KsefAuthPage() {
  const params = useParams()
  const sessionId = params.sessionId as string
  
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [sessionData, setSessionData] = useState<{
    company_name: string
    nip: string
    expires_at: string
  } | null>(null)
  const [certificatePath, setCertificatePath] = useState('')
  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  // Load session data
  useEffect(() => {
    const loadSession = async () => {
      try {
        const response = await fetch(`/api/ksef/auth/session/${sessionId}`)
        const data = await response.json()

        if (!response.ok || data.error) {
          setStatus('error')
          setErrorMessage(data.error || 'Sesja nie znaleziona lub wygasła')
          return
        }

        setSessionData(data.session)
        setStatus('ready')
      } catch (error) {
        console.error('Error loading session:', error)
        setStatus('error')
        setErrorMessage('Błąd ładowania sesji')
      }
    }

    if (sessionId) {
      loadSession()
    }
  }, [sessionId])

  const handleAuthenticate = async () => {
    if (!certificatePath || !password) {
      toast.error('Podaj ścieżkę do certyfikatu i hasło')
      return
    }

    setIsSubmitting(true)
    setStatus('authenticating')

    try {
      const response = await fetch(`/api/ksef/auth/authenticate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          certificate_path: certificatePath,
          password,
        }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        setStatus('success')
        toast.success('Autentykacja przebiegła pomyślnie!')
        
        // Redirect to accounting firm's integrations page after 3 seconds
        setTimeout(() => {
          window.location.href = '/integrations/ksef'
        }, 3000)
      } else {
        setStatus('error')
        setErrorMessage(data.error || 'Błąd autentykacji')
        toast.error(data.error || 'Błąd autentykacji')
      }
    } catch (error) {
      console.error('Error authenticating:', error)
      setStatus('error')
      setErrorMessage('Błąd komunikacji z serwerem')
      toast.error('Błąd komunikacji z serwerem')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 flex flex-col items-center justify-center gap-4">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            <p className="text-sm text-muted-foreground">Ładowanie sesji autoryzacji...</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (status === 'expired' || (status === 'error' && errorMessage.includes('wygasła'))) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="h-5 w-5" />
              Sesja wygasła
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Link autoryzacji wygasł. Prosimy o wygenerowanie nowego linku.
            </p>
            <p className="text-xs text-muted-foreground">
              Sesje autentykacji wygasają po 24 godzinach z powodów bezpieczeństwa.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="h-5 w-5" />
              Błąd
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">{errorMessage}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (status === 'success') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-green-600">
              <CheckCircle2 className="h-5 w-5" />
              Autentykacja pomyślna
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Biuro rachunkowe otrzymało dostęp do Twoich danych KSeF.
            </p>
            <p className="text-xs text-muted-foreground">
              Za chwilę zostaniesz przekierowany...
            </p>
            <Loader2 className="h-4 w-4 animate-spin mx-auto text-blue-600" />
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center justify-center mb-4">
            <div className="p-3 rounded-lg bg-blue-100">
              <FileKey className="h-6 w-6 text-blue-600" />
            </div>
          </div>
          <CardTitle className="text-center">Autoryzacja KSeF</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Company Info */}
          <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
            <p className="text-xs text-muted-foreground mb-1">Firma</p>
            <p className="font-medium text-sm">{sessionData?.company_name}</p>
            <p className="text-xs text-muted-foreground">NIP: {sessionData?.nip}</p>
          </div>

          {/* Instructions */}
          <Alert className="border-blue-200 bg-blue-50">
            <AlertTriangle className="h-4 w-4 text-blue-600" />
            <AlertDescription className="text-blue-900 text-sm">
              Podaj ścieżkę do pliku certyfikatu KSeF i hasło do niego, aby autoryzować dostęp.
            </AlertDescription>
          </Alert>

          {/* Certificate Path */}
          <div className="space-y-2">
            <Label htmlFor="cert-path" className="text-sm">
              Ścieżka do certyfikatu
            </Label>
            <Input
              id="cert-path"
              placeholder="/path/to/certificate.p12"
              value={certificatePath}
              onChange={(e) => setCertificatePath(e.target.value)}
              disabled={isSubmitting}
              className="font-mono text-sm"
            />
            <p className="text-xs text-muted-foreground">
              np. C:\Users\admin\Downloads\cert.p12 (Windows)
              <br />
              np. /Users/admin/Downloads/cert.p12 (macOS/Linux)
            </p>
          </div>

          {/* Password */}
          <div className="space-y-2">
            <Label htmlFor="password" className="text-sm">
              Hasło do certyfikatu
            </Label>
            <Input
              id="password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          {/* Error Message */}
          {errorMessage && (
            <Alert className="border-red-200 bg-red-50">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <AlertDescription className="text-red-800 text-sm">
                {errorMessage}
              </AlertDescription>
            </Alert>
          )}

          {/* Submit Button */}
          <Button
            onClick={handleAuthenticate}
            disabled={isSubmitting || !certificatePath || !password}
            className="w-full"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Autoryzacja...
              </>
            ) : (
              <>
                Autoryzuj dostęp
                <ArrowRight className="h-4 w-4 ml-2" />
              </>
            )}
          </Button>

          {/* Expiration Info */}
          <p className="text-xs text-center text-muted-foreground">
            Link wygasa o: {sessionData?.expires_at ? new Date(sessionData.expires_at).toLocaleString('pl-PL') : 'ładowanie...'}
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
