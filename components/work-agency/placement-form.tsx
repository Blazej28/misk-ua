'use client'

import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Choice, Field, ForeignerNote, type Shared } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import {
  clashes,
  placementToEnd,
  placementWarnings,
  takesWorkers,
  workerName,
  type AgencyWorker,
  type Order,
} from '@/lib/work-agency/core'
import { orderLabel } from '@/lib/work-agency/projects'

/** Skierowanie do pracy: znamy zamówienie (wybieramy osobę) albo osobę (wybieramy zamówienie). */
export function PlacementForm({
  order,
  worker,
  onClose,
  ...s
}: Shared & { order?: Order; worker?: AgencyWorker; onClose: () => void }) {
  const { d, companyId, today, busy, act } = s
  const startOf = (o?: Order) => (o?.start_date && o.start_date >= today ? o.start_date : today)
  const [f, setF] = useState({
    order_id: order?.id ?? '',
    worker_id: worker?.id ?? '',
    start_date: startOf(order),
    end_date: order?.end_date ?? '',
  })
  const o = order ?? d.orders.find(x => x.id === f.order_id)
  const w = worker ?? d.workers.find(x => x.id === f.worker_id)
  const period = { start_date: f.start_date, end_date: f.end_date || null }
  const ending = w && f.start_date ? placementToEnd(d.placements, w.id, f.start_date) : null
  const blocked = w && f.start_date ? clashes(d.placements, w.id, period).filter(p => p.id !== ending?.id) : []
  const warnings = w && o && f.start_date ? placementWarnings(w, o, period, d, today) : []
  const now = ending && d.orders.find(x => x.id === ending.order_id)
  const open = d.orders.filter(x => takesWorkers(x) && (x.status === 'new' || x.status === 'active'))
  const label = ending ? 'Przenieś' : 'Skieruj'
  return (
    <div className="grid w-full gap-3 rounded-lg border p-3 sm:grid-cols-4" data-testid="skierowanie">
      {worker ? (
        <Choice
          id="a-order"
          label="Dokąd"
          value={f.order_id}
          empty={open.length ? 'wybierz zamówienie' : 'najpierw dodaj zamówienie'}
          options={open.map(x => [x.id, orderLabel(x, d)] as const)}
          onChange={v => {
            const next = d.orders.find(x => x.id === v)
            setF({ ...f, order_id: v, start_date: startOf(next), end_date: next?.end_date ?? '' })
          }}
        />
      ) : (
        <Choice
          id="a-worker"
          label="Pracownik z Kadr"
          value={f.worker_id}
          empty="wybierz"
          options={d.workers.filter(x => x.active).map(x => [x.id, workerName(x)] as const)}
          onChange={v => setF({ ...f, worker_id: v })}
        />
      )}
      <Field
        id="a-start"
        label="Początek pracy"
        type="date"
        value={f.start_date}
        onChange={v => setF({ ...f, start_date: v })}
      />
      <Field
        id="a-end"
        label="Koniec pracy"
        type="date"
        value={f.end_date}
        onChange={v => setF({ ...f, end_date: v })}
      />
      <div className="flex items-end gap-2">
        <Button
          disabled={busy || !w || !o || !f.start_date || blocked.length > 0}
          onClick={async () => {
            const ok = await act(
              () =>
                api('/api/agencja-pracy/przydzialy', {
                  method: 'POST',
                  body: JSON.stringify({ company_id: companyId, agency: d.agency, ...f, move: !!ending }),
                }),
              ending ? 'Przeniesiono pracownika.' : 'Skierowano pracownika.',
            )
            if (ok) onClose()
          }}
        >
          {label}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Anuluj
        </Button>
      </div>
      {w && (
        <div className="space-y-1.5 text-sm sm:col-span-4">
          {now && <p>Teraz: {orderLabel(now, d)}. Ta praca skończy się dzień przed nową i zostanie w historii.</p>}
          {blocked.length > 0 && (
            <p className="text-red-700 dark:text-red-400">
              W tym czasie ta osoba ma już zaplanowaną inną pracę. Zmień daty albo usuń tamto skierowanie w zakładce
              „Pracownicy”.
            </p>
          )}
          {warnings.length > 0 && (
            <p className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400" data-testid="uwagi-skierowania">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Sprawdź przed początkiem pracy: {warnings.join('; ')}.</span>
            </p>
          )}
          <ForeignerNote person={w} d={d} today={today} />
        </div>
      )}
    </div>
  )
}
