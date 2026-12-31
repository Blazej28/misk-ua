'use client'

import { useEffect, useState } from 'react'
import { Download, FileText, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { APP_LOCALE } from '@/lib/country'
import { originalFileUrl } from '@/lib/storage/file-url'

interface ProjectDoc {
  id: string
  file_name: string
  original_file_name: string | null
  description: string | null
  file_url: string | null
  file_size: number | null
  created_at: string
}

/**
 * „Dokumenty projektu” na karcie projektu: pliki z „Moich dokumentów” przypięte do projektu
 * (np. z „Projekt z maila”: zapytanie, kosztorys, rysunki, harmonogram) z opisem MiSKi.
 * Sekcja nie pokazuje się, gdy projekt nie ma dokumentów albo osoba nie ma dostępu do Dokumentów.
 */
export function ProjectDocuments({ projectId, refreshKey }: { projectId: string; refreshKey?: string | number }) {
  const [docs, setDocs] = useState<ProjectDoc[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let off = false
    fetch(`/api/projects/${projectId}/documents`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { documents: [] }))
      .then(d => !off && setDocs((d.documents ?? []) as ProjectDoc[]))
      .catch(() => !off && setDocs([]))
    return () => {
      off = true
    }
  }, [projectId, refreshKey])

  if (!docs?.length) return null
  const detach = async (d: ProjectDoc) => {
    setBusy(d.id)
    try {
      const r = await fetch(`/api/documents/${d.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: null }),
      })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Nie udało się odpiąć')
      setDocs(list => (list ?? []).filter(x => x.id !== d.id))
      toast.success('Odpięto – plik został w „Moich dokumentach”')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  return (
    <section className="space-y-2 rounded-lg border p-4">
      <h2 className="font-semibold">Dokumenty projektu ({docs.length})</h2>
      <ul className="divide-y">
        {docs.map(d => {
          const [first, ...rest] = (d.description ?? '').split('\n')
          return (
            <li key={d.id} className="flex items-start gap-3 py-2 text-sm">
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="break-all font-medium">{d.original_file_name || d.file_name}</div>
                {first && <div className="text-xs">{first}</div>}
                {rest.length > 0 && (
                  <div className="whitespace-pre-line text-xs text-muted-foreground">{rest.join('\n')}</div>
                )}
                <div className="text-xs text-muted-foreground">
                  dodano {new Date(d.created_at).toLocaleDateString(APP_LOCALE)}
                </div>
              </div>
              {d.file_url && (
                <Button variant="ghost" size="icon" asChild title="Pobierz">
                  <a href={originalFileUrl(d.file_url)} target="_blank" rel="noopener noreferrer" aria-label="Pobierz">
                    <Download className="h-4 w-4" />
                  </a>
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                title="Odepnij od projektu"
                aria-label="Odepnij od projektu"
                disabled={busy === d.id}
                onClick={() => void detach(d)}
              >
                {busy === d.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
