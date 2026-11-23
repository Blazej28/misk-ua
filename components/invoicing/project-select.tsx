'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export interface ProjectChoice {
  id: string
  name: string
}

const NEW = '__new__'
const SPLIT = '__split__'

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
      className={`${h} w-full min-w-0 truncate rounded-md border bg-background px-2 ${value || split ? '' : 'text-muted-foreground'}`}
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
      <option value="">{emptyLabel}</option>
      {onSplit && <option value={SPLIT}>KILKA (wg pozycji)</option>}
      {projects.map(p => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
      <option value={NEW}>+ Dodaj projekt…</option>
    </select>
  )
}
