'use client'

import { dueDateFor } from '@/lib/office/core'

import { APP_LOCALE, HOME_CURRENCY } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Calculator, CheckCircle2, Loader2, RefreshCw, Save, Send, Trash2, Landmark } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApp } from '@/lib/context'
import { currentMonth, shiftMonth, monthLabel, monthLabelLower, recentMonths } from '@/lib/months'
import { api } from '@/lib/http/client'
import { TaxInfoUpload } from '@/components/tax/tax-info-upload'
import { InfoTip } from '@/components/personal/info-tip'
import { round2 } from '@/lib/utils'
import { taxDueDate } from '@/lib/tax/due-dates'

type State = 'unpaid' | 'partial' | 'paid' | 'overpaid'

interface Payment {
  id: string
  bank_transaction_id: string
  amount: number
  payment_date: string
  source: 'auto' | 'manual'
  bank_transactions?: { title: string | null; counterparty_name: string | null; amount: number } | null
}

interface Obligation {
  id: string
  month: string
  tax_type: string
  amount: number
  paid_amount: number
  due_date: string | null
  status: string
  sent_at: string | null
  account_number: string | null
  notes: string | null
  client_paid_at?: string | null
  reminder_sent_at?: string | null
  payment_state: State
  payments: Payment[]
}

/** Pozycje rozliczenia miesiąca: typ i nazwa (termin liczy lib/tax/due-dates.ts). */
const ROWS: { type: string; label: string; hint: string; day: number }[] = [
  { type: 'ZUS', label: 'ЄСВ', hint: 'За себе щокварталу, із зарплати щомісяця', day: 20 },
  { type: 'VAT', label: 'ПДВ', hint: 'За декларацією з ПДВ', day: 30 },
  { type: 'CIT', label: 'Податок на прибуток', hint: 'За рік або квартал', day: 20 },
  { type: 'PIT', label: 'Єдиний податок / ПДФО', hint: 'Податок власника, 3 група після кварталу', day: 20 },
  { type: 'PIT4', label: 'ПДФО і ВЗ із зарплати', hint: 'Сплата в день виплати зарплати', day: 20 },
  { type: 'FEE', label: 'Faktura za księgowość', hint: 'Opłata za usługi biura', day: 10 },
]
const LABEL: Record<string, string> = {
  ...Object.fromEntries(ROWS.map(r => [r.type, r.label])),
  ZUS_SPOLKA: 'ЄСВ учасників',
  PPK: 'Інші внески',
  OTHER: 'Inne',
}

const STATE: Record<State, { text: string; cls: string }> = {
  paid: { text: 'Zapłacone w całości', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  partial: { text: 'Zapłacone częściowo', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  overpaid: { text: 'Nadpłata', cls: 'border-sky-200 bg-sky-50 text-sky-700' },
  unpaid: { text: 'Nieopłacone', cls: 'border-slate-200 bg-slate-50 text-slate-700' },
}

const pln = (v: number) => (Number(v) || 0).toLocaleString('uk-UA', { style: 'currency', currency: 'UAH' })
const plDate = (d: string | null) => (d ? new Date(d).toLocaleDateString(APP_LOCALE) : '-')

type Draft = Record<string, { amount: string; due_date: string; account_number: string }>

export default function TaxObligationsPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [period, setPeriod] = useState(() => shiftMonth(currentMonth(), -1))
  const [all, setAll] = useState<Obligation[] | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [draft, setDraft] = useState<Draft>({})
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const periods = useMemo(() => recentMonths(15, currentMonth()), [])

  const load = useCallback(async () => {
    if (!cid) return
    try {
      const r = await api<{ obligations: Obligation[]; can_edit: boolean }>(
        `/api/tax-obligations?company_id=${encodeURIComponent(cid)}`,
      )
      setAll(r.obligations)
      setCanEdit(r.can_edit)
    } catch (e) {
      toast.error((e as Error).message)
      setAll([])
    }
  }, [cid])

  useEffect(() => {
    load()
  }, [load])

  const current = useMemo(() => (all ?? []).filter(o => o.month === period), [all, period])

  // Formularz wypełniony zapisanymi kwotami okresu
  useEffect(() => {
    const d: Draft = {}
    for (const row of ROWS) {
      const o = current.find(x => x.tax_type === row.type)
      d[row.type] = {
        amount: o ? String(Number(o.amount)).replace('.', ',') : '',
        due_date: o?.due_date ?? taxDueDate(row.type, period, activeCompany?.legal_form),
        account_number: o?.account_number ?? '',
      }
    }
    setDraft(d)
    setNotes(current.find(o => o.notes)?.notes ?? '')
  }, [current, period, activeCompany?.legal_form])

  const save = async (send: boolean) => {
    if (!cid) return
    const items = ROWS.filter(r => draft[r.type]?.amount.trim() !== '').map(r => ({
      tax_type: r.type,
      amount: draft[r.type].amount,
      due_date: draft[r.type].due_date || null,
      account_number: draft[r.type].account_number || null,
      notes: notes || null,
    }))
    if (!items.length) return toast.error('Wpisz co najmniej jedną kwotę (0 też jest kwotą)')
    setBusy(send ? 'send' : 'save')
    try {
      const r = await api<{ matched: number }>('/api/tax-obligations', {
        method: 'POST',
        body: JSON.stringify({ company_id: cid, month: period, items, send }),
      })
      toast.success(
        send
          ? `Wysłano klientowi. Klient zobaczy kwoty w powiadomieniach i na pulpicie.${r.matched ? ` Przypisano ${r.matched} przelewów z wyciągu.` : ''}`
          : 'Zapisano szkic. Klient go nie widzi, dopóki nie wyślesz.',
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remove = async (o: Obligation) => {
    setBusy(o.id)
    try {
      await api(`/api/tax-obligations?id=${o.id}`, { method: 'DELETE' })
      toast.success(`Usunięto ${LABEL[o.tax_type] ?? o.tax_type} za ${monthLabelLower(o.month)}`)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const rematch = async () => {
    if (!cid) return
    setBusy('match')
    try {
      const r = await api<{ linked: number; missing: number }>('/api/tax-obligations/payments', {
        method: 'POST',
        body: JSON.stringify({ company_id: cid }),
      })
      toast.success(
        `${r.linked ? `Przypisano ${r.linked} przelewów.` : 'Brak nowych przelewów do przypisania.'}${r.missing ? ` ${r.missing} przelewów do US/ZUS nie ma zobowiązania od księgowej.` : ''}`,
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const unlink = async (p: Payment) => {
    if (!cid) return
    setBusy(p.id)
    try {
      await api('/api/tax-obligations/payments', {
        method: 'DELETE',
        body: JSON.stringify({ company_id: cid, transaction_id: p.bank_transaction_id }),
      })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!activeCompany) {
    return (
      <div className="flex h-[50vh] items-center justify-center text-muted-foreground">
        Wybierz firmę, aby zobaczyć zobowiązania podatkowe
      </div>
    )
  }

  // Okres rozliczony podatkowo: wszystkie wysłane zobowiązania zapłacone
  const settled = new Set(
    [...new Set((all ?? []).filter(o => o.sent_at).map(o => o.month))].filter(m =>
      (all ?? [])
        .filter(o => o.sent_at && o.month === m)
        .every(o => o.payment_state === 'paid' || o.payment_state === 'overpaid'),
    ),
  )
  const sentAll = current.length > 0 && current.every(o => o.sent_at)
  const hasDraft = current.some(o => !o.sent_at)
  const open = (all ?? []).filter(o => o.sent_at && (o.payment_state === 'unpaid' || o.payment_state === 'partial'))
  const openSum = round2(open.reduce((s, o) => s + Math.max(0, Number(o.amount) - Number(o.paid_amount || 0)), 0))

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Calculator className="h-6 w-6" />
            Wyślij podatki klientowi
            <InfoTip icon="help" label="Co tu widać?">
              Kwoty ZUS, VAT, CIT i PIT wyliczone przez księgową i ich zapłata z wyciągu
            </InfoTip>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            VAT, CIT, PIT i ZUS w jednym miejscu: wgraj PDF z kwotami albo wpisz je niżej. Klient zobaczy je w „Do
            zapłaty”.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {cid && <TaxInfoUpload companyId={cid} onDone={load} variant="default" />}
          <Button variant="outline" onClick={rematch} disabled={busy === 'match'}>
            {busy === 'match' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Dopasuj przelewy
          </Button>
          <Button variant="outline" asChild>
            <Link href="/tax-obligations/klienci">Wszyscy klienci</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/invoices/bank?filter=tax">
              <Landmark className="mr-2 h-4 w-4" /> Платежі податків і ЄСВ
            </Link>
          </Button>
        </div>
      </div>

      {open.length > 0 && (
        <Card className="border-orange-200 bg-orange-50/60 dark:border-orange-500/30 dark:bg-orange-500/10">
          <CardContent className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="font-medium">Klient ma do zapłaty {pln(openSum)}</span>
            <span className="text-sm text-muted-foreground">
              {open.map(o => `${LABEL[o.tax_type] ?? o.tax_type} ${o.month}`).join(', ')}
            </span>
          </CardContent>
        </Card>
      )}

      {/* Rozliczenie okresu */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                Rozliczenie za {monthLabelLower(period)}
                {settled.has(period) && (
                  <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                    rozliczony podatkowo
                  </Badge>
                )}
              </CardTitle>
              <CardDescription>
                {canEdit
                  ? 'Wpisz kwoty z rozliczenia, zatwierdź i wyślij klientowi. Puste pola pomijamy, 0 oznacza „nic do zapłaty”.'
                  : 'Kwoty wpisuje i wysyła księgowa.'}
              </CardDescription>
            </div>
            <Select value={period} onValueChange={setPeriod}>
              <SelectTrigger className="w-[200px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {periods.map(p => (
                  <SelectItem key={p.value} value={p.value}>
                    Okres: {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {all === null ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <>
              {ROWS.map(row => {
                const o = current.find(x => x.tax_type === row.type)
                const d = draft[row.type]
                if (!d) return null
                if (!canEdit && !o) return null
                return (
                  <div
                    key={row.type}
                    className="grid gap-3 rounded-xl border p-3 md:grid-cols-[160px_1fr_1fr_1.4fr_auto] md:items-end"
                  >
                    <div>
                      <p className="font-semibold">{row.label}</p>
                      <p className="text-xs text-muted-foreground">{row.hint}</p>
                      {o && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {o.sent_at ? (
                            <Badge variant="outline" className="border-emerald-200 text-emerald-700">
                              wysłane {plDate(o.sent_at)}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="border-amber-300 text-amber-700">
                              szkic
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Сума до сплати (грн)</Label>
                      <Input
                        aria-label="Kwota do zapłaty (PLN)"
                        inputMode="decimal"
                        placeholder="np. 1 234,00"
                        value={d.amount}
                        disabled={!canEdit}
                        onChange={e =>
                          setDraft(v => ({ ...v, [row.type]: { ...v[row.type], amount: e.target.value } }))
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Termin</Label>
                      <Input
                        aria-label="Termin"
                        type="date"
                        value={d.due_date}
                        disabled={!canEdit}
                        onChange={e =>
                          setDraft(v => ({ ...v, [row.type]: { ...v[row.type], due_date: e.target.value } }))
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Rachunek (opcjonalnie)</Label>
                      <Input
                        aria-label="Rachunek (opcjonalnie)"
                        placeholder={row.type.startsWith('ZUS') ? 'рахунок для ЄСВ' : 'рахунок для податку'}
                        value={d.account_number}
                        disabled={!canEdit}
                        onChange={e =>
                          setDraft(v => ({ ...v, [row.type]: { ...v[row.type], account_number: e.target.value } }))
                        }
                      />
                    </div>
                    <div className="flex items-center gap-2 md:pb-0.5">
                      {o?.sent_at && (
                        <Badge variant="outline" className={STATE[o.payment_state].cls}>
                          {STATE[o.payment_state].text}
                        </Badge>
                      )}
                      {canEdit && o && (
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Usuń"
                          onClick={() => remove(o)}
                          disabled={busy === o.id}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
              {!canEdit && current.length === 0 && (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  Księgowa nie wysłała jeszcze kwot za {monthLabelLower(period)}.
                </p>
              )}
              {canEdit && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Uwagi dla klienta (opcjonalnie)</Label>
                    <Textarea
                      aria-label="Uwagi dla klienta (opcjonalnie)"
                      rows={2}
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      placeholder="np. VAT do przeniesienia na następny miesiąc, ZUS z ulgą na start…"
                    />
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                    <Button variant="outline" onClick={() => save(false)} disabled={!!busy}>
                      {busy === 'save' ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="mr-2 h-4 w-4" />
                      )}
                      Zapisz szkic
                    </Button>
                    <Button onClick={() => save(true)} disabled={!!busy}>
                      {busy === 'send' ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="mr-2 h-4 w-4" />
                      )}
                      {sentAll && !hasDraft ? 'Wyślij poprawione kwoty' : 'Zatwierdź i wyślij klientowi'}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Zapłata: przelewy z wyciągu */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Zapłata zobowiązań</CardTitle>
          <CardDescription>Платежі податків і ЄСВ із виписок, прив’язані до сум від бухгалтера</CardDescription>
        </CardHeader>
        <CardContent>
          {(all ?? []).filter(o => o.sent_at).length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Brak wysłanych zobowiązań.</p>
          ) : (
            <div className="space-y-2">
              {(all ?? [])
                .filter(o => o.sent_at)
                .map(o => {
                  const diff = round2(Number(o.paid_amount || 0) - Number(o.amount))
                  return (
                    <div key={o.id} className="rounded-xl border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{LABEL[o.tax_type] ?? o.tax_type}</span>
                        <span className="text-sm text-muted-foreground">za {monthLabelLower(o.month)}</span>
                        {settled.has(o.month) && (
                          <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                            miesiąc rozliczony podatkowo
                          </Badge>
                        )}
                        <span className="ml-auto text-sm tabular-nums">
                          {pln(Number(o.paid_amount || 0))} z {pln(Number(o.amount))}
                        </span>
                        <Badge variant="outline" className={STATE[o.payment_state].cls}>
                          {STATE[o.payment_state].text}
                          {o.payment_state === 'partial' ? `: brakuje ${pln(-diff)}` : ''}
                          {o.payment_state === 'overpaid' ? `: ${pln(diff)}` : ''}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Termin {plDate(o.due_date)}
                        {o.client_paid_at && o.payment_state !== 'paid' && o.payment_state !== 'overpaid'
                          ? ` · klient potwierdził zapłatę ${plDate(o.client_paid_at)}`
                          : ''}
                        {o.reminder_sent_at ? ` · przypomnienie wysłane ${plDate(o.reminder_sent_at)}` : ''}
                      </p>
                      {o.payments.length > 0 && (
                        <ul className="mt-2 space-y-1 text-sm">
                          {o.payments.map(p => (
                            <li key={p.id} className="flex flex-wrap items-center gap-2 rounded bg-muted/50 px-2 py-1">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                              <span className="tabular-nums">{pln(Number(p.amount))}</span>
                              <span className="text-muted-foreground">{p.payment_date}</span>
                              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                                {p.bank_transactions?.title ?? ''}
                              </span>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-2 text-xs"
                                onClick={() => unlink(p)}
                                disabled={busy === p.id}
                              >
                                Odłącz
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                })}
            </div>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Okres {monthLabel(period)}: podatki i składki za ten miesiąc płaci się w następnym.
      </p>
    </div>
  )
}
