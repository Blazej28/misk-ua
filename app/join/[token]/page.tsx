'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { Building2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface InviteInfo {
  company: string
  role: string
  status: 'pending' | 'accepted' | 'rejected' | 'revoked' | 'expired'
  email: string
  loggedInAs: string | null
  emailMatches: boolean
}

/** Strona z linku w zaproszeniu. */
export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const { isLoading, logout } = useAuth()
  const [info, setInfo] = useState<InviteInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const self = `/join/${token}`

  useEffect(() => {
    if (isLoading) return
    fetch(`/api/join/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(j => (j.success ? setInfo(j) : setError(j.error || 'Zaproszenie nie istnieje')))
      .catch(() => setError('Brak połączenia'))
  }, [token, isLoading])

  const accept = async () => {
    setBusy(true)
    try {
      const res = await fetch(`/api/join/${encodeURIComponent(token)}`, { method: 'POST' })
      const j = await res.json()
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się')
      toast.success(`Masz dostęp do firmy ${info?.company}`)
      window.location.href = '/client'
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-md">
        {!info && !error ? (
          <CardContent className="flex justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        ) : error ? (
          <>
            <CardHeader>
              <CardTitle>Nie znaleziono zaproszenia</CardTitle>
              <CardDescription>{error}. Poproś właściciela firmy o nowy link.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link href="/login">Przejdź do logowania</Link>
              </Button>
            </CardContent>
          </>
        ) : info ? (
          <>
            <CardHeader>
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
                <Building2 className="h-5 w-5 text-primary" />
              </div>
              <CardTitle>Zaproszenie do firmy {info.company}</CardTitle>
              <CardDescription>
                Rola: {info.role} · dla adresu {info.email}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {info.status === 'accepted' ? (
                <>
                  <p className="text-sm">To zaproszenie zostało już przyjęte.</p>
                  <Button asChild>
                    <Link href="/login">Zaloguj się</Link>
                  </Button>
                </>
              ) : info.status !== 'pending' ? (
                <p className="text-sm text-muted-foreground">
                  {info.status === 'expired' ? 'Zaproszenie wygasło.' : 'Zaproszenie zostało anulowane.'} Poproś
                  właściciela firmy o nowe.
                </p>
              ) : !info.loggedInAs ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Zaloguj się na konto z tym adresem e-mail albo załóż nowe konto. Potem wrócisz tutaj i przyjmiesz
                    zaproszenie.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild>
                      <Link href={`/login?next=${encodeURIComponent(self)}`}>Zaloguj się</Link>
                    </Button>
                    <Button asChild variant="outline">
                      <Link href={`/register?next=${encodeURIComponent(self)}&invite=${encodeURIComponent(token)}`}>Załóż konto</Link>
                    </Button>
                  </div>
                </>
              ) : info.emailMatches ? (
                <Button onClick={accept} disabled={busy} className="w-full">
                  {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Przyjmij zaproszenie
                </Button>
              ) : (
                <>
                  <p className="text-sm">
                    Jesteś zalogowany jako {info.loggedInAs}, a zaproszenie jest dla innego adresu. Wyloguj się i zaloguj
                    na właściwe konto.
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => {
                      logout()
                      window.location.href = `/login?next=${encodeURIComponent(self)}`
                    }}
                  >
                    Wyloguj i zaloguj ponownie
                  </Button>
                </>
              )}
            </CardContent>
          </>
        ) : null}
      </Card>
    </div>
  )
}
