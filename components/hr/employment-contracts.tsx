'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Download, Loader2, Pencil, Plus, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import type { Employee, EmploymentContract } from '@/lib/types'
import { EMPLOYMENT_KIND_LABELS, trialTooLong, type EmploymentKind } from '@/lib/hr/contracts/templates'
import {
  WORK_TIME_OPTIONS,
  minimumWageWarning,
  workTimeFraction,
  workTimeFromHours,
  workTimeLabel,
} from '@/lib/hr/employment-contract'
import { todayInCountry } from '@/lib/today'

type Row = EmploymentContract & { employee?: Pick<Employee, 'first_name' | 'last_name' | 'position' | 'status'> | null }

const d = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '-')
const pln = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const today = () => todayInCountry()

/** Stan umowy z dat: obowiązuje / zakończona / od przyszłej daty. */
function state(c: Row) {
  const end = c.termination_date ?? c.end_date ?? null
  const t = today()
  if (end && end < t) return { label: 'Zakończona', tone: 'outline' as const }
  if (c.start_date > t) return { label: `Od ${d(c.start_date)}`, tone: 'secondary' as const }
  return { label: 'Obowiązuje', tone: 'default' as const }
}

/**
 * Umowy o pracę (Kadry → Umowy oraz karta pracownika): lista z wynagrodzeniem brutto, stanowiskiem i etatem,
 * „Nowa umowa o pracę”, edycja, wydruk PDF z szablonu. Z tych umów lista płac bierze wynagrodzenie zasadnicze.
 */
export function EmploymentContracts({
  companyId,
  employeeId,
  reloadKey = 0,
}: {
  companyId: string
  employeeId?: string
  reloadKey?: number
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [removing, setRemoving] = useState<Row | null>(null)

  const load = useCallback(async () => {
    const q = encodeURIComponent(companyId)
    try {
      const [cs, es] = await Promise.all([
        api<Row[]>(`/api/hr/contracts?companyId=${q}`),
        api<Employee[]>(`/api/hr/employees?companyId=${q}`),
      ])
      setRows(employeeId ? cs.filter(c => c.employee_id === employeeId) : cs)
      setEmployees(es)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId, employeeId])

  useEffect(() => {
    load()
  }, [load, reloadKey])

  const remove = async (c: Row) => {
    try {
      await api(`/api/hr/contracts/${c.id}`, { method: 'DELETE' })
      toast.success('Usunięto umowę')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRemoving(null)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-lg">Umowy o pracę ({rows.length})</CardTitle>
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus className="mr-1 h-4 w-4" /> Nowa umowa o pracę
        </Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {loading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : !rows.length ? (
          <p className="text-sm text-muted-foreground">
            Brak umów o pracę. Kliknij „Nowa umowa o pracę” i wpisz stanowisko, etat i wynagrodzenie brutto – z tej
            umowy lista płac bierze wynagrodzenie zasadnicze.
          </p>
        ) : (
          rows.map(c => {
            const s = state(c)
            return (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium">
                    {!employeeId && `${c.employee?.first_name ?? ''} ${c.employee?.last_name ?? ''} · `}
                    {c.position || c.employee?.position || 'stanowisko nie wpisane'}
                    {c.contract_number && (
                      <span className="ml-2 font-normal text-muted-foreground">nr {c.contract_number}</span>
                    )}
                  </p>
                  <p className="text-muted-foreground">
                    {c.employment_kind
                      ? EMPLOYMENT_KIND_LABELS[c.employment_kind].toLowerCase()
                      : c.is_permanent || !c.end_date
                        ? 'na czas nieokreślony'
                        : 'na czas określony'}{' '}
                    · od {d(c.start_date)}
                    {c.end_date && !c.is_permanent ? ` do ${d(c.end_date)}` : ''}
                    {c.termination_date ? ` · rozwiązana ${d(c.termination_date)}` : ''} ·{' '}
                    {workTimeLabel(c.work_time || workTimeFromHours(c.hours_per_week))}
                  </p>
                  <p>
                    <span className="font-semibold">
                      {Number(c.salary_gross) > 0
                        ? `${pln(Number(c.salary_gross))} грн brutto ${c.salary_type === 'hourly' ? 'za godzinę' : 'miesięcznie'}`
                        : 'brak wynagrodzenia'}
                    </span>
                    {c.work_location && <span className="text-muted-foreground"> · {c.work_location}</span>}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Badge variant={s.tone}>{s.label}</Badge>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(c)}>
                    <Pencil className="mr-1 h-4 w-4" /> Zmień
                  </Button>
                  <Button variant="ghost" size="sm" asChild>
                    <a href={`/api/hr/contracts/${c.id}/pdf`} target="_blank" rel="noreferrer">
                      <Printer className="mr-1 h-4 w-4" /> Wydruk umowy
                    </a>
                  </Button>
                  <Button variant="ghost" size="icon" asChild aria-label="Pobierz PDF umowy">
                    <a href={`/api/hr/contracts/${c.id}/pdf?download=1`}>
                      <Download className="h-4 w-4" />
                    </a>
                  </Button>
                  <Button variant="ghost" size="icon" aria-label="Usuń umowę" onClick={() => setRemoving(c)}>
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
              </div>
            )
          })
        )}
      </CardContent>

      {editing && (
        <EmploymentContractDialog
          companyId={companyId}
          employees={employees}
          contract={editing === 'new' ? null : editing}
          employeeId={employeeId}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}

      <Dialog open={!!removing} onOpenChange={o => !o && setRemoving(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Usunąć tę umowę o pracę?</DialogTitle>
            <DialogDescription>
              Usuń tylko umowę wpisaną przez pomyłkę. Gdy umowa się skończyła, zmień ją i wpisz „Data rozwiązania” –
              zostanie w historii i na świadectwie pracy. Umowy, która jest już na liście płac, program nie usunie.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Anuluj
            </Button>
            <Button className="bg-red-600 text-white hover:bg-red-700" onClick={() => removing && remove(removing)}>
              Usuń
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

type Form = {
  employee_id: string
  contract_number: string
  employment_kind: EmploymentKind
  contract_date: string
  sign_place: string
  start_date: string
  end_date: string
  position: string
  work_location: string
  work_time: string
  salary_type: 'monthly' | 'hourly'
  salary_gross: string
  other_pay: string
  payment_method: 'cash' | 'transfer'
  representative: string
  notes: string
  termination_date: string
  termination_reason: string
}

function toForm(c: Row | null, employeeId?: string): Form {
  return {
    employee_id: c?.employee_id ?? employeeId ?? '',
    contract_number: c?.contract_number ?? '',
    employment_kind:
      (c?.employment_kind as EmploymentKind) ??
      (c ? (c.is_permanent || !c.end_date ? 'indefinite' : 'fixed') : 'indefinite'),
    contract_date: c?.contract_date ?? c?.start_date ?? today(),
    sign_place: c?.sign_place ?? '',
    start_date: c?.start_date ?? today(),
    end_date: c?.end_date ?? '',
    position: c?.position ?? c?.employee?.position ?? '',
    work_location: c?.work_location ?? '',
    work_time: c?.work_time || (c ? workTimeFromHours(c.hours_per_week) : '1/1'),
    salary_type: c?.salary_type === 'hourly' ? 'hourly' : 'monthly',
    salary_gross: c && Number(c.salary_gross) > 0 ? String(c.salary_gross) : '',
    other_pay: c?.other_pay ?? '',
    payment_method: c?.payment_method === 'cash' ? 'cash' : 'transfer',
    representative: c?.representative ?? '',
    notes: c?.notes ?? '',
    termination_date: c?.termination_date ?? '',
    termination_reason: c?.termination_reason ?? '',
  }
}

/** Okno „Nowa umowa o pracę” / „Umowa o pracę” – warunki z art. 29 § 1 Kodeksu pracy. */
function EmploymentContractDialog({
  companyId,
  employees,
  contract,
  employeeId,
  onClose,
  onSaved,
}: {
  companyId: string
  employees: Employee[]
  contract: Row | null
  employeeId?: string
  onClose: () => void
  onSaved: () => void
}) {
  const [f, setF] = useState<Form>(() => toForm(contract, employeeId))
  const [saving, setSaving] = useState(false)
  const [customTime, setCustomTime] = useState(
    () => !WORK_TIME_OPTIONS.includes(f.work_time as (typeof WORK_TIME_OPTIONS)[number]),
  )
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(p => ({ ...p, [k]: v }))

  // nowa umowa: kolejny numer UoP n/RRRR i miejscowość firmy
  useEffect(() => {
    if (contract) return
    api<{ number: string; place: string }>(`/api/hr/contracts?companyId=${encodeURIComponent(companyId)}&next=1`)
      .then(r =>
        setF(p => ({ ...p, contract_number: p.contract_number || r.number, sign_place: p.sign_place || r.place })),
      )
      .catch(() => {})
  }, [companyId, contract])

  // stanowisko z karty pracownika, gdy jeszcze nie wpisane
  useEffect(() => {
    const e = employees.find(x => x.id === f.employee_id)
    if (e?.position && !f.position) set('position', e.position)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.employee_id, employees])

  const sorted = useMemo(
    () =>
      [...employees]
        .filter(e => e.status !== 'terminated' || e.id === f.employee_id)
        .sort((a, b) => a.last_name.localeCompare(b.last_name, 'pl') || a.first_name.localeCompare(b.first_name, 'pl')),
    [employees, f.employee_id],
  )

  const salary = Number(f.salary_gross.replace(',', '.'))
  const minWarn =
    salary > 0 && workTimeFraction(f.work_time) && /^\d{4}-\d{2}-\d{2}$/.test(f.start_date)
      ? minimumWageWarning({
          salary_type: f.salary_type,
          salary_gross: salary,
          work_time: f.work_time,
          start_date: f.start_date,
        })
      : null
  const trialWarn =
    f.employment_kind === 'trial' && f.end_date && f.start_date && trialTooLong(f.start_date, f.end_date)

  const save = async () => {
    if (!f.employee_id) return toast.error('Wybierz pracownika')
    if (!(salary > 0)) return toast.error('Wpisz wynagrodzenie brutto')
    setSaving(true)
    try {
      const body = {
        ...f,
        company_id: companyId,
        salary_gross: salary,
        end_date: f.employment_kind === 'indefinite' ? null : f.end_date || null,
      }
      const r = await api<{ warning?: string | null }>(
        contract ? `/api/hr/contracts/${contract.id}` : '/api/hr/contracts',
        {
          method: contract ? 'PATCH' : 'POST',
          body: JSON.stringify(body),
        },
      )
      if (contract && (f.termination_date || '') !== (contract.termination_date ?? '')) {
        await api(`/api/hr/contracts/${contract.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            termination_date: f.termination_date || null,
            termination_reason: f.termination_reason,
          }),
        })
      }
      toast.success(
        contract ? 'Zapisano zmiany umowy' : 'Zapisano umowę o pracę – lista płac weźmie z niej wynagrodzenie',
      )
      if (r.warning) toast.warning(r.warning)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const input = (k: keyof Form, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`ec-${k}`}>{label}</Label>
      <Input id={`ec-${k}`} value={f[k] as string} onChange={e => set(k, e.target.value as never)} {...props} />
    </div>
  )

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{contract ? 'Umowa o pracę' : 'Nowa umowa o pracę'}</DialogTitle>
          <DialogDescription>
            Warunki z art. 29 § 1 Kodeksu pracy. Wynagrodzenie brutto z tej umowy trafia na listę płac.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Strony i rodzaj umowy</h3>
            <div className="space-y-1.5">
              <Label>Pracownik</Label>
              <SearchableSelect
                aria-label="Pracownik"
                value={f.employee_id}
                onChange={v => set('employee_id', v)}
                placeholder="Wybierz pracownika"
                searchPlaceholder="Szukaj po imieniu lub nazwisku…"
                emptyText="Brak pracownika o takim nazwisku"
                options={sorted.map(e => ({ value: e.id, label: `${e.last_name} ${e.first_name}` }))}
              />
              <p className="text-xs text-muted-foreground">
                Nie ma pracownika na liście?{' '}
                <Link className="underline" href="/hr/employees/new">
                  Dodaj go w Kadry → Pracownicy
                </Link>
                .
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Rodzaj umowy</Label>
                <Select value={f.employment_kind} onValueChange={v => set('employment_kind', v as EmploymentKind)}>
                  <SelectTrigger aria-label="Rodzaj umowy">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(EMPLOYMENT_KIND_LABELS) as EmploymentKind[]).map(k => (
                      <SelectItem key={k} value={k}>
                        {EMPLOYMENT_KIND_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {input('contract_number', 'Numer umowy', { placeholder: 'np. UoP 1/2026' })}
              {input('contract_date', 'Data zawarcia', { type: 'date' })}
              {input('sign_place', 'Miejscowość zawarcia')}
              {input('start_date', 'Dzień rozpoczęcia pracy', { type: 'date' })}
              {f.employment_kind !== 'indefinite' && input('end_date', 'Obowiązuje do', { type: 'date' })}
            </div>
            {trialWarn && <p className="text-xs text-red-600">Okres próbny może trwać najwyżej 3 miesiące.</p>}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Rodzaj pracy, miejsce i wymiar czasu pracy</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {input('position', 'Stanowisko', { placeholder: 'np. specjalista ds. sprzedaży' })}
              <div className="space-y-1.5">
                <Label>Wymiar etatu</Label>
                <div className="flex gap-2">
                  <Select
                    value={customTime ? 'other' : f.work_time}
                    onValueChange={v => {
                      if (v === 'other') {
                        setCustomTime(true)
                        return
                      }
                      setCustomTime(false)
                      set('work_time', v)
                    }}
                  >
                    <SelectTrigger aria-label="Wymiar etatu" className={customTime ? 'w-36' : ''}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WORK_TIME_OPTIONS.map(o => (
                        <SelectItem key={o} value={o}>
                          {workTimeLabel(o)}
                        </SelectItem>
                      ))}
                      <SelectItem value="other">inny</SelectItem>
                    </SelectContent>
                  </Select>
                  {customTime && (
                    <Input
                      aria-label="Wymiar etatu (ułamek)"
                      value={f.work_time}
                      onChange={e => set('work_time', e.target.value)}
                      placeholder="np. 3/5"
                    />
                  )}
                </div>
              </div>
            </div>
            {input('work_location', 'Miejsce wykonywania pracy', {
              placeholder: 'np. siedziba firmy, ul. … albo teren województwa …',
            })}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Wynagrodzenie</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Rodzaj stawki</Label>
                <Select value={f.salary_type} onValueChange={v => set('salary_type', v as Form['salary_type'])}>
                  <SelectTrigger aria-label="Rodzaj stawki">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Miesięczna</SelectItem>
                    <SelectItem value="hourly">Godzinowa</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {input(
                'salary_gross',
                f.salary_type === 'hourly'
                  ? 'Stawka brutto za godzinę (грн)'
                  : 'Wynagrodzenie brutto miesięcznie (грн)',
                {
                  inputMode: 'decimal',
                  placeholder: f.salary_type === 'hourly' ? 'np. 35,00' : 'np. 6500,00',
                },
              )}
            </div>
            {minWarn && <p className="text-xs text-amber-700 dark:text-amber-400">{minWarn}</p>}
            {input('other_pay', 'Inne składniki wynagrodzenia (puste = nie przysługują)', {
              placeholder: 'np. premia regulaminowa do 10% wynagrodzenia zasadniczego',
            })}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Sposób wypłaty</Label>
                <Select
                  value={f.payment_method}
                  onValueChange={v => set('payment_method', v as Form['payment_method'])}
                >
                  <SelectTrigger aria-label="Sposób wypłaty">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="transfer">Przelew na konto pracownika</SelectItem>
                    <SelectItem value="cash">Gotówka (na wniosek pracownika)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {input('representative', 'Kto podpisuje za firmę', { placeholder: 'np. Jan Kowalski – właściciel' })}
            </div>
          </section>

          <section className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="ec-notes">Uwagi (nie trafiają do umowy)</Label>
              <Textarea id="ec-notes" rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} />
            </div>
            {contract && (
              <div className="grid gap-3 sm:grid-cols-2">
                {input('termination_date', 'Data rozwiązania (gdy umowa skończyła się wcześniej)', { type: 'date' })}
                {input('termination_reason', 'Przyczyna rozwiązania')}
              </div>
            )}
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz umowę
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
