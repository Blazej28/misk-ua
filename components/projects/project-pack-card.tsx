'use client'

import { useState } from 'react'
import Link from 'next/link'
import { FolderPlus, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useModuleEnabled } from '@/lib/use-company-access'
import { PROJECT_COUNTRIES, PROJECT_KIND_LABEL, type ProjectKind } from '@/lib/invoicing/project-kinds'
import { PACK_FILE_KINDS, type PackAnalysis } from '@/lib/projects/file-pack-core'
import type { PackSourceRef } from './project-pack-client'

type Mode = 'new' | 'existing' | 'documents'
export type PackCardState = 'pending' | 'done' | 'cancelled'

const KINDS: ProjectKind[] = ['site', 'project', 'order']
const field = 'h-8 w-full rounded-md border border-input bg-background px-2 text-xs'

/**
 * „Projekt z maila”: MiSKa pokazała, co jest w paczce – tu użytkownik decyduje: nowy projekt (dane do poprawy),
 * dopisanie do istniejącego albo tylko zapis w „Moich dokumentach”. Zapis dopiero po „Zapisz”.
 */
export function ProjectPackCard({
  companyId,
  sources,
  analysis,
  state = 'pending',
  onDone,
  onNavigate,
}: {
  companyId: string
  sources: PackSourceRef[]
  analysis: PackAnalysis
  state?: PackCardState
  onDone?: (r: { state: PackCardState; text: string; projectId?: string | null }) => void
  /** Klik w link (np. zamyka okno czatu) */
  onNavigate?: () => void
}) {
  const projectsOn = useModuleEnabled(companyId, 'projects')
  const [mode, setMode] = useState<Mode>(!projectsOn ? 'documents' : analysis.matches[0] ? 'existing' : 'new')
  const [p, setP] = useState({
    name: analysis.project.name,
    kind: analysis.project.kind,
    buyer_name: analysis.project.buyer_name ?? '',
    site_address: analysis.project.site_address ?? '',
    country: analysis.project.country ?? '',
    start_date: analysis.project.start_date ?? '',
    end_date: analysis.project.end_date ?? '',
  })
  const ordered = [
    ...analysis.matches.map(m => ({ id: m.id, name: m.name })),
    ...analysis.projects.filter(x => !analysis.matches.some(m => m.id === x.id)),
  ]
  const [projectId, setProjectId] = useState(ordered[0]?.id ?? '')
  const [include, setInclude] = useState(() => analysis.files.map(f => f.include))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ text: string; projectId: string | null } | null>(null)

  if (state === 'cancelled') return <p className="mt-2 text-xs text-muted-foreground">Anulowano – nic nie zapisałam.</p>
  if (state === 'done' || result)
    return (
      <div className="mt-2 space-y-1.5 text-xs">
        {result && <p className="font-medium">{result.text}</p>}
        {result?.projectId && (
          <Link
            href={`/invoices/projects/${result.projectId}`}
            onClick={onNavigate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground"
          >
            <FolderPlus className="h-3.5 w-3.5" /> Otwórz projekt
          </Link>
        )}
      </div>
    )

  const set = (k: keyof typeof p) => (e: { target: { value: string } }) =>
    setP(prev => ({ ...prev, [k]: e.target.value }))
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/projects/from-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply',
          company_id: companyId,
          sources,
          mode,
          project: mode === 'new' ? { ...p, notes: analysis.project.notes } : null,
          project_id: mode === 'existing' ? projectId : null,
          sender: analysis.sender,
          files: analysis.files.map((f, i) => ({ ...f, include: include[i] })),
        }),
      })
      const d = (await res.json().catch(() => ({}))) as {
        error?: string
        projectId?: string | null
        projectName?: string | null
        saved?: number
        duplicates?: number
      }
      if (!res.ok) throw new Error(d.error || 'Nie udało się zapisać')
      const n = (d.saved ?? 0) + (d.duplicates ?? 0)
      const files = `${n} ${n === 1 ? 'plik' : n < 5 && n > 0 ? 'pliki' : 'plików'}`
      const text =
        mode === 'new'
          ? `Gotowe: założyłam projekt „${d.projectName}” i przypięłam ${files} z opisami.`
          : mode === 'existing'
            ? `Gotowe: dopisałam ${files} do projektu „${d.projectName}”.`
            : `Gotowe: zapisałam ${files} w „Moich dokumentach”.`
      const r = {
        text: d.duplicates ? `${text} (${d.duplicates} już tam było – tylko przypięłam.)` : text,
        projectId: d.projectId ?? null,
      }
      setResult(r)
      onDone?.({ state: 'done', ...r })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const radio = (m: Mode, label: string, disabled = false) => (
    <label className={`flex items-center gap-2 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <input type="radio" name="pack-mode" checked={mode === m} disabled={disabled} onChange={() => setMode(m)} />
      <span>{label}</span>
    </label>
  )

  return (
    <div className="mt-2 space-y-3 rounded-lg border bg-background p-3 text-xs text-foreground">
      <div className="space-y-1.5">
        <p className="font-medium">Co zrobić z tymi plikami?</p>
        {radio('new', 'Załóż nowy projekt', !projectsOn)}
        {radio('existing', 'Dopisz do istniejącego projektu', !projectsOn || !ordered.length)}
        {radio('documents', 'Tylko zapisz w „Moich dokumentach”')}
        {!projectsOn && (
          <p className="text-muted-foreground">Moduł Projekty jest wyłączony (Ustawienia → Ustawienia programu).</p>
        )}
      </div>

      {mode === 'new' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="col-span-2 space-y-0.5">
            <span className="text-muted-foreground">Nazwa</span>
            <Input className="h-8 text-xs" value={p.name} onChange={set('name')} />
          </label>
          <label className="space-y-0.5">
            <span className="text-muted-foreground">Rodzaj</span>
            <select className={field} value={p.kind} onChange={set('kind')}>
              {KINDS.map(k => (
                <option key={k} value={k}>
                  {PROJECT_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-0.5">
            <span className="text-muted-foreground">Kraj realizacji</span>
            <select className={field} value={p.country} onChange={set('country')}>
              <option value="">Polska</option>
              {PROJECT_COUNTRIES.map(c => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 space-y-0.5">
            <span className="text-muted-foreground">Zamawiający</span>
            <Input className="h-8 text-xs" value={p.buyer_name} onChange={set('buyer_name')} />
          </label>
          <label className="col-span-2 space-y-0.5">
            <span className="text-muted-foreground">Adres realizacji</span>
            <Input className="h-8 text-xs" value={p.site_address} onChange={set('site_address')} />
          </label>
          <label className="space-y-0.5">
            <span className="text-muted-foreground">Początek</span>
            <Input type="date" className="h-8 text-xs" value={p.start_date} onChange={set('start_date')} />
          </label>
          <label className="space-y-0.5">
            <span className="text-muted-foreground">Koniec</span>
            <Input type="date" className="h-8 text-xs" value={p.end_date} onChange={set('end_date')} />
          </label>
        </div>
      )}

      {mode === 'existing' && (
        <label className="block space-y-0.5">
          <span className="text-muted-foreground">Projekt</span>
          <select className={field} value={projectId} onChange={e => setProjectId(e.target.value)}>
            {ordered.map(x => (
              <option key={x.id} value={x.id}>
                {x.name}
                {analysis.matches.some(m => m.id === x.id) ? ' (pasuje)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="space-y-1">
        <p className="text-muted-foreground">Pliki do zapisania:</p>
        {analysis.files.map((f, i) => (
          <label key={i} className="flex cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={include[i]}
              onChange={e => setInclude(prev => prev.map((v, k) => (k === i ? e.target.checked : v)))}
            />
            <span className="min-w-0">
              <span className="break-all">{f.name}</span>
              <span className="text-muted-foreground"> – {PACK_FILE_KINDS[f.kind]}</span>
            </span>
          </label>
        ))}
      </div>

      {error && <p className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="h-8 text-xs"
          disabled={
            busy || !include.some(Boolean) || (mode === 'existing' && !projectId) || (mode === 'new' && !p.name.trim())
          }
          onClick={() => void save()}
        >
          {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
          {mode === 'new' ? 'Załóż projekt' : mode === 'existing' ? 'Dopisz do projektu' : 'Zapisz pliki'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs"
          disabled={busy}
          onClick={() => onDone?.({ state: 'cancelled', text: 'Anulowano' })}
        >
          Anuluj
        </Button>
      </div>
    </div>
  )
}
