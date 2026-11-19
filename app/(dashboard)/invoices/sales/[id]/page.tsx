'use client'

import { use, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Ban, FileCode2, FilePlus2, Loader2, Pencil, Printer, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'
import {
  api,
  INVOICE_STATUS,
  KSEF_STATUS,
  type SalesInvoice,
  type SalesInvoiceItem,
} from '@/components/invoicing/api'

const LOCKED = ['queued', 'sending', 'processing', 'accepted']

export default function SalesInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [data, setData] = useState<{
    invoice: SalesInvoice
    items: SalesInvoiceItem[]
    corrections: { id: string; number: string | null; issue_date: string; status: string; gross_total: number }[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await api(`/api/invoicing/invoices/${id}`))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])
  useEffect(() => {
    load()
  }, [load])

  const act = async (name: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(name)
    try {
      await fn()
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const downloadXml = async () => {
    const res = await fetch(`/api/invoicing/invoices/${id}/xml`)
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      toast.error(j.errors?.join(' · ') || j.error || 'Nie udało się przygotować XML')
      return
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(data?.invoice.number ?? 'faktura').replace(/[^\w.-]+/g, '_')}.xml`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (error) return <div className="p-6 text-destructive">{error}</div>
  if (!data) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }
  const inv = data.invoice
  const locked = LOCKED.includes(inv.ksef_status)
  const ks = KSEF_STATUS[inv.ksef_status] ?? KSEF_STATUS.not_sent

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/invoices">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{inv.number ?? 'Szkic faktury'}</h1>
            <div className="mt-1 flex flex-wrap gap-2">
              <Badge variant={inv.status === 'issued' ? 'default' : 'outline'}>{INVOICE_STATUS[inv.status]}</Badge>
              {inv.status === 'issued' && (
                <Badge variant={ks.tone === 'bad' ? 'destructive' : ks.tone === 'ok' ? 'default' : 'secondary'}>KSeF: {ks.label}</Badge>
              )}
              {inv.kind === 'KOR' && <Badge variant="secondary">korekta</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {inv.status === 'draft' && (
            <Button
              onClick={() =>
                act('issue', () => api(`/api/invoicing/invoices/${id}/issue`, { method: 'POST' }), 'Faktura wystawiona')
              }
              disabled={!!busy}
            >
              {busy === 'issue' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Wystaw
            </Button>
          )}
          {inv.status !== 'cancelled' && !locked && (
            <Button variant="outline" asChild>
              <Link href={`/invoices/sales/${id}/edit`}>
                <Pencil className="mr-2 h-4 w-4" /> Edytuj
              </Link>
            </Button>
          )}
          {inv.status === 'issued' && inv.kind !== 'KOR' && (
            <Button variant="outline" asChild>
              <Link href={`/invoices/new?korekta=${id}`}>
                <FilePlus2 className="mr-2 h-4 w-4" /> Wystaw korektę
              </Link>
            </Button>
          )}
          {inv.status === 'issued' && (
            <Button variant="outline" onClick={downloadXml} disabled={!!busy}>
              <FileCode2 className="mr-2 h-4 w-4" /> XML FA(3)
            </Button>
          )}
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Drukuj / PDF
          </Button>
          {inv.status === 'issued' && !locked && (
            <Button
              variant="ghost"
              onClick={() => {
                if (!window.confirm('Anulować fakturę? Numer zostanie zwolniony tylko w ewidencji, nie będzie użyty ponownie.')) return
                act('cancel', () => api(`/api/invoicing/invoices/${id}/cancel`, { method: 'POST' }), 'Faktura anulowana')
              }}
              disabled={!!busy}
            >
              <Ban className="mr-2 h-4 w-4" /> Anuluj
            </Button>
          )}
          {inv.status === 'draft' && (
            <Button
              variant="ghost"
              onClick={async () => {
                if (!window.confirm('Usunąć szkic?')) return
                try {
                  await api(`/api/invoicing/invoices/${id}`, { method: 'DELETE' })
                  router.push('/invoices')
                } catch (e) {
                  toast.error((e as Error).message)
                }
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" /> Usuń
            </Button>
          )}
        </div>
      </div>

      {inv.ksef_error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm print:hidden">
          <p className="font-medium text-destructive">KSeF zgłosił błąd</p>
          <p className="mt-1 whitespace-pre-wrap">{inv.ksef_error}</p>
        </div>
      )}

      {data.corrections.length > 0 && (
        <div className="rounded-lg border p-4 text-sm print:hidden">
          <p className="font-medium">Korekty tej faktury</p>
          <ul className="mt-1 space-y-1">
            {data.corrections.map(c => (
              <li key={c.id}>
                <Link href={`/invoices/sales/${c.id}`} className="text-primary hover:underline">
                  {c.number ?? 'szkic'}
                </Link>{' '}
                z {c.issue_date} · {INVOICE_STATUS[c.status]} · {Number(c.gross_total).toFixed(2)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-lg border bg-neutral-100 p-4 print:border-0 print:bg-white print:p-0 dark:bg-neutral-900">
        <InvoicePreview invoice={inv} items={data.items} />
      </div>
    </div>
  )
}
