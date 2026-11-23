'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export interface ProjectChoice {
  id: string
  name: string
  /** active = w trakcie; zakończone nie są proponowane przy przypisywaniu kosztów */
  status?: string
}

/** Projekty do wyboru: tylko w trakcie (plus aktualnie wybrany, żeby nie zniknął z pola). */
export function pickableProjects<T extends ProjectChoice>(projects: T[], selected?: (string | null | undefined)[]) {
  const keep = new Set(selected?.filter(Boolean) as string[] | undefined)
  return projects.filter(p => !p.status || p.status === 'active' || keep.has(p.id))
}

const NEW = '__new__'
const SPLIT = '__split__'
// Zwykłe opcje bez koloru wybranego „KILKA”
const OPT = 'bg-background font-normal text-foreground'

/**
 * Lista projektów z opcją „+ Dodaj projekt…”: po wyborze pokazuje pole na nazwę,
 * a onCreate tworzy projekt (serwerowo) i przypisuje go.
 */
export function ProjectSelect({
  projects,
  value,
  onChange,
  onCreate,
  emptyLabel = '— bez projektu —',
  compact = false,
  disabled = false,
  split,
  onSplit,
}: {
  projects: ProjectChoice[]
  value: string | null
  onChange: (projectId: string | null) => void | Promise<unknown>
  onCreate: (name: string) => Promise<unknown>
  emptyLabel?: string
  compact?: boolean
  disabled?: boolean
  /** Faktura podzielona na pozycje: pokazuje wybrane „KILKA” */
  split?: boolean
  /** Gdy podane: opcja „KILKA” (każda pozycja faktury z osobnym projektem) */
  onSplit?: () => void | Promise<unknown>
}) {
  const [name, setName] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const h = compact ? 'h-8 text-xs' : 'h-9 text-sm'

  if (name !== null) {
    const submit = async () => {
      const n = name.trim()
      if (!n) return
      setSaving(true)
      try {
        await onCreate(n)
        setName(null)
      } catch {
        // komunikat pokazuje onCreate
      } finally {
        setSaving(false)
      }
    }
    return (
      <form
        className={`flex min-w-0 gap-1.5 ${compact ? 'flex-wrap' : ''}`}
        onClick={e => e.stopPropagation()}
        onSubmit={e => {
          e.preventDefault()
          submit()
        }}
      >
        <Input
          autoFocus
          className={`${h} min-w-0 flex-1 ${compact ? 'basis-full' : ''}`}
          value={name}
          maxLength={200}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Escape' && setName(null)}
          placeholder="Nazwa projektu"
        />
        <Button type="submit" size="sm" className={compact ? 'h-8 px-2 text-xs' : ''} disabled={saving || !name.trim()}>
          {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Dodaj
        </Button>
        <Button type="button" size="sm" variant="ghost" className={compact ? 'h-8 px-2 text-xs' : ''} onClick={() => setName(null)}>
          Anuluj
        </Button>
      </form>
    )
  }

  return (
    <select
      className={`${h} w-full min-w-0 truncate rounded-md border bg-background px-2 ${split ? 'border-violet-400 bg-violet-50 font-semibold text-violet-800 dark:bg-violet-500/15 dark:text-violet-300' : value ? '' : 'text-muted-foreground'}`}
      value={split ? SPLIT : (value ?? '')}
      disabled={disabled || saving}
      onClick={e => e.stopPropagation()}
      onChange={e => {
        const v = e.target.value
        if (v === NEW) setName('')
        else if (v === SPLIT) onSplit?.()
        else onChange(v || null)
      }}
    >
      <option value="" className={OPT}>{emptyLabel}</option>
      {onSplit && (
        <option value={SPLIT} style={{ backgroundColor: '#ede9fe', color: '#5b21b6', fontWeight: 600 }}>
          ★ KILKA (wg pozycji)
        </option>
      )}
      {pickableProjects(projects, [value]).map(p => (
        <option key={p.id} value={p.id} className={OPT}>
          {p.name}
        </option>
      ))}
      <option value={NEW} className={OPT}>+ Dodaj projekt…</option>
    </select>
  )
}
