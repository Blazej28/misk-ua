'use client'

import { APP_LOCALE } from '@/lib/country'
import { useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Upload, AlertCircle, CheckCircle2, Loader2, Info } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { MAX_UPLOAD_MB } from '@/lib/storage/upload-limits'
import { goBackInApp } from '@/lib/nav-back'
import { InfoTip } from '@/components/personal/info-tip'

/** Te same formaty, które przyjmuje /api/documents/upload i odczyt AI faktur. */
const ACCEPT =
  '.pdf,.jpg,.jpeg,.png,.webp,.xml,application/pdf,image/jpeg,image/png,image/webp,application/xml,text/xml'
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  xml: 'application/xml',
}
const MAX_MB = MAX_UPLOAD_MB

interface UploadedDoc {
  id: string
  file_name: string
  document_type: string
  ai_invoice_number: string | null
  ai_contractor_name: string | null
  ai_contractor_nip: string | null
  doc_date: string | null
  amount: number | string | null
  currency: string | null
  verification_status: string | null
  verification_note: string | null
  ksef_invoice_id?: string | null
}

type Result = { name: string; doc?: UploadedDoc; duplicate?: string; error?: string }

const money = (v: number | string | null, c: string | null) =>
  v === null || v === ''
    ? '—'
    : new Intl.NumberFormat(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v)) +
      ' ' +
      (c || 'UAH')
const fmtDate = (d: string | null) =>
  d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString(APP_LOCALE) : '—'

/** Typ pliku: przeglądarka czasem podaje pusty (np. przeciągnięcie z niektórych folderów) — wtedy z rozszerzenia. */
function withMime(file: File): File | null {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  const mime = Object.values(MIME_BY_EXT).includes(file.type)
    ? file.type
    : file.type === 'text/xml'
      ? 'application/xml'
      : MIME_BY_EXT[ext]
  // Faktura pobrana z portalu bez rozszerzenia albo z ogólnym typem: serwer rozpozna format po zawartości
  if (!mime) return !ext || !file.type || file.type === 'application/octet-stream' ? file : null
  return mime === file.type ? file : new File([file], file.name, { type: mime, lastModified: file.lastModified })
}

/**
 * Faktura zakupowa spoza KSeF (np. od firmy zagranicznej, paragon z NIP, faktura papierowa):
 * plik trafia do „Moje dokumenty” jako faktura kosztowa, AI odczytuje numer, sprzedawcę, datę i kwotę,
 * a w Faktury → Zakupy pojawia się w sekcji „Faktury ze zdjęć”. Gdy ta sama faktura przyjdzie z KSeF, połączy się z plikiem.
 */
export default function AddCostPage() {
  const router = useRouter()
  const { activeCompany } = useApp()
  const inputRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [results, setResults] = useState<Result[]>([])

  const uploadFiles = async (list: FileList | File[] | null) => {
    if (!activeCompany || busy) return
    const files = Array.from(list ?? [])
    if (!files.length) return
    const out: Result[] = []
    for (const raw of files) {
      const file = withMime(raw)
      if (!file) {
        out.push({ name: raw.name, error: 'Nieobsługiwany format. Wyślij PDF, zdjęcie (JPG, PNG) albo e-fakturę XML.' })
        continue
      }
      if (file.size > MAX_MB * 1024 * 1024) {
        out.push({ name: file.name, error: `Plik jest za duży (limit ${MAX_MB} MB).` })
        continue
      }
      setBusy(file.name)
      try {
        const fd = new FormData()
        await appendUploadFile(fd, activeCompany.id, file)
        fd.append('companyId', activeCompany.id)
        fd.append('documentType', 'cost_invoice')
        const res = await fetch('/api/documents/upload', { method: 'POST', body: fd })
        const j = (await res.json().catch(() => ({}))) as {
          success?: boolean
          error?: string
          document?: UploadedDoc
          duplicate?: boolean
          message?: string
          bundle?: { count: number }
        }
        if (!res.ok || !j.success) out.push({ name: file.name, error: j.error || 'Nie udało się przesłać pliku.' })
        // Plik zbiorczy: faktury rozdzielone, odczyt w tle (sprzedaż albo zakupy wg NIP firmy)
        else if (j.bundle) toast.success(j.message, { duration: 15000 })
        else out.push({ name: file.name, doc: j.document, duplicate: j.duplicate ? j.message : undefined })
      } catch (e) {
        out.push({
          name: file.name,
          error:
            e instanceof Error && e.message && !/fetch/i.test(e.message)
              ? e.message
              : 'Brak połączenia. Spróbuj ponownie.',
        })
      }
    }
    setBusy(null)
    setResults(r => [...out, ...r])
    const ok = out.filter(r => r.doc && !r.duplicate).length
    if (ok) toast.success(ok === 1 ? 'Faktura dodana do zakupów' : `Dodano faktury: ${ok}`)
    for (const r of out) if (r.error) toast.error(`${r.name}: ${r.error}`)
    for (const r of out) if (r.duplicate) toast.info(r.duplicate, { duration: 10000 })
  }

  const onDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    dragDepth.current += 1
    setDragging(true)
  }
  const onDragOver = (e: React.DragEvent) => {
    // Bez preventDefault przeglądarka otwiera upuszczony plik zamiast go przekazać stronie
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (!dragDepth.current) setDragging(false)
  }
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    uploadFiles(e.dataTransfer.files)
  }
  const openPicker = () => {
    if (!busy) inputRef.current?.click()
  }

  if (!activeCompany) {
    return (
      <div className="p-6">
        <div className="text-center text-muted-foreground">Wybierz firmę aby dodać koszt</div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={() => goBackInApp('/invoices', router.push)} aria-label="Wróć">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">
            Dodaj fakturę kosztową{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Faktura spoza KSeF: PDF, skan albo zdjęcie
            </InfoTip>
          </h1>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Prześlij plik faktury</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Pole upuszczania klikalne myszą; z klawiatury działa przycisk „Wybierz plik” w środku
              (pole z role=button nie może zawierać przycisku: axe nested-interactive). */}
          <div
            onClick={openPicker}
            onDragEnter={onDragEnter}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            className={`cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition sm:p-12 ${
              dragging ? 'border-primary bg-primary/5' : 'border-gray-300 hover:border-gray-400'
            } ${busy ? 'pointer-events-none opacity-70' : ''}`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={e => {
                const files = e.target.files ? Array.from(e.target.files) : []
                e.target.value = ''
                uploadFiles(files)
              }}
            />
            {busy ? (
              <>
                <Loader2 className="mx-auto mb-4 h-12 w-12 animate-spin text-gray-400" />
                <p className="mb-2 font-medium">Odczytuję fakturę…</p>
                <p className="text-sm text-gray-500">{busy}</p>
              </>
            ) : (
              <>
                <Upload className="mx-auto mb-4 h-12 w-12 text-gray-400" />
                <p className="mb-2 font-medium">{dragging ? 'Upuść plik tutaj' : 'Przeciągnij plik tutaj'}</p>
                <p className="mb-4 text-sm text-gray-500">lub kliknij aby wybrać</p>
                <Button type="button" variant="outline" onClick={e => (e.stopPropagation(), openPicker())}>
                  Wybierz plik
                </Button>
                <p className="mt-4 text-xs text-gray-400">
                  Obsługiwane: PDF, JPG, PNG i e-faktury XML, także zagraniczne i z portali (Amazon, Google, Meta…), do{' '}
                  {MAX_MB} MB, można kilka naraz
                </p>
              </>
            )}
          </div>

          {results.map((r, i) => (
            <div key={`${r.name}-${i}`} className="rounded-lg border p-4">
              {r.error ? (
                <div className="flex items-start gap-2 text-sm text-red-700 dark:text-red-400">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    <b>{r.name}</b>: {r.error}
                  </span>
                </div>
              ) : r.doc ? (
                <div className="space-y-3">
                  <div className="flex items-start gap-2 text-sm">
                    {r.duplicate ? (
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700 dark:text-green-400" />
                    )}
                    <span>
                      <b>{r.name}</b>
                      {r.duplicate
                        ? ' — ten plik był już dodany wcześniej.'
                        : r.doc.ksef_invoice_id
                          ? ' — ta faktura jest już w KSeF, połączono ją z plikiem.'
                          : ' — dodana do zakupów.'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 rounded bg-muted/50 p-3 text-sm sm:grid-cols-2">
                    <div>
                      <div className="text-xs text-muted-foreground">Numer faktury</div>
                      <div className="font-mono">{r.doc.ai_invoice_number ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Sprzedawca</div>
                      <div>{r.doc.ai_contractor_name ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">NIP sprzedawcy</div>
                      <div className="font-mono">{r.doc.ai_contractor_nip ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Data</div>
                      <div>{fmtDate(r.doc.doc_date)}</div>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="text-xs text-muted-foreground">Brutto</div>
                      <div className="font-mono text-base font-bold">{money(r.doc.amount, r.doc.currency)}</div>
                    </div>
                  </div>
                  {r.doc.verification_status === 'to_verify' && r.doc.verification_note && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      Do sprawdzenia: {r.doc.verification_note}
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" asChild>
          <Link href="/client/documents">Moje dokumenty</Link>
        </Button>
        <Button asChild>
          <Link href="/invoices?tab=purchases">Przejdź do zakupów</Link>
        </Button>
      </div>
    </div>
  )
}
