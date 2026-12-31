'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Paperclip, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { api } from './api'

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.txt,.csv,.eml,.msg,.dat,.html'

interface Draft {
  id: string
  number: string
  matched: number
  to_price: number
}

const MAX_FILES = 10

/** Plik już zapisany na serwerze (np. pobrany z ogłoszenia przetargu). */
export interface UploadedInquiryFile {
  path: string
  file_name: string
  mime_type: string
  size: number
}
const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_TOTAL_BYTES = 30 * 1024 * 1024
const ALLOWED_EXT = ACCEPT.split(',').map(e => e.slice(1))

/** Sprawdza listę załączników przed wysyłką. Zwraca komunikat błędu albo null. */
export function inquiryFilesProblem(files: File[]): string | null {
  if (files.length > MAX_FILES) return `Dodaj najwyżej ${MAX_FILES} załączników naraz`
  for (const f of files) {
    const ext = f.name.toLowerCase().split('.').pop() ?? ''
    if (!ALLOWED_EXT.includes(ext)) {
      return ext === 'xls' || ext === 'doc'
        ? `Plik „${f.name}” jest w starym formacie .${ext}. Zapisz go jako .${ext}x (Plik → Zapisz jako) albo PDF.`
        : `Plik „${f.name}”: dodaj PDF, zdjęcie, Word (.docx), Excel (.xlsx), e-mail (.msg, .eml) albo plik tekstowy`
    }
    if (f.size > MAX_FILE_BYTES) return `Plik „${f.name}” ma ponad 20 MB`
  }
  if (files.reduce((s, f) => s + f.size, 0) > MAX_TOTAL_BYTES) return 'Załączniki razem mogą mieć najwyżej 30 MB'
  return null
}

/** Dokłada pliki do listy (bez duplikatów o tej samej nazwie i rozmiarze). */
export function mergeInquiryFiles(current: File[], added: Iterable<File>): File[] {
  const out = [...current]
  for (const f of added) if (!out.some(o => o.name === f.name && o.size === f.size)) out.push(f)
  return out
}

/** Wgranie zapytania ofertowego (plików) i odczyt przez AI. Zwraca szkic oferty. Używane też w czacie MiSKi. */
export async function draftOfferFromInquiry(
  companyId: string,
  text: string,
  input: File | File[] | null,
  preUploaded: UploadedInquiryFile[] = [],
): Promise<
  Draft & {
    link: string
    buyer: string | null
    net_total: number
    gross_total: number
    items: number
    missing: string | null
  }
> {
  const files = !input ? [] : Array.isArray(input) ? input : [input]
  const problem = inquiryFilesProblem(files)
  if (problem) throw new Error(problem)
  const uploaded = await Promise.all(
    files.map(async file => {
      const prep = await api<{ path: string; token: string }>('/api/invoicing/offers/from-inquiry', {
        method: 'POST',
        body: JSON.stringify({ action: 'prepare', company_id: companyId, file_name: file.name, size: file.size }),
      })
      const { error } = await (
        await browserSupabase()
      ).storage
        .from('invoice-attachments')
        .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
      if (error) throw new Error(`Nie udało się wysłać pliku „${file.name}”: ${error.message}`)
      return { path: prep.path, file_name: file.name, mime_type: file.type || null }
    }),
  )
  return api('/api/invoicing/offers/from-inquiry', {
    method: 'POST',
    body: JSON.stringify({
      action: 'read',
      company_id: companyId,
      text,
      files: [...preUploaded.map(f => ({ path: f.path, file_name: f.file_name, mime_type: f.mime_type })), ...uploaded],
    }),
  })
}

/**
 * „Oferta z zapytania (AI)”: wklejony e-mail i/lub załącznik (PDF, zdjęcie, Word, Excel)
 * → AI przygotowuje szkic oferty z pozycjami z cennika. Otwiera szkic do sprawdzenia.
 */
const formatSize = (b: number) =>
  b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

export function OfferInquiryButton({
  companyId,
  variant = 'default',
  size,
  label = 'Oferta z zapytania (AI)',
  title = 'Oferta z zapytania (AI)',
  description,
  prefill,
  onCreated,
}: {
  companyId: string
  variant?: 'default' | 'outline' | 'secondary'
  size?: 'sm' | 'default'
  label?: string
  title?: string
  description?: string
  /** Wywoływane przy otwarciu okna: treść i pliki do wstawienia (np. z ogłoszenia przetargu). */
  prefill?: () => Promise<{ text: string; files: UploadedInquiryFile[]; note?: string | null }>
  onCreated?: (offerId: string) => void
}) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [remote, setRemote] = useState<UploadedInquiryFile[]>([])
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)

  const openDialog = async () => {
    setOpen(true)
    if (!prefill) return
    setLoading(true)
    try {
      const p = await prefill()
      setText(p.text)
      setRemote(p.files)
      setNote(p.note ?? null)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const run = async () => {
    if (!text.trim() && !files.length && !remote.length) return toast.error('Wklej treść e-maila albo dodaj załącznik')
    if (files.length + remote.length > MAX_FILES) return toast.error(`Dodaj najwyżej ${MAX_FILES} załączników naraz`)
    setBusy(true)
    try {
      const d = await draftOfferFromInquiry(companyId, text, files, remote)
      onCreated?.(d.id)
      toast.success(
        `Szkic oferty ${d.number}: z cennika ${d.matched}${d.to_price ? `, do wyceny ${d.to_price}` : ''}. Sprawdź ilości i ceny.`,
      )
      setOpen(false)
      setText('')
      setFiles([])
      setRemote([])
      router.push(`/invoices/offers/${d.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const add = (list: FileList | null | undefined) => {
    if (!list?.length) return
    const next = mergeInquiryFiles(files, Array.from(list))
    const problem = inquiryFilesProblem(next)
    if (problem) return toast.error(problem)
    setFiles(next)
  }

  return (
    <>
      <Button variant={variant} size={size} onClick={openDialog}>
        <Sparkles className="mr-1.5 h-4 w-4" /> {label}
      </Button>
      <Dialog open={open} onOpenChange={o => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {description ?? (
                <>
                  Wklej e-mail od klienta i/lub dodaj załączniki z zapytaniem (PDF, zdjęcie, Word, Excel, przedmiar albo
                  cały e-mail z Outlooka .msg / .eml z załącznikami). AI rozpozna klienta, dobierze pozycje z Twojego
                  cennika i policzy ilości. Powstanie szkic, do klienta nic nie wychodzi.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div
            className="space-y-3"
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault()
              if (!busy) add(e.dataTransfer.files)
            }}
          >
            <div className="space-y-1.5">
              <Label>Treść e-maila</Label>
              <Textarea
                aria-label="Treść e-maila"
                rows={9}
                value={text}
                placeholder={
                  'np. Dzień dobry, proszę o wycenę remontu łazienki 2,2 × 1,8 m, wys. 2,5 m: skucie starych płytek, nowe płytki na ściany i podłogę, wymiana WC na podwieszane…'
                }
                onChange={e => setText(e.target.value)}
              />
            </div>
            <input
              ref={input}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={e => {
                add(e.target.files)
                e.target.value = ''
              }}
            />
            {loading && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Pobieram ogłoszenie i pliki przetargu…
              </p>
            )}
            {note && (
              <p className="rounded-md border border-amber-300/60 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                {note}
              </p>
            )}
            {remote.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Pobrane automatycznie: {remote.length}</p>
                <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                  {remote.map(f => (
                    <li key={f.path} className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                      <Paperclip className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate" title={f.file_name}>
                        {f.file_name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">{formatSize(f.size)}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Usuń załącznik ${f.file_name}`}
                        onClick={() => setRemote(list => list.filter(x => x !== f))}
                        disabled={busy}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {files.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  {files.length === 1 ? 'Dołączony 1 plik' : `Dołączone pliki: ${files.length}`}
                </p>
                <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                  {files.map(f => (
                    <li
                      key={`${f.name}-${f.size}`}
                      className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm"
                    >
                      <Paperclip className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate" title={f.name}>
                        {f.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">{formatSize(f.size)}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Usuń załącznik ${f.name}`}
                        onClick={() => setFiles(list => list.filter(x => x !== f))}
                        disabled={busy}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button
              type="button"
              onClick={() => input.current?.click()}
              disabled={busy || files.length >= MAX_FILES}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground hover:bg-muted/50 disabled:opacity-50"
            >
              <Paperclip className="h-4 w-4" />
              {files.length
                ? 'Dodaj kolejne pliki albo przeciągnij je tutaj'
                : 'Dodaj załączniki albo przeciągnij je tutaj (można kilka naraz)'}
            </button>
            <p className="text-xs text-muted-foreground">
              {busy ? 'Długi przedmiar AI czyta do 2–3 minut, nie zamykaj okna. ' : ''}Im pełniejszy cennik, tym mniej
              pozycji „do wyceny”. To samo zrobisz na WhatsApp: wyślij zapytanie z dopiskiem „przygotuj ofertę”.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Anuluj
            </Button>
            <Button onClick={run} disabled={busy || loading}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
              {busy ? 'Przygotowuję szkic…' : 'Przygotuj szkic oferty'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
