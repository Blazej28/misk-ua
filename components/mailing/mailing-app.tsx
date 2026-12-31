'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Loader2, Pause, Play } from 'lucide-react'
import { toast } from 'sonner'
import { mailApi } from '@/components/mail/mail-api'
import { useMailCompany } from '@/components/mail/mail-company'
import { MailingBlocked } from '@/components/mailing/mailing-blocked'
import { MailingContacts } from '@/components/mailing/mailing-contacts'
import { MailingHistory } from '@/components/mailing/mailing-history'
import { MailingImport } from '@/components/mailing/mailing-import'
import { MailingTemplates } from '@/components/mailing/mailing-templates'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MAX_DAILY_LIMIT } from '@/lib/mailing/core'
import type { MailingState } from '@/lib/mailing/server'
import { OfficeCompanyBar } from '@/lib/office/use-office-company'

export type MailingAct = (
  body: Record<string, unknown>,
) => Promise<(Record<string, unknown> & { state: MailingState }) | null>

export function MailingApp() {
  const mc = useMailCompany()
  const { companyId, ready } = mc
  const [state, setState] = useState<MailingState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      setState(await mailApi<MailingState>(`/api/poczta/mailing?companyId=${encodeURIComponent(companyId)}`))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [companyId])
  useEffect(() => {
    setState(null)
    setError(null)
    if (ready) void load()
  }, [ready, load])

  const act: MailingAct = async body => {
    setBusy(true)
    try {
      const r = await mailApi<Record<string, unknown> & { state: MailingState }>('/api/poczta/mailing', {
        method: 'POST',
        body: JSON.stringify({ companyId, ...body }),
      })
      setState(r.state)
      return r
    } catch (e) {
      toast.error((e as Error).message)
      // Odmowa zmiany zwykle znaczy, że lista jest już inna niż na ekranie
      void load()
      return null
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 pt-2 pb-10 sm:px-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-3 text-muted-foreground">
          <Link href="/poczta">
            <ArrowLeft className="mr-1 h-4 w-4" />
            Poczta
          </Link>
        </Button>
        <h1 className="text-2xl font-semibold">Lista mailingowa</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Pierwszy mail pyta firmę o zgodę. Gdy odpisze TAK, MiSK od razu wysyła ofertę. Bez odpowiedzi nie pisze
          ponownie.
        </p>
      </div>
      {mc.accountant && <OfficeCompanyBar state={mc.officeState} />}
      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          {error}
        </p>
      ) : !ready || (companyId && !state) ? (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Wczytywanie" />
      ) : !companyId || !state ? (
        <p className="text-sm text-muted-foreground">Wybierz firmę u góry ekranu.</p>
      ) : (
        <Tabs defaultValue="adresy">
          <TabsList>
            <TabsTrigger value="adresy">Adresy</TabsTrigger>
            <TabsTrigger value="zablokowane">
              <span>Zablokowane</span>
              {state.blocked.length > 0 && <span className="ml-1">({state.blocked.length})</span>}
            </TabsTrigger>
            <TabsTrigger value="szablony">Szablony</TabsTrigger>
            <TabsTrigger value="historia">Historia</TabsTrigger>
          </TabsList>
          <TabsContent value="adresy" className="mt-4 space-y-5">
            <SendingCard key={JSON.stringify(state.settings)} state={state} act={act} busy={busy} />
            <MailingImport act={act} busy={busy} />
            <MailingContacts state={state} act={act} busy={busy} companyId={companyId} />
          </TabsContent>
          <TabsContent value="zablokowane" className="mt-4">
            <MailingBlocked state={state} act={act} busy={busy} companyId={companyId} />
          </TabsContent>
          <TabsContent value="szablony" className="mt-4">
            <MailingTemplates state={state} act={act} busy={busy} />
          </TabsContent>
          <TabsContent value="historia" className="mt-4">
            <MailingHistory companyId={companyId} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

function SendingCard({ state, act, busy }: { state: MailingState; act: MailingAct; busy: boolean }) {
  const s = state.settings
  const [accountId, setAccountId] = useState(s.accountId ?? state.accounts[0]?.id ?? '')
  const [ask, setAsk] = useState(s.askTemplateId ?? '')
  const [offer, setOffer] = useState(s.offerTemplateId ?? '')
  const [limit, setLimit] = useState(String(s.dailyLimit))
  const save = async (active: boolean, message: string) => {
    const r = await act({
      action: 'settings',
      active,
      accountId,
      askTemplateId: ask,
      offerTemplateId: offer,
      dailyLimit: Number(limit),
    })
    if (r) toast.success(message)
  }
  const waiting = state.contacts.filter(c => c.status === 'queued' || c.status === 'agreed').length
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="text-base">{s.active ? 'Wysyłka włączona' : 'Wysyłka wyłączona'}</CardTitle>
          <p className="text-sm text-muted-foreground">
            W kolejce: {waiting}. Wysłane dzisiaj: {state.sentToday} z {s.dailyLimit}.
          </p>
        </div>
        {s.active ? (
          <Button variant="outline" disabled={busy} onClick={() => save(false, 'Wysyłka wstrzymana')}>
            <Pause className="mr-2 h-4 w-4" />
            Wstrzymaj
          </Button>
        ) : (
          <Button
            disabled={busy || !state.accounts.length}
            onClick={() => save(true, 'Wysyłka włączona. Pierwszy mail wyjdzie w ciągu 15 minut w godzinach pracy')}
          >
            <Play className="mr-2 h-4 w-4" />
            Uruchom
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {s.lastError && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            {s.lastError}
          </p>
        )}
        {!state.accounts.length ? (
          <p className="text-sm">
            Najpierw podłącz skrzynkę, z której mają wychodzić maile.{' '}
            <Link href="/poczta?podlacz=1" className="font-medium text-primary underline">
              Podłącz skrzynkę
            </Link>
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Pick
              label="Skrzynka"
              value={accountId}
              onChange={setAccountId}
              options={state.accounts.map(a => [a.id, a.email])}
            />
            <Pick
              label="Pytanie o zgodę"
              value={ask}
              onChange={setAsk}
              options={state.templates.filter(t => t.kind === 'ask').map(t => [t.id, t.name])}
            />
            <Pick
              label="Oferta po zgodzie"
              value={offer}
              onChange={setOffer}
              options={state.templates.filter(t => t.kind === 'offer').map(t => [t.id, t.name])}
            />
            <div className="space-y-1.5">
              <Label htmlFor="mailing-limit">Maili dziennie (do {MAX_DAILY_LIMIT})</Label>
              <Input
                id="mailing-limit"
                type="number"
                min={1}
                max={MAX_DAILY_LIMIT}
                value={limit}
                onChange={e => setLimit(e.target.value)}
              />
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Pytania wychodzą po trochu w dni robocze od 9 do 16. Trzy zwroty lub błędy w ciągu doby wstrzymują wysyłkę.
          </p>
          {state.accounts.length > 0 && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => save(s.active, 'Zapisano ustawienia')}>
              Zapisz ustawienia
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function Pick(p: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label>{p.label}</Label>
      <Select value={p.value} onValueChange={p.onChange}>
        <SelectTrigger className="w-full" aria-label={p.label}>
          <SelectValue placeholder="Wybierz" />
        </SelectTrigger>
        <SelectContent>
          {p.options.map(([id, name]) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
