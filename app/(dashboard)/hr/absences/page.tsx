'use client'

import { PL_SICK_PAY_ENABLED } from '@/lib/country/ua/pl-only'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Calendar, FileUp, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { InfoTip } from '@/components/personal/info-tip'
import { fmtAmount } from '@/lib/personal/format'
import { BENEFIT_TYPES, RSA_CODES, SICK_CAUSES, ZLA_LETTERS, type SickPart } from '@/lib/hr/sickness'

interface AbsenceRow {
  id: string
  employee_id: string
  start_date: string
  end_date: string
  days_count: number
  absence_type: string
  status: string
  zla_number: string | null
  zla_letter: string | null
  rsa_code: string | null
  pay_rate: number | null
  amount: number | null
  paid_by: string | null
  paid_on: string | null
  employee?: { first_name: string | null; last_name: string | null } | null
}

interface Employee {
  id: string
  first_name: string
  last_name: string
}

interface Calc {
  base: number
  baseSource: string
  limit: number
  usedDays: number
  paysBenefits: boolean
  paidFrom: string | null
  waitingNote: string
  parts: SickPart[]
}

const TYPE_LABEL: Record<string, string> = {
  vacation: 'Щорічна відпустка',
  sick_leave: 'Лікарняний',
  unpaid: 'Відпустка без збереження зарплати',
  unexcused: 'Прогул',
  excused_unpaid: 'Відсутність із поважної причини без оплати',
  maternity: 'Відпустка у зв’язку з вагітністю та пологами',
  parental: 'Відпустка для догляду за дитиною',
  paternity: 'Відпустка при народженні дитини',
  care: 'Догляд за хворою дитиною або членом сім’ї',
  childcare_leave: 'Відпустка для догляду за дитиною до 6 років',
  sabbatical: 'Творча відпустка',
  other: 'Інше',
}

const fmtDate = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '')

/** domyślna data wypłaty: 10. dzień miesiąca po końcu okresu */
const nextPayday = (to: string) => {
  const [y, m] = to.split('-').map(Number)
  return m === 12 ? `${y + 1}-01-10` : `${y}-${String(m + 1).padStart(2, '0')}-10`
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error || 'Coś poszło nie tak')
  return body as T
}

export default function AbsencesPage() {
  const { activeCompany } = useApp()
  const [absences, setAbsences] = useState<AbsenceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    if (!activeCompany) return
    try {
      setAbsences(await call<AbsenceRow[]>(`/api/hr/absences?companyId=${activeCompany.id}`))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [activeCompany])

  useEffect(() => {
    load()
  }, [load])

  const remove = async (id: string) => {
    if (!activeCompany) return
    try {
      await call(`/api/hr/absences?id=${id}&companyId=${activeCompany.id}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">
          Nieobecności{' '}
          <InfoTip icon="help" label="Co tu widać?">
            Відпустки, лікарняні та перерви в роботі. Програма зберігає період і показує його в графіку; суми лікарняних
            рахуйте окремо.
          </InfoTip>
        </h1>
        <Button onClick={() => setOpen(true)} disabled={!activeCompany}>
          <Plus className="mr-2 h-4 w-4" />
          Nowa nieobecność
        </Button>
      </div>

      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div>Ładowanie...</div>
          ) : absences.length === 0 ? (
            <div className="text-center text-muted-foreground">Brak nieobecności</div>
          ) : (
            <div className="space-y-3">
              {absences.map(a => (
                <div key={a.id} className="flex items-center justify-between gap-3 rounded-lg border p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <Calendar className="h-5 w-5 shrink-0 text-blue-600" />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {`${a.employee?.last_name ?? ''} ${a.employee?.first_name ?? ''}`.trim()} ·{' '}
                        {TYPE_LABEL[a.absence_type] ?? a.absence_type}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {fmtDate(a.start_date)} – {fmtDate(a.end_date)} ({a.days_count} dni)
                        {a.zla_number ? ` · e-ZLA ${a.zla_number}` : ''}
                        {a.zla_letter ? ` · kod ${a.zla_letter}` : ''}
                      </p>
                      {PL_SICK_PAY_ENABLED && a.rsa_code && (
                        <p className="text-xs text-muted-foreground">
                          RSA {a.rsa_code} – {RSA_CODES[a.rsa_code] ?? 'kod świadczenia'}
                          {a.pay_rate ? ` · ${a.pay_rate}%` : ''}
                          {a.amount ? ` · ${fmtAmount(Number(a.amount))} грн` : ''}
                          {a.paid_by === 'payer' && a.paid_on
                            ? ` · wypłata ${fmtDate(a.paid_on)}`
                            : a.paid_by === 'zus'
                              ? ' · wypłaca ZUS'
                              : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant="secondary">
                      {a.status === 'approved' ? 'Zatwierdzona' : a.status === 'pending' ? 'Oczekuje' : a.status}
                    </Badge>
                    <Button size="icon" variant="ghost" aria-label="Usuń" onClick={() => remove(a.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      {open && activeCompany && (
        <AbsenceDialog companyId={activeCompany.id} onClose={() => setOpen(false)} onSaved={load} />
      )}
    </div>
  )
}

function AbsenceDialog({
  companyId,
  onClose,
  onSaved,
}: {
  companyId: string
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [employees, setEmployees] = useState<Employee[]>([])
  const [employeeId, setEmployeeId] = useState('')
  const [type, setType] = useState('sick_leave')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [zlaNumber, setZlaNumber] = useState('')
  const [letter, setLetter] = useState('')
  const [cause, setCause] = useState('standard')
  const [baseOverride, setBaseOverride] = useState('')
  const [calc, setCalc] = useState<Calc | null>(null)
  const [parts, setParts] = useState<(SickPart & { paidOn: string })[]>([])
  const [busy, setBusy] = useState<'read' | 'calc' | 'save' | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const sick = type === 'sick_leave'
  const benefit = BENEFIT_TYPES[type]
  // MiSK Україна: автоматичного розрахунку лікарняних ще немає (польські 80% / 33 дні / ZUS вимкнено)
  const calcOn = PL_SICK_PAY_ENABLED && (sick || !!benefit)
  const [code, setCode] = useState('')
  const [rate, setRate] = useState('')

  useEffect(() => {
    call<Employee[]>(`/api/hr/employees?companyId=${companyId}`)
      .then(setEmployees)
      .catch(e => toast.error((e as Error).message))
  }, [companyId])

  const recalc = useCallback(async () => {
    if (!calcOn || !employeeId || !from || !to || to < from) return setCalc(null)
    setBusy('calc')
    try {
      const q = new URLSearchParams({
        companyId,
        employeeId,
        from,
        to,
        cause,
        letter,
        base: baseOverride.replace(',', '.'),
        type,
        code,
        rate,
      })
      const r = await call<Calc>(`/api/hr/absences/sick-calc?${q}`)
      setCalc(r)
      setParts(r.parts.map(p => ({ ...p, paidOn: nextPayday(p.to) })))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }, [calcOn, employeeId, from, to, cause, letter, baseOverride, companyId, type, code, rate])

  useEffect(() => {
    recalc()
  }, [recalc])

  const readZla = async (file: File) => {
    setBusy('read')
    try {
      const fd = new FormData()
      fd.append('company_id', companyId)
      fd.append('file', file)
      const r = await call<{
        employee_id: string | null
        name: string | null
        number: string | null
        from: string | null
        to: string | null
        letter: string | null
        hospital_from: string | null
      }>('/api/hr/absences/read-zla', { method: 'POST', body: fd })
      setType('sick_leave')
      if (r.employee_id) setEmployeeId(r.employee_id)
      if (r.from) setFrom(r.from)
      if (r.to) setTo(r.to)
      if (r.number) setZlaNumber(r.number)
      if (r.letter) setLetter(r.letter)
      if (r.letter === 'B') setCause('pregnancy')
      else if (r.hospital_from) setCause('hospital')
      toast.success(
        r.employee_id
          ? 'Odczytano zwolnienie – sprawdź dane'
          : `Odczytano zwolnienie, ale nie znaleziono pracownika${r.name ? ` „${r.name}”` : ''} – wybierz go z listy`,
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    setBusy('save')
    try {
      await call('/api/hr/absences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          employee_id: employeeId,
          absence_type: type,
          start_date: from,
          end_date: to,
          zla_number: sick ? zlaNumber : null,
          zla_letter: sick ? letter || null : null,
          sick_cause: sick ? cause : null,
          benefit_base: calcOn ? (calc?.base ?? null) : null,
          parts: calcOn ? parts : undefined,
        }),
      })
      toast.success('Zapisano nieobecność')
      await onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const setPart = (n: number, patch: Partial<SickPart & { paidOn: string }>) =>
    setParts(ps => ps.map((p, i) => (i === n ? { ...p, ...patch } : p)))

  const partsList = parts.map((p, n) => (
    <div key={`${p.code}-${p.from}`} className="grid gap-2 rounded border p-2 sm:grid-cols-3">
      <p className="sm:col-span-3">
        <span className="font-medium">
          {p.code} – {RSA_CODES[p.code]}
        </span>{' '}
        <span className="text-muted-foreground">
          {fmtDate(p.from)}–{fmtDate(p.to)} · {p.days} dni
          {p.paidBy === null
            ? ' · bez świadczenia (okres wyczekiwania)'
            : ` · ${p.rate}% · ${p.paidBy === 'payer' ? 'wypłaca pracodawca' : 'wypłaca ZUS'}`}
        </span>
      </p>
      {p.paidBy !== null && (
        <div className="space-y-1">
          <Label className="text-xs">Kwota, грн</Label>
          <Input
            aria-label="Kwota, грн"
            inputMode="decimal"
            value={String(p.amount).replace('.', ',')}
            onChange={e => setPart(n, { amount: Number(e.target.value.replace(',', '.')) || 0 })}
          />
        </div>
      )}
      {p.paidBy === 'payer' && (
        <div className="space-y-1">
          <Label className="text-xs">Data wypłaty</Label>
          <Input
            aria-label="Data wypłaty"
            type="date"
            value={p.paidOn}
            onChange={e => setPart(n, { paidOn: e.target.value })}
          />
        </div>
      )}
    </div>
  ))

  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Nowa nieobecność</DialogTitle>
          <DialogDescription>Виберіть працівника, вид і дати.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            onChange={e => {
              const f = e.target.files?.[0]
              if (f) readZla(f)
              e.target.value = ''
            }}
          />
          {!PL_SICK_PAY_ENABLED && (sick || !!benefit) && (
            <p className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              Програма записує лише період. Суму лікарняних або допомоги порахуйте окремо: автоматичного розрахунку за
              українськими правилами ще немає.
            </p>
          )}
          {PL_SICK_PAY_ENABLED && (
            <Button variant="outline" size="sm" disabled={!!busy} onClick={() => fileRef.current?.click()}>
              {busy === 'read' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <FileUp className="mr-2 h-4 w-4" />
              )}{' '}
              Wczytaj zdjęcie e-ZLA
            </Button>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Pracownik</Label>
              <Select value={employeeId || undefined} onValueChange={setEmployeeId}>
                <SelectTrigger aria-label="Pracownik">
                  <SelectValue placeholder="Wybierz" />
                </SelectTrigger>
                <SelectContent>
                  {employees.map(e => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.last_name} {e.first_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Rodzaj</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger aria-label="Rodzaj">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TYPE_LABEL).map(([v, l]) => (
                    <SelectItem key={v} value={v}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="abs-from">Od</Label>
              <Input id="abs-from" type="date" value={from} onChange={e => setFrom(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="abs-to">Do</Label>
              <Input id="abs-to" type="date" value={to} onChange={e => setTo(e.target.value)} />
            </div>
          </div>

          {PL_SICK_PAY_ENABLED && benefit && (
            <div className="grid gap-3 rounded border p-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Kod do raportu RSA</Label>
                <Select value={code || benefit.codes[0]} onValueChange={setCode}>
                  <SelectTrigger aria-label="Kod do raportu RSA">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {benefit.codes.map(c => (
                      <SelectItem key={c} value={c}>
                        {c} – {RSA_CODES[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Wysokość zasiłku</Label>
                <Select value={rate || String(benefit.rates[0])} onValueChange={setRate}>
                  <SelectTrigger aria-label="Wysokość zasiłku">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {benefit.rates.map(r => (
                      <SelectItem key={r} value={String(r)}>
                        {String(r).replace('.', ',')}% podstawy
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {calcOn && calc && !sick && (
            <div className="space-y-2 rounded border p-3">
              <p className="text-[11px] italic text-muted-foreground">
                wyliczone: podstawa {fmtAmount(calc.base)} грн – {calc.baseSource || 'brak list płac i pensji w umowie'}
                .{' '}
                {calc.paysBenefits
                  ? 'Zasiłek wypłaca pracodawca – kwota i data wypłaty trafią do RSA i pomniejszą DRA.'
                  : 'Zasiłek wypłaca ZUS – w RSA tylko okres, kwota jest informacyjna.'}
              </p>
              {partsList}
            </div>
          )}
          {PL_SICK_PAY_ENABLED && sick && (
            <div className="space-y-3 rounded border p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="abs-zla">Seria i numer e-ZLA</Label>
                  <Input id="abs-zla" value={zlaNumber} onChange={e => setZlaNumber(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Kod literowy</Label>
                  <Select value={letter || 'none'} onValueChange={v => setLetter(v === 'none' ? '' : v)}>
                    <SelectTrigger aria-label="Kod literowy">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">brak</SelectItem>
                      {Object.entries(ZLA_LETTERS).map(([k, l]) => (
                        <SelectItem key={k} value={k}>
                          {k} – {l}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Przyczyna</Label>
                  <Select value={cause} onValueChange={setCause}>
                    <SelectTrigger aria-label="Przyczyna">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SICK_CAUSES.map(c => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {busy === 'calc' && <p className="text-xs text-muted-foreground">Liczę…</p>}
              {calc && (
                <div className="space-y-2">
                  <div className="space-y-1">
                    <Label htmlFor="abs-base">Podstawa wymiaru (miesięcznie, po składkach), грн</Label>
                    <Input
                      id="abs-base"
                      inputMode="decimal"
                      placeholder={String(calc.base).replace('.', ',')}
                      value={baseOverride}
                      onChange={e => setBaseOverride(e.target.value)}
                    />
                    <p className="text-[11px] italic text-muted-foreground">
                      wyliczone:{' '}
                      {calc.base
                        ? `${fmtAmount(calc.base)} грн – ${calc.baseSource}`
                        : 'brak list płac i pensji w umowie – wpisz podstawę'}
                      ; wynagrodzenie chorobowe w tym roku: wykorzystane {calc.usedDays} z {calc.limit} dni;{' '}
                      {calc.waitingNote}
                    </p>
                  </div>
                  {partsList}
                  <p className="text-[11px] italic text-muted-foreground">
                    Wyliczone przez aplikację: 1/30 podstawy za dzień razy procent, limit 33 dni wynagrodzenia
                    chorobowego w roku (14 dni po roku, w którym pracownik skończył 50 lat), dalej zasiłek. Okres
                    wyczekiwania z daty zatrudnienia i historii ubezpieczeń w kartotece pracownika (dni przed nim – kod
                    151 bez świadczenia), bez uzupełniania podstawy. W raporcie RSA świadczenie wypłacone przez
                    pracodawcę jest w miesiącu wypłaty, zasiłek płacony przez ZUS w miesiącu choroby.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={!!busy || !employeeId || !from || !to || (calcOn && !parts.length)}>
            {busy === 'save' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
