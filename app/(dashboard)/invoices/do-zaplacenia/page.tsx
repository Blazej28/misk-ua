'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/personal/info-tip'
import { ToPayAddDialog } from '@/components/invoicing/to-pay-add-dialog'
import { payMoney, ToPayCard, type ToPayInvoice } from '@/components/invoicing/to-pay-card'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { toastWithUndo } from '@/lib/undo-toast'

interface ToPayData {
  invoices: ToPayInvoice[]
  today: string
  canEdit: boolean
}

/** „Do zapłacenia”: właściciel skanuje po kolei kody QR przelewów i odhacza „Zapłacono”. */
export default function ToPayPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  return cid ? <ToPayList key={cid} companyId={cid} /> : null
}

function ToPayList({ companyId }: { companyId: string }) {
  const [data, setData] = useState<ToPayData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const alive = useRef(true)
  const fetched = useRef(new Set<string>())

  const load = useCallback(async () => {
    try {
      const d = await api<ToPayData>(`/api/client/to-pay?company_id=${encodeURIComponent(companyId)}`, {
        cache: 'no-store',
      })
      if (!alive.current) return
      setData(d)
      setError(null)
    } catch (e) {
      if (alive.current) setError((e as Error).message)
    }
  }, [companyId])

  useEffect(() => {
    alive.current = true
    void load()
    return () => {
      alive.current = false
    }
  }, [load])

  // Faktury bez pobranego pliku: po kolei (limit zapytań KSeF), każda raz, potem lista z gotowymi kodami
  useEffect(() => {
    const missing = (data?.invoices ?? []).filter(i => i.noQr === 'loading' && !fetched.current.has(i.id))
    if (!missing.length) return
    missing.forEach(i => fetched.current.add(i.id))
    void (async () => {
      let any = false
      for (const i of missing) {
        if (!alive.current) return
        any = (await fetch(`/api/ksef/inbox/${i.id}/xml`).catch(() => null))?.ok || any
      }
      if (any && alive.current) await load()
    })()
  }, [data, load])

  const patch = (id: string, body: Record<string, unknown>) =>
    api<{ previous_payment?: Record<string, unknown> }>(`/api/ksef/inbox/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    })
  const drop = (id: string) => setData(d => d && { ...d, invoices: d.invoices.filter(i => i.id !== id) })

  const change = async (inv: ToPayInvoice, kind: 'paid' | 'remove') => {
    if (busy) return
    setBusy(inv.id)
    try {
      const r = await patch(inv.id, kind === 'paid' ? { payment_status: 'paid' } : { pay_request: false })
      drop(inv.id)
      const label = inv.invoice_number || inv.seller_name
      toastWithUndo(kind === 'paid' ? `Zapłacono: ${label}` : `Usunięto z listy: ${label}`, async () => {
        await patch(
          inv.id,
          kind === 'paid'
            ? { restore_payment: r.previous_payment ?? { payment_status: inv.payment_status ?? 'unpaid' } }
            : { pay_request: true, pay_request_note: inv.pay_request_note ?? '' },
        )
        await load()
      })
    } catch (e) {
      toast.error((e as Error).message)
      await load()
    } finally {
      setBusy(null)
    }
  }

  const invoices = data?.invoices ?? []
  const totals = new Map<string, number>()
  for (const i of invoices) totals.set(i.currency || 'UAH', (totals.get(i.currency || 'UAH') ?? 0) + i.remaining)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            Do zapłacenia
            <InfoTip>
              У застосунку свого банку виберіть оплату за QR-кодом, відскануйте код, перевірте рахунок, суму та
              призначення платежу, а після оплати натисніть «Zapłacono». Рахунок сюди додає також Закупівлі → «⋯» →
              «Zleć do zapłaty».
            </InfoTip>
          </h1>
          <p className="text-sm text-muted-foreground">
            {invoices.length
              ? `Faktury: ${invoices.length} · razem ${[...totals].map(([c, v]) => payMoney(v, c)).join(' + ')}`
              : 'Zeskanuj kod aplikacją banku i odhacz „Zapłacono”.'}
          </p>
        </div>
        {data?.canEdit && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus className="mr-2 h-4 w-4" /> Dodaj faktury
          </Button>
        )}
      </div>

      {error ? (
        <div className="space-y-3 rounded-lg border p-6 text-center">
          <p>{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Spróbuj ponownie
          </Button>
        </div>
      ) : !data ? (
        <Loader2 className="mx-auto my-16 h-6 w-6 animate-spin text-muted-foreground" />
      ) : invoices.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <p className="font-medium">Nic nie czeka na zapłatę</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Faktury trafiają tu, gdy ktoś z firmy kliknie przy zakupie „Zleć do zapłaty” albo dodasz je przyciskiem
            „Dodaj faktury”.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]">
          {invoices.map(inv => (
            <ToPayCard
              key={inv.id}
              inv={inv}
              today={data.today}
              canEdit={data.canEdit}
              busy={busy === inv.id}
              onPaid={() => void change(inv, 'paid')}
              onRemove={() => void change(inv, 'remove')}
            />
          ))}
        </div>
      )}

      {adding && <ToPayAddDialog companyId={companyId} onClose={() => setAdding(false)} onAdded={() => void load()} />}
    </div>
  )
}
