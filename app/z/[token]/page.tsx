'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { CheckCircle2, Loader2, Phone, Wrench } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fmtDate, fmtMoney } from '@/components/historia-pojazdow/ui'
import { api } from '@/lib/http/client'
import type { PublicOrder } from '@/lib/service-orders/server'

/** Strona klienta z linku: status naprawy i zgoda na koszt. Bez logowania i bez danych osobowych. */
export default function ServiceOrderStatusPage() {
  const token = String(useParams().token)
  const [o, setO] = useState<PublicOrder | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const url = `/api/public/zlecenia/${encodeURIComponent(token)}`

  const load = useCallback(
    () =>
      api<PublicOrder>(url, { cache: 'no-store' })
        .then(setO)
        .catch(e => setError((e as Error).message)),
    [url],
  )
  useEffect(() => {
    void load()
  }, [load])

  const decide = async (decision: 'accepted' | 'rejected') => {
    setBusy(true)
    setError('')
    try {
      await api(url, { method: 'POST', body: JSON.stringify({ decision, amount: o?.amount }) })
    } catch (e) {
      setError((e as Error).message)
    }
    await load()
    setBusy(false)
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-md space-y-4 p-4 pt-10">
      {!o && !error && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />}
      {error && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
      {o && (
        <div className="space-y-4 rounded-lg border bg-card p-5">
          <div>
            <p className="text-sm text-muted-foreground">{o.company}</p>
            <h1 className="flex items-center gap-2 text-xl font-semibold">
              <Wrench className="h-5 w-5 text-primary" /> {o.item}
            </h1>
            <p className="text-sm text-muted-foreground">Zlecenie {o.number}</p>
          </div>
          <p className="text-2xl font-semibold">{o.status_label}</p>
          <div className="space-y-1 text-sm">
            <p>Przyjęto: {fmtDate(o.received_on)}</p>
            {o.due_on && <p>Planowany odbiór: {fmtDate(o.due_on)}</p>}
            {o.warranty_until && <p>Gwarancja na naprawę do: {fmtDate(o.warranty_until)}</p>}
          </div>
          {o.amount !== null && (
            <div className="space-y-3 rounded-md border p-3">
              {o.diagnosis && <p className="whitespace-pre-line text-sm">{o.diagnosis}</p>}
              <p>
                Koszt naprawy brutto: <strong>{fmtMoney(o.amount)}</strong>
              </p>
              {o.approval === 'none' ? (
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy} onClick={() => decide('accepted')}>
                    Zgadzam się na koszt
                  </Button>
                  <Button disabled={busy} variant="outline" onClick={() => decide('rejected')}>
                    Nie zgadzam się
                  </Button>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="h-4 w-4" />
                  {o.approval === 'accepted' ? 'Zgoda zapisana. Dziękujemy.' : 'Odmowa zapisana. Firma się odezwie.'}
                </p>
              )}
            </div>
          )}
          {o.phone && (
            <a href={`tel:${o.phone}`} className="inline-flex items-center gap-2 text-sm underline">
              <Phone className="h-4 w-4" /> {o.phone}
            </a>
          )}
        </div>
      )}
    </main>
  )
}
