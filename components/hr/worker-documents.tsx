'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, FileText, Loader2, Lock, Printer, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import {
  KIND_LABELS,
  isExtraKind,
  canDeleteDocument,
  RETENTION_YEARS,
  WORKER_DATE_FIELD,
} from '@/lib/hr/documents/kinds'
import { ExtraDocuments, type WorkerDateField } from '@/components/hr/worker-extra-documents'

interface FileRow {
  id: string
  name: string
  kind: string
  ai_summary?: string | null
  ai_actions?: string[] | null
  ai_deadline?: string | null
  important?: boolean
  handled_at?: string | null
  size_bytes: number | null
  created_at: string
  title?: string | null
  doc_number?: string | null
  issued_on?: string | null
  valid_until?: string | null
  replaced_by?: string | null
  notes?: string | null
  review_status?: string | null
}
export type WorkerFileRow = FileRow
interface Generated {
  period: string
  label: string
  bill_number: string
}

/** Wysyła plik prosto do magazynu (podpisany adres) i zapisuje go w dokumentach osoby. */
export async function uploadWorkerFile(
  workerId: string,
  file: File,
  kind: string,
  signed?: boolean,
  extra?: {
    title?: string | null
    doc_number?: string | null
    issued_on?: string | null
    valid_until?: string | null
    notes?: string | null
    replaces?: string | null
    register_id?: string | null
  },
): Promise<FileRow & { synced?: WorkerDateField | null }> {
  if (file.size > 20 * 1024 * 1024) throw new Error('Plik może mieć najwyżej 20 MB')
  const prep = await api<{ path: string; token: string }>('/api/hr/attendance/documents', {
    method: 'POST',
    body: JSON.stringify({ worker_id: workerId, action: 'prepare', file_name: file.name, size: file.size }),
  })
  const { error } = await (
    await browserSupabase()
  ).storage
    .from('invoice-attachments')
    .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
  if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
  const res = await api<{ file: FileRow; synced?: WorkerDateField | null }>('/api/hr/attendance/documents', {
    method: 'POST',
    body: JSON.stringify({
      worker_id: workerId,
      action: 'confirm',
      path: prep.path,
      file_name: file.name,
      mime_type: file.type,
      size: file.size,
      kind,
      signed,
      ...extra,
    }),
  })
  return { ...res.file, synced: res.synced ?? null }
}

/**
 * Pobiera plik od razu na dysk, pod czytelną nazwą (bez podglądu w przeglądarce).
 * `forSign` = plik do podpisu na podpis.gov.pl (starszy PDF z programu zostaje przepisany do zgodnego zapisu).
 */
export async function downloadWorkerFile(id: string, forSign = false) {
  const { url } = await api<{ url: string }>(
    `/api/hr/attendance/documents?id=${id}&download=1&attachment=1${forSign ? '&sign=1' : ''}`,
  )
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** Otwiera plik w nowej karcie (podpisany link na 5 minut). */
export async function openWorkerFile(id: string) {
  const { url } = await api<{ url: string }>(`/api/hr/attendance/documents?id=${id}&download=1`)
  window.open(url, '_blank')
}

export { KIND_LABELS } from '@/lib/hr/documents/kinds'

/**
 * Wszystkie dokumenty osoby w jednym miejscu: dokumenty dodatkowe z datą ważności (badania, uprawnienia,
 * certyfikaty, dokumenty pobytowe), pozostałe wgrane pliki oraz listy obecności i rachunki z zapisanych miesięcy.
 * `onWorkerDate` – nowsza ważność badań / pobytu / pracy z dokumentu trafia od razu do formularza kartoteki.
 */
export function WorkerDocuments({
  workerId,
  onWorkerDate,
}: {
  workerId: string
  onWorkerDate?: (field: WorkerDateField, value: string) => void
}) {
  const [files, setFiles] = useState<FileRow[]>([])
  const [generated, setGenerated] = useState<Generated[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [kind, setKind] = useState('auto')
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ files: FileRow[]; generated: Generated[] }>(
        `/api/hr/attendance/documents?workerId=${workerId}`,
      )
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

  /** Po zapisie dokumentu: jeśli serwer przepisał datę do kartoteki, pokaż ją też w otwartym formularzu. */
  const afterSave = (f: { kind: string; valid_until?: string | null; synced?: WorkerDateField | null }) => {
    if (f.synced && f.valid_until && WORKER_DATE_FIELD[f.kind] === f.synced) onWorkerDate?.(f.synced, f.valid_until)
  }

  const upload = async (list: FileList | null) => {
    const file = list?.[0]
    if (!file) return
    if (file.size > 20 * 1024 * 1024) return toast.error('Plik może mieć najwyżej 20 MB')
    setBusy(true)
    try {
      const saved = await uploadWorkerFile(workerId, file, kind)
      afterSave(saved)
      toast.success(
        kind === 'auto'
          ? `Dodano: ${KIND_LABELS[saved.kind] ?? 'dokument'}${isExtraKind(saved.kind) ? ' (w dokumentach dodatkowych)' : ''}${saved.important ? '. Księgowa dostała powiadomienie' : ''}`
          : 'Dodano dokument',
      )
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
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const extra = files.filter(f => isExtraKind(f.kind))
  const rest = files.filter(f => !isExtraKind(f.kind))

  return (
    <div className="space-y-3">
      <ExtraDocuments
        workerId={workerId}
        files={extra}
        loading={loading}
        onChanged={load}
        onSaved={afterSave}
        onOpen={open}
        onRemove={remove}
      />
      <div className="space-y-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-medium">Dokumenty</div>
          <div className="flex items-center gap-2">
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger className="h-8 w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Rozpoznaj automatycznie</SelectItem>
                {Object.entries(KIND_LABELS).map(([k, l]) => (
                  <SelectItem key={k} value={k}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <input ref={input} type="file" className="hidden" onChange={e => upload(e.target.files)} />
            <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={busy}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />}{' '}
              {busy && kind === 'auto' ? 'Czytam…' : 'Dodaj plik'}
            </Button>
          </div>
        </div>
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <div className="divide-y text-sm">
            {rest.map(f => (
              <div key={f.id} className="flex items-start justify-between gap-2 py-1.5">
                <div className="min-w-0">
                  <button
                    className="flex min-w-0 max-w-full items-center gap-2 text-left hover:underline"
                    onClick={() => open(f.id)}
                  >
                    <FileText
                      className={`h-4 w-4 shrink-0 ${f.important && !f.handled_at ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
                    />
                    <span className="truncate">
                      <span className="text-muted-foreground">{KIND_LABELS[f.kind] ?? 'Inny'}:</span> {f.name}
                    </span>
                  </button>
                  {f.ai_summary && <p className="pl-6 text-xs text-muted-foreground">{f.ai_summary}</p>}
                  {f.important && !f.handled_at && (f.ai_actions?.length || f.ai_deadline) ? (
                    <div className="pl-6 text-xs">
                      {f.ai_deadline && (
                        <p className="font-medium">Termin: {f.ai_deadline.split('-').reverse().join('.')}</p>
                      )}
                      {f.ai_actions?.length ? (
                        <ul className="list-disc pl-4">
                          {f.ai_actions.map((a, i) => (
                            <li key={i}>{a}</li>
                          ))}
                        </ul>
                      ) : null}
                      <a className="underline" href={`/hr/documents?doc=${f.id}`}>
                        Dokumenty kadrowe → oznacz jako załatwione
                      </a>
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    aria-label="Pobierz"
                    onClick={() => open(f.id)}
                  >
                    <Download className="h-4 w-4" />
                  </Button>
                  {canDeleteDocument(f) ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      aria-label="Usuń"
                      onClick={() => remove(f.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : (
                    <span
                      className="flex h-7 w-7 items-center justify-center text-muted-foreground"
                      title={`Dokumentacja pracownicza: przechowujemy ${RETENTION_YEARS} lat`}
                    >
                      <Lock className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
              </div>
            ))}
            {generated.map(g => (
              <div key={g.period} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="flex items-center gap-2">
                  <Printer className="h-4 w-4 text-muted-foreground" /> {g.label}: lista obecności i rachunek nr{' '}
                  {g.bill_number}
                </span>
                <span className="flex gap-3 text-xs">
                  <a
                    className="underline"
                    target="_blank"
                    rel="noreferrer"
                    href={`/hr/attendance/print?period=${g.period}&docs=lists&worker=${workerId}`}
                  >
                    lista
                  </a>
                  <a
                    className="underline"
                    target="_blank"
                    rel="noreferrer"
                    href={`/hr/attendance/print?period=${g.period}&docs=bills&worker=${workerId}`}
                  >
                    rachunek
                  </a>
                </span>
              </div>
            ))}
            {!rest.length && !generated.length && (
              <p className="py-1 text-muted-foreground">Brak dokumentów. Dodaj skan umowy, PIT-2 albo oświadczenie.</p>
            )}
          </div>
        )}
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Lock className="h-3 w-3" /> Umowy, aneksy, wypowiedzenia i świadectwa pracy przechowujemy co najmniej{' '}
          {RETENTION_YEARS} lat, także po zakończeniu współpracy.
        </p>
      </div>
    </div>
  )
}
