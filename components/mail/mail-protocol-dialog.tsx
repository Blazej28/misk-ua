'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, ClipboardCheck, FileSignature, FileText, Loader2, Reply, Stamp } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { invoiceFromDocument } from '@/components/documents/protocol-actions'
import { StampPdfDialog, type StampResult } from '@/components/stamps/stamp-pdf-dialog'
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
  /** Mail, z którego przyszedł protokół (odpowiedź do wszystkich). */
  msgId?: string | null
  /** Podpisana wersja (pieczątka albo podpis elektroniczny). */
  signed?: StampResult | null
  replied?: boolean
}

/** Pliki do odpowiedzi: podpisany protokół (i osobny plik podpisu .xml, gdy jest) albo oryginał z maila. */
export async function protocolReplyFiles(p: MailProtocol): Promise<File[]> {
  const list: { url: string; name: string }[] = []
  if (p.signed?.url) list.push({ url: p.signed.url, name: p.signed.name })
  if (p.signed?.signedUrl && p.signed.signedUrl !== p.signed.url) list.push({ url: p.signed.signedUrl, name: p.signed.signedName || p.signed.name })
  if (!list.length) list.push({ url: p.previewUrl.replace(/([?&])inline=1&?/, '$1').replace(/[?&]$/, ''), name: p.name })
  const out: File[] = []
  for (const f of list) {
    const r = await fetch(f.url)
    if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || f.name)
    const b = await r.blob()
    out.push(new File([b], f.name, { type: b.type || 'application/octet-stream' }))
  }
  return out
}

/**
 * Protokół z załącznika maila jako jedna ścieżka: 1) podpis (pieczątka / narysowany podpis / Profil Zaufany),
 * 2) odpowiedź do wszystkich z podpisanym plikiem, 3) faktura na podstawie protokołu.
 * Plik jest w Moich dokumentach jako „Protokół” (nie w Zakupach), podpisana wersja zostaje przy nim.
 */
export function MailProtocolDialog({
  protocol,
  companyId,
  open = true,
  onChange,
  onReply,
  onClose,
}: {
  protocol: MailProtocol | null
  companyId: string | null
  /** false = okno schowane na czas pisania odpowiedzi (stan zostaje). */
  open?: boolean
  onChange: (p: MailProtocol) => void
  /** Otwiera „Odpowiedz wszystkim” z plikami; brak = odpowiedź niedostępna (np. mail już zamknięty). */
  onReply?: (files: File[]) => void
  onClose: () => void
}) {
  const router = useRouter()
  const [stampOpen, setStampOpen] = useState(false)
  const [busy, setBusy] = useState<'invoice' | 'reply' | null>(null)
  const signed = protocol?.signed ?? null

  const invoice = async () => {
    if (!protocol) return
    setBusy('invoice')
    const t = toast.loading(MT.protocolInvoiceBusy)
    try {
      const r = await invoiceFromDocument(signed?.id ?? protocol.docId)
      toast.dismiss(t)
      toast.success(r.existing ? MT.protocolInvoiceExisting : MT.protocolInvoiceReady)
      onClose()
      router.push(`/invoices/sales/${r.invoiceId}`)
    } catch (e) {
      toast.dismiss(t)
      toast.error((e as Error).message, { duration: 10000 })
    } finally {
      setBusy(null)
    }
  }

  const reply = async (p: MailProtocol) => {
    if (!onReply) return toast.error(MT.protocolReplyNoMail)
    setBusy('reply')
    try {
      onReply(await protocolReplyFiles(p))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const previewSrc = signed?.url || protocol?.previewUrl

  return (
    <>
      <Dialog open={!!protocol && open && !stampOpen} onOpenChange={v => !v && onClose()}>
        <DialogContent className="flex h-[90vh] max-w-[min(1040px,96vw)] flex-col gap-3 p-4 sm:max-w-[min(1040px,96vw)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-primary" />
              {MT.protocolTitle(protocol?.name ?? '')}
            </DialogTitle>
            <DialogDescription>{MT.protocolSaved}</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-hidden rounded-xl border bg-muted/40">
            {protocol && previewSrc ? (
              protocol.isPdf ? (
                <iframe title={protocol.name} src={previewSrc} className="h-full w-full" />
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

          <ol className="grid gap-2 md:grid-cols-3">
            <li className="flex flex-col gap-2 rounded-xl border p-3">
              <span className="text-sm font-semibold">1. {MT.protocolStepSign}</span>
              <span className="text-xs text-muted-foreground">{protocol?.isPdf ? MT.protocolSignHint : MT.protocolSignPdfOnly}</span>
              {signed && (
                <span className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  {signed.eSigned ? <FileSignature className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                  {signed.eSigned ? MT.protocolSignedPz : MT.protocolSigned}
                </span>
              )}
              {!signed?.eSigned && (
                <Button variant="outline" className="mt-auto w-fit" disabled={!protocol?.isPdf || !companyId} onClick={() => setStampOpen(true)}>
                  <Stamp className="mr-2 h-4 w-4" />
                  {signed ? MT.protocolSignAgain : MT.protocolSign}
                </Button>
              )}
            </li>
            <li className="flex flex-col gap-2 rounded-xl border p-3">
              <span className="text-sm font-semibold">2. {MT.protocolStepReply}</span>
              <span className="text-xs text-muted-foreground">{signed ? MT.protocolReplyHint : MT.protocolReplyUnsigned}</span>
              {protocol?.replied ? (
                <span className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  {MT.protocolReplied}
                </span>
              ) : (
                <Button variant={signed ? 'default' : 'outline'} className="mt-auto w-fit" onClick={() => protocol && reply(protocol)} disabled={!!busy || !onReply}>
                  {busy === 'reply' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Reply className="mr-2 h-4 w-4" />}
                  {busy === 'reply' ? MT.protocolReplyBusy : MT.protocolReply}
                </Button>
              )}
            </li>
            <li className="flex flex-col gap-2 rounded-xl border p-3">
              <span className="text-sm font-semibold">3. {MT.protocolStepInvoice}</span>
              <span className="text-xs text-muted-foreground">{MT.protocolInvoiceHint}</span>
              <Button className="mt-auto w-fit" variant={signed ? 'outline' : 'default'} onClick={invoice} disabled={!!busy}>
                {busy === 'invoice' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
                {MT.protocolInvoice}
              </Button>
            </li>
          </ol>
          <div className="flex justify-end">
            <Button variant="ghost" onClick={onClose}>
              {MT.protocolLater}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {stampOpen && protocol && companyId && (
        <StampPdfDialog
          companyId={companyId}
          source={{ kind: 'document', id: signed?.id ?? protocol.docId, name: signed?.name ?? protocol.name }}
          onClose={() => setStampOpen(false)}
          onDone={r => onChange({ ...protocol, signed: r })}
          onReply={onReply ? r => void reply({ ...protocol, signed: r }) : undefined}
        />
      )}
    </>
  )
}
