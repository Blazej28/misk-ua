'use client'

import { useCallback, useEffect, useState } from 'react'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { fmtDate } from '@/lib/przechowalnia/country'
import { addDays, todayLocal } from '@/lib/przechowalnia/core'
import { T } from '@/lib/bookings/texts'
import {
  BookingsHeader,
  CustomerFields,
  Field,
  MigrationNotice,
  Page,
  emptyCustomer,
  selectCls,
  useCatalog,
} from '@/components/wizyty/ui'

interface WaitRow {
  id: string
  customer_name: string
  customer_phone: string | null
  customer_email: string | null
  channel: string | null
  service_id: string | null
  resource_id: string | null
  date_from: string
  date_to: string
  notes: string | null
  status: 'waiting' | 'offered'
  notified_at: string | null
}

/** Lista oczekujących na wcześniejszy termin – po odwołaniu wizyty dostają propozycję zwolnionego terminu. */
export default function WaitlistPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const { data: catalog, needsMigration } = useCatalog(companyId)
  const [rows, setRows] = useState<WaitRow[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [v, setV] = useState({
    ...emptyCustomer,
    service_id: '',
    resource_id: '',
    date_from: todayLocal(),
    date_to: addDays(todayLocal(), 14),
    notes: '',
  })
  const load = useCallback(() => {
    if (!companyId) return
    api<{ waitlist: WaitRow[] }>(`/api/wizyty/waitlist?company_id=${companyId}`)
      .then(r => setRows(r.waitlist))
      .catch(e => toast.error((e as Error).message))
  }, [companyId])
  useEffect(load, [load])
  const save = async (body: Record<string, unknown>) => {
    try {
      await api('/api/wizyty/waitlist', { method: 'POST', body: JSON.stringify({ company_id: companyId, ...body }) })
      load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    }
  }
  const svc = (id: string | null) => catalog?.services.find(s => s.id === id)?.name
  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <BookingsHeader
        title={T.waitlist.title}
        subtitle={T.waitlist.subtitle}
        actions={
          <Button onClick={() => setAdding(a => !a)}>
            <UserPlus className="mr-1.5 h-4 w-4" /> {T.waitlist.add}
          </Button>
        }
      />
      <MigrationNotice show={needsMigration} />
      {adding && catalog && (
        <Card className="border-primary">
          <CardContent className="grid items-end gap-3 pt-6 sm:grid-cols-4">
            <CustomerFields v={v} set={p => setV(x => ({ ...x, ...p }))} />
            <Field label={T.calendar.service}>
              <select
                className={selectCls}
                value={v.service_id}
                onChange={e => setV(x => ({ ...x, service_id: e.target.value }))}
              >
                <option value="">{T.none}</option>
                {catalog.services
                  .filter(s => s.active)
                  .map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </Field>
            {catalog.resources.some(r => r.active) && (
              <Field label={T.calendar.resource}>
                <select
                  className={selectCls}
                  value={v.resource_id}
                  onChange={e => setV(x => ({ ...x, resource_id: e.target.value }))}
                >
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
            <Field label={T.waitlist.from}>
              <input
                type="date"
                className={selectCls}
                value={v.date_from}
                onChange={e => setV(x => ({ ...x, date_from: e.target.value }))}
              />
            </Field>
            <Field label={T.waitlist.to}>
              <input
                type="date"
                className={selectCls}
                value={v.date_to}
                onChange={e => setV(x => ({ ...x, date_to: e.target.value }))}
              />
            </Field>
            <Field label={T.calendar.notes}>
              <input
                className={selectCls}
                value={v.notes}
                onChange={e => setV(x => ({ ...x, notes: e.target.value }))}
              />
            </Field>
            <Button
              onClick={async () => {
                if (await save({ ...v, service_id: v.service_id || null, resource_id: v.resource_id || null })) {
                  setAdding(false)
                  setV(x => ({ ...x, ...emptyCustomer, notes: '' }))
                }
              }}
            >
              {T.save}
            </Button>
          </CardContent>
        </Card>
      )}
      {rows && !rows.length && <p className="text-sm text-muted-foreground">{T.waitlist.empty}</p>}
      <div className="space-y-2">
        {rows?.map(w => (
          <Card key={w.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <div>
                <p className="font-semibold">
                  {w.customer_name}{' '}
                  <span className="font-normal text-muted-foreground">· {w.customer_phone ?? w.customer_email}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {fmtDate(w.date_from)} – {fmtDate(w.date_to)} {svc(w.service_id) ? `· ${svc(w.service_id)}` : ''}{' '}
                  {w.notes ? `· ${w.notes}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {w.status === 'offered' && <Badge variant="secondary">{T.waitlist.offered}</Badge>}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-600"
                  onClick={() => save({ ...w, id: w.id, status: 'removed' })}
                >
                  {T.waitlist.remove}
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </Page>
  )
}
