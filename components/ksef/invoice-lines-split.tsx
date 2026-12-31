'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import { Loader2, ListTree } from 'lucide-react'
import { toast } from 'sonner'
import { type CategoryRow, CATEGORY_DOT_CLASS } from '@/components/invoicing/category-ui'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { DictSelect } from '@/components/invoicing/dict-select'
import { api } from '@/lib/http/client'
import { summarizeLines, type LineAllocation } from '@/lib/invoicing/line-allocations-core'

const money = (n: number) =>
  Number(n ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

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

  const save = async (
    line: LineAllocation,
    patch: Partial<Pick<LineAllocation, 'project_id' | 'category_id' | 'scope_id'>>,
  ) => {
    const prev = lines
    setLines(ls => ls?.map(l => (l.line_no === line.line_no ? { ...l, ...patch } : l)) ?? ls)
    setBusy(line.line_no)
    try {
      await api(`/api/ksef/inbox/${invoiceId}/lines`, {
        method: 'PATCH',
        body: JSON.stringify({ line_no: line.line_no, ...patch }),
      })
    } catch (e) {
      setLines(prev)
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // Podsumowanie pozycji: według kategorii, zakresu i projektu (netto i brutto), liczone na bieżąco
  const summary = useMemo(() => {
    const ls = lines ?? []
    const dict = (items: { id: string; name: string; color?: string }[], none: string) => (id: string) => {
      const it = id ? items.find(x => x.id === id) : null
      return { name: it?.name ?? (id ? '(usunięta)' : none), color: it?.color ?? null }
    }
    const groups: {
      title: string
      rows: (ReturnType<typeof summarizeLines>[number] & { name: string; color: string | null })[]
    }[] = [
      {
        title: 'Kategorie',
        rows: summarizeLines(ls, 'category_id').map(r => ({ ...r, ...dict(categories, 'Bez kategorii')(r.id) })),
      },
    ]
    if (scopes.length > 0)
      groups.push({
        title: 'Zakresy',
        rows: summarizeLines(ls, 'scope_id').map(r => ({ ...r, ...dict(scopes, 'Bez zakresu')(r.id) })),
      })
    groups.push({
      title: 'Projekty',
      rows: summarizeLines(ls, 'project_id').map(r => ({ ...r, ...dict(projects, 'Koszt ogólny')(r.id), color: null })),
    })
    const total = summarizeLines(
      ls.map(l => ({ ...l, project_id: null })),
      'project_id',
    )[0] ?? { net: 0, gross: 0, count: 0 }
    return { groups, total }
  }, [lines, categories, scopes, projects])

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
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
          Razem: <span className="font-semibold tabular-nums">{money(summary.total.gross)} zł</span>
          <span className="text-muted-foreground tabular-nums"> · netto {money(summary.total.net)}</span>
        </span>
      </div>
      <div className="divide-y rounded-md border bg-background">
        {lines.map(l => (
          <div
            key={l.line_no}
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2 py-1.5 transition-colors hover:bg-row-hover hover:shadow-[inset_3px_0_0_0_var(--row-hover-bar)] focus-within:bg-row-hover focus-within:shadow-[inset_3px_0_0_0_var(--row-hover-bar)]"
          >
            <span className="w-6 shrink-0 text-right text-xs text-muted-foreground">
              {l.line_no > 9999 ? '•' : l.line_no}.
            </span>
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
              <DictSelect
                items={categories}
                value={l.category_id}
                noneLabel="Bez kategorii"
                searchPlaceholder="Szukaj kategorii…"
                disabled={busy === l.line_no}
                onChange={v => save(l, { category_id: v })}
              />
            </div>
            {scopes.length > 0 && (
              <div className="w-[10rem] shrink-0">
                <DictSelect
                  items={scopes}
                  value={l.scope_id}
                  noneLabel="Bez zakresu"
                  disabled={busy === l.line_no}
                  onChange={v => save(l, { scope_id: v })}
                />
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
      <div className="grid gap-2 rounded-md border bg-muted/30 p-2 sm:grid-cols-2 lg:grid-cols-3">
        {summary.groups.map(g => (
          <div key={g.title} className="min-w-0">
            <div className="mb-1 text-xs font-medium text-muted-foreground">Podsumowanie: {g.title.toLowerCase()}</div>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="py-0.5 text-left font-normal" />
                  <th className="py-0.5 text-right font-normal">netto</th>
                  <th className="py-0.5 pl-2 text-right font-normal">brutto</th>
                  <th className="py-0.5 pl-2 text-right font-normal">%</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map(r => (
                  <tr key={r.id || 'none'} className="border-t border-border/50">
                    <td className="max-w-0 py-1 pr-2">
                      <span className="flex items-center gap-1.5 truncate" title={`${r.name} (${r.count} poz.)`}>
                        {r.color && (
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${CATEGORY_DOT_CLASS[r.color] ?? CATEGORY_DOT_CLASS.slate}`}
                          />
                        )}
                        <span className={`truncate ${r.id ? '' : 'text-muted-foreground'}`}>{r.name}</span>
                        <span className="shrink-0 text-muted-foreground">({r.count})</span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-1 text-right tabular-nums text-muted-foreground">
                      {money(r.net)}
                    </td>
                    <td className="whitespace-nowrap py-1 pl-2 text-right font-semibold tabular-nums">
                      {money(r.gross)} zł
                    </td>
                    <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums text-muted-foreground">
                      {summary.total.gross ? Math.round((r.gross / summary.total.gross) * 100) : 0}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  )
}
