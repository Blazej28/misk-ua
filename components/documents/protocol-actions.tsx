'use client'

import { useEffect, useState } from 'react'
import { ClipboardCheck, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** Pliki, z których AI odczyta protokół (PDF albo zdjęcie). */
const READABLE = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']

/**
 * „Wystaw fakturę na podstawie” / „Przenieś do Protokołów” przy dokumencie z „Moje dokumenty”:
 * protokół albo inny dokument (np. rozpoznany jako „Inne”) z plikiem PDF / zdjęciem, jeszcze bez faktury.
 */
export function canMakeInvoiceFrom(doc: {
  category: string
  file_url?: string
  file_type?: string
  media_content_type?: string
  record?: { invoiceLink?: unknown } | null
}): boolean {
  if (!doc.record || doc.record.invoiceLink) return false
  if (!['protocol', 'other', 'non_accounting', 'contract'].includes(doc.category)) return false
  if (!doc.file_url) return false
  const mime = (
    doc.media_content_type ||
    (doc.file_type === 'pdf' ? 'application/pdf' : doc.file_type) ||
    ''
  ).toLowerCase()
  return READABLE.includes(mime)
}

async function post<T>(id: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`/api/documents/${id}/protocol`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || 'Nie udało się')
  return j as T
}

/** ⋯ → „Wystaw fakturę na podstawie”: AI czyta protokół i tworzy szkic faktury sprzedaży. Zwraca id szkicu. */
export async function invoiceFromDocument(id: string): Promise<{ invoiceId: string; existing?: boolean }> {
  return post(id, { action: 'invoice' })
}

interface Writer {
  id: string
  name: string
  status: 'invited' | 'active'
  defaults?: Record<string, string>
}

/** ⋯ → „Przenieś do Protokołów”: protokół trafia do Faktury → Protokoły odbioru robót (opcjonalnie z protokolantem). */
export function MoveToProtocolsDialog({
  doc,
  companyId,
  onClose,
  onDone,
}: {
  doc: { id: string; name: string } | null
  companyId: string | null | undefined
  onClose: () => void
  onDone: (r: {
    protocolId: string
    number: string
    existing?: boolean
    needsWriter?: boolean
    invoiceNumber?: string | null
  }) => void
}) {
  const [writers, setWriters] = useState<Writer[] | null>(null)
  const [writerId, setWriterId] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!doc || !companyId) return
    setWriterId('')
    fetch(`/api/invoicing/protocol-writers?company_id=${companyId}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { writers: [] }))
      .then((j: { writers?: Writer[] }) => setWriters(j.writers ?? []))
      .catch(() => setWriters([]))
  }, [doc, companyId])

  const move = async () => {
    if (!doc) return
    setBusy(true)
    const t = toast.loading('AI czyta protokół…')
    try {
      const r = await post<{
        protocolId: string
        number: string
        existing?: boolean
        needsWriter?: boolean
        invoiceNumber?: string | null
      }>(doc.id, { action: 'move', writer_id: writerId || null })
      toast.dismiss(t)
      onDone(r)
    } catch (e) {
      toast.dismiss(t)
      toast.error((e as Error).message, { duration: 10000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!doc} onOpenChange={v => !v && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Przenieś do Protokołów</DialogTitle>
          <DialogDescription>
            „{doc?.name}” trafi do Faktury → Protokoły odbioru robót jako protokół do zatwierdzenia (AI odczyta
            zleceniodawcę, budowę i prace, plik zostanie jako skan). Po zatwierdzeniu jednym kliknięciem zrobisz z niego
            fakturę.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label>Protokolant (opcjonalnie)</Label>
          {writers === null ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          ) : (
            <select
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={writerId}
              onChange={e => setWriterId(e.target.value)}
            >
              <option value="">Automatycznie (protokolant tego zleceniodawcy)</option>
              {writers.map(w => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.defaults?.client_name ? ` · ${w.defaults.client_name}` : ''}
                  {w.status === 'invited' ? ' (zaproszony)' : ''}
                </option>
              ))}
            </select>
          )}
          <p className="text-xs text-muted-foreground">
            Gdy nie wybierzesz, protokół trafi do protokolanta zleceniodawcy z protokołu (jeśli jest jeden albo
            oznaczony jako „jedyny”). Jeśli faktura do tego protokołu jest już wystawiona (ten sam NIP i ta sama kwota
            netto), podepnie się sama. Protokolant zobaczy ten protokół u siebie i kolejne będzie wysyłał przez
            aplikację. Nowego protokolanta zaprosisz w Faktury → Protokoły od protokolantów → „Zaproś protokolanta”.
          </p>
        </div>
        <DialogFooter>
          <Button disabled={busy} onClick={move}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ClipboardCheck className="mr-1.5 h-4 w-4" />}{' '}
            Przenieś
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
