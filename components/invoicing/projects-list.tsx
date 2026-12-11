'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BellRing, FolderKanban, HardHat, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useModuleEnabled, useSiteWorkersVisible } from '@/lib/use-company-access'
import { api } from './api'
import { money } from './invoice-payments-panel'
import { ProjectForm, emptyProject } from './project-form'
import { PROJECT_FORM_T } from '@/lib/invoicing/project-form-texts'

export interface ProjectRow {
  id: string
  name: string
  buyer_name: string | null
  contract_number: string | null
  end_date: string | null
  retention_due_date: string | null
  retention_percent: number | null
  status: 'active' | 'finished' | 'settled'
  totals: { count: number; gross: number; paid: number; remainingNow: number; retention: number; retentionHeld: number; remaining: number; overdue: number; overdueCount: number }
  costs?: { count: number; net: number; gross: number; unpaid: number }
  /** Wydatki bez faktur (projekty poza księgami) */
  expenses?: { count: number; total: number }
  off_books?: boolean
}

export const PROJECT_STATUS: Record<string, string> = {
  active: 'w trakcie',
  finished: 'kaucja do odebrania',
  settled: 'zakończony',
}

/** Etykieta statusu projektu; bez modułu kaucji „kaucja do odebrania” to po prostu „zakończony”. */
export function projectStatusLabel(status: string, retentionOn: boolean): string {
  if (!retentionOn && status === 'finished') return 'zakończony'
  if (!retentionOn && status === 'settled') return 'rozliczony'
  return PROJECT_STATUS[status] ?? status
}

const daysTo = (d: string) => Math.ceil((new Date(d + 'T00:00:00').getTime() - Date.now()) / 86400000)

/** Projekty firmy: paczki faktur z kaucją gwarancyjną i terminem jej zwrotu. */
export function ProjectsList({ companyId }: { companyId: string }) {
  const router = useRouter()
  const [rows, setRows] = useState<ProjectRow[] | null>(null)
  const [open, setOpen] = useState(false)
  const retentionOn = useModuleEnabled(companyId, 'retention')
  const siteWorkersOn = useSiteWorkersVisible(companyId)

  const load = useCallback(async () => {
    try {
      const r = await api<{ projects: ProjectRow[] }>(`/api/projects?company_id=${companyId}`)
      setRows(r.projects)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const upcoming = (retentionOn ? rows ?? [] : []).filter(
    p => p.status !== 'settled' && p.retention_due_date && daysTo(p.retention_due_date) <= 60 && p.totals.retentionHeld > 0,
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Projekty</h2>
          <p className="text-sm text-muted-foreground">
            {retentionOn
              ? 'Faktury sprzedaży i koszty w jednej paczce, kaucja gwarancyjna i przypomnienie o jej zwrocie.'
              : 'Faktury sprzedaży i koszty w jednej paczce.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {siteWorkersOn && (
            <Button variant="outline" asChild>
              <Link href="/invoices/projects/pracownicy">
                <HardHat className="mr-2 h-4 w-4" /> Pracownicy na budowach
              </Link>
            </Button>
          )}
          <Button onClick={() => setOpen(true)}>
            <Plus className="mr-2 h-4 w-4" /> Nowy projekt
          </Button>
        </div>
      </div>

      {upcoming.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <BellRing className="h-4 w-4 text-amber-600" /> Kaucje do odebrania
          </p>
          <ul className="mt-2 space-y-1">
            {upcoming.map(p => {
              const d = daysTo(p.retention_due_date!)
              return (
                <li key={p.id}>
                  <Link href={`/invoices/projects/${p.id}`} className="font-medium text-primary hover:underline">
                    {p.name}
                  </Link>{' '}
                  · {money(p.totals.retentionHeld)} · termin {p.retention_due_date}{' '}
                  <span className="text-muted-foreground">({d < 0 ? `${-d} dni po terminie` : d === 0 ? 'dziś' : `za ${d} dni`})</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {rows === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </p>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <FolderKanban className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 font-medium">Brak projektów</p>
          <p className="text-sm text-muted-foreground">Utwórz projekt i dołącz do niego faktury sprzedaży.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Projekt</th>
                <th className="px-3 py-2 font-medium">Faktury</th>
                <th className="px-3 py-2 text-right font-medium">Brutto</th>
                <th className="px-3 py-2 text-right font-medium">Koszty brutto</th>
                <th className="px-3 py-2 text-right font-medium">Do zapłaty</th>
                <th className="px-3 py-2 text-right font-medium">Zaległe płatności</th>
                {retentionOn && <th className="px-3 py-2 text-right font-medium">Kaucja do zwrotu</th>}
                {retentionOn && <th className="px-3 py-2 font-medium">Zwrot kaucji</th>}
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id} className="cursor-pointer border-t hover:bg-row-hover [&:hover>td:first-child]:shadow-[inset_3px_0_0_0_var(--row-hover-bar)]" onClick={() => router.push(`/invoices/projects/${p.id}`)}>
                  <td className="px-3 py-2">
                    <Link href={`/invoices/projects/${p.id}`} className="font-medium hover:underline" onClick={e => e.stopPropagation()}>
                      {p.name}
                    </Link>
                    {p.off_books && (
                      <span className="ml-2 whitespace-nowrap rounded-full bg-violet-500/15 px-2 py-0.5 text-xs font-medium text-violet-700 dark:text-violet-300">
                        poza księgami
                      </span>
                    )}
                    {p.buyer_name && <p className="text-xs text-muted-foreground">{p.buyer_name}</p>}
                  </td>
                  <td className="px-3 py-2">{p.totals.count}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(p.totals.gross)}</td>
                  <td
                    className="whitespace-nowrap px-3 py-2 text-right tabular-nums"
                    title={
                      [
                        p.costs?.count ? `${p.costs.count} faktur kosztowych, netto ${money(p.costs.net)}` : null,
                        p.expenses?.count ? `${p.expenses.count} wydatków bez faktur: ${money(p.expenses.total)}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    }
                  >
                    {p.costs?.count || p.expenses?.count ? money((p.costs?.gross ?? 0) + (p.expenses?.total ?? 0)) : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(p.totals.remainingNow)}</td>
                  <td
                    className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${p.totals.overdue > 0 ? 'font-medium text-destructive' : ''}`}
                    title={p.totals.overdueCount ? `${p.totals.overdueCount} faktur po terminie` : undefined}
                  >
                    {money(p.totals.overdue)}
                  </td>
                  {retentionOn && <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(p.totals.retentionHeld)}</td>}
                  {retentionOn && <td className="whitespace-nowrap px-3 py-2">{p.retention_due_date ?? '—'}</td>}
                  <td className="px-3 py-2">{projectStatusLabel(p.status, retentionOn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{PROJECT_FORM_T.dialogTitle}</DialogTitle>
            <DialogDescription>{PROJECT_FORM_T.dialogDesc}</DialogDescription>
          </DialogHeader>
          <ProjectForm
            initial={emptyProject}
            submitLabel={PROJECT_FORM_T.create}
            companyId={companyId}
            onCancel={() => setOpen(false)}
            onSubmit={async v => {
              try {
                const r = await api<{ project: { id: string } }>('/api/projects', {
                  method: 'POST',
                  body: JSON.stringify({ company_id: companyId, ...v }),
                })
                setOpen(false)
                router.push(`/invoices/projects/${r.project.id}`)
              } catch (e) {
                toast.error((e as Error).message)
              }
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
