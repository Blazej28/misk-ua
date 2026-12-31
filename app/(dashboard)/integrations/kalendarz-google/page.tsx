'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, CalendarDays, CalendarPlus, Copy, ExternalLink, Loader2, Unlink } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CalendarEventDialog } from '@/components/gcal/calendar-event-dialog'
import { useApp } from '@/lib/context'
import { GT } from '@/lib/gcal/texts'

/**
 * Integracje → „Kalendarz Google”: połączenie osoby z jej Kalendarzem Google, podgląd 7 dni, „Dodaj spotkanie”
 * i wizyty z maili rezerwacji (Booksy) przekazanych na adres MiSK firmy. Plik identyczny w PL, SK i UA.
 */
interface Status {
  configured: boolean
  connected: boolean
  email?: string | null
  error?: string | null
  code?: string | null
  events?: { id: string | null; title: string; when: string; location: string | null; link: string | null }[]
  booking?: { companyId: string | null; companyName: string | null; auto: boolean }
  inboxAddress?: string | null
}

export default function Page() {
  return (
    <Suspense>
      <CalendarPage />
    </Suspense>
  )
}

function CalendarPage() {
  const { activeCompany } = useApp()
  const sp = useSearchParams()
  const [st, setSt] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [addOpen, setAddOpen] = useState(false)

  const load = useCallback(async () => {
    const r = await fetch(`/api/kalendarz-google${activeCompany ? `?company_id=${activeCompany.id}` : ''}`, {
      cache: 'no-store',
    })
    const d = await r.json().catch(() => null)
    setSt(r.ok && d ? d : { configured: false, connected: false, error: d?.error ?? GT.errGeneric })
  }, [activeCompany])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const err = sp.get('error')
    if (err) toast.error(err)
    if (sp.get('connected')) toast.success(GT.connectedOk)
  }, [sp])

  const disconnect = async () => {
    if (!window.confirm(GT.disconnectConfirm)) return
    setBusy(true)
    await fetch('/api/kalendarz-google', { method: 'DELETE' }).catch(() => null)
    setBusy(false)
    toast.success(GT.disconnectedOk)
    load()
  }

  const saveBooking = async (companyId: string | null, auto: boolean) => {
    setBusy(true)
    const r = await fetch('/api/kalendarz-google', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: companyId, auto }),
    })
    setBusy(false)
    if (!r.ok) {
      toast.error((await r.json().catch(() => ({}))).error ?? GT.errGeneric)
      return
    }
    toast.success(GT.bookingSaved)
    load()
  }

  const thisCompanyOn = !!st?.booking?.companyId && st.booking.companyId === activeCompany?.id && st.booking.auto

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-2">
        <Button aria-label="Wstecz" asChild variant="ghost" size="icon">
          <Link href="/integrations">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <CalendarDays className="h-6 w-6 text-blue-600" />
        <h1 className="text-2xl font-bold tracking-tight">{GT.title}</h1>
      </div>
      <p className="text-sm text-muted-foreground">{GT.subtitle}</p>

      {!st ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : !st.connected ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{GT.notConnected}</CardTitle>
            <CardDescription>{st.configured ? GT.integrationDesc : GT.notConfigured}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button disabled={!st.configured} onClick={() => (window.location.href = '/api/kalendarz-google/start')}>
              <CalendarDays className="mr-2 h-4 w-4" /> {GT.connect}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="text-base">{GT.connectedAs(st.email ?? 'Google')}</CardTitle>
                {st.error && <CardDescription className="mt-1 text-red-600">{st.error}</CardDescription>}
              </div>
              <div className="flex shrink-0 gap-2">
                {st.code === 'expired' ? (
                  <Button size="sm" onClick={() => (window.location.href = '/api/kalendarz-google/start')}>
                    {GT.reconnect}
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setAddOpen(true)}>
                    <CalendarPlus className="mr-1.5 h-4 w-4" /> {GT.addEvent}
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={disconnect} disabled={busy}>
                  <Unlink className="mr-1.5 h-4 w-4" /> {GT.disconnect}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <h3 className="mb-2 text-sm font-semibold">{GT.upcoming}</h3>
              {!st.events?.length ? (
                <p className="text-sm text-muted-foreground">{GT.noEvents}</p>
              ) : (
                <ul className="divide-y rounded-lg border text-sm">
                  {st.events.map((e, i) => (
                    <li key={e.id ?? i} className="flex items-center gap-3 px-3 py-2">
                      <span className="w-40 shrink-0 tabular-nums text-muted-foreground">{e.when}</span>
                      <span className="min-w-0 flex-1 truncate">
                        {e.title}
                        {e.location && <span className="text-muted-foreground"> · {e.location}</span>}
                      </span>
                      {e.link && (
                        <a
                          href={e.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-muted-foreground hover:text-foreground"
                          title={GT.openInGoogle}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                {GT.bookingTitle}
                {st.booking?.companyId && st.booking.auto && (
                  <Badge className="bg-green-100 text-green-700">{st.booking.companyName ?? ''}</Badge>
                )}
              </CardTitle>
              <CardDescription>{GT.bookingDesc}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {activeCompany && (
                <label className="flex items-center gap-3">
                  <Switch
                    checked={thisCompanyOn}
                    disabled={busy}
                    onCheckedChange={v => saveBooking(v ? activeCompany.id : null, true)}
                  />
                  <span>
                    {GT.bookingAuto}: <b>{activeCompany.name}</b>
                  </span>
                </label>
              )}
              {st.booking?.companyId && st.booking.companyId !== activeCompany?.id && st.booking.auto && (
                <p className="text-muted-foreground">
                  {GT.bookingCompany}: <b>{st.booking.companyName}</b>
                </p>
              )}
              {thisCompanyOn && st.inboxAddress && (
                <div className="space-y-2 rounded-lg bg-muted/50 p-3">
                  <p>{GT.bookingAddress}</p>
                  <div className="flex items-center gap-2">
                    <code className="rounded bg-background px-2 py-1">{st.inboxAddress}</code>
                    <Button
                      aria-label="Kopiuj"
                      size="icon"
                      variant="ghost"
                      onClick={() => {
                        navigator.clipboard.writeText(st.inboxAddress!).catch(() => {})
                        toast.success(st.inboxAddress!)
                      }}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">{GT.bookingHowTo}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
      <CalendarEventDialog
        open={addOpen}
        onOpenChange={v => {
          setAddOpen(v)
          if (!v) load()
        }}
      />
    </div>
  )
}
