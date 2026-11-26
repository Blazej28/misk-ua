'use client'

import { use, useEffect, useState } from 'react'
import { Download, Eye, FileCode2, Loader2, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { invoiceFileName, printWithFileName } from '@/lib/invoicing/print-name'
import { InvoicePreview } from '@/components/invoicing/invoice-preview'
import { SiteProtocolDocument } from '@/components/protocols/site-protocol-document'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'
import type { PublicAttachment, PublicSiteProtocol } from '@/lib/invoicing/public-invoice'

interface Data {
  invoice: SalesInvoice
  items: SalesInvoiceItem[]
  app_footer?: boolean
  protocols?: PublicSiteProtocol[]
  attachments?: PublicAttachment[]
}

/**
 * Publiczny podgląd faktury z linku wysłanego nabywcy (bez logowania): faktura i protokół odbioru,
 * na podstawie którego ją wystawiono (protokół z programu i/lub podpisany skan) – do podglądu i pobrania.
 * Link daje dostęp wyłącznie do tej jednej faktury i jej protokołu.
 */
export default function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Co drukujemy: całość albo tylko fakturę / tylko protokół
  const [printOnly, setPrintOnly] = useState<'invoice' | 'protocol' | null>(null)

  useEffect(() => {
    fetch(`/api/public/invoices/${encodeURIComponent(token)}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Nie udało się wczytać faktury')
        setData(j)
      })
      .catch(e => setError((e as Error).message))
  }, [token])

  useEffect(() => {
    if (!printOnly) return
    const done = () => setPrintOnly(null)
    window.addEventListener('afterprint', done)
    return () => window.removeEventListener('afterprint', done)
  }, [printOnly])

  if (error) return <div className="mx-auto max-w-xl p-10 text-center text-muted-foreground">{error}</div>
  if (!data) {
    return (
      <div className="flex items-center justify-center gap-2 p-10 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie faktury…
      </div>
    )
  }
  const inv = data.invoice
  const protocols = data.protocols ?? []
  const attachments = data.attachments ?? []
  const hasProtocol = protocols.length > 0 || attachments.length > 0
  const fileUrl = (a: PublicAttachment, download: boolean) =>
    `/api/public/invoices/${encodeURIComponent(token)}/attachments/${a.id}${download ? '?download=1' : ''}`

  const printProtocol = (number: string) => {
    setPrintOnly('protocol')
    setTimeout(() => printWithFileName(`Protokol ${number}`.replace(/[\\/]+/g, '-')), 50)
  }
  const printInvoice = () => {
    setPrintOnly(hasProtocol ? 'invoice' : null)
    setTimeout(() => printWithFileName(invoiceFileName(inv.number, inv.buyer_name)), 50)
  }

  return (
    <div className="min-h-screen bg-neutral-100 py-6 print:bg-white print:py-0 dark:bg-neutral-900">
      <div className="mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 px-4 print:hidden">
        <p className="text-sm text-muted-foreground">
          Faktura {inv.number} · {inv.seller?.name}
          {hasProtocol && ' · z protokołem odbioru'}
        </p>
        <div className="flex flex-wrap gap-2">
          {inv.ksef_status === 'accepted' && inv.has_xml && (
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/public/invoices/${encodeURIComponent(token)}/xml`}>
                <FileCode2 className="mr-2 h-4 w-4" /> XML (KSeF)
              </a>
            </Button>
          )}
          <Button size="sm" onClick={printInvoice}>
            <Printer className="mr-2 h-4 w-4" /> Faktura: drukuj / PDF
          </Button>
        </div>
      </div>

      {/* Protokół na górze strony: trudniej go przeoczyć niż pod fakturą */}
      {hasProtocol && (
        <div className="mx-auto mb-4 max-w-[210mm] px-4 print:hidden">
          <div className="space-y-2 rounded-lg border-2 border-primary/30 bg-white p-3 text-sm text-black shadow-sm">
            <p className="font-semibold">Protokół odbioru do tej faktury</p>
            {attachments.map(a => (
              <div key={a.id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate">Podpisany protokół: {a.file_name}</span>
                <Button variant="outline" size="sm" asChild>
                  <a href={fileUrl(a, false)} target="_blank" rel="noopener noreferrer">
                    <Eye className="mr-1.5 h-4 w-4" /> Podgląd
                  </a>
                </Button>
                <Button size="sm" asChild>
                  <a href={fileUrl(a, true)}>
                    <Download className="mr-1.5 h-4 w-4" /> Pobierz
                  </a>
                </Button>
              </div>
            ))}
            {protocols.map(p => (
              <div key={p.id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate">Protokół {p.number} z dnia {p.protocol_date.split('-').reverse().join('.')}</span>
                <Button variant="outline" size="sm" asChild>
                  <a href={`#protokol-${p.id}`}>
                    <Eye className="mr-1.5 h-4 w-4" /> Podgląd
                  </a>
                </Button>
                <Button size="sm" onClick={() => printProtocol(p.number)}>
                  <Download className="mr-1.5 h-4 w-4" /> Pobierz PDF
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={printOnly === 'protocol' ? 'print:hidden' : ''}>
        <InvoicePreview invoice={inv} items={data.items} showAppFooter={data.app_footer !== false} />
      </div>

      {protocols.length > 0 && (
        <div className={`mx-auto mt-8 max-w-[210mm] space-y-4 px-4 print:mt-0 print:px-0 ${printOnly === 'invoice' ? 'print:hidden' : ''}`}>
          {protocols.map(p => (
            <div key={p.id} id={`protokol-${p.id}`} className="scroll-mt-4 space-y-2 print:break-before-page">
              <div className="flex justify-end print:hidden">
                <Button variant="outline" size="sm" onClick={() => printProtocol(p.number)}>
                  <Printer className="mr-2 h-4 w-4" /> Protokół: drukuj / PDF
                </Button>
              </div>
              <SiteProtocolDocument p={p} />
            </div>
          ))}
        </div>
      )}

      {/* MiSKA w rogu: odbiorca może zapytać o program (reklama); nie trafia na wydruk ani do PDF */}
      <div className="print:hidden">
        <VisitorChatWidget nudgeText="Ta faktura powstała w programie Moja Super Księgowa. Jestem MiSKA – zapytaj mnie, jak to działa!" />
      </div>
    </div>
  )
}
