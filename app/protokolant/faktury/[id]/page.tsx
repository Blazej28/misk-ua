'use client'

import { use, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/http/client'
import { invoiceFileName } from '@/lib/invoicing/print-name'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'
import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'

/** Faktura wystawiona zleceniodawcy protokolanta (podgląd, wydruk, PDF) – z listy „Wystawione faktury”. */
export default function ClientInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const docRef = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<{
    invoice: SalesInvoice
    items: SalesInvoiceItem[]
    app_footer?: boolean
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ invoice: SalesInvoice; items: SalesInvoiceItem[]; app_footer?: boolean }>(`/api/protokolant/invoices/${id}`)
      .then(setData)
      .catch(e => setError((e as Error).message))
  }, [id])

  if (error) return <div className="py-10 text-center text-muted-foreground">{error}</div>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  return (
    <div className="space-y-4">
      <div className="mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-2 print:hidden">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/protokolant">
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Moje protokoły
          </Link>
        </Button>
        <PrintPdfButtons
          size="sm"
          target={docRef}
          fileName={invoiceFileName(data.invoice.number, data.invoice.buyer_name)}
        />
      </div>
      <div ref={docRef}>
        <InvoicePreview invoice={data.invoice} items={data.items} showAppFooter={data.app_footer !== false} />
      </div>
    </div>
  )
}
