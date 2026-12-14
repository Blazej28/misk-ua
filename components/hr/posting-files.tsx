'use client'

/**
 * Pliki przy delegowaniu (skan A1, potwierdzenie zgłoszenia, inne) i propozycja danych odczytanych przez MiSKę
 * („Wpisz dane” / „Odrzuć”). Teksty: lib/hr/posting/posting-texts.ts (FILES).
 */
import { useRef, useState } from 'react'
import { FileText, Loader2, Paperclip, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { api } from '@/components/invoicing/api'
import { FILES, FILE_KIND_LABELS } from '@/lib/hr/posting/posting-texts'
import {
  POSTING_FILE_TYPES,
  postingFiles,
  samePerson,
  type PostingFileKind,
  type PostingProposal,
} from '@/lib/hr/posting/self-core'

const d = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '—')

export function PostingFiles({
  postingId,
  companyId,
  personName,
  files: rawFiles,
  proposal,
  onChanged,
}: {
  postingId: string
  companyId: string
  personName: string
  files: unknown
  proposal: PostingProposal | null
  onChanged: () => void
}) {
  const files = postingFiles(rawFiles)
  const input = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<PostingFileKind>('a1')
  const [busy, setBusy] = useState<string | null>(null)

  const pick = (k: PostingFileKind) => {
    setKind(k)
    input.current?.click()
  }

  const upload = async (file: File) => {
    if (!POSTING_FILE_TYPES.includes(file.type)) return toast.error(FILES.errors.type)
    setBusy('upload')
    try {
      const fd = new FormData()
      fd.append('kind', kind)
      await appendUploadFile(fd, companyId, file)
      const res = await fetch(`/api/hr/postings/${postingId}/files`, { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || FILES.errors.noFile)
      toast.success(FILES.uploaded)
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      if (input.current) input.current.value = ''
    }
  }

  const remove = async (path: string) => {
    if (!window.confirm(FILES.confirmRemove)) return
    setBusy(path)
    try {
      await api(`/api/hr/postings/${postingId}/files?path=${encodeURIComponent(path)}`, { method: 'DELETE' })
      toast.success(FILES.removed)
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const decide = async (action: 'apply_proposal' | 'dismiss_proposal') => {
    setBusy(action)
    try {
      await api(`/api/hr/postings/${postingId}`, { method: 'PATCH', body: JSON.stringify({ action }) })
      if (action === 'apply_proposal') toast.success(FILES.applied)
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border p-3 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">{FILES.title}</div>
          <p className="text-xs text-muted-foreground">{FILES.help}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['a1', 'declaration', 'other'] as const).map(k => (
            <Button key={k} size="sm" variant="outline" disabled={!!busy} onClick={() => pick(k)}>
              {busy === 'upload' && kind === k ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Paperclip className="mr-1 h-4 w-4" />
              )}
              {k === 'a1' ? FILES.addA1 : k === 'declaration' ? FILES.addDeclaration : FILES.addOther}
            </Button>
          ))}
        </div>
        <input
          ref={input}
          type="file"
          accept={POSTING_FILE_TYPES.join(',')}
          className="hidden"
          onChange={e => {
            const file = e.target.files?.[0]
            if (file) void upload(file)
          }}
        />
      </div>
      {busy === 'upload' && <p className="text-xs text-muted-foreground">{FILES.uploading}</p>}

      {proposal && (
        <div className="space-y-2 rounded-md border border-blue-300 bg-blue-50 p-3 text-sm dark:bg-blue-950/30">
          <div className="flex items-center gap-1.5 font-medium">
            <Sparkles className="h-4 w-4 text-blue-600" /> {FILES.proposalTitle(proposal.doc)}
          </div>
          <div className="grid gap-1 sm:grid-cols-2">
            <div>
              {FILES.proposalNumber}: <b>{proposal.number ?? '—'}</b>
            </div>
            <div>
              {FILES.proposalFrom} <b>{d(proposal.valid_from)}</b> {FILES.proposalUntil.toLowerCase()}{' '}
              <b>{d(proposal.valid_until)}</b>
            </div>
            {proposal.person && (
              <div className="sm:col-span-2">
                {FILES.proposalPerson}: {proposal.person}
              </div>
            )}
          </div>
          {!samePerson(proposal.person, personName) && (
            <p className="text-xs text-amber-700 dark:text-amber-400">{FILES.proposalMismatch}</p>
          )}
          {proposal.confidence < 0.6 && <p className="text-xs text-muted-foreground">{FILES.proposalUnsure}</p>}
          <div className="flex gap-2">
            <Button size="sm" disabled={!!busy} onClick={() => decide('apply_proposal')}>
              {busy === 'apply_proposal' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {FILES.apply}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => decide('dismiss_proposal')}>
              {FILES.dismiss}
            </Button>
          </div>
        </div>
      )}

      {files.length ? (
        <ul className="divide-y text-sm">
          {files.map(f => (
            <li key={f.path} className="flex items-center justify-between gap-2 py-1.5">
              <a
                href={f.url}
                target="_blank"
                rel="noreferrer"
                className="flex min-w-0 items-center gap-1.5 hover:underline"
                title={FILES.open}
              >
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{f.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  · {FILE_KIND_LABELS[f.kind]} · {d(f.uploaded_at)}
                </span>
              </a>
              <Button
                size="icon"
                variant="ghost"
                disabled={!!busy}
                onClick={() => remove(f.path)}
                aria-label={FILES.remove}
              >
                {busy === f.path ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{FILES.empty}</p>
      )}
    </div>
  )
}
