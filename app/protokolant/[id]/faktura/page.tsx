'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { invoiceFileName, printWithFileName } from '@/lib/invoicing/print-name'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'
import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'

/** Faktura wystawiona przez firmę do protokołu protokolanta (podgląd, wydruk, PDF). */
export default function ProtocolistInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [data, setData] = useState<{ invoice: SalesInvoice; items: SalesInvoiceItem[]; app_footer?: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/protokolant/protocols/${id}/invoice`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Nie udało się wczytać faktury')
        setData(j)
      })
      .catch(e => setError((e as Error).message))
  }, [id])

  if (error) return <div className="py-10 text-center text-muted-foreground">{error}</div>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  const inv = data.invoice
  return (
    <div className="space-y-4">
      <div className="mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-2 print:hidden">
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/protokolant/${id}`}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Protokół
          </Link>
        </Button>
        <Button size="sm" onClick={() => printWithFileName(invoiceFileName(inv.number, inv.buyer_name))}>
          <Printer className="mr-2 h-4 w-4" /> Drukuj / PDF
        </Button>
      </div>
      <InvoicePreview invoice={inv} items={data.items} showAppFooter={data.app_footer !== false} />
    </div>
  )
}
