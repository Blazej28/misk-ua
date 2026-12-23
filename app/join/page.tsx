'use client'

import { isValidUaCompanyCode } from '@/lib/country/ua/ids'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Building2, Clock, Loader2, LogOut, Mail, Send, UserRound, X } from 'lucide-react'
import { CreatePersonalDialog } from '@/components/personal/create-personal-dialog'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { JOIN_POSITIONS } from '@/lib/join-positions'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface JoinData {
  user: { name: string; email: string; role: string }
  hasCompanies: boolean
  invitations: { id: string; company: string; nip: string | null; roleLabel: string; invitedBy: string | null }[]
  requests: { id: string; status: string; created_at: string; company: string; nip: string | null }[]
}

const REQUEST_STATUS: Record<string, { label: string; className: string }> = {
  pending: { label: 'czeka na akceptację', className: 'bg-amber-100 text-amber-800 border-amber-200' },
  accepted: { label: 'zaakceptowana', className: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  rejected: { label: 'odrzucona', className: 'bg-red-100 text-red-800 border-red-200' },
  revoked: { label: 'anulowana', className: 'bg-muted text-muted-foreground' },
}

/** Dołącz do firmy: zaproszenia na mój adres i prośba o dostęp po NIP. */
export default function JoinPage() {
  const { isAuthenticated, isLoading, logout, currentUser } = useAuth()
  const router = useRouter()
  const [data, setData] = useState<JoinData | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [nip, setNip] = useState('')
  const [message, setMessage] = useState('')
  const [position, setPosition] = useState('')
  const [personalOpen, setPersonalOpen] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch('/api/join', { cache: 'no-store' })
    if (res.status === 401) {
      router.replace('/login?next=/join')
      return
    }
    const json = await res.json()
    // Superadmin widzi wszystkie firmy platformy bez wpisu w company_users: ta strona nie jest dla niego
    if (json.success && json.user?.role === 'super_admin') {
      router.replace('/client')
      return
    }
    if (json.success) setData(json)
  }, [router])

  useEffect(() => {
    if (isLoading) return
    if (!isAuthenticated) {
      router.replace('/login?next=/join')
      return
    }
    load()
  }, [isLoading, isAuthenticated, load, router])

  const answer = async (invitationId: string, action: 'accept' | 'decline') => {
    setBusy(invitationId)
    try {
      const res = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, invitationId }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się')
      if (action === 'accept') {
        // Dołączenie tylko z linku z e-maila (potwierdza, że adres należy do Ciebie)
        toast.success(`Wysłaliśmy link na adres ${json.email}. Otwórz go, żeby dołączyć do firmy.`, { duration: 10000 })
        return
      }
      toast.success('Odrzucono zaproszenie')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    } finally {
      setBusy(null)
    }
  }

  const sendRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy('request')
    try {
      const res = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request', nip, message, position }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się wysłać prośby')
      toast.success(
        json.alreadyPending
          ? `Prośba do ${json.company} już czeka na akceptację`
          : `Wysłano prośbę do ${json.company}. Właściciel zdecyduje, co możesz robić.`,
      )
      setNip('')
      setMessage('')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się wysłać prośby')
    } finally {
      setBusy(null)
    }
  }

  if (isLoading || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background px-4 py-10">
      <div className="mx-auto max-w-xl space-y-6">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2"
          onClick={() => {
            // Protokolant wraca do swoich protokołów, inni na poprzednią stronę
            if (currentUser?.protocol_writer) router.push('/protokolant')
            else if (window.history.length > 1) router.back()
            else router.push(data.hasCompanies ? '/client' : '/')
          }}
        >
          <ArrowLeft className="mr-1.5 h-4 w-4" /> {currentUser?.protocol_writer ? 'Wróć do protokołów' : 'Wstecz'}
        </Button>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Dołącz do firmy</h1>
            <p className="text-sm text-muted-foreground">
              Zalogowano jako {data.user.name} ({data.user.email})
            </p>
          </div>
          <div className="flex gap-2">
            {data.hasCompanies && (
              <Button variant="outline" size="sm" asChild>
                <Link href="/client">Moje firmy</Link>
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                logout()
                router.replace('/login')
              }}
            >
              <LogOut className="h-4 w-4 mr-1" /> Wyloguj
            </Button>
          </div>
        </div>

        {!data.hasCompanies && (
          <p className="rounded-lg border bg-muted/40 p-3 text-sm">
            Twoje konto nie ma jeszcze dostępu do żadnej firmy. Przyjmij zaproszenie albo poproś właściciela firmy o
            dostęp. Właściciel zdecyduje, co będziesz mógł robić.
          </p>
        )}

        {/* Konto prywatne: własne podatki bez firmy */}
        <Card className="border-primary/30 bg-primary/[0.03]">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-3">
              <UserRound className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div>
                <p className="font-medium">Chcesz rozliczyć własne podatki?</p>
                <p className="text-sm text-muted-foreground">Załóż konto prywatne bez firmy: PIT-37, PIT-38, PIT-36, PIT-28 i odczyt PIT-11.</p>
              </div>
            </div>
            <Button size="sm" onClick={() => setPersonalOpen(true)}>Załóż konto prywatne</Button>
          </CardContent>
        </Card>
        <CreatePersonalDialog open={personalOpen} onOpenChange={setPersonalOpen} defaultName={data.user.name} onCreated={() => { window.location.href = '/prywatne' }} />

        {data.invitations.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Mail className="h-5 w-5" /> Zaproszenia dla Ciebie
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.invitations.map(i => (
                <div key={i.id} className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="font-medium">{i.company}</div>
                    <div className="text-xs text-muted-foreground">
                      {i.nip ? `NIP ${i.nip} · ` : ''}rola: {i.roleLabel}
                      {i.invitedBy ? ` · zaprasza ${i.invitedBy}` : ''}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy === i.id} onClick={() => answer(i.id, 'accept')}>
                      {busy === i.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4 mr-1" />}
                      Wyślij link
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy === i.id} onClick={() => answer(i.id, 'decline')}>
                      <X className="h-4 w-4 mr-1" /> Odrzuć
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Building2 className="h-5 w-5" /> Poproś o dostęp do firmy
            </CardTitle>
            <CardDescription>
              Введіть код ЄДРПОУ або РНОКПП компанії. Власник отримає запит і надасть вам доступ.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={sendRequest} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="join-nip">Код компанії (ЄДРПОУ або РНОКПП)</Label>
                <Input
                  id="join-nip"
                  inputMode="numeric"
                  placeholder="12345678"
                  value={nip}
                  onChange={e => setNip(e.target.value.replace(/[^\d-\s]/g, '').slice(0, 13))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="join-position">Kim jesteś w tej firmie?</Label>
                <select
                  id="join-position"
                  value={position}
                  onChange={e => setPosition(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">Wybierz (opcjonalnie)…</option>
                  {JOIN_POSITIONS.map(p => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="join-msg">Wiadomość do właściciela (opcjonalnie)</Label>
                <Textarea
                  id="join-msg"
                  maxLength={500}
                  placeholder="Np. jestem nową osobą w dziale sprzedaży, potrzebuję wystawiać faktury"
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={busy === 'request' || !isValidUaCompanyCode(nip)}>
                {busy === 'request' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
                Wyślij prośbę
              </Button>
            </form>
          </CardContent>
        </Card>

        {data.requests.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Clock className="h-5 w-5" /> Twoje prośby
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.requests.map(r => {
                const st = REQUEST_STATUS[r.status] ?? REQUEST_STATUS.pending
                return (
                  <div key={r.id} className="flex items-center justify-between gap-3 text-sm">
                    <div>
                      <span className="font-medium">{r.company}</span>
                      <span className="text-muted-foreground">
                        {' '}
                        · {new Date(r.created_at).toLocaleDateString('pl-PL')}
                      </span>
                    </div>
                    <Badge variant="outline" className={st.className}>
                      {st.label}
                    </Badge>
                  </div>
                )
              })}
              {data.requests.some(r => r.status === 'accepted') && (
                <Button variant="outline" size="sm" className="mt-2" onClick={() => (window.location.href = '/client')}>
                  Przejdź do panelu
                </Button>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
