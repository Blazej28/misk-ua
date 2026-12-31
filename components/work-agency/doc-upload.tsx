'use client'

import { useRef, useState } from 'react'
import { FileText, Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { fmtDate } from '@/components/historia-pojazdow/ui'
import { Choice, Field, type Shared } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { agencyProjects, type AgencyDoc } from '@/lib/work-agency/projects'

const KINDS = {
  client: 'Umowa z firmą',
  annex: 'Aneks do umowy',
  terms: 'Uzgodnienia z firmą (stanowisko, stawki, BHP)',
  other: 'Inny dokument projektu',
} as const
const AGENCY_KINDS = { kraz: 'Certyfikat KRAZ', agency: 'Inny dokument agencji' } as const
type Kind = keyof typeof KINDS | keyof typeof AGENCY_KINDS

/** Dodanie dokumentu do projektu agencji albo do samej agencji (certyfikat, polisa). */
export function DocUpload({ d, companyId, act, busy, projectId }: Shared & { projectId?: string }) {
  const [project, setProject] = useState(projectId ?? '')
  const [kind, setKind] = useState<Kind>(projectId ? 'client' : 'kraz')
  const [title, setTitle] = useState('')
  const [until, setUntil] = useState('')
  const [sending, setSending] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const kinds = project ? KINDS : AGENCY_KINDS
  const id = projectId ?? 'agencja'

  const add = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 20 * 1024 * 1024) return void toast.error('Plik może mieć najwyżej 20 MB')
    setSending(true)
    const ok = await act(async () => {
      const post = <T,>(body: object) =>
        api<T>('/api/agencja-pracy/dokumenty', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, agency: d.agency, ...body }),
        })
      const prep = await post<{ path: string; token: string }>({
        action: 'prepare',
        file_name: file.name,
        size: file.size,
      })
      const type = file.type || 'application/pdf'
      const { error } = await (
        await browserSupabase()
      ).storage
        .from('invoice-attachments')
        .uploadToSignedUrl(prep.path, prep.token, file, { contentType: type })
      if (error) throw new Error('Nie udało się wysłać pliku. Spróbuj ponownie.')
      await post({
        project_id: project,
        // Umowa z firmą i jej aneksy liczą się przy sprawdzaniu, czy projekt ma ważną umowę
        category: kind === 'client' || kind === 'annex' ? 'client' : 'own',
        title: title.trim() || { ...KINDS, ...AGENCY_KINDS }[kind],
        valid_to: until,
        path: prep.path,
        file_name: file.name,
        mime_type: type,
        size: file.size,
      })
    }, 'Dodano dokument.')
    if (ok) {
      setTitle('')
      setUntil('')
    }
    setSending(false)
    if (input.current) input.current.value = ''
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {!projectId && (
          <Choice
            id="doc-project"
            label="Projekt"
            value={project}
            empty="cała agencja"
            options={agencyProjects(d).map(p => [p.id, p.name] as const)}
            onChange={v => {
              setProject(v)
              setKind(v ? 'client' : 'kraz')
            }}
          />
        )}
        <Choice
          id={`doc-kind-${id}`}
          label="Rodzaj dokumentu"
          value={kind}
          options={Object.entries(kinds)}
          onChange={v => setKind(v as Kind)}
        />
        <Field id={`doc-title-${id}`} label="Nazwa (niekonieczna)" value={title} onChange={setTitle} />
        <Field id={`doc-until-${id}`} label="Ważny do" type="date" value={until} onChange={setUntil} />
      </div>
      <input
        ref={input}
        type="file"
        className="hidden"
        aria-label="Plik dokumentu"
        onChange={e => void add(e.target.files?.[0])}
      />
      <Button size={projectId ? 'sm' : 'default'} disabled={busy || sending} onClick={() => input.current?.click()}>
        {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />} Wybierz
        plik
      </Button>
    </div>
  )
}

export function DocList({ items, companyId, today, busy, act, d }: Shared & { items: AgencyDoc[] }) {
  const open = async (x: AgencyDoc) => {
    try {
      const { url } = await api<{ url: string }>(
        `/api/agencja-pracy/dokumenty/${x.id}?company_id=${encodeURIComponent(companyId)}`,
      )
      window.open(url, '_blank', 'noopener')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const projects = agencyProjects(d)
  return (
    <ul className="divide-y text-sm">
      {items.map(x => (
        <li key={x.id} className="flex flex-wrap items-center gap-2 py-1.5" data-testid="dokument-agencji">
          <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="mr-auto min-w-0">
            {x.has_file ? (
              <button className="text-left underline" onClick={() => void open(x)}>
                {x.title}
              </button>
            ) : (
              `${x.title} (bez pliku)`
            )}
            {x.contract_number && <span className="text-muted-foreground"> nr {x.contract_number}</span>}
            {x.valid_to && (
              <span className={x.valid_to < today ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground'}>
                {' '}
                {x.valid_to < today ? 'ważny był' : 'ważny'} do {fmtDate(x.valid_to)}
              </span>
            )}
          </span>
          {!x.readonly && (
            <>
              <select
                aria-label={`Projekt dokumentu: ${x.title}`}
                className="h-8 rounded-md border bg-background px-2 text-xs"
                disabled={busy}
                value={projects.some(p => p.id === x.project_id) ? x.project_id! : ''}
                onChange={e =>
                  void act(
                    () =>
                      api(`/api/agencja-pracy/dokumenty/${x.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ project_id: e.target.value }),
                      }),
                    'Przeniesiono dokument.',
                  )
                }
              >
                <option value="">cała agencja</option>
                {projects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Usuń dokument: ${x.title}`}
                onClick={() => {
                  if (window.confirm(`Usunąć dokument „${x.title}” razem z plikiem?`))
                    void act(
                      () => api(`/api/agencja-pracy/dokumenty/${x.id}`, { method: 'DELETE' }),
                      'Usunięto dokument.',
                    )
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}
