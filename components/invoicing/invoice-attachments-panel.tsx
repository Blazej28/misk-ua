'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Eye, FileText, Loader2, Paperclip, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { api } from './api'
import type { InvoiceSource } from './invoice-payments-panel'

interface Attachment {
  id: string
  kind: 'work_protocol' | 'other'
  file_name: string
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

const KIND: Record<string, string> = { work_protocol: 'Protokół odbioru / przerobowy', other: 'Inny załącznik' }
const size = (b: number | null) =>
  !b ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} kB`

/**
 * Pobiera plik pod oryginalną nazwą (z polskimi znakami). Link z Supabase z parametrem download
 * koduje nazwę jak w adresie („protok%C3%B3%C5%82…”), więc zapisujemy plik po stronie przeglądarki.
 */
async function download(a: Attachment) {
  try {
    const r = await fetch(`/api/invoicing/attachments/${a.id}`)
    if (!r.ok) throw new Error(String(r.status))
    const url = URL.createObjectURL(await r.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = a.file_name
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  } catch {
    window.location.href = `/api/invoicing/attachments/${a.id}?download=1`
  }
}

/** Protokół przerobowy i inne pliki dołączone do faktury sprzedaży. */
export function InvoiceAttachmentsPanel({ source, id }: { source: InvoiceSource; id: string }) {
  const [items, setItems] = useState<Attachment[] | null>(null)
  const [kind, setKind] = useState<'work_protocol' | 'other'>('work_protocol')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ attachments: Attachment[] }>(`/api/invoicing/attachments?source=${source}&id=${id}`)
      setItems(r.attachments)
    } catch (e) {
      toast.error((e as Error).message)
      setItems([])
    }
  }, [source, id])
  useEffect(() => {
    load()
  }, [load])

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    try {
      for (const file of Array.from(files)) {
        if (file.size > 20 * 1024 * 1024) {
          toast.error(`${file.name}: plik może mieć najwyżej 20 MB`)
          continue
        }
        const prep = await api<{ path: string; token: string }>('/api/invoicing/attachments', {
          method: 'POST',
          body: JSON.stringify({ action: 'prepare', source, id, file_name: file.name, size: file.size }),
        })
        const { error } = await (
          await browserSupabase()
        ).storage
          .from('invoice-attachments')
          .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
        if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
        await api('/api/invoicing/attachments', {
          method: 'POST',
          body: JSON.stringify({
            action: 'confirm',
            source,
            id,
            kind,
            file_name: file.name,
            path: prep.path,
            mime_type: file.type,
            size: file.size,
          }),
        })
      }
      toast.success('Dołączono plik')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const remove = async (a: Attachment) => {
    if (!window.confirm(`Usunąć ${a.file_name}?`)) return
    try {
      await api(`/api/invoicing/attachments/${a.id}`, { method: 'DELETE' })
      setItems(prev => (prev ?? []).filter(x => x.id !== a.id))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border p-4 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="h-5 w-5 text-muted-foreground" />
          <h2 className="font-semibold">Protokół przerobowy i załączniki</h2>
        </div>
        <div className="flex gap-2">
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={kind}
            onChange={e => setKind(e.target.value as 'work_protocol' | 'other')}
          >
            <option value="work_protocol">Protokół odbioru / przerobowy</option>
            <option value="other">Inny załącznik</option>
          </select>
          <Button size="sm" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />} Dołącz plik
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            className="hidden"
            accept=".pdf,.jpg,.jpeg,.png,.heic,.doc,.docx,.xls,.xlsx,.odt,.ods"
            onChange={e => upload(e.target.files)}
          />
        </div>
      </div>
      {items === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Brak załączników. Dołącz podpisany protokół przerobowy (PDF lub zdjęcie).
        </p>
      ) : (
        <ul className="divide-y text-sm">
          {items.map(a => (
            <li key={a.id} className="flex items-center gap-3 py-2">
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.file_name}</p>
                <p className="text-xs text-muted-foreground">
                  {KIND[a.kind]} · {size(a.size_bytes)} · {new Date(a.created_at).toLocaleDateString(APP_LOCALE)}
                </p>
              </div>
              <Button size="icon" variant="ghost" className="h-8 w-8" asChild title="Podgląd">
                <a href={`/api/invoicing/attachments/${a.id}`} target="_blank" rel="noreferrer">
                  <Eye className="h-4 w-4" />
                </a>
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => download(a)} title="Pobierz">
                <Download className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(a)} title="Usuń">
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
