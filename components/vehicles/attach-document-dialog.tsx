'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { FileText, Loader2, Receipt, Search, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface DocRow {
  id: string
  file_name: string | null
  original_file_name: string | null
  counterparty: string | null
  amount: number | null
  doc_date: string | null
  created_at: string
  vehicle_id: string | null
}
interface InvRow {
  id: string
  invoice_number: string | null
  seller_name: string | null
  gross_amount: number | null
  issue_date: string | null
  vehicle_id: string | null
}

const money = (n: number | null) =>
  n === null ? '' : `${Number(n).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const pl = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')

/** Podpięcie do auta dokumentu z „Moje dokumenty”, faktury z KSeF albo nowego pliku. */
export function AttachDocumentDialog({
  open,
  onOpenChange,
  vehicleId,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  vehicleId: string
  onSaved: () => void
}) {
  const [q, setQ] = useState('')
  const [docs, setDocs] = useState<DocRow[]>([])
  const [invs, setInvs] = useState<InvRow[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')

  useEffect(() => {
    if (!open) return
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await fetch(`/api/vehicles/${vehicleId}/documents?q=${encodeURIComponent(q)}`)
        const d = await res.json().catch(() => ({}))
        setDocs(d.documents ?? [])
        setInvs(d.invoices ?? [])
      } finally {
        setLoading(false)
      }
    }, 300)
    return () => clearTimeout(t)
  }, [open, q, vehicleId])
  useEffect(() => {
    if (open) {
      setQ('')
      setFile(null)
      setTitle('')
    }
  }, [open])

  const attach = async (body: { document_id?: string; ksef_invoice_id?: string }, key: string) => {
    setBusy(key)
    try {
      const res = await fetch(`/api/vehicles/${vehicleId}/documents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie podpięto')
      toast.success('Podpięto do auta')
      setDocs(x => x.filter(r => r.id !== body.document_id))
      setInvs(x => x.filter(r => r.id !== body.ksef_invoice_id))
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const upload = async () => {
    if (!file) return toast.error('Wybierz plik')
    setBusy('upload')
    try {
      const fd = new FormData()
      fd.set('file', file)
      if (title.trim()) fd.set('title', title.trim())
      const res = await fetch(`/api/vehicles/${vehicleId}/documents`, { method: 'POST', body: fd })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie wgrano pliku')
      toast.success('Dodano dokument auta (jest też w „Moje dokumenty”)')
      setFile(null)
      setTitle('')
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Podepnij dokument do auta</DialogTitle>
          <DialogDescription>
            Faktura za serwis, opony, protokół przeglądu, dowód rejestracyjny… Kwoty faktur i paragonów liczą się w
            kosztach auta.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 rounded-lg border p-3">
          <Label className="flex items-center gap-2">
            <Upload className="h-4 w-4" /> Nowy plik
          </Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={e => setFile(e.target.files?.[0] ?? null)}
            />
            <Input placeholder="Nazwa, np. Przegląd 2026" value={title} onChange={e => setTitle(e.target.value)} />
            <Button onClick={upload} disabled={!file || busy === 'upload'}>
              {busy === 'upload' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Dodaj
            </Button>
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Szukaj w systemie: kontrahent, numer, nazwa pliku"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-4">
            <section className="space-y-1.5">
              <h3 className="text-sm font-medium">Faktury zakupowe (KSeF)</h3>
              {invs.length === 0 && <p className="text-xs text-muted-foreground">Brak wyników.</p>}
              {invs.map(r => (
                <div key={r.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <Receipt className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">
                      {pl(r.issue_date)} · {r.seller_name} · {r.invoice_number} · {money(r.gross_amount)}
                      {r.vehicle_id && <span className="text-xs text-amber-700"> (przypisana do innego auta)</span>}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === r.id}
                    onClick={() => attach({ ksef_invoice_id: r.id }, r.id)}
                  >
                    Podepnij
                  </Button>
                </div>
              ))}
            </section>
            <section className="space-y-1.5">
              <h3 className="text-sm font-medium">Moje dokumenty</h3>
              {docs.length === 0 && <p className="text-xs text-muted-foreground">Brak wyników.</p>}
              {docs.map(r => (
                <div key={r.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">
                      {pl(r.doc_date ?? r.created_at)} · {r.counterparty ? `${r.counterparty} · ` : ''}
                      {r.file_name ?? r.original_file_name} {money(r.amount)}
                      {r.vehicle_id && <span className="text-xs text-amber-700"> (przypisany do innego auta)</span>}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === r.id}
                    onClick={() => attach({ document_id: r.id }, r.id)}
                  >
                    Podepnij
                  </Button>
                </div>
              ))}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
