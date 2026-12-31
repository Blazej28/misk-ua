'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { FileText, Loader2, Paperclip, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const KIND_LABEL: Record<string, string> = {
  contract: 'Umowa',
  schedule: 'Harmonogram',
  annex: 'Aneks',
  other: 'Inny plik',
}
const SOURCE_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', upload: 'aplikacja' }
const pl = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')

export interface LeaseFile {
  id: string
  file_name: string | null
  file_url: string | null
  lease_doc_type: string | null
  created_at: string
  source: string | null
}

/** Pliki przy umowie leasingu: umowa, harmonogram, aneksy, inne. Umowę / harmonogram / aneks czyta AI i uzupełnia puste pola. */
export function LeaseFiles({
  leaseId,
  files,
  onChanged,
}: {
  leaseId: string
  files: LeaseFile[]
  onChanged: () => void
}) {
  const [kind, setKind] = useState('schedule')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const upload = async (f: File | null) => {
    if (!f) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('file', f)
      fd.append('kind', kind)
      const res = await fetch(`/api/leases/${leaseId}/files`, { method: 'POST', body: fd })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie dodano pliku')
      toast.success(`Dodano: ${KIND_LABEL[kind].toLowerCase()}`, {
        description: d.message ?? 'Plik jest też w „Moje dokumenty”.',
      })
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  const detach = async (f: LeaseFile) => {
    if (!window.confirm(`Odpiąć „${f.file_name ?? 'plik'}” od umowy? Plik zostaje w „Moje dokumenty”.`)) return
    const res = await fetch(`/api/leases/${leaseId}/files?document_id=${f.id}`, { method: 'DELETE' })
    if (res.ok) onChanged()
    else toast.error('Nie odpięto pliku')
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 font-medium">
          <Paperclip className="h-4 w-4" /> Pliki umowy ({files.length})
        </div>
        <div className="flex items-center gap-2">
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger className="h-8 w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <SelectItem key={k} value={k}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <input
            ref={input}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={e => upload(e.target.files?.[0] ?? null)}
          />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1 h-4 w-4" />} Dodaj
            plik
          </Button>
        </div>
      </div>
      {files.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Brak plików. Dodaj umowę, harmonogram albo aneks. Pliki leasingowe wysłane przez „Moje dokumenty” albo
          WhatsApp przypną się tu same.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {files.map(f => (
            <li key={f.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <div className="min-w-0">
                {f.file_url ? (
                  <a
                    href={f.file_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex max-w-full items-center gap-1 truncate text-primary hover:underline"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0" />{' '}
                    <span className="truncate">{f.file_name ?? 'Plik'}</span>
                  </a>
                ) : (
                  <span className="truncate">{f.file_name}</span>
                )}
                <div className="text-xs text-muted-foreground">
                  {KIND_LABEL[f.lease_doc_type ?? 'other'] ?? 'Plik'} · {pl(f.created_at)}
                  {f.source && SOURCE_LABEL[f.source] ? ` · ${SOURCE_LABEL[f.source]}` : ''}
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0"
                title="Odepnij od umowy"
                onClick={() => detach(f)}
              >
                <Unlink className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
