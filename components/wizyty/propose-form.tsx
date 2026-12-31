'use client'

import { useState } from 'react'
import { Loader2, Search, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { todayLocal } from '@/lib/przechowalnia/core'
import { T, fmtSlot } from '@/lib/bookings/texts'
import {
  CustomerFields,
  Field,
  MessageOutcome,
  emptyCustomer,
  selectCls,
  type Catalog,
  type MessageResult,
  type SlotRow,
} from './ui'

export interface ProposePrefill {
  customer_name?: string | null
  customer_phone?: string | null
  customer_email?: string | null
  channel?: string | null
  service_id?: string | null
  resource_id?: string | null
  reschedule_of?: string | null
}

/**
 * „Zaproponuj terminy”: MiSKa szuka wolnych terminów (różne dni), użytkownik zaznacza, które wysłać,
 * wiadomość idzie SMS-em / WhatsAppem / e-mailem (albo czeka na wysłanie z telefonu firmy).
 */
export function ProposeForm({
  companyId,
  catalog,
  prefill,
  onDone,
}: {
  companyId: string
  catalog: Catalog
  prefill?: ProposePrefill
  onDone?: () => void
}) {
  const [c, setC] = useState({
    ...emptyCustomer,
    customer_name: prefill?.customer_name ?? '',
    customer_phone: prefill?.customer_phone ?? '',
    customer_email: prefill?.customer_email ?? '',
    channel: (prefill?.channel as typeof emptyCustomer.channel) ?? 'whatsapp',
  })
  const [serviceId, setServiceId] = useState(prefill?.service_id ?? catalog.services.find(s => s.active)?.id ?? '')
  const [resourceId, setResourceId] = useState(prefill?.resource_id ?? '')
  const [fromDate, setFromDate] = useState(todayLocal())
  const [candidates, setCandidates] = useState<SlotRow[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ message: MessageResult | null; text: string } | null>(null)

  const search = async () => {
    setBusy(true)
    try {
      const qs = new URLSearchParams({ company_id: companyId, find: '8', from_date: fromDate })
      if (serviceId) qs.set('service_id', serviceId)
      if (resourceId) qs.set('resource_id', resourceId)
      if (prefill?.reschedule_of) qs.set('exclude', prefill.reschedule_of)
      const r = await api<{ slots: SlotRow[] }>(`/api/wizyty/slots?${qs}`)
      setCandidates(r.slots)
      setPicked(r.slots.slice(0, catalog.settings.offer_count).map(s => s.start))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const send = async () => {
    setBusy(true)
    try {
      const slots = (candidates ?? []).filter(s => picked.includes(s.start))
      const r = await api<{ message: MessageResult | null; text: string }>('/api/wizyty/offers', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          ...c,
          service_id: serviceId || null,
          resource_id: resourceId || null,
          slots,
          reschedule_of: prefill?.reschedule_of ?? null,
        }),
      })
      setResult(r)
      onDone?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const resName = (id: string | null) => catalog.resources.find(r => r.id === id)?.name ?? ''

  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle className="text-base">
          {prefill?.reschedule_of ? T.calendar.proposeMove : T.offers.newTitle}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid items-end gap-3 sm:grid-cols-4">
          <CustomerFields v={c} set={p => setC(x => ({ ...x, ...p }))} />
          <Field label={T.calendar.service}>
            <select className={selectCls} value={serviceId} onChange={e => setServiceId(e.target.value)}>
              <option value="">{T.calendar.noService}</option>
              {catalog.services
                .filter(s => s.active)
                .map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.duration_min} {T.minutes})
                  </option>
                ))}
            </select>
          </Field>
          {catalog.resources.some(r => r.active) && (
            <Field label={T.calendar.resource}>
              <select className={selectCls} value={resourceId} onChange={e => setResourceId(e.target.value)}>
                <option value="">{T.calendar.anyResource}</option>
                {catalog.resources
                  .filter(r => r.active)
                  .map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          <Field label={T.offers.fromDate}>
            <input type="date" className={selectCls} value={fromDate} onChange={e => setFromDate(e.target.value)} />
          </Field>
          <Button variant="outline" onClick={search} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Search className="mr-1.5 h-4 w-4" />}{' '}
            {T.offers.preview}
          </Button>
        </div>
        {candidates && (
          <div className="space-y-2">
            <p className="text-sm font-medium">{T.offers.pick}</p>
            {!candidates.length && <p className="text-sm text-muted-foreground">{T.err.noSlots}</p>}
            <div className="flex flex-wrap gap-2">
              {candidates.map(s => {
                const on = picked.includes(s.start)
                return (
                  <button
                    key={s.start}
                    type="button"
                    onClick={() =>
                      setPicked(p => (on ? p.filter(x => x !== s.start) : p.length >= 5 ? p : [...p, s.start]))
                    }
                    className={`rounded-md border px-3 py-1.5 text-sm ${on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
                  >
                    {fmtSlot(s.start)}
                    {s.resource_id && <span className="ml-1 opacity-75">· {resName(s.resource_id)}</span>}
                  </button>
                )
              })}
            </div>
            <Button onClick={send} disabled={busy || !picked.length || (!c.customer_phone && !c.customer_email)}>
              <Send className="mr-1.5 h-4 w-4" /> {T.offers.send}
            </Button>
          </div>
        )}
        {result && (
          <div className="space-y-2">
            <p className="text-sm font-medium">{T.offers.messagePreview}</p>
            <p className="whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{result.text}</p>
            <MessageOutcome message={result.message} />
          </div>
        )}
      </CardContent>
    </Card>
  )
}
