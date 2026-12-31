'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, ClipboardList, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'

interface Info {
  from_company: string
  writer_name: string
  target_name: string | null
  target_email: string | null
  site: string | null
  note: string | null
  logged_in_as: string | null
  companies: { id: string; name: string }[]
  suggested_company_id: string | null
}

/**
 * Prośba zleceniodawcy „Zostań protokolantem firmy”: podwykonawca (właściciel/administrator swojej firmy)
 * przyjmuje ją jednym kliknięciem – osoba ze zleceniodawcy sporządza wtedy protokoły w jego firmie,
 * a on tylko je zatwierdza i wystawia faktury.
 */
export default function WriterOfferPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const { isLoading, isAuthenticated, logout } = useAuth()
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [companyId, setCompanyId] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ company: string; client: string; writer: string } | null>(null)
  const self = `/protokolant/zaproszenie-firmy/${token}`

  useEffect(() => {
    if (isLoading) return
    fetch(`/api/protokolant/zaproszenie-firmy/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Prośba nie istnieje')
        setInfo(j)
        setCompanyId(j.suggested_company_id ?? '')
      })
      .catch(e => setError((e as Error).message))
  }, [token, isLoading])

  const accept = async () => {
    setBusy(true)
    try {
      const r = await fetch(`/api/protokolant/zaproszenie-firmy/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się')
      setDone(j)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-md">
        {done ? (
          <CardHeader>
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10">
              <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
            </div>
            <CardTitle>Gotowe</CardTitle>
            <CardDescription>
              {done.writer} ({done.client}) jest teraz protokolantem firmy {done.company}. Gdy prześle protokół,
              dostaniesz powiadomienie – zatwierdzisz go i wystawisz fakturę w Sprzedaż → Protokoły odbioru robót.
            </CardDescription>
            <Button className="mt-3 w-full" asChild>
              <Link href="/invoices/protokoly-robot">Przejdź do protokołów</Link>
            </Button>
          </CardHeader>
        ) : !info && !error ? (
          <CardContent className="flex justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        ) : error ? (
          <CardHeader>
            <CardTitle>Nie znaleziono prośby</CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
        ) : info ? (
          <>
            <CardHeader>
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
                <ClipboardList className="h-5 w-5 text-primary" />
              </div>
              <CardTitle>{info.from_company} chce sporządzać Twoje protokoły</CardTitle>
              <CardDescription>
                {info.from_company} prosi, żeby {info.writer_name} był(a) protokolantem Twojej firmy
                {info.site ? ` (budowa: ${info.site})` : ''}. Zleceniodawca sam przygotuje i prześle protokoły odbioru
                robót, a Ty tylko je zatwierdzisz i jednym kliknięciem wystawisz fakturę. Zleceniodawca nie zobaczy
                innych danych Twojej firmy, a dostęp odbierzesz w każdej chwili.
              </CardDescription>
              {info.note && <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm">{info.note}</p>}
            </CardHeader>
            <CardContent className="space-y-3">
              {isAuthenticated ? (
                <>
                  <p className="text-sm text-muted-foreground">Zalogowano jako {info.logged_in_as}.</p>
                  {info.companies.length === 0 ? (
                    <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                      Na tym koncie nie ma firmy, w której jesteś Właścicielem albo Administratorem. Dodaj swoją firmę i
                      wróć do tego linku albo zaloguj się na konto firmy.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="wo-company">Twoja firma (podwykonawca)</Label>
                      <select
                        id="wo-company"
                        className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={companyId}
                        onChange={e => setCompanyId(e.target.value)}
                      >
                        <option value="">— wybierz firmę —</option>
                        {info.companies.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {info.companies.length === 0 ? (
                    <Button className="w-full" asChild>
                      <Link href={`/companies?add=1`}>Dodaj firmę</Link>
                    </Button>
                  ) : (
                    <Button className="w-full" disabled={busy || !companyId} onClick={accept}>
                      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Przyjmij – {info.writer_name} zostaje
                      protokolantem
                    </Button>
                  )}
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
                    <Link href={`/login?next=${encodeURIComponent(self)}`}>Mam konto w MiSK – zaloguj się</Link>
                  </Button>
                  <Button variant="outline" className="w-full" asChild>
                    <Link
                      href={`/register?next=${encodeURIComponent(self)}${info.target_email ? `&email=${encodeURIComponent(info.target_email)}` : ''}`}
                    >
                      Nie mam konta – załóż konto firmy
                    </Link>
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
