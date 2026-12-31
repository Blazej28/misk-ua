'use client'

import { useRef, useState } from 'react'
import { Download, FileCheck2, Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { api } from '@/lib/http/client'

const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

/** Podpisany protokół (skan, zdjęcie, PDF) – podkładka dołączana potem do faktury i linku dla odbiorcy. */
export function SignedFileUpload({
  protocolId,
  file,
  editable,
  onChange,
  apiBase,
  emptyText = 'Podpisany protokół (skan lub zdjęcie) – opcjonalnie. Trafi do faktury jako podkładka.',
}: {
  protocolId: string
  file: { name: string } | null
  editable: boolean
  onChange: () => void
  /** Firma: /api/invoicing/site-protocols/[id]/file (domyślnie protokolant) */
  apiBase?: string
  emptyText?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const base = apiBase ?? `/api/protokolant/protocols/${protocolId}/file`

  const upload = async (f: File) => {
    const mime = (f.type || '').toLowerCase().replace('image/jpg', 'image/jpeg')
    if (!TYPES.includes(mime)) return toast.error('Dodaj protokół jako PDF albo zdjęcie (JPG, PNG)')
    setBusy(true)
    try {
      const prep = await api<{ path: string; token: string }>(base, {
        method: 'POST',
        body: JSON.stringify({ action: 'prepare', file_name: f.name, size: f.size }),
      })
      const { error } = await (
        await browserSupabase()
      ).storage
        .from('invoice-attachments')
        .uploadToSignedUrl(prep.path, prep.token, f, { contentType: mime })
      if (error) throw new Error(error.message)
      await api(base, {
        method: 'POST',
        body: JSON.stringify({ action: 'confirm', path: prep.path, file_name: f.name, mime_type: mime, size: f.size }),
      })
      toast.success('Dodano podpisany protokół')
      onChange()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await api(base, { method: 'DELETE' })
      onChange()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border bg-background p-3 text-sm">
      <FileCheck2 className="h-4 w-4 text-muted-foreground" />
      {file ? (
        <>
          <span className="min-w-0 flex-1 truncate">Podpisany protokół: {file.name}</span>
          <Button variant="outline" size="sm" asChild>
            <a href={`${base}?download=1`}>
              <Download className="mr-1.5 h-4 w-4" /> Pobierz
            </a>
          </Button>
          {editable && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={remove} aria-label="Usuń plik">
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </>
      ) : (
        <span className="min-w-0 flex-1 text-muted-foreground">{emptyText}</span>
      )}
      {editable && (
        <>
          <input
            ref={input}
            type="file"
            accept=".pdf,image/*"
            className="hidden"
            onChange={e => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}{' '}
            {file ? 'Zmień' : 'Dodaj plik'}
          </Button>
        </>
      )}
    </div>
  )
}
