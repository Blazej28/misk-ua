'use client'

/**
 * Link dla klienta z kreatora KSeF („Wyślij link klientowi”). Klient bez konta w aplikacji
 * łączy firmę z KSeF (Profil Zaufany / podpis, token, certyfikat), a aplikacja sama nadaje
 * biuru uprawnienia w KSeF.
 */
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react'
import { KsefConnectPanel } from '@/components/ksef/ksef-connect-panel'

type LinkSession = { company_name: string; nip: string; status?: string; expires_at: string }

export default function KsefClientLinkPage() {
  const params = useParams()
  const sessionId = params.sessionId as string
  const [session, setSession] = useState<LinkSession | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!sessionId) return
    fetch(`/api/ksef/auth/session/${encodeURIComponent(sessionId)}`)
      .then(async r => {
        const data = await r.json().catch(() => ({}))
        if (!r.ok || data.error)
          throw new Error(r.status === 410 ? 'Link wygasł – poproś biuro o nowy.' : data.error || 'Link nie istnieje')
        setSession(data.session)
      })
      .catch(e => setError((e as Error).message))
  }, [sessionId])

  return (
    <div className="min-h-screen bg-muted/40 flex items-start sm:items-center justify-center p-4">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <CardTitle>Połącz firmę z KSeF</CardTitle>
          <CardDescription>
            Zaloguj się do KSeF, a aplikacja utworzy token KSeF Twojej firmy. Zajmie to kilka minut.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : !session ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : session.status === 'authorized' ? (
            <div className="text-center space-y-2 py-4">
              <CheckCircle2 className="h-12 w-12 text-green-700 dark:text-green-400 mx-auto" />
              <p className="font-semibold">Firma jest już połączona z KSeF</p>
              <p className="text-sm text-muted-foreground">Możesz zamknąć tę stronę.</p>
            </div>
          ) : (
            <KsefConnectPanel linkSessionId={sessionId} companyName={session.company_name} nip={session.nip} />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
