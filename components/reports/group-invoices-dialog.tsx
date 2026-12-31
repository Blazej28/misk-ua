'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CATEGORY_DOT_CLASS, type CategoryRow } from '@/components/invoicing/category-ui'
import { DictSelect } from '@/components/invoicing/dict-select'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { api } from '@/lib/http/client'
import { createCompanyProject, savePurchaseProject } from '@/components/invoicing/purchase-project-picker'

export type DrillPart = 'all' | 'project' | 'overhead'
export interface DrillTarget {
  key: string
  name: string
  color: string
  part: DrillPart
}

interface Row {
  invoice_id: string
  invoice_number: string | null
  seller_name: string | null
  date: string
  net: number
  lines: number
  split: boolean
  category_id: string | null
  scope_id: string | null
  project_ids: string[]
  overhead: boolean
  projects: string[]
}

const money = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const fmtDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

/**
 * Lista faktur jednego wiersza zestawienia wydatków (kategorii albo zakresu) w wybranym okresie i zakresie.
 * Kategorię i projekt można zmienić od razu na liście; faktura otwiera się w podglądzie z powrotem do tej listy.
 */
export function GroupInvoicesDialog({
  companyId,
  target,
  group,
  from,
  to,
  scope,
  backPath,
  onPart,
  onChanged,
  onClose,
}: {
  companyId: string
  target: DrillTarget | null
  group: 'category' | 'scope'
  from: string
  to: string
  scope: string
  /** Adres zestawień z filtrami i otwartą listą: tu wraca strzałka z podglądu faktury */
  backPath: string
  onPart: (part: DrillPart) => void
  /** Zmieniono kategorię albo projekt: zestawienie trzeba przeliczyć */
  onChanged: () => void
  onClose: () => void
}) {
  const part = target?.part ?? 'all'
  const [rows, setRows] = useState<Row[] | null>(null)
  const [projectsOn, setProjectsOn] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (!target) return
    let off = false
    setRows(null)
    setError(null)
    const q = new URLSearchParams({ company_id: companyId, from, to, scope, group, key: target.key, part })
    fetch(`/api/client/reports/invoices?${q}`, { cache: 'no-store' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Nie udało się wczytać faktur')
        if (!off) {
          setRows(d.invoices ?? [])
          setProjectsOn(!!d.projectsOn)
        }
      })
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, target?.key, group, from, to, scope, part])

  const open = !!target
  useEffect(() => {
    if (!open) return
    let off = false
    api<{ categories: CategoryRow[] }>(`/api/invoicing/categories?company_id=${companyId}`)
      .then(r => !off && setCategories(r.categories))
      .catch(() => {})
    api<{ projects: ProjectChoice[] }>(`/api/projects?company_id=${companyId}`)
      .then(r => !off && setProjects(r.projects))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [companyId, open])

  const projectName = useMemo(() => new Map(projects.map(p => [p.id, p.name])), [projects])

  /** Czy faktura nadal należy do otwartej listy (po zmianie kategorii lub projektu) */
  const stillHere = (r: Row) => {
    if (!target || r.split) return true
    if (group === 'category' && (r.category_id ?? 'none') !== target.key) return false
    if (part === 'project' && !r.project_ids.length) return false
    if (part === 'overhead' && r.project_ids.length) return false
    return true
  }
  const visible = rows ?? []
  const total = visible.filter(stillHere).reduce((s, r) => s + r.net, 0)
  const count = visible.filter(stillHere).length

  const patchRow = (id: string, patch: Partial<Row>) =>
    setRows(rs => rs?.map(r => (r.invoice_id === id ? { ...r, ...patch } : r)) ?? rs)

  const changeCategory = async (r: Row, categoryId: string | null) => {
    setBusy(r.invoice_id)
    try {
      await api(`/api/ksef/inbox/${r.invoice_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ category_id: categoryId }),
      })
      patchRow(r.invoice_id, { category_id: categoryId })
      onChanged()
      toast.success('Zapisano kategorię')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const changeProject = async (r: Row, projectId: string | null) => {
    setBusy(r.invoice_id)
    try {
      await savePurchaseProject(r.invoice_id, projectId)
      patchRow(r.invoice_id, {
        project_ids: projectId ? [projectId] : [],
        projects: projectId ? [projectName.get(projectId) ?? 'Projekt'] : [],
        overhead: !projectId,
      })
      onChanged()
      toast.success(projectId ? 'Przypisano do projektu' : 'Ustawiono jako koszt ogólny')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const createProject = async (r: Row, name: string) => {
    try {
      const p = await createCompanyProject(companyId, name)
      setProjects(ps => [...ps, p])
      await changeProject(r, p.id)
    } catch (e) {
      toast.error((e as Error).message)
      throw e
    }
  }

  const href = (id: string) => `/ksef/${id}?from=reports&back=${encodeURIComponent(backPath)}`

  const editors = (r: Row) =>
    r.split ? (
      <Link href={href(r.invoice_id)} className="text-xs text-primary hover:underline">
        Część faktury ({r.lines} poz.): zmień w fakturze
      </Link>
    ) : (
      <div className="flex min-w-0 flex-col gap-1.5">
        <DictSelect
          items={categories}
          value={r.category_id}
          noneLabel="Bez kategorii"
          searchPlaceholder="Szukaj kategorii…"
          disabled={busy === r.invoice_id}
          className="h-8 w-full text-xs"
          onChange={v => changeCategory(r, v)}
        />
        {projectsOn && (
          <ProjectSelect
            compact
            projects={projects}
            value={r.project_ids[0] ?? null}
            emptyLabel="Koszt ogólny"
            disabled={busy === r.invoice_id}
            className="w-full"
            onChange={pid => changeProject(r, pid)}
            onCreate={name => createProject(r, name)}
          />
        )}
      </div>
    )

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-hidden sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {target && (
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${CATEGORY_DOT_CLASS[target.color] ?? CATEGORY_DOT_CLASS.slate}`}
              />
            )}
            {target?.name}
          </DialogTitle>
          <DialogDescription>
            Faktury zakupowe od {fmtDate(from)} do {fmtDate(to)}, kwoty netto. Kategorię i projekt zmienisz od razu
            tutaj. Kliknij sprzedawcę, żeby otworzyć fakturę.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={part}
            onValueChange={v => v && onPart(v as DrillPart)}
          >
            <ToggleGroupItem value="all" className="px-3">
              Wszystkie
            </ToggleGroupItem>
            <ToggleGroupItem value="project" className="px-3">
              Na projekty
            </ToggleGroupItem>
            <ToggleGroupItem value="overhead" className="px-3">
              Ogólne
            </ToggleGroupItem>
          </ToggleGroup>
          {rows && (
            <p className="text-sm text-muted-foreground">
              {count} faktur ·{' '}
              <span className="font-medium text-foreground tabular-nums">{money(Math.round(total * 100) / 100)}</span>
            </p>
          )}
        </div>

        <div className="-mx-6 max-h-[60vh] overflow-y-auto px-6">
          {error ? (
            <p className="py-8 text-center text-sm text-destructive">{error}</p>
          ) : rows === null ? (
            <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
            </p>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Brak faktur.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="hidden w-[6.5rem] sm:table-cell">Data</TableHead>
                  <TableHead>Sprzedawca i numer</TableHead>
                  <TableHead className="hidden w-[15rem] md:table-cell">
                    {projectsOn ? 'Kategoria i projekt' : 'Kategoria'}
                  </TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Netto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(r => {
                  const moved = !stillHere(r)
                  return (
                    <TableRow key={r.invoice_id} className={`group ${moved ? 'bg-muted/40' : ''}`}>
                      <TableCell
                        className={`hidden align-top tabular-nums text-muted-foreground sm:table-cell ${moved ? 'opacity-50' : ''}`}
                      >
                        {fmtDate(r.date)}
                      </TableCell>
                      <TableCell className="min-w-0 whitespace-normal align-top">
                        <div className={moved ? 'opacity-50' : ''}>
                          <Link href={href(r.invoice_id)} className="font-medium hover:underline">
                            {r.seller_name || 'Sprzedawca'}
                            <ExternalLink className="ml-1 inline h-3 w-3 opacity-0 group-hover:opacity-60" />
                          </Link>
                          <div className="text-xs text-muted-foreground">
                            <span className="sm:hidden">{fmtDate(r.date)} · </span>
                            {r.invoice_number || 'bez numeru'}
                            {r.split && ` · część faktury (${r.lines} poz.)`}
                          </div>
                          <div className="mt-0.5 text-sm font-medium tabular-nums text-foreground sm:hidden">
                            {money(r.net)}
                          </div>
                          {r.split && r.projects.length > 0 && (
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {r.projects.join(', ')}
                              {r.overhead && ' + ogólne'}
                            </div>
                          )}
                        </div>
                        {moved && (
                          <div className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            Przeniesiona, zniknie z listy po zamknięciu
                          </div>
                        )}
                        <div className="mt-2 md:hidden">{editors(r)}</div>
                      </TableCell>
                      <TableCell className="hidden whitespace-normal align-top md:table-cell">{editors(r)}</TableCell>
                      <TableCell
                        className={`hidden whitespace-nowrap text-right align-top font-medium tabular-nums sm:table-cell ${moved ? 'opacity-50' : ''}`}
                      >
                        {money(r.net)}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
