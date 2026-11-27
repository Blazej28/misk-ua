'use client'

import { use, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CheckCircle2, Download, FileText, Loader2, Undo2 } from 'lucide-react'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { safeFilePart } from '@/lib/invoicing/print-name'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/components/invoicing/api'
import { SiteProtocolDocument } from '@/components/protocols/site-protocol-document'
import { SiteProtocolStatusBadge } from '@/components/protocols/status-badge'
import type { SiteProtocol } from '@/lib/invoicing/site-protocols'

interface Data {
  protocol: SiteProtocol
  writer: { name: string; email: string | null } | null
  project?: { id: string; name: string } | null
  invoice: { number: string | null; status: string } | null
}

/** Protokół od protokolanta w firmie: podgląd, zatwierdzenie z fakturą albo odesłanie do poprawy. */
export default function SiteProtocolPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const docRef = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState('')

  const load = useCallback(() => {
    api<Data>(`/api/invoicing/site-protocols/${id}`)
      .then(setData)
      .catch(e => setError((e as Error).message))
  }, [id])
  useEffect(load, [load])

  const act = async (action: 'approve' | 'invoice' | 'reject') => {
    setBusy(true)
    try {
      const r = await api<{ invoice_id?: string }>(`/api/invoicing/site-protocols/${id}`, { method: 'POST', body: JSON.stringify({ action, reason }) })
      if (r.invoice_id) {
        toast.success('Protokół zatwierdzony – sprawdź szkic faktury i kliknij „Wystaw”')
        router.push(`/invoices/sales/${r.invoice_id}`)
        return
      }
      toast.success('Odesłano do poprawy')
      setRejectOpen(false)
      load()
    } catch (e) {
      toast.error((e as Error).message)
      load()
    } finally {
      setBusy(false)
    }
  }

  if (error) return <div className="py-10 text-center text-muted-foreground">{error}</div>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  const p = data.protocol
  const invoiceLive = data.invoice && data.invoice.status !== 'cancelled'

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/invoices/protokoly-robot">
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Protokoły
          </Link>
        </Button>
        <h1 className="text-xl font-semibold">Protokół {p.number}</h1>
        <SiteProtocolStatusBadge status={p.status} invoiced={data.invoice?.status === 'issued'} />
        {data.writer && <span className="text-sm text-muted-foreground">sporządził: {data.writer.name}</span>}
        {data.project && <span className="text-sm text-muted-foreground">projekt: {data.project.name}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <PrintPdfButtons target={docRef} fileName={`Protokol_${safeFilePart(p.number)}`} primary="print" />
          {p.signed_file && (
            <Button variant="outline" asChild>
              <a href={`/api/invoicing/site-protocols/${id}/file?download=1`}>
                <Download className="mr-1.5 h-4 w-4" /> Podpisany skan
              </a>
            </Button>
          )}
          {p.status === 'submitted' && (
            <>
              <Button variant="outline" disabled={busy} onClick={() => setRejectOpen(true)}>
                <Undo2 className="mr-1.5 h-4 w-4" /> Do poprawy
              </Button>
              <Button disabled={busy} onClick={() => act('approve')}>
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />} Zatwierdź i utwórz fakturę
              </Button>
            </>
          )}
          {p.status === 'approved' && invoiceLive && p.invoice_id && (
            <Button asChild>
              <Link href={`/invoices/sales/${p.invoice_id}`}>
                <FileText className="mr-1.5 h-4 w-4" /> {data.invoice?.status === 'draft' ? 'Szkic faktury' : `Faktura ${data.invoice?.number}`}
              </Link>
            </Button>
          )}
          {p.status === 'approved' && !invoiceLive && (
            <Button disabled={busy} onClick={() => act('invoice')}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileText className="mr-1.5 h-4 w-4" />} Utwórz fakturę
            </Button>
          )}
        </div>
      </div>
      {p.status === 'rejected' && (
        <p className="text-sm text-muted-foreground print:hidden">
          Odesłany do poprawy{p.reject_reason ? `: ${p.reject_reason}` : ''}. Protokolant zobaczy uwagę i wyśle protokół ponownie.
        </p>
      )}
      <div ref={docRef}>
        <SiteProtocolDocument p={p} className="border" />
      </div>
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Odesłać protokół do poprawy?</DialogTitle>
            <DialogDescription>Protokolant zobaczy Twoją uwagę przy protokole, poprawi go i wyśle jeszcze raz.</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} placeholder="Co poprawić (np. ilość m2 malowania)" value={reason} onChange={e => setReason(e.target.value)} />
          <DialogFooter>
            <Button disabled={busy} onClick={() => act('reject')}>
              Odeślij
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
