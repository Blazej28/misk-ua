'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Camera, CheckCircle2, ChevronDown, ClipboardPaste, FileText, Loader2, Send, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { fmtDate, fmtMoney } from '@/components/historia-pojazdow/ui'
import { Choice, Field, type Shared } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import { MONTHS_PL } from '@/lib/hr/attendance/calendar'
import { daysOf, rowTotal, weekdayOf, type TimesheetRow } from '@/lib/hr/timesheets/core'
import { round2 } from '@/lib/utils'
import { takesWorkers, workerName, type Order } from '@/lib/work-agency/core'
import {
  allowedDays,
  fullTime,
  oddities,
  parsePasted,
  settle,
  sheetWorkers,
  unchecked,
  type AgencySheet,
  type HoursData,
} from '@/lib/work-agency/hours'
import { agencyProjects } from '@/lib/work-agency/projects'

const h = (n: number) => `${String(round2(n)).replace('.', ',')} godz.`
const shift = (period: string, n: number) => {
  const [y, m] = period.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}
const monthName = (p: string) => `${MONTHS_PL[Number(p.slice(5)) - 1]} ${p.slice(0, 4)}`

/** Godziny z projektów: wpis, potwierdzenie przez firmę, a potem wypłaty w Kadrach i faktura. */
export function AgencyHours(s: Shared) {
  const { d, companyId, today, act, busy } = s
  // Na początku miesiąca rozlicza się poprzedni
  // (z powiadomienia o godzinach przychodzi się od razu na właściwy miesiąc)
  const wanted = useSearchParams().get('miesiac') ?? ''
  const [period, setPeriod] = useState(() =>
    /^\d{4}-(0[1-9]|1[0-2])$/.test(wanted) ? wanted : shift(today, Number(today.slice(8)) <= 15 ? -1 : 0),
  )
  const foreman = d.role === 'foreman'
  const [project, setProject] = useState('')
  const [data, setData] = useState<HoursData | null>(null)
  const [failed, setFailed] = useState('')
  const load = useCallback(
    async (current: () => boolean = () => true) => {
      try {
        const r = await api<HoursData>(
          `/api/agencja-pracy/godziny?company_id=${encodeURIComponent(companyId)}&agency=${d.agency}&period=${period}`,
        )
        if (!current()) return
        setData(r)
        setFailed('')
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [companyId, d.agency, period],
  )
  useEffect(() => {
    let active = true
    setData(null)
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])
  const save: Shared['act'] = (fn, ok) =>
    act(async () => {
      await fn()
      await load()
    }, ok)

  const sheetOf = (id: string) => data?.sheets.find(x => x.order_id === id)
  const orders = d.orders.filter(
    o =>
      takesWorkers(o) && (!project || o.project_id === project) && sheetWorkers(d, o.id, period, sheetOf(o.id)).length,
  )
  const sums = orders.map(o => ({ o, sheet: sheetOf(o.id) })).flatMap(x => (x.sheet ? [settle(x.o, x.sheet)] : []))
  const sum = (k: 'hours' | 'pay' | 'cost' | 'revenue') => round2(sums.reduce((a, x) => a + x[k], 0))
  const waiting = orders.filter(o => sheetOf(o.id)?.status !== 'approved').length
  const toCheck = orders.filter(o => sheetOf(o.id)?.status === 'submitted').length
  const approved = (data?.sheets ?? []).filter(x => x.status === 'approved')
  const unsent = approved.filter(x => !x.payroll_at).length

  const send = async () => {
    const post = (confirm: boolean) =>
      api<{ sent: number; replace: string[]; rates: { name: string; hr: number; project: number }[] }>(
        '/api/agencja-pracy/godziny/kadry',
        { method: 'POST', body: JSON.stringify({ company_id: companyId, period, confirm }) },
      )
    await save(async () => {
      let r = await post(false)
      if (r.replace.length) {
        const ok = window.confirm(
          `Te osoby mają już w Kadrach inne godziny za ${monthName(period)}: ${r.replace.join(', ')}. Zastąpić je godzinami z projektów?`,
        )
        if (!ok) throw new Error('Nie przekazano godzin. W Kadrach nic się nie zmieniło.')
        r = await post(true)
      }
      if (r.rates.length)
        toast.warning(
          `Kadry liczą wypłatę według swojej stawki. Sprawdź: ${r.rates
            .map(x => `${x.name} (Kadry ${fmtMoney(x.hr)}, projekt ${fmtMoney(x.project)})`)
            .join('; ')}`,
          { duration: 20_000 },
        )
    }, 'Przekazano godziny do Kadr.')
  }

  return (
    <>
      <div className="grid items-end gap-3 sm:grid-cols-3">
        <Choice
          id="h-period"
          label="Miesiąc"
          value={period}
          options={[...new Set([...Array.from({ length: 13 }, (_, i) => shift(today, -i)), period])].map(
            p => [p, monthName(p)] as const,
          )}
          onChange={setPeriod}
        />
        <Choice
          id="h-project"
          label="Projekt"
          value={project}
          empty="wszystkie projekty"
          options={agencyProjects(d).map(p => [p.id, p.name] as const)}
          onChange={setProject}
        />
      </div>
      {failed && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>}
      {!data && !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />}
      {data && !orders.length && (
        <EmptyState
          title="W tym miesiącu nikt nie był skierowany do pracy"
          hint={
            foreman
              ? 'Tu pojawią się ludzie skierowani do Twojego projektu. Gdy kogoś brakuje, napisz do biura agencji.'
              : 'Skieruj ludzi w zakładce „Gdzie kto pracuje”. Potem wpiszesz tu ich godziny z każdego projektu.'
          }
        />
      )}
      {foreman && data && orders.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Wpisz godziny każdej osoby, zapisz je i kliknij „Wyślij do sprawdzenia”. Możesz je wkleić z Excela albo
          odczytać ze zdjęcia papierowej listy.
        </p>
      )}
      {!foreman && data && orders.length > 0 && (
        <Card data-testid="godziny-razem">
          <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-3 text-sm">
            {(
              [
                ['Godziny', h(sum('hours'))],
                ['Wypłaty brutto', fmtMoney(sum('pay'))],
                ['Pełny koszt', fmtMoney(sum('cost'))],
                ['Do faktur netto', fmtMoney(sum('revenue'))],
                ['Zostaje agencji', fmtMoney(round2(sum('revenue') - sum('cost')))],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <p className="text-xs text-muted-foreground">{k}</p>
                <p className="font-semibold">{v}</p>
              </div>
            ))}
            {data.payroll && (
              <Button className="sm:ml-auto" disabled={busy || !approved.length} onClick={() => void send()}>
                <Send className="mr-1.5 h-4 w-4" /> Przekaż do Kadr{unsent > 0 && ` (${unsent})`}
              </Button>
            )}
            <p className="basis-full text-muted-foreground">
              {toCheck > 0 && `Od brygadzistów do sprawdzenia: ${toCheck}. `}
              {waiting > 0
                ? `Czeka na zatwierdzenie: ${waiting}. Do wypłat i faktur idą tylko zatwierdzone godziny.`
                : 'Wszystkie godziny są zatwierdzone.'}
            </p>
          </CardContent>
        </Card>
      )}
      {data &&
        orders.map(o => (
          <Sheet
            key={`${o.id}-${period}`}
            {...s}
            act={save}
            o={o}
            period={period}
            sheet={sheetOf(o.id)}
            invoice={data.invoice}
          />
        ))}
    </>
  )
}

type Grid = Record<string, string[]>
const num = (v: string) => {
  const n = Number(v.trim().replace(',', '.'))
  return v.trim() && Number.isFinite(n) ? n : 0
}
const cells = (hours: number[], n: number) =>
  Array.from({ length: n }, (_, i) => (hours[i] ? String(hours[i]).replace('.', ',') : ''))

function Sheet({
  o,
  period,
  sheet,
  invoice,
  ...s
}: Shared & { o: Order; period: string; sheet?: AgencySheet; invoice: boolean }) {
  const { d, companyId, today, busy, act } = s
  const n = daysOf(period)
  const people = sheetWorkers(d, o.id, period, sheet)
  const allowed = useMemo(
    () => new Map(d.workers.map(w => [w.id, allowedDays(d.placements, o.id, w.id, period)])),
    [d.workers, d.placements, o.id, period],
  )
  const fromSheet = () => Object.fromEntries((sheet?.rows ?? []).map(r => [r.worker_id, cells(r.hours, n)])) as Grid
  const [grid, setGrid] = useState<Grid>(fromSheet)
  const [dirty, setDirty] = useState(false)
  const foreman = d.role === 'foreman'
  // Godziny od brygadzisty: biuro odhacza osobę po osobie, zanim je zatwierdzi
  const checking = !foreman && sheet?.status === 'submitted'
  const [open, setOpen] = useState(checking)
  const [mode, setMode] = useState<'' | 'paste' | 'approve' | 'submit' | 'return'>('')
  const [note, setNote] = useState('')
  const [checked, setChecked] = useState<string[]>(sheet?.checked ?? [])
  const [text, setText] = useState('')
  const [who, setWho] = useState(o.contact_name ?? '')
  const [on, setOn] = useState(today)
  const [reading, setReading] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const version = sheet?.updated_at
  useEffect(() => {
    setGrid(fromSheet())
    setDirty(false)
    setChecked(sheet?.checked ?? [])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tylko po zapisie albo zmianie na serwerze
  }, [version])

  const project = d.projects.find(p => p.id === o.project_id)
  const label = [project?.name ?? o.client_name, o.job].join(': ')
  const locked = sheet?.status === 'approved' || (foreman && sheet?.status === 'submitted')
  const left = checking ? unchecked(sheet.rows, checked).length : 0
  const rows: TimesheetRow[] = people.map(w => ({ worker_id: w.id, hours: (grid[w.id] ?? []).map(num) }))
  const now = settle(o, { rows, rates: sheet?.rates ?? null })
  const wrong = rows.some(r => r.hours.some(x => x < 0 || x > 24))
  const change = (next: Grid) => {
    setGrid(next)
    setDirty(true)
  }
  /** Godziny z pliku albo wklejone; dni poza skierowaniem pomijamy i mówimy o tym. */
  const take = (list: TimesheetRow[], unmatched: string[], note = '') => {
    const next = { ...grid }
    let outside = 0
    for (const r of list) {
      const ok = allowed.get(r.worker_id)!
      outside += r.hours.filter((x, i) => x > 0 && !ok[i]).length
      next[r.worker_id] = cells(
        r.hours.map((x, i) => (ok[i] ? x : 0)),
        n,
      )
    }
    if (list.length) change(next)
    const problems = [
      unmatched.length && `Nie rozpoznano: ${unmatched.join(', ')}.`,
      outside && `Pominięto dni poza skierowaniem: ${outside}.`,
      note,
    ].filter(Boolean)
    if (!list.length) toast.error(['Nie znaleziono godzin tych osób.', ...problems].join(' '))
    else if (problems.length) toast.warning(problems.join(' '), { duration: 15_000 })
    else toast.success('Wczytano godziny. Sprawdź je i zapisz.')
    if (list.length) setMode('')
  }
  const read = async (f?: File) => {
    if (!f) return
    setReading(true)
    try {
      const form = new FormData()
      for (const [k, v] of Object.entries({ company_id: companyId, period, order_id: o.id })) form.set(k, v)
      form.set('file', f)
      const res = await fetch('/api/agencja-pracy/godziny/odczyt', { method: 'POST', body: form })
      const r = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(r.error || 'Nie udało się odczytać pliku.')
      const list = (r.rows as { worker_id: string; days?: { day: number; hours: number }[] }[]).map(x => {
        const hours = Array<number>(n).fill(0)
        for (const day of x.days ?? []) hours[day.day - 1] = day.hours
        return { worker_id: x.worker_id, hours }
      })
      take(
        list,
        r.unmatched ?? [],
        r.mismatched?.length ? `Suma na liście nie zgadza się z dniami: ${r.mismatched.join(', ')}.` : '',
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReading(false)
      if (file.current) file.current.value = ''
    }
  }
  /** Odhaczenie zapisuje się od razu, bez wczytywania całej strony. */
  const check = async (next: string[]) => {
    const before = checked
    setChecked(next)
    try {
      await api(`/api/agencja-pracy/godziny/${sheet!.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'check', checked: next, updated_at: sheet!.updated_at }),
      })
    } catch (e) {
      setChecked(before)
      toast.error((e as Error).message)
    }
  }
  const patch = (body: object, ok: string) =>
    act(() => api(`/api/agencja-pracy/godziny/${sheet!.id}`, { method: 'PATCH', body: JSON.stringify(body) }), ok)

  return (
    <Card data-testid="godziny-stanowiska">
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1 basis-64 space-y-0.5">
            <p className="font-medium">
              {label}{' '}
              {sheet?.status === 'approved' ? (
                <Badge variant="secondary" className="bg-emerald-100 text-emerald-900">
                  zatwierdzone
                </Badge>
              ) : sheet?.status === 'submitted' ? (
                <Badge variant="secondary" className="bg-amber-100 text-amber-900">
                  {foreman ? 'wysłane, czeka na sprawdzenie' : 'do sprawdzenia'}
                </Badge>
              ) : sheet?.note ? (
                <Badge variant="secondary" className="bg-red-100 text-red-900">
                  {foreman ? 'do poprawy' : 'zwrócone do poprawy'}
                </Badge>
              ) : foreman ? (
                <Badge variant="secondary">{now.hours ? 'niewysłane' : 'brak godzin'}</Badge>
              ) : (
                <Badge variant="secondary">{now.hours ? 'do zatwierdzenia' : 'brak godzin'}</Badge>
              )}{' '}
              {sheet?.payroll_at && <Badge variant="secondary">w Kadrach</Badge>}{' '}
              {sheet?.invoice_id && <Badge variant="secondary">jest faktura</Badge>}
            </p>
            <p className="text-sm text-muted-foreground">
              {[project && o.client_name, `${people.length} os.`].filter(Boolean).join(' · ')}
              {sheet?.status === 'approved' && ` · potwierdza: ${sheet.approved_name}, ${fmtDate(sheet.approved_on!)}`}
              {!foreman && sheet?.submitted_at && ` · od: ${sheet.submitted_name}`}
            </p>
            {sheet?.note && (
              <p className="text-sm font-medium">
                {sheet.status === 'draft' ? 'Do poprawy' : 'Uwaga brygadzisty'}: {sheet.note}
              </p>
            )}
            <p className="text-sm">
              {h(now.hours)}
              {!foreman && ` · wypłaty ${fmtMoney(now.pay)}`}
              {!foreman && o.service !== 'own' && ` · faktura ${fmtMoney(now.revenue)} netto`}
              {!foreman && o.service !== 'own' && now.left !== null && ` · zostaje ${fmtMoney(now.left)}`}
            </p>
          </div>
          {locked && invoice && !sheet.invoice_id && o.service !== 'own' && (
            <Button size="sm" variant="outline" asChild>
              <Link href={`/invoices/new?modul=agencja&ids=${sheet.id}`}>
                <FileText className="mr-1.5 h-4 w-4" /> Wystaw fakturę
              </Link>
            </Button>
          )}
          {checking && !dirty && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setMode('return')}>
              <Undo2 className="mr-1.5 h-4 w-4" /> Zwróć do poprawy
            </Button>
          )}
          {!foreman && !locked && sheet && now.hours > 0 && !dirty && (
            <Button size="sm" variant="outline" disabled={busy || left > 0} onClick={() => setMode('approve')}>
              <CheckCircle2 className="mr-1.5 h-4 w-4" /> Zatwierdź
            </Button>
          )}
          {foreman && !locked && sheet && now.hours > 0 && !dirty && (
            <Button size="sm" disabled={busy} onClick={() => setMode('submit')}>
              <Send className="mr-1.5 h-4 w-4" /> Wyślij do sprawdzenia
            </Button>
          )}
          <Button
            size="sm"
            variant={foreman && sheet && now.hours > 0 ? 'outline' : 'default'}
            aria-expanded={open}
            aria-label={`Godziny: ${label}`}
            onClick={() => setOpen(!open)}
          >
            <ChevronDown className={`mr-1.5 h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
            {open ? 'Zwiń' : locked ? 'Pokaż godziny' : 'Wpisz godziny'}
          </Button>
        </div>

        {(mode === 'submit' ? foreman && !locked : mode === 'return' && checking) && !dirty && (
          <div className="space-y-2 rounded-lg border p-3">
            <Label htmlFor={`h-note-${o.id}`}>
              {mode === 'submit' ? 'Uwaga dla biura (gdy trzeba)' : 'Co ma poprawić brygadzista'}
            </Label>
            <Textarea
              id={`h-note-${o.id}`}
              rows={2}
              value={note}
              placeholder={mode === 'submit' ? 'np. Nowak od 15 grudnia na L4' : 'np. Kowalski 12 grudnia nie pracował'}
              onChange={e => setNote(e.target.value)}
            />
            <div className="flex gap-2">
              <Button
                disabled={busy || (mode === 'return' && !note.trim())}
                onClick={async () => {
                  const ok = await patch(
                    { action: mode, note, updated_at: sheet?.updated_at },
                    mode === 'submit' ? 'Wysłano godziny do sprawdzenia.' : 'Zwrócono godziny do poprawy.',
                  )
                  if (ok) {
                    setMode('')
                    setNote('')
                  }
                }}
              >
                {mode === 'submit' ? 'Wyślij godziny' : 'Zwróć godziny'}
              </Button>
              <Button variant="ghost" onClick={() => setMode('')}>
                Anuluj
              </Button>
            </div>
            {mode === 'submit' && (
              <p className="text-sm text-muted-foreground">
                Po wysłaniu godzin nie zmienisz, dopóki biuro ich nie zwróci.
              </p>
            )}
          </div>
        )}
        {mode === 'approve' && !foreman && !locked && !dirty && !left && (
          <div className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-3">
            <Field id={`h-who-${o.id}`} label="Kto w firmie potwierdził godziny" value={who} onChange={setWho} />
            <Field id={`h-on-${o.id}`} label="Kiedy" type="date" value={on} onChange={setOn} />
            <div className="flex gap-2">
              <Button
                disabled={busy || !who.trim() || !on}
                onClick={async () => {
                  const ok = await patch(
                    { action: 'approve', name: who, on, checked, updated_at: sheet?.updated_at },
                    'Zatwierdzono godziny.',
                  )
                  if (ok) setMode('')
                }}
              >
                Zatwierdź godziny
              </Button>
              <Button variant="ghost" onClick={() => setMode('')}>
                Anuluj
              </Button>
            </div>
            <p className="text-sm text-muted-foreground sm:col-span-3">
              Po zatwierdzeniu godziny i stawki się nie zmienią. Podpisaną listę wgraj w dokumentach projektu.
            </p>
          </div>
        )}

        {open && (
          <>
            {!locked && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    change({
                      ...grid,
                      ...Object.fromEntries(
                        people
                          .filter(w => !rowTotal({ hours: (grid[w.id] ?? []).map(num) }))
                          .map(w => [w.id, cells(fullTime(period, allowed.get(w.id)!), n)]),
                      ),
                    })
                  }
                >
                  Wypełnij puste po 8 godzin
                </Button>
                <Button size="sm" variant="outline" onClick={() => setMode(mode === 'paste' ? '' : 'paste')}>
                  <ClipboardPaste className="mr-1.5 h-4 w-4" /> Wklej z Excela lub wiadomości
                </Button>
                <Button size="sm" variant="outline" disabled={reading} onClick={() => file.current?.click()}>
                  {reading ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Camera className="mr-1.5 h-4 w-4" />
                  )}
                  Odczytaj ze zdjęcia lub PDF
                </Button>
                <input
                  ref={file}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  aria-label="Zdjęcie albo PDF z godzinami"
                  onChange={e => void read(e.target.files?.[0])}
                />
              </div>
            )}
            {mode === 'paste' && !locked && (
              <div className="space-y-2">
                <Label htmlFor={`h-paste-${o.id}`}>Wklej godziny</Label>
                <Textarea
                  id={`h-paste-${o.id}`}
                  rows={5}
                  value={text}
                  placeholder={'Kowalski Jan 168\nNowak Anna 152,5'}
                  onChange={e => setText(e.target.value)}
                />
                <p className="text-sm text-muted-foreground">
                  Każda osoba w osobnej linii: nazwisko i suma godzin albo cały wiersz z Excela z godzinami na każdy
                  dzień. Sumę program rozłoży na dni robocze.
                </p>
                <Button
                  size="sm"
                  disabled={!text.trim()}
                  onClick={() => {
                    const r = parsePasted(text, people, period, id => allowed.get(id)!)
                    take(r.rows, r.unmatched, r.spread.length ? 'Sumy rozłożono na dni robocze, sprawdź je.' : '')
                  }}
                >
                  Wczytaj
                </Button>
              </div>
            )}
            {checking && (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <p>
                  {left > 0
                    ? `Sprawdź godziny każdej osoby i odhacz ją przy nazwisku. Zostało: ${left}.`
                    : 'Wszystkie osoby są sprawdzone. Możesz zatwierdzić godziny.'}
                </p>
                {left > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || dirty}
                    onClick={() => void check(sheet.rows.map(r => r.worker_id))}
                  >
                    Odhacz wszystkie
                  </Button>
                )}
              </div>
            )}
            <div className="overflow-x-auto rounded-lg border">
              <table className="text-sm" data-testid="siatka-godzin">
                <thead className="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="sticky left-0 z-10 min-w-36 bg-muted px-3 py-2 text-left font-medium">Osoba</th>
                    {Array.from({ length: n }, (_, i) => (
                      <th
                        key={i}
                        className={`px-0.5 py-2 font-medium ${[0, 6].includes(weekdayOf(period, i + 1)) ? 'text-red-700 dark:text-red-400' : ''}`}
                      >
                        {i + 1}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right font-medium">Razem</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map(w => {
                    const values = grid[w.id] ?? cells([], n)
                    return (
                      <tr key={w.id} className="border-t">
                        <td className="sticky left-0 z-10 bg-background px-3 py-1 font-medium">
                          {checking && rowTotal({ hours: values.map(num) }) > 0 ? (
                            <label className="flex min-w-44 cursor-pointer items-start gap-2">
                              <input
                                type="checkbox"
                                aria-label={`Sprawdzone: ${workerName(w)}`}
                                className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600"
                                disabled={busy || dirty}
                                checked={checked.includes(w.id)}
                                onChange={e =>
                                  void check(e.target.checked ? [...checked, w.id] : checked.filter(x => x !== w.id))
                                }
                              />
                              <span>
                                {workerName(w)}
                                {oddities({ hours: values.map(num) }, period, allowed.get(w.id)!).map(t => (
                                  <span
                                    key={t}
                                    className="block text-xs font-normal text-amber-700 dark:text-amber-400"
                                  >
                                    {t}
                                  </span>
                                ))}
                              </span>
                            </label>
                          ) : (
                            workerName(w)
                          )}
                        </td>
                        {values.map((v, i) => (
                          <td key={i} className="px-0.5 py-1">
                            <input
                              aria-label={`${workerName(w)}, dzień ${i + 1}`}
                              inputMode="decimal"
                              className={`h-8 w-9 rounded border bg-background text-center text-xs disabled:bg-muted disabled:opacity-60 ${num(v) > 24 || num(v) < 0 ? 'border-red-600' : ''}`}
                              disabled={locked || (!allowed.get(w.id)![i] && !v)}
                              value={v}
                              onChange={e => {
                                const next = [...values]
                                next[i] = e.target.value.replace(/[^\d.,]/g, '')
                                change({ ...grid, [w.id]: next })
                              }}
                            />
                          </td>
                        ))}
                        <td className="whitespace-nowrap px-3 text-right font-medium">
                          {String(rowTotal({ hours: values.map(num) })).replace('.', ',')}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {wrong && <p className="text-sm text-red-700 dark:text-red-400">Jeden dzień ma najwyżej 24 godziny.</p>}
            <div className="flex flex-wrap gap-2">
              {!locked && (
                <Button
                  disabled={busy || !dirty || wrong}
                  onClick={() =>
                    void act(
                      () =>
                        api('/api/agencja-pracy/godziny', {
                          method: 'PUT',
                          body: JSON.stringify({
                            company_id: companyId,
                            order_id: o.id,
                            period,
                            rows,
                            updated_at: sheet?.updated_at ?? null,
                          }),
                        }),
                      'Zapisano godziny.',
                    )
                  }
                >
                  Zapisz godziny
                </Button>
              )}
              {!foreman && locked && !sheet.invoice_id && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (
                      !sheet.payroll_at ||
                      window.confirm(
                        'Te godziny są już w Kadrach. Zabierzemy je stamtąd, a po poprawce zatwierdź je i przekaż do Kadr jeszcze raz. Cofnąć zatwierdzenie?',
                      )
                    )
                      void act(async () => {
                        const r = await api<{ kadry?: string }>(`/api/agencja-pracy/godziny/${sheet.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ action: 'reopen' }),
                        })
                        if (r.kadry) toast.info(r.kadry, { duration: 12000 })
                      }, 'Cofnięto zatwierdzenie.')
                  }}
                >
                  Cofnij zatwierdzenie
                </Button>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
