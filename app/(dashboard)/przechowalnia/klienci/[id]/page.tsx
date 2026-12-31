'use client'

import { use, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Copy, PackagePlus, Trash2 } from 'lucide-react'
import { RecordLoading } from '@/components/ui/record-loading'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { fmtDate, fmtDateTime, money } from '@/lib/przechowalnia/country'
import type { Season, SetStatus } from '@/lib/przechowalnia/core'
import { Page, SeasonBadge, StatusBadge, TiresHeader } from '@/components/przechowalnia/ui'
import { CustomerForm, type CustomerFormValue } from '@/components/przechowalnia/customer-form'

interface CustomerCard {
  customer: Record<string, unknown> & {
    id: string
    name: string
    phone: string | null
    email: string | null
    booking_token: string
    preferred_channel: 'sms' | 'email' | 'whatsapp'
  }
  vehicles: { id: string; plate: string; make: string | null; model: string | null; vin: string | null }[]
  sets: {
    id: string
    number: string
    season: Season
    brand: string | null
    size: string | null
    status: SetStatus
    storage_until: string | null
    needs_replacement: boolean
  }[]
  charges: {
    id: string
    description: string
    amount: number
    status: 'unpaid' | 'paid' | 'cancelled'
    due_date: string | null
    paid_at: string | null
    invoice_number: string | null
  }[]
  appointments: { id: string; starts_at: string; kind: 'swap'; status: 'confirmed'; plate: string | null }[]
  events: { id: string; label: string; user_name: string | null; at: string; kind: string }[]
}

/** Kartoteka klienta przechowalni: dane, pojazdy, komplety, wizyty, płatności i historia usług. */
export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { activeCompany } = useApp()
  const [card, setCard] = useState<CustomerCard | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [plate, setPlate] = useState({ plate: '', make: '', model: '', vin: '' })
  const [origin, setOrigin] = useState('')
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(card?.customer), '/przechowalnia/klienci')

  const load = useCallback(() => {
    api<CustomerCard>(`/api/przechowalnia/customers/${id}`)
      .then(setCard)
      .catch(e => {
        toast.error((e as Error).message)
        setLoadError((e as Error).message)
      })
  }, [id])
  useEffect(() => {
    setOrigin(window.location.origin)
    load()
  }, [load])

  const addVehicle = async () => {
    try {
      await api(`/api/przechowalnia/customers/${id}/vehicles`, { method: 'POST', body: JSON.stringify(plate) })
      setPlate({ plate: '', make: '', model: '', vin: '' })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const removeVehicle = async (vid: string) => {
    if (!window.confirm(T.confirmDelete)) return
    await api(`/api/przechowalnia/vehicles/${vid}`, { method: 'DELETE' }).catch(e => toast.error((e as Error).message))
    load()
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (!activeCompany || !card) return <RecordLoading error={loadError} backHref="/przechowalnia/klienci" />
  const c = card.customer
  const link = `${origin}/o/${c.booking_token}`
  const due = card.charges.filter(x => x.status === 'unpaid').reduce((a, x) => a + Number(x.amount), 0)
  const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

  return (
    <Page>
      <TiresHeader
        title={c.name}
        actions={
          <>
            <Button variant="outline" onClick={() => setEditing(e => !e)}>
              {T.edit}
            </Button>
            <Button asChild>
              <Link href={`/przechowalnia/komplety/nowy?klient=${id}`}>
                <PackagePlus className="mr-1.5 h-4 w-4" /> {T.panel.newSet}
              </Link>
            </Button>
          </>
        }
      />
      <Link
        href="/przechowalnia/klienci"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> {T.tabs.customers}
      </Link>

      {editing ? (
        <Card className="border-primary">
          <CardContent className="pt-6">
            <CustomerForm
              companyId={activeCompany.id}
              customerId={id}
              initial={{
                kind: c.kind as CustomerFormValue['kind'],
                name: c.name,
                tax_id: str(c.tax_id),
                phone: str(c.phone),
                email: str(c.email),
                address: str(c.address),
                postal_code: str(c.postal_code),
                city: str(c.city),
                price_season: str(c.price_season),
                preferred_channel: c.preferred_channel,
                consent_reminders: c.consent_reminders !== false,
                notes: str(c.notes),
              }}
              onCancel={() => setEditing(false)}
              onSaved={() => (setEditing(false), load())}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardContent className="grid gap-3 pt-6 text-sm sm:grid-cols-2">
              <p>
                <span className="block text-xs text-muted-foreground">{T.customers.phone}</span>
                {c.phone || '—'}
              </p>
              <p>
                <span className="block text-xs text-muted-foreground">{T.customers.email}</span>
                {c.email || '—'}
              </p>
              <p>
                <span className="block text-xs text-muted-foreground">{T.customers.address}</span>
                {[c.address, c.postal_code, c.city].filter(Boolean).join(', ') || '—'}
              </p>
              <p>
                <span className="block text-xs text-muted-foreground">{T.customers.channel}</span>
                {T.channel[c.preferred_channel]}
                {c.consent_reminders === false && <span className="text-amber-700"> · {T.no}</span>}
              </p>
              <p>
                <span className="block text-xs text-muted-foreground">{T.customers.price}</span>
                {c.price_season !== null && c.price_season !== undefined ? money(Number(c.price_season)) : '—'}
              </p>
              <p>
                <span className="block text-xs text-muted-foreground">{T.customers.balance}</span>
                <span className={due > 0 ? 'font-semibold text-red-600' : ''}>{money(due)}</span>
              </p>
              {str(c.notes) && <p className="sm:col-span-2">{str(c.notes)}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{T.customers.bookingLink}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Input readOnly aria-label={T.customers.bookingLink} value={link} onFocus={e => e.target.select()} />
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigator.clipboard.writeText(link).then(() => toast.success(T.customers.copied))}
              >
                <Copy className="mr-1.5 h-4 w-4" /> {T.customers.copyLink}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.customers.vehicles}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {card.vehicles.map(v => (
              <div key={v.id} className="flex items-center gap-2">
                <span className="font-mono font-semibold">{v.plate}</span>
                <span>{[v.make, v.model].filter(Boolean).join(' ')}</span>
                <span className="text-xs text-muted-foreground">{v.vin}</span>
                <button
                  type="button"
                  className="ml-auto text-red-600"
                  onClick={() => removeVehicle(v.id)}
                  aria-label={T.delete}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-5">
              <Input
                placeholder={T.customers.plate}
                value={plate.plate}
                onChange={e => setPlate(p => ({ ...p, plate: e.target.value.toUpperCase() }))}
              />
              <Input
                placeholder={T.customers.make}
                value={plate.make}
                onChange={e => setPlate(p => ({ ...p, make: e.target.value }))}
              />
              <Input
                placeholder={T.customers.model}
                value={plate.model}
                onChange={e => setPlate(p => ({ ...p, model: e.target.value }))}
              />
              <Input
                placeholder={T.customers.vin}
                value={plate.vin}
                onChange={e => setPlate(p => ({ ...p, vin: e.target.value }))}
              />
              <Button variant="outline" onClick={addVehicle} disabled={!plate.plate}>
                {T.customers.addVehicle}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.customers.sets}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {card.sets.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
            {card.sets.map(s => (
              <Link
                key={s.id}
                href={`/przechowalnia/komplety/${s.id}`}
                className="flex flex-wrap items-center gap-2 rounded p-1 hover:bg-muted"
              >
                <span className="font-mono font-medium">{s.number}</span>
                <SeasonBadge season={s.season} />
                <span>{[s.brand, s.size].filter(Boolean).join(' · ')}</span>
                {s.needs_replacement && <Badge className="bg-red-100 text-red-800">{T.sets.replace}</Badge>}
                <span className="ml-auto">
                  <StatusBadge status={s.status} />
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.customers.payments}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {card.charges.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
            {card.charges.map(x => (
              <div key={x.id} className="flex flex-wrap gap-2">
                <span>{x.description}</span>
                {x.invoice_number && <span className="text-xs text-muted-foreground">{x.invoice_number}</span>}
                <span className="ml-auto font-medium">{money(x.amount)}</span>
                <Badge variant="outline">{T.chargeStatus[x.status]}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{T.customers.visits}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {card.appointments.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
            {card.appointments.map(a => (
              <div key={a.id} className="flex gap-2">
                <span>{fmtDateTime(a.starts_at)}</span>
                <span>{T.apptKind[a.kind]}</span>
                <span className="ml-auto text-xs text-muted-foreground">{T.apptStatus[a.status]}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{T.customers.history}</CardTitle>
        </CardHeader>
        <CardContent className="max-h-96 space-y-1 overflow-y-auto text-sm">
          {card.events.length === 0 && <p className="text-muted-foreground">{T.none}</p>}
          {card.events.map(e => (
            <div key={e.id} className="flex gap-2">
              <span className="whitespace-nowrap text-xs text-muted-foreground">{fmtDate(e.at)}</span>
              <span>{e.label}</span>
              {e.user_name && <span className="ml-auto text-xs text-muted-foreground">{e.user_name}</span>}
            </div>
          ))}
        </CardContent>
      </Card>
    </Page>
  )
}
