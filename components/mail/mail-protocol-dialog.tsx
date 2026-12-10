'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, ClipboardCheck, FileText, Loader2, Stamp } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { invoiceFromDocument } from '@/components/documents/protocol-actions'
import { StampPdfDialog } from '@/components/stamps/stamp-pdf-dialog'
import { MT } from '@/lib/mail/texts'

/** Nazwa pliku wygląda na protokół (PL/SK „protokół/protokol”, UA „протокол”, „акт”). */
export const isProtocolName = (name: string) => /protok|протокол|(^|[^\p{L}])акт([^\p{L}]|$)/iu.test(name)

export interface MailProtocol {
  /** Dokument zapisany w Moich dokumentach (rodzaj „Protokół”). */
  docId: string
  name: string
  /** Podgląd załącznika maila (inline). */
  previewUrl: string
  isPdf: boolean
}

/**
 * Protokół z załącznika maila: najpierw podgląd i podpis (zapisana pieczątka / podpis), dopiero potem
 * „Wystaw fakturę na podstawie protokołu”. Plik jest już w Moich dokumentach jako „Protokół” (nie w Zakupach).
 */
export function MailProtocolDialog({ protocol, companyId, onClose }: { protocol: MailProtocol | null; companyId: string | null; onClose: () => void }) {
  const router = useRouter()
  const [stampOpen, setStampOpen] = useState(false)
  const [signed, setSigned] = useState<{ id: string; url: string | null } | null>(null)
  const [busy, setBusy] = useState(false)

  const close = () => {
    setSigned(null)
    onClose()
  }

  const invoice = async () => {
    if (!protocol) return
    setBusy(true)
    const t = toast.loading(MT.protocolInvoiceBusy)
    try {
      const r = await invoiceFromDocument(signed?.id ?? protocol.docId)
      toast.dismiss(t)
      toast.success(r.existing ? MT.protocolInvoiceExisting : MT.protocolInvoiceReady)
      close()
      router.push(`/invoices/sales/${r.invoiceId}`)
    } catch (e) {
      toast.dismiss(t)
      toast.error((e as Error).message, { duration: 10000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Dialog open={!!protocol && !stampOpen} onOpenChange={v => !v && close()}>
        <DialogContent className="flex h-[90vh] max-w-[min(980px,96vw)] flex-col gap-3 p-4 sm:max-w-[min(980px,96vw)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-primary" />
              {MT.protocolTitle(protocol?.name ?? '')}
            </DialogTitle>
            <DialogDescription>{MT.protocolSaved}</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-hidden rounded-xl border bg-muted/40">
            {protocol && (signed?.url || protocol.previewUrl) ? (
              protocol.isPdf ? (
                <iframe title={protocol.name} src={signed?.url ?? protocol.previewUrl} className="h-full w-full" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={protocol.previewUrl} alt={protocol.name} className="mx-auto h-full object-contain" />
              )
            ) : (
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <FileText className="h-10 w-10" />
              </div>
            )}
          </div>

          <ol className="grid gap-2 sm:grid-cols-2">
            <li className="flex flex-col gap-2 rounded-xl border p-3">
              <span className="text-sm font-semibold">1. {MT.protocolStepSign}</span>
              <span className="text-xs text-muted-foreground">{protocol?.isPdf ? MT.protocolSignHint : MT.protocolSignPdfOnly}</span>
              {signed ? (
                <span className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  {MT.protocolSigned}
                </span>
              ) : (
                <Button variant="outline" className="w-fit" disabled={!protocol?.isPdf || !companyId} onClick={() => setStampOpen(true)}>
                  <Stamp className="mr-2 h-4 w-4" />
                  {MT.protocolSign}
                </Button>
              )}
            </li>
            <li className="flex flex-col gap-2 rounded-xl border p-3">
              <span className="text-sm font-semibold">2. {MT.protocolStepInvoice}</span>
              <span className="text-xs text-muted-foreground">{MT.protocolInvoiceHint}</span>
              <Button className="w-fit" onClick={invoice} disabled={busy}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
                {MT.protocolInvoice}
              </Button>
            </li>
          </ol>
          <div className="flex justify-end">
            <Button variant="ghost" onClick={close}>
              {MT.protocolLater}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {stampOpen && protocol && companyId && (
        <StampPdfDialog
          companyId={companyId}
          source={{ kind: 'document', id: signed?.id ?? protocol.docId, name: protocol.name }}
          onClose={() => setStampOpen(false)}
          onDone={r => {
            setSigned({ id: r.id, url: r.url })
            setStampOpen(false)
          }}
        />
      )}
    </>
  )
}
