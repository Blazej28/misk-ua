'use client'

import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  PAYMENT_PRESETS,
  cleanPaymentRule,
  dueDateByRule,
  maxDaysForRule,
  type PaymentRule,
} from '@/lib/invoicing/payment-terms'
import { PT_T } from '@/lib/invoicing/payment-terms-texts'
import { todayInCountry } from '@/lib/today'

type Kind = 'default' | 'days' | 'cutoff'
interface Form {
  kind: Kind
  days: string
  cutoff_day: string
  pay_day: string
  months_before: string
  months_after: string
  weekend_to_monday: boolean
  note: string
}
const EMPTY: Form = {
  kind: 'default',
  days: '30',
  cutoff_day: '18',
  pay_day: '3',
  months_before: '2',
  months_after: '3',
  weekend_to_monday: false,
  note: '',
}
const sel = 'h-9 w-full rounded-md border bg-background px-2 text-sm'

const toForm = (rule: PaymentRule | null, note: string | null): Form =>
  !rule
    ? EMPTY
    : {
        ...EMPTY,
        kind: rule.kind,
        days: String(rule.days ?? EMPTY.days),
        cutoff_day: String(rule.cutoff_day ?? EMPTY.cutoff_day),
        pay_day: String(rule.pay_day ?? EMPTY.pay_day),
        months_before: String(rule.months_before ?? EMPTY.months_before),
        months_after: String(rule.months_after ?? EMPTY.months_after),
        weekend_to_monday: !!rule.weekend_to_monday,
        note: note ?? '',
      }

/**
 * Kartoteka kontrahenta → „Opcje dodatkowe” → „Termin płatności wg umowy”.
 * Domyślnie zwinięte; rozwinięte od razu, gdy kontrahent ma już zapisany termin.
 */
export function ContractorPaymentTerms({
  cid,
  contractorKey,
  contractorName,
}: {
  cid: string
  contractorKey: string
  contractorName: string
}) {
  const [saved, setSaved] = useState<PaymentRule | null | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [f, setF] = useState<Form>(EMPTY)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (contractorKey.startsWith('phone:')) return setSaved(null)
    fetch(`/api/invoicing/payment-terms?company_id=${encodeURIComponent(cid)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { terms: [] }))
      .then(j => {
        const hit = (j.terms as { contractor_key: string; rule: unknown; note: string | null }[]).find(
          t => t.contractor_key === contractorKey,
        )
        const rule = hit ? cleanPaymentRule(hit.rule) : null
        setSaved(rule)
        setF(toForm(rule, hit?.note ?? null))
        if (rule) setOpen(true)
      })
      .catch(() => setSaved(null))
  }, [cid, contractorKey])

  const rule = useMemo<PaymentRule | null>(
    () =>
      f.kind === 'default'
        ? null
        : cleanPaymentRule({
            kind: f.kind,
            days: f.days,
            cutoff_day: f.cutoff_day,
            pay_day: f.pay_day,
            months_before: f.months_before,
            months_after: f.months_after,
            weekend_to_monday: f.weekend_to_monday,
          }),
    [f],
  )
  // Przykład: faktura z 10. i z 20. dnia bieżącego miesiąca (dla progu – dzień przed i po progu)
  const examples = useMemo(() => {
    if (!rule) return []
    const ym = todayInCountry().slice(0, 8)
    const pad = (n: number) => String(Math.min(Math.max(n, 1), 28)).padStart(2, '0')
    const days =
      rule.kind === 'cutoff' ? [pad(Math.min(rule.cutoff_day ?? 15, 28)), pad((rule.cutoff_day ?? 15) + 1)] : ['10']
    return [...new Set(days)].map(d => ({ issued: ym + d, due: dueDateByRule(ym + d, rule) }))
  }, [rule])

  const maxDays = useMemo(() => (rule ? maxDaysForRule(rule) : 0), [rule])
  if (saved === undefined || contractorKey.startsWith('phone:')) return null
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(p => ({ ...p, [k]: v }))

  const save = async () => {
    if (f.kind === 'default') return remove()
    if (!rule) return toast.error(PT_T.invalid)
    setBusy(true)
    try {
      const r = await fetch('/api/invoicing/payment-terms', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: cid,
          contractor_key: contractorKey,
          contractor_name: contractorName,
          rule,
          note: f.note,
        }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? PT_T.invalid)
      setSaved(rule)
      toast.success(PT_T.saved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      const r = await fetch(
        `/api/invoicing/payment-terms?company_id=${encodeURIComponent(cid)}&key=${encodeURIComponent(contractorKey)}`,
        { method: 'DELETE' },
      )
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? PT_T.invalid)
      setSaved(null)
      setF(EMPTY)
      toast.success(PT_T.removed)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <Button variant="ghost" size="sm" className="px-0 text-muted-foreground" onClick={() => setOpen(o => !o)}>
        {open ? <ChevronUp className="mr-1 h-4 w-4" /> : <ChevronDown className="mr-1 h-4 w-4" />}
        {open ? PT_T.hide : PT_T.show}
        {!open && saved && (
          <span className="ml-2 text-xs text-foreground">
            · {PT_T.title}: {PT_T.describe(saved)}
          </span>
        )}
      </Button>
      {open && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4" /> {PT_T.title}
            </CardTitle>
            <CardDescription>{PT_T.hint}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="space-y-1.5">
              <Label>{PT_T.kindLabel}</Label>
              <select
                aria-label={PT_T.kindLabel}
                className={sel}
                value={f.kind}
                onChange={e => set('kind', e.target.value as Kind)}
              >
                <option value="default">{PT_T.kindDefault}</option>
                <option value="days">{PT_T.kindDays}</option>
                <option value="cutoff">{PT_T.kindCutoff}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>{PT_T.presets}</Label>
              <div className="flex flex-wrap gap-2">
                {PAYMENT_PRESETS.map(p => (
                  <Button
                    key={p.code}
                    type="button"
                    size="sm"
                    variant="outline"
                    title={PT_T.describe(p.rule)}
                    onClick={() => setF(prev => ({ ...toForm(p.rule, prev.note), note: prev.note || p.code }))}
                  >
                    {p.code}
                  </Button>
                ))}
              </div>
            </div>
            {f.kind === 'days' && (
              <div className="max-w-xs space-y-1.5">
                <Label>{PT_T.days}</Label>
                <Input
                  aria-label={PT_T.days}
                  inputMode="numeric"
                  value={f.days}
                  onChange={e => set('days', e.target.value)}
                />
              </div>
            )}
            {f.kind === 'cutoff' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{PT_T.cutoffDay}</Label>
                  <Input
                    aria-label={PT_T.cutoffDay}
                    inputMode="numeric"
                    value={f.cutoff_day}
                    onChange={e => set('cutoff_day', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{PT_T.payDay}</Label>
                  <Input
                    aria-label={PT_T.payDay}
                    inputMode="numeric"
                    value={f.pay_day}
                    onChange={e => set('pay_day', e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">{PT_T.payDayHint}</p>
                </div>
                <div className="space-y-1.5">
                  <Label>{PT_T.monthsBefore}</Label>
                  <Input
                    aria-label={PT_T.monthsBefore}
                    inputMode="numeric"
                    value={f.months_before}
                    onChange={e => set('months_before', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{PT_T.monthsAfter}</Label>
                  <Input
                    aria-label={PT_T.monthsAfter}
                    inputMode="numeric"
                    value={f.months_after}
                    onChange={e => set('months_after', e.target.value)}
                  />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">{PT_T.monthsHint}</p>
              </div>
            )}
            {f.kind !== 'default' && (
              <>
                <label className="flex items-center gap-2">
                  <Checkbox checked={f.weekend_to_monday} onCheckedChange={v => set('weekend_to_monday', v === true)} />
                  {PT_T.weekend}
                </label>
                <div className="space-y-1.5">
                  <Label>{PT_T.note}</Label>
                  <Input aria-label={PT_T.note} value={f.note} onChange={e => set('note', e.target.value)} />
                </div>
                {rule && (
                  <div className="rounded-md border bg-muted/40 p-3">
                    <p className="font-medium">{PT_T.describe(rule)}</p>
                    {rule.kind === 'cutoff' && <p className="text-muted-foreground">{PT_T.longest(maxDays)}</p>}
                    {maxDays > 60 && PT_T.over60 && (
                      <p className="mt-1 text-amber-700 dark:text-amber-400">⚠️ {PT_T.over60(maxDays)}</p>
                    )}
                    {examples.map(x => (
                      <p key={x.issued} className="text-muted-foreground">
                        {PT_T.example}: {PT_T.issued} {PT_T.date(x.issued)} → {PT_T.due} {PT_T.date(x.due)}
                      </p>
                    ))}
                  </div>
                )}
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={save} disabled={busy || (f.kind !== 'default' && !rule)}>
                {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                {PT_T.save}
              </Button>
              {saved && (
                <Button size="sm" variant="outline" onClick={remove} disabled={busy}>
                  {PT_T.remove}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
