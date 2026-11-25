'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Paperclip, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { createClient } from '@/lib/supabase/client'
import { api } from './api'

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.txt,.csv,.eml,.html'

interface Draft {
  id: string
  number: string
  matched: number
  to_price: number
}

/** Wgranie zapytania ofertowego (pliku) i odczyt przez AI. Zwraca szkic oferty. Używane też w czacie MiSKI. */
export async function draftOfferFromInquiry(companyId: string, text: string, file: File | null): Promise<Draft & { link: string; buyer: string | null; net_total: number; gross_total: number; items: number; missing: string | null }> {
  let path: string | null = null
  if (file) {
    if (file.size > 20 * 1024 * 1024) throw new Error('Plik może mieć najwyżej 20 MB')
    const prep = await api<{ path: string; token: string }>('/api/invoicing/offers/from-inquiry', {
      method: 'POST',
      body: JSON.stringify({ action: 'prepare', company_id: companyId, file_name: file.name, size: file.size }),
    })
    const { error } = await createClient()
      .storage.from('invoice-attachments')
      .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
    if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
    path = prep.path
  }
  return api('/api/invoicing/offers/from-inquiry', {
    method: 'POST',
    body: JSON.stringify({ action: 'read', company_id: companyId, text, path, file_name: file?.name ?? null, mime_type: file?.type ?? null }),
  })
}

/**
 * „Oferta z zapytania (AI)”: wklejony e-mail i/lub załącznik (PDF, zdjęcie, Word, Excel)
 * → AI przygotowuje szkic oferty z pozycjami z cennika. Otwiera szkic do sprawdzenia.
 */
export function OfferInquiryButton({ companyId, variant = 'default' }: { companyId: string; variant?: 'default' | 'outline' }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async () => {
    if (!text.trim() && !file) return toast.error('Wklej treść e-maila albo dodaj załącznik')
    setBusy(true)
    try {
      const d = await draftOfferFromInquiry(companyId, text, file)
      toast.success(
        `Szkic oferty ${d.number}: z cennika ${d.matched}${d.to_price ? `, do wyceny ${d.to_price}` : ''}. Sprawdź ilości i ceny.`,
      )
      setOpen(false)
      setText('')
      setFile(null)
      router.push(`/invoices/offers/${d.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Sparkles className="mr-1.5 h-4 w-4" /> Oferta z zapytania (AI)
      </Button>
      <Dialog open={open} onOpenChange={o => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Oferta z zapytania (AI)</DialogTitle>
            <DialogDescription>
              Wklej e-mail od klienta i/lub dodaj załącznik z zapytaniem (PDF, zdjęcie, Word, Excel, przedmiar). AI rozpozna klienta, dobierze
              pozycje z Twojego cennika i policzy ilości. Powstanie szkic, do klienta nic nie wychodzi.
            </DialogDescription>
          </DialogHeader>
          <div
            className="space-y-3"
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault()
              const f = e.dataTransfer.files?.[0]
              if (f) setFile(f)
            }}
          >
            <div className="space-y-1.5">
              <Label>Treść e-maila</Label>
              <Textarea
                rows={9}
                value={text}
                placeholder={'np. Dzień dobry, proszę o wycenę remontu łazienki 2,2 × 1,8 m, wys. 2,5 m: skucie starych płytek, nowe płytki na ściany i podłogę, wymiana WC na podwieszane…'}
                onChange={e => setText(e.target.value)}
              />
            </div>
            <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={e => setFile(e.target.files?.[0] ?? null)} />
            {file ? (
              <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                <Paperclip className="h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <Button size="sm" variant="ghost" aria-label="Usuń załącznik" onClick={() => setFile(null)} disabled={busy}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => input.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed p-4 text-sm text-muted-foreground hover:bg-muted/50"
              >
                <Paperclip className="h-4 w-4" /> Dodaj załącznik albo przeciągnij go tutaj
              </button>
            )}
            <p className="text-xs text-muted-foreground">
              Im pełniejszy cennik, tym mniej pozycji „do wyceny”. To samo zrobisz na WhatsApp: wyślij zapytanie z dopiskiem „przygotuj ofertę”.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Anuluj
            </Button>
            <Button onClick={run} disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
              {busy ? 'Przygotowuję szkic…' : 'Przygotuj szkic oferty'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
