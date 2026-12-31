'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { ClipboardList, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface Info {
  company: string
  name: string
  email: string | null
  logged_in_as: string | null
}

/** Zaproszenie protokolanta: po przyjęciu osoba sporządza protokoły dla firmy i nie widzi innych jej danych. */
export default function ProtocolistInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const { isLoading, isAuthenticated, logout } = useAuth()
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const self = `/protokolant/zaproszenie/${token}`

  useEffect(() => {
    if (isLoading) return
    fetch(`/api/protokolant/zaproszenie/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Zaproszenie nie istnieje')
        setInfo(j)
      })
      .catch(e => setError((e as Error).message))
  }, [token, isLoading])

  const accept = async () => {
    setBusy(true)
    try {
      const r = await fetch(`/api/protokolant/zaproszenie/${encodeURIComponent(token)}`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się')
      toast.success(`Jesteś protokolantem firmy ${j.company}`)
      // Pełne przeładowanie: sesja odświeży informację, że to konto protokolanta
      window.location.href = '/protokolant'
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-md">
        {!info && !error ? (
          <CardContent className="flex justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        ) : error ? (
          <CardHeader>
            <CardTitle>Nie znaleziono zaproszenia</CardTitle>
            <CardDescription>{error}. Poproś firmę o nowy link.</CardDescription>
          </CardHeader>
        ) : info ? (
          <>
            <CardHeader>
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
                <ClipboardList className="h-5 w-5 text-primary" />
              </div>
              <CardTitle>Protokoły dla firmy {info.company}</CardTitle>
              <CardDescription>
                {info.name}, firma zaprasza Cię do sporządzania protokołów odbioru robót. Zobaczysz tylko swoje
                protokoły i faktury wystawione na ich podstawie, bez dostępu do innych danych firmy.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {isAuthenticated ? (
                <>
                  <p className="text-sm text-muted-foreground">Zalogowano jako {info.logged_in_as}.</p>
                  <Button className="w-full" disabled={busy} onClick={accept}>
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Przyjmij zaproszenie
                  </Button>
                  <Button
                    variant="ghost"
                    className="w-full"
                    onClick={() => {
                      logout()
                      window.location.href = `/login?next=${encodeURIComponent(self)}`
                    }}
                  >
                    To nie moje konto – zaloguj inne
                  </Button>
                </>
              ) : (
                <>
                  <Button className="w-full" asChild>
                    <Link
                      href={`/register?next=${encodeURIComponent(self)}${info.email ? `&email=${encodeURIComponent(info.email)}` : ''}`}
                    >
                      Załóż konto
                    </Link>
                  </Button>
                  <Button variant="outline" className="w-full" asChild>
                    <Link href={`/login?next=${encodeURIComponent(self)}`}>Mam już konto – zaloguj się</Link>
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
