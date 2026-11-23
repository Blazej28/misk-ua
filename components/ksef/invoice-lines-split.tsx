'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, ListTree } from 'lucide-react'
import { toast } from 'sonner'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CATEGORY_DOT_CLASS, selectableCategories, type CategoryRow } from '@/components/invoicing/category-ui'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { DictSelect } from '@/components/invoicing/dict-select'
import { api } from '@/components/invoicing/api'
import type { LineAllocation } from '@/lib/invoicing/line-allocations-core'

const money = (n: number) => Number(n ?? 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * Pozycje faktury zakupowej podzielonej na projekty („KILKA”):
 * każda pozycja ma własny projekt (pusto = koszt ogólny), własną kategorię i zakres.
 */
export function InvoiceLinesSplit({
  invoiceId,
  categories,
  scopes = [],
  projects,
  onCreateProject,
}: {
  invoiceId: string
  categories: CategoryRow[]
  /** Zakresy firmy; lista „Zakres” przy pozycji pokazuje się, gdy firma ma zakresy */
  scopes?: CategoryRow[]
  projects: ProjectChoice[]
  onCreateProject: (name: string) => Promise<ProjectChoice>
}) {
  const [lines, setLines] = useState<LineAllocation[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | null>(null)

  useEffect(() => {
    let off = false
    setLines(null)
    setError(null)
    api<{ lines: LineAllocation[] }>(`/api/ksef/inbox/${invoiceId}/lines`)
      .then(r => !off && setLines(r.lines))
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
  }, [invoiceId])

  const save = async (line: LineAllocation, patch: Partial<Pick<LineAllocation, 'project_id' | 'category_id' | 'scope_id'>>) => {
    const prev = lines
    setLines(ls => ls?.map(l => (l.line_no === line.line_no ? { ...l, ...patch } : l)) ?? ls)
    setBusy(line.line_no)
    try {
      await api(`/api/ksef/inbox/${invoiceId}/lines`, { method: 'PATCH', body: JSON.stringify({ line_no: line.line_no, ...patch }) })
    } catch (e) {
      setLines(prev)
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // Podsumowanie: brutto według projektu
  const summary = useMemo(() => {
    const map = new Map<string, number>()
    for (const l of lines ?? []) {
      const k = l.project_id ?? ''
      map.set(k, Math.round(((map.get(k) ?? 0) + Number(l.gross_amount)) * 100) / 100)
    }
    const name = (id: string) => (id ? (projects.find(p => p.id === id)?.name ?? 'Projekt') : 'Koszt ogólny')
    return [...map].map(([id, gross]) => ({ id, name: name(id), gross })).sort((a, b) => b.gross - a.gross)
  }, [lines, projects])

  if (error) return <p className="py-2 text-sm text-destructive">Nie udało się wczytać pozycji: {error}</p>
  if (!lines)
    return (
      <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie pozycji faktury…
      </p>
    )

  return (
    <div className="space-y-2 py-1" onClick={e => e.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <ListTree className="h-3.5 w-3.5" /> Pozycje faktury ({lines.length}): przypisz każdą do projektu i kategorii
        </span>
        <div className="flex flex-wrap gap-1.5">
          {summary.map(s => (
            <span key={s.id || 'general'} className="rounded-full bg-muted px-2 py-0.5 text-xs">
              {s.name}: <span className="font-semibold tabular-nums">{money(s.gross)} zł</span>
            </span>
          ))}
        </div>
      </div>
      <div className="divide-y rounded-md border bg-background">
        {lines.map(l => (
          <div key={l.line_no} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2 py-1.5">
            <span className="w-6 shrink-0 text-right text-xs text-muted-foreground">{l.line_no > 9999 ? '•' : l.line_no}.</span>
            <div className="min-w-[12rem] flex-1">
              <div className="line-clamp-2 text-sm" title={l.name}>
                {l.name}
              </div>
              {(l.quantity || l.vat_rate) && (
                <div className="text-xs text-muted-foreground">
                  {l.quantity && `${l.quantity} ${l.unit ?? ''}`.trim()}
                  {l.quantity && l.vat_rate && ' · '}
                  {l.vat_rate && `VAT ${/^\d/.test(l.vat_rate) ? `${l.vat_rate}%` : l.vat_rate}`}
                </div>
              )}
            </div>
            <div className="w-[7.5rem] shrink-0 text-right">
              <div className="text-sm font-semibold tabular-nums">{money(l.gross_amount)} zł</div>
              <div className="text-xs text-muted-foreground tabular-nums">netto {money(l.net_amount)}</div>
            </div>
            <div className="w-[10rem] shrink-0">
              <Select value={l.category_id ?? 'none'} onValueChange={v => save(l, { category_id: v === 'none' ? null : v })} disabled={busy === l.line_no}>
                <SelectTrigger className="h-8 w-[10rem] text-xs">
                  <SelectValue placeholder="Bez kategorii" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">
                    <span className="text-muted-foreground">Bez kategorii</span>
                  </SelectItem>
                  {selectableCategories(categories, l.category_id).map(c => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${CATEGORY_DOT_CLASS[c.color] ?? CATEGORY_DOT_CLASS.slate}`} />
                        {c.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {scopes.length > 0 && (
              <div className="w-[10rem] shrink-0">
                <DictSelect items={scopes} value={l.scope_id} noneLabel="Bez zakresu" disabled={busy === l.line_no} onChange={v => save(l, { scope_id: v })} />
              </div>
            )}
            <div className="w-[10rem] shrink-0">
              <ProjectSelect
                compact
                projects={projects}
                value={l.project_id}
                emptyLabel="Koszt ogólny"
                disabled={busy === l.line_no}
                onChange={pid => save(l, { project_id: pid })}
                onCreate={async name => {
                  try {
                    const p = await onCreateProject(name)
                    await save(l, { project_id: p.id })
                    toast.success(`Utworzono projekt „${p.name}”`)
                  } catch (e) {
                    toast.error((e as Error).message)
                    throw e
                  }
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
