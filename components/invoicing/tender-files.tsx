'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Download, ExternalLink, FileText, Gavel, Loader2, Paperclip, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { api } from './api'

export interface TenderFile {
  path: string
  name: string
  mime: string | null
  size: number
  added_at: string
}

const formatSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`)
const MAX_BYTES = 30 * 1024 * 1024

/**
 * Pliki firmy przy przetargu (SWZ, przedmiar, formularze pobrane z platformy zamawiającego):
 * lista z pobieraniem i „Dodaj pliki” (także przeciągnij i upuść). Używane na karcie przetargu i w edycji oferty z przetargu.
 */
export function TenderFiles({
  companyId,
  tenderId,
  files,
  onChange,
  compact = false,
}: {
  companyId: string
  tenderId: string
  files: TenderFile[]
  onChange: (files: TenderFile[]) => void
  compact?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const base = `/api/tenders/${tenderId}/attachments`

  const upload = async (list: FileList | File[] | null | undefined) => {
    const picked = Array.from(list ?? [])
    if (!picked.length) return
    const tooBig = picked.find(f => f.size > MAX_BYTES)
    if (tooBig) return toast.error(`Plik „${tooBig.name}” ma ponad 30 MB`)
    setBusy(true)
    let current = files
    try {
      for (const file of picked) {
        const prep = await api<{ path: string; token: string }>(base, {
          method: 'POST',
          body: JSON.stringify({ action: 'prepare', company_id: companyId, file_name: file.name, size: file.size }),
        })
        const { error } = await (await browserSupabase())
          .storage.from('invoice-attachments')
          .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
        if (error) throw new Error(`Nie udało się wysłać pliku „${file.name}”: ${error.message}`)
        const r = await api<{ files: TenderFile[] }>(base, {
          method: 'POST',
          body: JSON.stringify({ action: 'add', company_id: companyId, path: prep.path, file_name: file.name, mime_type: file.type || null, size: file.size }),
        })
        current = r.files
        onChange(current)
      }
      toast.success(picked.length === 1 ? 'Plik dodany do przetargu' : `Dodano pliki: ${picked.length}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (f: TenderFile) => {
    try {
      const r = await api<{ files: TenderFile[] }>(base, { method: 'POST', body: JSON.stringify({ action: 'remove', company_id: companyId, path: f.path }) })
      onChange(r.files)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div
      className={`rounded-md border border-dashed p-2 text-sm transition-colors ${over ? 'border-primary bg-primary/5' : ''}`}
      onDragOver={e => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={e => {
        e.preventDefault()
        setOver(false)
        if (!busy) upload(e.dataTransfer.files)
      }}
    >
      <input
        ref={input}
        type="file"
        multiple
        className="hidden"
        onChange={e => {
          upload(e.target.files)
          e.target.value = ''
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <Paperclip className="h-3.5 w-3.5" /> Pliki przetargu{files.length ? ` (${files.length})` : ''}
        </span>
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Paperclip className="mr-1 h-3.5 w-3.5" />} Dodaj pliki
        </Button>
        {!files.length && !compact && <span className="text-xs text-muted-foreground">SWZ, przedmiar, formularze z platformy – kliknij albo przeciągnij tutaj</span>}
      </div>
      {files.length > 0 && (
        <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
          {files.map(f => (
            <li key={f.path} className="flex min-w-0 items-center gap-2 rounded border bg-background px-2 py-1">
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <a
                href={`${base}?company_id=${encodeURIComponent(companyId)}&path=${encodeURIComponent(f.path)}`}
                className="min-w-0 flex-1 truncate hover:underline"
                title={f.name}
              >
                {f.name}
              </a>
              <span className="shrink-0 text-xs text-muted-foreground">{formatSize(f.size)}</span>
              <a href={`${base}?company_id=${encodeURIComponent(companyId)}&path=${encodeURIComponent(f.path)}`} aria-label={`Pobierz ${f.name}`} className="shrink-0 text-muted-foreground hover:text-foreground">
                <Download className="h-3.5 w-3.5" />
              </a>
              <button type="button" aria-label={`Usuń ${f.name}`} className="shrink-0 text-muted-foreground hover:text-destructive" onClick={() => remove(f)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface OfferTender {
  id: string
  source: string
  source_id: string
  title: string
  buyer_name: string | null
  deadline_at: string | null
  notice_url: string | null
  procedure_url: string | null
  submission_url: string | null
}

/** Karta w edycji oferty: przetarg, z którego powstała oferta, z jego plikami (wszystko w jednym miejscu). */
export function OfferTenderCard({ companyId, offerId }: { companyId: string; offerId: string }) {
  const [tender, setTender] = useState<OfferTender | null>(null)
  const [files, setFiles] = useState<TenderFile[]>([])
  useEffect(() => {
    let off = false
    api<{ tender: OfferTender | null; files?: TenderFile[] }>(`/api/tenders/by-offer?company_id=${encodeURIComponent(companyId)}&offer_id=${encodeURIComponent(offerId)}`)
      .then(r => {
        if (off) return
        setTender(r.tender)
        setFiles(r.files ?? [])
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId, offerId])
  if (!tender) return null
  const platform = tender.submission_url || tender.procedure_url
  const deadline = tender.deadline_at
    ? new Date(tender.deadline_at).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : null
  return (
    <div className="space-y-2 rounded-lg border border-emerald-500/50 bg-emerald-500/5 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <Gavel className="h-3.5 w-3.5" /> Oferta do przetargu · {tender.source === 'ted' ? 'TED' : 'BZP'} {tender.source_id}
          </div>
          <div className="font-medium leading-snug">{tender.title}</div>
          <div className="text-xs text-muted-foreground">
            {[tender.buyer_name, deadline ? `termin składania: ${deadline}` : null].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {platform && (
            <Button size="sm" variant="outline" asChild>
              <a href={platform} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-1.5 h-4 w-4" /> Strona postępowania
              </a>
            </Button>
          )}
          <Button size="sm" variant="ghost" asChild>
            <Link href="/invoices/offers/przetargi">Przetargi</Link>
          </Button>
        </div>
      </div>
      <TenderFiles companyId={companyId} tenderId={tender.id} files={files} onChange={setFiles} />
    </div>
  )
}
