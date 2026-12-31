'use client'

import { use, useEffect, useRef, useState } from 'react'
import { ClipboardCheck, CreditCard, Download, ExternalLink, FileCode2, FileText, Loader2, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { invoiceFileName, printWithFileName, safeFilePart } from '@/lib/invoicing/print-name'
import { downloadElementPdf } from '@/lib/invoicing/element-pdf'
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

type Part = 'invoice' | 'protocol'

/** Grupa przycisków: nazwa dokumentu + Drukuj + Pobierz. */
function ActionGroup({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-lg border bg-white p-3 text-black shadow-sm sm:flex-row sm:items-center">
      <span className="flex min-w-0 flex-1 items-center gap-2 font-semibold">
        {icon}
        <span className="truncate">{title}</span>
      </span>
      <div className="flex shrink-0 flex-wrap gap-2">{children}</div>
    </div>
  )
}

/**
 * Publiczny podgląd z linku wysłanego nabywcy (bez logowania): protokół odbioru (najważniejszy dla odbiorcy,
 * bo fakturę ma też w KSeF) i faktura. Na górze przyciski Drukuj / Pobierz dla obu, pod spodem oba podglądy:
 * obok siebie na szerokim ekranie, jeden pod drugim na węższym. Link daje dostęp tylko do tej faktury i jej protokołu.
 */
export default function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Drukujemy tylko jeden dokument naraz
  const [printOnly, setPrintOnly] = useState<Part | null>(null)
  const [busy, setBusy] = useState<Part | null>(null)
  const invoiceRef = useRef<HTMLDivElement>(null)
  const protocolRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetch(`/api/public/invoices/${encodeURIComponent(token)}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Не вдалося відкрити рахунок')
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
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }
  const inv = data.invoice
  const protocol = (data.protocols ?? [])[0] ?? null
  // Підписаний акт (skan / PDF) ma pierwszeństwo: to on jest podkładką z podpisami
  const scan = (data.attachments ?? [])[0] ?? null
  const hasProtocol = !!protocol || !!scan
  const fileUrl = (a: PublicAttachment, download: boolean) =>
    `/api/public/invoices/${encodeURIComponent(token)}/attachments/${a.id}${download ? '?download=1' : ''}`
  const invoiceName = invoiceFileName(inv.number, inv.buyer_name)
  const protocolName = protocol ? `Protokol_${safeFilePart(protocol.number)}` : `Protokol_${safeFilePart(inv.number)}`

  const print = (part: Part, title: string) => {
    setPrintOnly(hasProtocol ? part : null)
    setTimeout(() => printWithFileName(title), 50)
  }
  const pdf = async (part: Part, el: HTMLElement | null, name: string) => {
    if (!el) return
    setBusy(part)
    try {
      await downloadElementPdf(el, name)
    } catch {
      toast.error('Не вдалося підготувати PDF: натисніть «Друк» і виберіть «Зберегти як PDF».')
    } finally {
      setBusy(null)
    }
  }

  const scanIsPdf = scan?.mime_type === 'application/pdf'
  const scanIsImage = !!scan?.mime_type?.startsWith('image/')

  const protocolButtons = scan ? (
    <>
      <Button variant="outline" size="sm" asChild>
        <a href={fileUrl(scan, false)} target="_blank" rel="noopener noreferrer">
          <Printer className="mr-1.5 h-4 w-4" /> Drukuj
        </a>
      </Button>
      <Button size="sm" asChild>
        <a href={fileUrl(scan, true)}>
          <Download className="mr-1.5 h-4 w-4" /> Pobierz
        </a>
      </Button>
    </>
  ) : protocol ? (
    <>
      <Button variant="outline" size="sm" onClick={() => print('protocol', protocolName)}>
        <Printer className="mr-1.5 h-4 w-4" /> Drukuj
      </Button>
      <Button
        size="sm"
        disabled={busy === 'protocol'}
        onClick={() => pdf('protocol', protocolRef.current, protocolName)}
      >
        {busy === 'protocol' ? (
          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
        ) : (
          <Download className="mr-1.5 h-4 w-4" />
        )}{' '}
        Pobierz PDF
      </Button>
    </>
  ) : null

  return (
    <div className="min-h-screen bg-neutral-100 py-6 print:bg-white print:py-0 dark:bg-neutral-900">
      <div className="mx-auto max-w-[1720px] space-y-4 px-4 print:max-w-none print:px-0">
        {/* Przyciski: najpierw protokół (faktura jest też w KSeF), potem faktura */}
        <div className="space-y-2 print:hidden">
          <p className="text-sm text-muted-foreground">
            {inv.seller?.name} · рахунок {inv.number}
            {hasProtocol && ' з актом приймання'}
          </p>
          <div className="flex flex-col gap-3 lg:flex-row">
            {hasProtocol && (
              <ActionGroup
                icon={<ClipboardCheck className="h-5 w-5 shrink-0 text-primary" />}
                title={protocol ? `Акт ${protocol.number}` : 'Акт приймання'}
              >
                {protocolButtons}
              </ActionGroup>
            )}
            <ActionGroup
              icon={<FileText className="h-5 w-5 shrink-0 text-primary" />}
              title={`Рахунок ${inv.number ?? ''}`}
            >
              <Button variant="outline" size="sm" onClick={() => print('invoice', invoiceName)}>
                <Printer className="mr-1.5 h-4 w-4" /> Drukuj
              </Button>
              <Button
                size="sm"
                disabled={busy === 'invoice'}
                onClick={() => pdf('invoice', invoiceRef.current, invoiceName)}
              >
                {busy === 'invoice' ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-4 w-4" />
                )}{' '}
                Pobierz PDF
              </Button>
              {inv.payment_url && (
                <Button size="sm" className="bg-green-600 text-white hover:bg-green-700" asChild>
                  <a href={`/f/${encodeURIComponent(token)}/zaplac`}>
                    <CreditCard className="mr-1.5 h-4 w-4" /> Сплатити
                  </a>
                </Button>
              )}
              {inv.ksef_status === 'accepted' && inv.has_xml && (
                <Button variant="ghost" size="sm" asChild title="E-faktura z KSeF">
                  <a href={`/api/public/invoices/${encodeURIComponent(token)}/xml`}>
                    <FileCode2 className="mr-1.5 h-4 w-4" /> XML
                  </a>
                </Button>
              )}
            </ActionGroup>
          </div>
        </div>

        {/* Podglądy: protokół, potem faktura; obok siebie, gdy się mieszczą */}
        <div className={`grid gap-6 ${hasProtocol ? '2xl:grid-cols-2' : ''} print:block`}>
          {hasProtocol && (
            <section className={`min-w-0 space-y-2 ${printOnly === 'invoice' ? 'print:hidden' : ''}`}>
              <h2 className="text-sm font-semibold text-muted-foreground print:hidden">Перегляд акта</h2>
              {scan ? (
                <div className="overflow-hidden rounded-md border bg-white print:hidden">
                  {scanIsPdf ? (
                    <iframe
                      src={fileUrl(scan, false)}
                      title="Підписаний акт"
                      className="h-[80vh] min-h-[500px] w-full"
                    />
                  ) : scanIsImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={fileUrl(scan, false)} alt="Підписаний акт" className="mx-auto w-full max-w-[210mm]" />
                  ) : null}
                  <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-xs text-neutral-600">
                    <span className="truncate">{scan.file_name}</span>
                    <a
                      className="inline-flex shrink-0 items-center gap-1 hover:underline"
                      href={fileUrl(scan, false)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Відкрити в новій вкладці
                    </a>
                  </div>
                </div>
              ) : null}
              {protocol && (
                <div ref={protocolRef} className={scan ? 'hidden print:block' : ''}>
                  <SiteProtocolDocument p={protocol} />
                </div>
              )}
            </section>
          )}
          <section className={`min-w-0 space-y-2 ${printOnly === 'protocol' ? 'print:hidden' : ''}`}>
            {hasProtocol && (
              <h2 className="text-sm font-semibold text-muted-foreground print:hidden">Перегляд рахунку</h2>
            )}
            <div ref={invoiceRef}>
              <InvoicePreview invoice={inv} items={data.items} showAppFooter={data.app_footer !== false} />
            </div>
          </section>
        </div>
      </div>

      {/* MiSKA w rogu: odbiorca może zapytać o program (reklama); nie trafia na wydruk ani do PDF */}
      <div className="print:hidden">
        <VisitorChatWidget nudgeText="Цей рахунок створено в програмі MiSK. Я MiSKA – запитайте мене, як це працює!" />
      </div>
    </div>
  )
}
