'use client'

import { useEffect, useState } from 'react'
import { Truck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from './api'

interface Delivery {
  paid_in_full: boolean
  numbers: string | null
  date: string | null
}

/** Zaliczki pokrywają całe zamówienie i nie ma faktury końcowej: firma wpisuje dzień wydania, wtedy powstaje przychód. */
export function DeliveryDateCard({ invoiceId }: { invoiceId: string }) {
  const url = `/api/invoicing/invoices/${invoiceId}/delivery`
  const [data, setData] = useState<Delivery | null>(null)
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let off = false
    api<Delivery>(url)
      .then(r => {
        if (off) return
        setData(r)
        setDate(r.date ?? '')
      })
      .catch(() => !off && setData(null))
    return () => {
      off = true
    }
  }, [url])
  if (!data?.paid_in_full) return null
  const save = async (value: string | null) => {
    setBusy(true)
    try {
      await api(url, { method: 'POST', body: JSON.stringify({ date: value }) })
      setData({ ...data, date: value })
      setDate(value ?? '')
      toast.success(value ? 'Zapisano dzień wydania' : 'Usunięto dzień wydania')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3 rounded-lg border p-4 text-sm print:hidden" data-delivery-date>
      <div className="flex items-center gap-2">
        <Truck className="h-5 w-5 text-muted-foreground" />
        <h2 className="font-semibold">Zamówienie opłacone w całości</h2>
      </div>
      <p className="text-xs text-muted-foreground">
        Nie musisz wystawiać faktury końcowej. Wpisz dzień wydania towaru albo wykonania usługi, a całe zamówienie
        będzie przychodem w tym dniu.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="delivery-date">Dzień wydania towaru lub wykonania usługi</Label>
          <Input
            id="delivery-date"
            type="date"
            className="w-44"
            value={date}
            onChange={e => setDate(e.target.value)}
            disabled={busy}
          />
        </div>
        <Button size="sm" onClick={() => save(date)} disabled={busy || !date || date === data.date}>
          Zapisz dzień
        </Button>
        {data.date && (
          <Button size="sm" variant="outline" onClick={() => save(null)} disabled={busy}>
            Usuń dzień
          </Button>
        )}
      </div>
    </div>
  )
}
