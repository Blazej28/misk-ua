'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, Camera, Loader2, MessageSquare, PackagePlus, Search, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { fmtDate, fmtDateTime, money } from '@/lib/przechowalnia/country'
import { daysBetween, matchesQuery, occupancy } from '@/lib/przechowalnia/core'
import { describeReading } from '@/lib/przechowalnia/reading'
import {
  MigrationNotice,
  Page,
  SeasonBadge,
  Stat,
  StatusBadge,
  TiresHeader,
  placeLabel,
  tiresText,
} from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'

/** Przechowalnia opon – panel właściciela: liczby, wyszukiwarka, najbliższe wymiany, wiadomości do wysłania. */
export default function TiresPanel() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const { data, needsMigration, reload } = useOverview(companyId)
  const [q, setQ] = useState('')

  const view = useMemo(() => {
    if (!data) return null
    const cust = new Map(data.customers.map(c => [c.id, c]))
    const plates = new Map<string, string[]>()
    for (const v of data.vehicles) plates.set(v.customer_id, [...(plates.get(v.customer_id) ?? []), v.plate])
    const stored = data.sets.filter(s => s.status === 'stored')
    const occ = occupancy({ locations: data.locations, sets: data.sets })
    const year = data.today.slice(0, 4)
    const month = data.today.slice(0, 7)
    const paid = data.charges.filter(c => c.status === 'paid' && c.paid_at)
    const overdue = data.charges.filter(c => c.status === 'unpaid' && c.due_date && c.due_date < data.today)
    const vehicleOf = (id: string | null) => data.vehicles.find(v => v.id === id)?.plate ?? ''
    const results =
      q.trim().length >= 2
        ? {
            customers: data.customers
              .filter(c => matchesQuery([c.name, c.phone, c.email, ...(plates.get(c.id) ?? [])], q))
              .slice(0, 20),
            sets: data.sets
              .filter(s =>
                matchesQuery(
                  [
                    s.number,
                    s.size,
                    s.brand,
                    cust.get(s.customer_id)?.name,
                    cust.get(s.customer_id)?.phone,
                    vehicleOf(s.vehicle_id),
                    ...(plates.get(s.customer_id) ?? []),
                  ],
                  q,
                ),
              )
              .slice(0, 30),
          }
        : null
    return {
      cust,
      vehicleOf,
      stored,
      occ,
      activeCustomers: new Set(stored.map(s => s.customer_id)).size,
      revenueYear: paid.filter(c => c.paid_at!.startsWith(year)).reduce((a, c) => a + Number(c.amount), 0),
      revenueMonth: paid.filter(c => c.paid_at!.startsWith(month)).reduce((a, c) => a + Number(c.amount), 0),
      overdue,
      overdueSum: overdue.reduce((a, c) => a + Number(c.amount), 0),
      replace: stored.filter(s => s.needs_replacement),
      ending: stored
        .filter(s => s.storage_until && daysBetween(data.today, s.storage_until) <= 30)
        .sort((a, b) => (a.storage_until! < b.storage_until! ? -1 : 1)),
      requests: data.appointments.filter(a => a.status === 'requested'),
      upcoming: data.appointments.filter(a => a.status === 'confirmed').slice(0, 10),
      results,
    }
  }, [data, q])

  const markSent = async (id: string, status: 'sent' | 'skipped') => {
    try {
      await api(`/api/przechowalnia/messages/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const dismissDraft = async (id: string) => {
    try {
      await api(`/api/przechowalnia/drafts/${id}`, { method: 'DELETE' })
      toast.success(T.photo.dismissed)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>

  return (
    <Page>
      <TiresHeader
        title={T.panel.title}
        subtitle={T.panel.subtitle}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/przechowalnia/klienci?nowy=1">
                <UserPlus className="mr-1.5 h-4 w-4" /> {T.panel.newCustomer}
              </Link>
            </Button>
            <Button asChild>
              <Link href="/przechowalnia/komplety/nowy">
                <PackagePlus className="mr-1.5 h-4 w-4" /> {T.panel.newSet}
              </Link>
            </Button>
          </>
        }
      />
      <MigrationNotice show={needsMigration} />
      <div className="relative">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          className="h-10 pl-9 text-base"
          placeholder={T.searchPlaceholder}
          value={q}
          onChange={e => setQ(e.target.value)}
          autoFocus
        />
      </div>

      {!data || !view ? (
        !needsMigration && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : view.results ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.panel.searchResults}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {!view.results.customers.length && !view.results.sets.length && (
              <p className="text-sm text-muted-foreground">{T.nothingFound}</p>
            )}
            {view.results.sets.map(s => (
              <Link
                key={s.id}
                href={`/przechowalnia/komplety/${s.id}`}
                className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm hover:bg-muted"
              >
                <span className="font-mono font-semibold">{s.number}</span>
                <SeasonBadge season={s.season} />
                <StatusBadge status={s.status} />
                <span>{view.cust.get(s.customer_id)?.name}</span>
                <span className="text-muted-foreground">{view.vehicleOf(s.vehicle_id)}</span>
                <span className="text-muted-foreground">{tiresText(s)}</span>
                {s.status === 'stored' && (
                  <span className="ml-auto font-mono">
                    {placeLabel(data.locations, s.location_id) || T.sets.noPlace}
                  </span>
                )}
              </Link>
            ))}
            {view.results.customers.map(c => (
              <Link
                key={c.id}
                href={`/przechowalnia/klienci/${c.id}`}
                className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm hover:bg-muted"
              >
                <span className="font-medium">{c.name}</span>
                <span className="text-muted-foreground">{[c.phone, c.email].filter(Boolean).join(' · ')}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Stat label={T.panel.stored} value={String(view.stored.length)} />
            <Stat
              label={T.panel.activeCustomers}
              value={String(view.activeCustomers)}
              hint={T.panel.activeCustomersHint}
            />
            <Stat
              label={T.panel.freePlaces}
              value={String(view.occ.free)}
              hint={T.panel.freePlacesHint(view.occ.capacity, view.occ.withoutPlace)}
            />
            <Stat
              label={T.panel.revenue}
              value={money(view.revenueYear)}
              hint={T.panel.revenueHint(money(view.revenueMonth))}
            />
            <Stat
              label={T.panel.overdue}
              value={money(view.overdueSum)}
              hint={T.panel.overdueHint(view.overdue.length)}
              danger={view.overdue.length > 0}
            />
            <Stat label={T.panel.toReplace} value={String(view.replace.length)} hint={T.panel.toReplaceHint} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="h-4 w-4" /> {T.panel.upcoming}
                </CardTitle>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/przechowalnia/kalendarz">{T.tabs.calendar}</Link>
                </Button>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {view.requests.length > 0 && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 p-2 dark:bg-amber-500/10">
                    <p className="mb-1 font-medium">{T.panel.requests}</p>
                    {view.requests.map(a => (
                      <p key={a.id}>
                        {fmtDateTime(a.starts_at)} – {view.cust.get(a.customer_id ?? '')?.name ?? a.contact_name}{' '}
                        {a.plate}
                      </p>
                    ))}
                  </div>
                )}
                {view.upcoming.length === 0 && <p className="text-muted-foreground">{T.panel.noUpcoming}</p>}
                {view.upcoming.map(a => (
                  <div key={a.id} className="flex flex-wrap gap-2">
                    <span className="font-medium">{fmtDateTime(a.starts_at)}</span>
                    <span>{view.cust.get(a.customer_id ?? '')?.name ?? a.contact_name}</span>
                    <span className="text-muted-foreground">{a.plate}</span>
                    <Badge variant="outline">{T.apptKind[a.kind]}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>

            {(data.drafts ?? []).length > 0 && (
              <Card className="border-primary/40">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Camera className="h-4 w-4" /> {T.photo.drafts}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">{T.photo.draftsHint}</p>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {(data.drafts ?? []).map(d => (
                    <div key={d.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
                      {d.photo_count > 0 && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`/api/przechowalnia/drafts/${d.id}/photos/0`}
                          alt=""
                          className="h-12 w-12 rounded object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{describeReading(d.reading)}</p>
                        <p className="text-xs text-muted-foreground">
                          {[
                            view.cust.get(d.customer_id ?? '')?.name,
                            d.plate,
                            T.photo.draftFrom(d.user_name ?? 'WhatsApp', fmtDateTime(d.created_at)),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                      <Button size="sm" asChild>
                        <Link href={`/przechowalnia/komplety/nowy?szkic=${d.id}`}>{T.photo.openDraft}</Link>
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => dismissDraft(d.id)}>
                        {T.photo.dismiss}
                      </Button>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <MessageSquare className="h-4 w-4" /> {T.panel.outbox}
                </CardTitle>
                <p className="text-xs text-muted-foreground">{T.panel.outboxHint}</p>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {data.outbox.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
                {data.outbox.map(m => (
                  <div key={m.id} className="space-y-1 rounded-md border p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{T.channel[m.channel as 'sms']}</Badge>
                      <span className="font-medium">{view.cust.get(m.customer_id)?.name}</span>
                      <span className="text-muted-foreground">{T.msgKind[m.kind] ?? m.kind}</span>
                    </div>
                    <p className="whitespace-pre-line text-xs text-muted-foreground">{m.body}</p>
                    <div className="flex gap-2">
                      {m.open_url && (
                        <Button size="sm" asChild onClick={() => setTimeout(() => markSent(m.id, 'sent'), 500)}>
                          <a href={m.open_url} target="_blank" rel="noreferrer">
                            {T.panel.send}
                          </a>
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => markSent(m.id, 'sent')}>
                        {T.panel.markSent}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => markSent(m.id, 'skipped')}>
                        {T.delete}
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{T.panel.endingSoon}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {view.ending.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
                {view.ending.slice(0, 15).map(s => (
                  <Link key={s.id} href={`/przechowalnia/komplety/${s.id}`} className="flex gap-2 hover:underline">
                    <span className="font-mono">{s.number}</span>
                    <span>{view.cust.get(s.customer_id)?.name}</span>
                    <span className="ml-auto text-muted-foreground">{fmtDate(s.storage_until)}</span>
                  </Link>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{T.panel.toReplace}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {view.replace.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
                {view.replace.slice(0, 15).map(s => (
                  <Link key={s.id} href={`/przechowalnia/komplety/${s.id}`} className="flex gap-2 hover:underline">
                    <span className="font-mono">{s.number}</span>
                    <span>{view.cust.get(s.customer_id)?.name}</span>
                    <span className="ml-auto text-muted-foreground">
                      {s.tread_mm.length ? `${Math.min(...s.tread_mm)} mm` : T.condition[s.condition as 'worn']}
                    </span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </Page>
  )
}
