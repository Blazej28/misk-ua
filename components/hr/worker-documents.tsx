'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, FileText, Loader2, Printer, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/components/invoicing/api'
import { createClient } from '@/lib/supabase/client'

interface FileRow {
  id: string
  name: string
  kind: string
  size_bytes: number | null
  created_at: string
}
interface Generated {
  period: string
  label: string
  bill_number: string
}

/** Wysyła plik prosto do magazynu (podpisany adres) i zapisuje go w dokumentach osoby. */
export async function uploadWorkerFile(workerId: string, file: File, kind: string) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Plik może mieć najwyżej 20 MB')
  const prep = await api<{ path: string; token: string }>('/api/hr/attendance/documents', {
    method: 'POST',
    body: JSON.stringify({ worker_id: workerId, action: 'prepare', file_name: file.name, size: file.size }),
  })
  const { error } = await createClient()
    .storage.from('invoice-attachments')
    .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
  if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
  await api('/api/hr/attendance/documents', {
    method: 'POST',
    body: JSON.stringify({ worker_id: workerId, action: 'confirm', path: prep.path, file_name: file.name, mime_type: file.type, size: file.size, kind }),
  })
}

/** Otwiera plik w nowej karcie (podpisany link na 5 minut). */
export async function openWorkerFile(id: string) {
  const { url } = await api<{ url: string }>(`/api/hr/attendance/documents?id=${id}&download=1`)
  window.open(url, '_blank')
}

export const KIND_LABELS: Record<string, string> = {
  contract: 'Umowa',
  annex: 'Aneks',
  pit2: 'PIT-2',
  statement: 'Oświadczenie',
  id: 'Dokument tożsamości',
  medical: 'Orzeczenie lekarskie',
  other: 'Inny',
}

/** Wszystkie dokumenty osoby w jednym miejscu: wgrane pliki + listy obecności i rachunki z zapisanych miesięcy. */
export function WorkerDocuments({ workerId }: { workerId: string }) {
  const [files, setFiles] = useState<FileRow[]>([])
  const [generated, setGenerated] = useState<Generated[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [kind, setKind] = useState('contract')
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ files: FileRow[]; generated: Generated[] }>(`/api/hr/attendance/documents?workerId=${workerId}`)
      setFiles(r.files)
      setGenerated(r.generated)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [workerId])

  useEffect(() => {
    load()
  }, [load])

  const upload = async (list: FileList | null) => {
    const file = list?.[0]
    if (!file) return
    if (file.size > 20 * 1024 * 1024) return toast.error('Plik może mieć najwyżej 20 MB')
    setBusy(true)
    try {
      await uploadWorkerFile(workerId, file, kind)
      toast.success('Dodano dokument')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const open = async (id: string) => {
    try {
      const { url } = await api<{ url: string }>(`/api/hr/attendance/documents?id=${id}&download=1`)
      window.open(url, '_blank')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async (id: string) => {
    try {
      await api(`/api/hr/attendance/documents?id=${id}`, { method: 'DELETE' })
      setFiles(f => f.filter(x => x.id !== id))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium">Dokumenty</div>
        <div className="flex items-center gap-2">
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger className="h-8 w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(KIND_LABELS).map(([k, l]) => (
                <SelectItem key={k} value={k}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <input ref={input} type="file" className="hidden" onChange={e => upload(e.target.files)} />
          <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />} Dodaj plik
          </Button>
        </div>
      </div>
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <div className="divide-y text-sm">
          {files.map(f => (
            <div key={f.id} className="flex items-center justify-between gap-2 py-1.5">
              <button className="flex min-w-0 items-center gap-2 text-left hover:underline" onClick={() => open(f.id)}>
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">
                  <span className="text-muted-foreground">{KIND_LABELS[f.kind] ?? 'Inny'}:</span> {f.name}
                </span>
              </button>
              <div className="flex shrink-0 items-center">
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Pobierz" onClick={() => open(f.id)}>
                  <Download className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Usuń" onClick={() => remove(f.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          {generated.map(g => (
            <div key={g.period} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className="flex items-center gap-2">
                <Printer className="h-4 w-4 text-muted-foreground" /> {g.label}: lista obecności i rachunek nr {g.bill_number}
              </span>
              <span className="flex gap-3 text-xs">
                <a className="underline" target="_blank" rel="noreferrer" href={`/hr/attendance/print?period=${g.period}&docs=lists&worker=${workerId}`}>
                  lista
                </a>
                <a className="underline" target="_blank" rel="noreferrer" href={`/hr/attendance/print?period=${g.period}&docs=bills&worker=${workerId}`}>
                  rachunek
                </a>
              </span>
            </div>
          ))}
          {!files.length && !generated.length && <p className="py-1 text-muted-foreground">Brak dokumentów. Dodaj skan umowy, PIT-2 albo oświadczenie.</p>}
        </div>
      )}
    </div>
  )
}
