'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchableSelect, type SearchableOption } from '@/components/ui/searchable-select'
import { sortByName } from '@/lib/search-text'
import { projectPath } from '@/lib/projects/parts-core'
import { PROJECT_KIND_LABEL, projectKindOf } from '@/lib/invoicing/project-kinds'

export interface ProjectChoice {
  id: string
  name: string
  /** active = w trakcie; zakończone nie są proponowane przy przypisywaniu kosztów */
  status?: string
  contract_number?: string | null
  /** Rodzaj: projekt, budowa, zlecenie, centrum kosztów (pokazywany przy nazwie, gdy inny niż projekt) */
  kind?: string | null
  /** Projekt nadrzędny: na liście „Tashir → Magazyn Radom” */
  parent_id?: string | null
}

/** Projekty do wyboru: tylko w trakcie (plus aktualnie wybrany, żeby nie zniknął z pola). */
export function pickableProjects<T extends ProjectChoice>(projects: T[], selected?: (string | null | undefined)[]) {
  const keep = new Set(selected?.filter(Boolean) as string[] | undefined)
  return projects.filter(p => !p.status || p.status === 'active' || keep.has(p.id))
}

const SPLIT = '__split__'

/**
 * Lista projektów z przyciskiem „+ Dodaj nowy projekt” na dole: po kliknięciu pokazuje pole na nazwę,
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
  isPickable,
  showContract = false,
  className,
}: {
  projects: ProjectChoice[]
  value: string | null
  onChange: (projectId: string | null) => void | Promise<unknown>
  /** Brak = bez przycisku „Dodaj nowy projekt” (np. osoba bez uprawnienia „Faktury”) */
  onCreate?: (name: string) => Promise<unknown>
  emptyLabel?: string
  compact?: boolean
  disabled?: boolean
  /** Faktura podzielona na pozycje: pokazuje wybrane „KILKA” */
  split?: boolean
  /** Gdy podane: opcja „KILKA” (każda pozycja faktury z osobnym projektem) */
  onSplit?: () => void | Promise<unknown>
  /** Własny filtr projektów do wyboru (domyślnie tylko w trakcie) */
  isPickable?: (p: ProjectChoice) => boolean
  /** Numer umowy przy nazwie projektu */
  showContract?: boolean
  className?: string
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
        await onCreate?.(n)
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
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={compact ? 'h-8 px-2 text-xs' : ''}
          onClick={() => setName(null)}
        >
          Anuluj
        </Button>
      </form>
    )
  }

  const options: SearchableOption[] = [
    { value: '', label: emptyLabel, pinned: true },
    ...(onSplit
      ? [
          {
            value: SPLIT,
            label: '★ KILKA (wg pozycji)',
            pinned: true,
            className: 'font-semibold text-violet-800 dark:text-violet-300',
          },
        ]
      : []),
    ...sortByName(
      isPickable ? projects.filter(p => isPickable(p) || p.id === value) : pickableProjects(projects, [value]),
      p => projectPath(p, projects),
    ).map(p => ({
      value: p.id,
      label: `${showContract && p.contract_number ? `${projectPath(p, projects)} · ${p.contract_number}` : projectPath(p, projects)}${p.kind && p.kind !== 'project' ? ` (${PROJECT_KIND_LABEL[projectKindOf(p.kind)]})` : ''}`,
    })),
  ]

  return (
    <SearchableSelect
      options={options}
      value={split ? SPLIT : (value ?? '')}
      disabled={disabled || saving}
      placeholder={emptyLabel}
      searchPlaceholder="Szukaj projektu, np. fragment nazwy…"
      emptyText="Brak projektu o takiej nazwie"
      aria-label="Projekt"
      className={`${h} ${className ?? ''} ${split ? 'border-violet-400 bg-violet-50 font-semibold text-violet-800 dark:bg-violet-500/15 dark:text-violet-300' : value ? '' : 'text-muted-foreground'}`}
      createLabel="Dodaj nowy projekt"
      // Stały przycisk na dole listy: wpisany w wyszukiwarkę tekst od razu jako nazwa
      onCreate={onCreate ? query => setName(query) : undefined}
      onChange={v => {
        if (v === SPLIT) onSplit?.()
        else onChange(v || null)
      }}
    />
  )
}
