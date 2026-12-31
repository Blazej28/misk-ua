'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { Building2, CheckCircle2, Clock, Loader2 } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { EmailCodeDialog } from '@/components/auth/email-code-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface Info {
  company: string
  status: 'pending' | 'claimed' | 'confirmed' | 'rejected' | 'revoked' | 'expired' | 'taken'
  loggedInAs: string | null
}

/**
 * Link z zaproszenia właściciela (Panel Bomba): biuro założyło firmę klienta w MiSK.
 * Osoba zakłada konto albo loguje się i zgłasza się jako właściciel; z e-mailem z zaproszenia wchodzi od razu, z innym – po potwierdzeniu księgowej.
 */
export default function JoinClientPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const { isLoading, currentUser } = useAuth()
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [codeStep, setCodeStep] = useState<{ error: string | null } | null>(null)
  const self = `/join-klient/${token}`

  useEffect(() => {
    if (isLoading) return
    fetch(`/api/join-klient/${encodeURIComponent(token)}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Zaproszenie nie istnieje')
        setInfo(j)
      })
      .catch(e => setError((e as Error).message))
  }, [token, isLoading, currentUser?.id])

  const claim = async (emailCode?: string) => {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch(`/api/join-klient/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailCode }),
      })
      const j = await r.json().catch(() => ({}))
      if (j.needsEmailCode) return setCodeStep({ error: r.ok ? null : j.error || null })
      setCodeStep(null)
      if (j.status) setInfo(i => (i ? { ...i, status: j.status } : i))
      if (!r.ok && j.error) setError(j.error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 w-fit rounded-2xl bg-orange-700 p-3 text-white">
            <Building2 className="h-6 w-6" />
          </div>
          <CardTitle>{info?.company ? `Twoja firma ${info.company} w MiSK` : 'Zaproszenie do MiSK'}</CardTitle>
          <CardDescription>
            Бухгалтерське бюро веде тепер облік Вашої компанії у програмі MiSK. Створіть обліковий запис, щоб
            переглядати свої документи, рахунки, податки та ЄСВ.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <p className="text-center text-sm text-destructive">{error}</p>}
          {!info && !error && (
            <div className="flex justify-center py-4">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          )}
          {info && info.status === 'pending' && !currentUser && (
            <div className="space-y-2">
              <Button asChild className="w-full bg-orange-700 hover:bg-orange-800">
                <Link href={`/register?next=${encodeURIComponent(self)}`}>Załóż konto</Link>
              </Button>
              <Button asChild variant="outline" className="w-full">
                <Link href={`/login?next=${encodeURIComponent(self)}`}>Mam już konto – zaloguj się</Link>
              </Button>
            </div>
          )}
          {info && info.status === 'pending' && currentUser && (
            <div className="space-y-2 text-center">
              <p className="text-sm text-muted-foreground">Jesteś zalogowany(-a) jako {currentUser.email}.</p>
              <Button className="w-full bg-orange-700 hover:bg-orange-800" onClick={() => void claim()} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Jestem właścicielem tej firmy – dołącz
              </Button>
              <EmailCodeDialog
                open={!!codeStep}
                email={currentUser.email}
                error={codeStep?.error ?? null}
                busy={busy}
                submitLabel="Potwierdź i dołącz"
                onSubmit={code => void claim(code)}
                onResend={() => void claim()}
                onClose={() => setCodeStep(null)}
              />
            </div>
          )}
          {info?.status === 'claimed' && (
            <div className="space-y-2 text-center text-sm">
              <Clock className="mx-auto h-8 w-8 text-amber-700 dark:text-amber-400" />
              <p className="font-medium">Zgłoszenie wysłane do księgowej.</p>
              <p className="text-muted-foreground">
                Twoje konto ma inny e-mail niż zaproszenie, więc księgowa potwierdzi, że to Ty. Dostaniesz e-mail, a
                firma pojawi się na Twojej liście firm.
              </p>
            </div>
          )}
          {info?.status === 'confirmed' && (
            <div className="space-y-2 text-center text-sm">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-700 dark:text-emerald-400" />
              <p className="font-medium">Masz już dostęp do firmy.</p>
              <Button asChild className="w-full">
                <Link href={currentUser ? '/client' : '/login'}>Przejdź do MiSK</Link>
              </Button>
            </div>
          )}
          {info && ['rejected', 'revoked', 'expired', 'taken'].includes(info.status) && (
            <p className="text-center text-sm text-muted-foreground">
              To zaproszenie jest już nieaktualne. Poproś księgową o nowe.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
