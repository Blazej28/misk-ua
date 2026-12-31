'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Layers, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { emptyProject, ProjectForm } from '@/components/invoicing/project-form'
import { money } from '@/components/invoicing/invoice-payments-panel'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/http/client'
import { PROJECT_KIND_LABEL, projectKindOf } from '@/lib/invoicing/project-kinds'
import { parseNumber } from '@/lib/it-projects/core'
import { personDays, suggestShares, type OpenCost, type ProjectPartsData } from '@/lib/projects/parts-core'
import { todayInCountry } from '@/lib/today'
import { round2 } from '@/lib/utils'

const comma = (n: number) => String(n).replace('.', ',')

/** Części projektu (budowy, magazyny, noclegi): sprzedaż, koszty, ludzie i rozdzielanie faktur. */
export function ProjectParts({
  projectId,
  companyId,
  agency = false,
  onChanged,
}: {
  projectId: string
  companyId: string
  /** Zakładka „Projekty” w Agencji pracy: projekty dodaje się tam, tu są koszty i noclegi */
  agency?: boolean
  onChanged?: () => void
}) {
  const [data, setData] = useState<ProjectPartsData | null>(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [cost, setCost] = useState<OpenCost | null>(null)
  const today = todayInCountry()

  const load = useCallback(async () => {
    try {
      setData(await api<ProjectPartsData>(`/api/projects/${projectId}/parts`))
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [projectId])
  useEffect(() => {
    setData(null)
    void load()
  }, [load])
  const changed = async () => {
    await load()
    onChanged?.()
  }

  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (!data)
    return agency ? (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </p>
    ) : null

  const add = (
    <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
      <Plus className="mr-1 h-4 w-4" /> {agency ? 'Dodaj nocleg' : 'Dodaj miejsce'}
    </Button>
  )
  const all = data.parts.reduce((s, p) => ({ sales: s.sales + p.sales, costs: s.costs + p.costs }), { ...data.own })
  const row = (sales: number, costs: number) => (
    <>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(sales)}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(costs)}</td>
      <td
        className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${sales - costs < 0 ? 'text-destructive' : ''}`}
      >
        {money(round2(sales - costs))}
      </td>
    </>
  )
  return (
    <section id="miejsca" className="scroll-mt-20 space-y-3" data-testid="czesci-projektu">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Layers className="h-4 w-4 text-muted-foreground" />{' '}
            {agency ? 'Koszty projektów i noclegi' : 'Miejsca i części projektu'}
          </h2>
          {(agency || data.parts.length > 0) && (
            <p className="text-sm text-muted-foreground">
              {agency
                ? 'Sprzedaż i koszty z faktur, osobno w każdym projekcie. Kwoty netto.'
                : 'Budowy, magazyny, miejsca pracy i noclegi. Każde ma swoje koszty, faktury i ludzi. Kwoty netto.'}
            </p>
          )}
        </div>
        {add}
      </div>

      {data.open.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm" data-testid="do-rozdzielenia">
          <p className="font-medium">Koszty do rozdzielenia ({data.open.length})</p>
          <p className="text-muted-foreground">
            Te faktury są przypisane do całego projektu {data.project.name}. Wskaż, którego miejsca dotyczą. Koszt
            wspólny może tu zostać.
          </p>
          <ul className="mt-2 divide-y">
            {data.open.map(c => (
              <li key={c.invoice_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="mr-auto min-w-0">
                  <Link
                    href={`/ksef/${c.invoice_id}?from=invoices`}
                    className="font-medium text-primary hover:underline"
                  >
                    {c.seller ?? 'Sprzedawca'}
                  </Link>{' '}
                  <span className="text-muted-foreground">
                    {[c.number, c.issue_date?.split('-').reverse().join('.')].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="tabular-nums">{money(c.net, c.currency)}</span>
                <Button
                  size="sm"
                  aria-label={`Rozdziel: ${c.seller ?? ''} ${c.number ?? ''}`.trim()}
                  onClick={() => setCost(c)}
                >
                  Rozdziel
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.parts.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">{agency ? 'Projekt albo nocleg' : 'Miejsce'}</th>
                <th className="px-3 py-2 text-right font-medium">Ludzie teraz</th>
                <th className="px-3 py-2 text-right font-medium">Sprzedaż</th>
                <th className="px-3 py-2 text-right font-medium">Koszty</th>
                <th className="px-3 py-2 text-right font-medium">Wynik</th>
              </tr>
            </thead>
            <tbody>
              {data.parts.map(p => (
                <tr key={p.id} className="border-t">
                  <td className="px-3 py-2">
                    <Link href={`/invoices/projects/${p.id}`} className="font-medium text-primary hover:underline">
                      {p.name}
                    </Link>{' '}
                    <span className="text-xs text-muted-foreground">
                      {PROJECT_KIND_LABEL[projectKindOf(p.kind)]}
                      {p.status !== 'active' && ', zakończone'}
                    </span>
                    {(p.buyer_name || p.site_address) && (
                      <p className="text-xs text-muted-foreground">
                        {[p.buyer_name, p.site_address].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {p.periods.filter(x => x.start <= today && (!x.end || x.end >= today)).length || '—'}
                  </td>
                  {row(p.sales, p.costs)}
                </tr>
              ))}
              <tr className="border-t text-muted-foreground">
                <td className="px-3 py-2">Wspólne (cały projekt)</td>
                <td />
                {row(data.own.sales, data.own.costs)}
              </tr>
              <tr className="border-t font-medium">
                <td className="px-3 py-2">Razem</td>
                <td />
                {row(round2(all.sales), round2(all.costs))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {cost && (
        <DivideDialog
          data={data}
          cost={cost}
          onClose={() => setCost(null)}
          onSaved={async () => {
            setCost(null)
            await changed()
          }}
        />
      )}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {agency ? 'Nowy nocleg' : 'Nowe miejsce'} w projekcie {data.project.name}
            </DialogTitle>
            <DialogDescription>
              {agency
                ? 'Mieszkanie albo hostel dla pracowników, z osobnymi kosztami.'
                : 'Np. budowa, magazyn klienta albo nocleg dla pracowników.'}
            </DialogDescription>
          </DialogHeader>
          <ProjectForm
            initial={{ ...emptyProject, kind: agency ? 'lodging' : 'workplace', parent_id: projectId }}
            submitLabel={agency ? 'Dodaj nocleg' : 'Dodaj miejsce'}
            companyId={companyId}
            onCancel={() => setAdding(false)}
            onSubmit={async v => {
              try {
                await api('/api/projects', { method: 'POST', body: JSON.stringify({ company_id: companyId, ...v }) })
                toast.success(agency ? 'Dodano nocleg.' : 'Dodano miejsce.')
                setAdding(false)
                await changed()
              } catch (e) {
                toast.error((e as Error).message)
              }
            }}
          />
        </DialogContent>
      </Dialog>
    </section>
  )
}

function DivideDialog({
  data,
  cost,
  onClose,
  onSaved,
}: {
  data: ProjectPartsData
  cost: OpenCost
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [month, setMonth] = useState((cost.issue_date ?? todayInCountry()).slice(0, 7))
  const [busy, setBusy] = useState(false)
  const parts = data.parts.filter(p => p.status === 'active')
  // Korekta na minus albo faktura rozpisana na pozycje: tylko w całości na jedno miejsce
  const wholeOnly = cost.net <= 0 || cost.by_lines
  const amounts = parts.map(p => parseNumber(values[p.id]) ?? 0)
  const invalid = amounts.some(a => Number.isNaN(a))
  const rest = invalid ? 0 : round2(cost.net - amounts.reduce((a, b) => a + b, 0))
  const days = parts.reduce((s, p) => s + personDays(p.periods, month), 0)
  const fill = (by: 'equal' | 'people') =>
    setValues(
      Object.fromEntries(
        Object.entries(suggestShares(cost.net, parts, by, month)).map(([k, v]) => [k, v ? comma(v) : '']),
      ),
    )
  const save = async (shares: { project_id: string; net: number }[]) => {
    setBusy(true)
    try {
      await api(`/api/projects/${data.project.id}/parts`, {
        method: 'POST',
        body: JSON.stringify({ invoice_id: cost.invoice_id, shares }),
      })
      toast.success('Rozdzielono koszt.')
      await onSaved()
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Którego miejsca dotyczy ten koszt?</DialogTitle>
          <DialogDescription>
            {[cost.seller, cost.number].filter(Boolean).join(' · ')} · {money(cost.net, cost.currency)} netto
          </DialogDescription>
        </DialogHeader>
        {!parts.length && <p className="text-sm">Wszystkie miejsca są zakończone. Dodaj nowe miejsce w projekcie.</p>}
        {cost.by_lines && (
          <p className="text-sm text-muted-foreground">
            Ta faktura jest rozpisana na pozycje. Kliknij „Całość” albo{' '}
            <Link href={`/ksef/${cost.invoice_id}?from=invoices`} className="text-primary hover:underline">
              otwórz fakturę
            </Link>{' '}
            i wybierz miejsce przy każdej pozycji.
          </p>
        )}
        {!wholeOnly && parts.length > 1 && (
          <div className="flex flex-wrap items-end gap-2">
            <Button size="sm" variant="outline" onClick={() => fill('equal')}>
              Po równo
            </Button>
            <Button size="sm" variant="outline" disabled={!days} onClick={() => fill('people')}>
              Według liczby ludzi
            </Button>
            <div className="space-y-1">
              <Label htmlFor="parts-month" className="text-xs">
                Ludzie z miesiąca
              </Label>
              <Input
                id="parts-month"
                type="month"
                className="h-8 w-40"
                value={month}
                onChange={e => e.target.value && setMonth(e.target.value)}
              />
            </div>
            {!days && (
              <p className="w-full text-xs text-muted-foreground">
                W tym miesiącu nikt nie był skierowany do tych miejsc w Agencji pracy.
              </p>
            )}
          </div>
        )}
        <ul className="divide-y text-sm">
          {parts.map((p, i) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="mr-auto min-w-0">
                {p.name}
                <span className="block text-xs text-muted-foreground">
                  {PROJECT_KIND_LABEL[projectKindOf(p.kind)]}
                  {personDays(p.periods, month) > 0 && ` · dni pracy ludzi: ${personDays(p.periods, month)}`}
                </span>
              </span>
              {!wholeOnly && (
                <>
                  <Input
                    className="h-8 w-28 text-right tabular-nums"
                    inputMode="decimal"
                    aria-label={`Kwota: ${p.name}`}
                    aria-invalid={Number.isNaN(amounts[i])}
                    value={values[p.id] ?? ''}
                    onChange={e => setValues({ ...values, [p.id]: e.target.value })}
                  />
                </>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                aria-label={`Całość: ${p.name}`}
                onClick={() => void save([{ project_id: p.id, net: cost.net }])}
              >
                Całość
              </Button>
            </li>
          ))}
        </ul>
        {!wholeOnly && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className={rest < 0 ? 'text-destructive' : 'text-muted-foreground'} data-testid="parts-rest">
              {rest < 0
                ? 'Suma jest większa niż kwota netto faktury.'
                : `Zostaje na całym projekcie: ${money(rest, cost.currency)}`}
            </span>
            <Button
              disabled={busy || invalid || rest < 0 || !amounts.some(a => a > 0)}
              onClick={() => void save(parts.map((p, i) => ({ project_id: p.id, net: amounts[i] })))}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz podział
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
