'use client'

import { use, useEffect, useState } from 'react'
import { FileCode2, Loader2, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { invoiceFileName, printWithFileName } from '@/lib/invoicing/print-name'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'
import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'

/** Publiczny podgląd faktury z linku wysłanego nabywcy (bez logowania). */
export default function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [data, setData] = useState<{ invoice: SalesInvoice; items: SalesInvoiceItem[]; app_footer?: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/public/invoices/${encodeURIComponent(token)}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Nie udało się wczytać faktury')
        setData(j)
      })
      .catch(e => setError((e as Error).message))
  }, [token])

  if (error) return <div className="mx-auto max-w-xl p-10 text-center text-muted-foreground">{error}</div>
  if (!data) {
    return (
      <div className="flex items-center justify-center gap-2 p-10 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie faktury…
      </div>
    )
  }
  const inv = data.invoice
  return (
    <div className="min-h-screen bg-neutral-100 py-6 print:bg-white print:py-0 dark:bg-neutral-900">
      <div className="mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 px-4 print:hidden">
        <p className="text-sm text-muted-foreground">
          Faktura {inv.number} · {inv.seller?.name}
        </p>
        <div className="flex gap-2">
          {inv.ksef_status === 'accepted' && inv.has_xml && (
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/public/invoices/${encodeURIComponent(token)}/xml`}>
                <FileCode2 className="mr-2 h-4 w-4" /> XML (KSeF)
              </a>
            </Button>
          )}
          <Button size="sm" onClick={() => printWithFileName(invoiceFileName(inv.number, inv.buyer_name))}>
            <Printer className="mr-2 h-4 w-4" /> Drukuj / PDF
          </Button>
        </div>
      </div>
      <InvoicePreview invoice={inv} items={data.items} showAppFooter={data.app_footer !== false} />
    </div>
  )
}
