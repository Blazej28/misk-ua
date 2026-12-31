'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eye, FileCode2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
import { api } from '@/lib/http/client'
import { monthLabelLower, shiftMonth } from '@/lib/months'
import { fmtAmount } from '@/lib/personal/format'
import { TITLE_CODES } from '@/lib/zus/kedu'
import { Checkbox } from '@/components/ui/checkbox'
import { type Row, fmtDate } from '@/components/zus-clients/zus-clients-shared'

export interface KeduPreview {
  mode: 'self' | 'employer'
  is_jdg: boolean
  input: {
    titleCode: string
    socialBase: number
    emerytalna: number
    rentowa: number
    chorobowa: number
    wypadkowa: number
    fp: number
    accidentRatePct: number
    dueDay: number
    health: { form: string; income: number; base: number; amount: number }
  } | null
  totals: { social: number; health: number; fp: number; toPay: number } | null
  employer: {
    dueDay: number
    accidentRatePct: number
    titleCode: string | null
    totals: {
      persons: number
      social: number
      socialInsured: number
      socialPayer: number
      health: number
      fp: number
      fgsp: number
      deduct: number
      toPay: number
    }
    rsa: { name: string; code: string; from: string; to: string; days: number | null; amount: number | null }[]
    pays_benefits: boolean
    persons: {
      name: string
      source: string
      titleCode: string
      base: number
      insured: number
      payer: number
      health: number
      funds: number
      computed?: string[]
    }[]
  } | null
  blockers: string[]
  warnings: string[]
  owner_pesel: string | null
  owner_pesel_source?: string | null
  business_start?: string | null
  mzp?: {
    verified: boolean
    usedBefore: number | null
    left: number | null
    fromKedu: number
    months_used: number | null
    used_until: string | null
    verified_at: string | null
  } | null
  code_advice?: {
    expected: string | null
    reason: string
    ulgaLast: string | null
    prefLast: string | null
    mzp: {
      eligible: boolean | null
      limit: number | null
      revenue: number | null
      baseEstimate: number | null
      note: string
    } | null
    change: string | null
  } | null
  accident_rate: number | null
  obligation: { amount: number; due_date: string | null; sent_at: string | null } | null
}

export const HEALTH_FORM: Record<string, string> = { skala: 'skala', liniowy: 'liniowy', ryczalt: 'ryczałt' }

export type MzpState = NonNullable<KeduPreview['mzp']>

/** Licznik miesięcy Małego ZUS Plus: szacunek z ksiąg, zatwierdzenie (i poprawka w każdej chwili) wg eZUS, potem doliczanie z plików KEDU. */
export function MzpSection({
  companyId,
  month,
  mzp,
  onSaved,
}: {
  companyId: string
  month: string
  mzp: MzpState
  onSaved: () => Promise<void> | void
}) {
  const [edit, setEdit] = useState(!mzp.verified)
  const [n, setN] = useState(mzp.months_used != null ? String(mzp.months_used) : '')
  const [until, setUntil] = useState(mzp.used_until ?? shiftMonth(month, -1))
  const [est, setEst] = useState<{
    possible: number
    unknown: number
    from: string | null
    to: string
    missingYears: number[]
  } | null>(null)
  const [busy, setBusy] = useState<'est' | 'save' | null>(null)
  const ym = (m: string | null) => (m ? `${m.slice(5, 7)}.${m.slice(0, 4)}` : '')

  const estimate = async () => {
    setBusy('est')
    try {
      const r = await api<{
        estimate: { possible: number; unknown: number; from: string | null; to: string; missingYears: number[] }
        until: string
      }>('/api/office/zus/kedu', {
        method: 'POST',
        body: JSON.stringify({ action: 'mzp_estimate', company_id: companyId, month }),
      })
      setEst(r.estimate)
      setUntil(r.until)
      if (!n) setN(String(r.estimate.possible))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const save = async () => {
    setBusy('save')
    try {
      await api('/api/office/zus/kedu', {
        method: 'POST',
        body: JSON.stringify({ action: 'mzp_verify', company_id: companyId, months_used: Number(n), until }),
      })
      toast.success('Zapisano miesiące Małego ZUS Plus')
      setEdit(false)
      await onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-2 rounded border p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">Mały ZUS Plus – wykorzystane miesiące (limit 36 w ciągu 60)</span>
        {mzp.verified && !edit && (
          <Button size="sm" variant="ghost" className="h-7" onClick={() => setEdit(true)}>
            Popraw
          </Button>
        )}
      </div>
      {mzp.verified && !edit ? (
        <p>
          Wykorzystano <b>{mzp.usedBefore}</b> z 36 przed tym miesiącem (stan wg eZUS: {mzp.months_used} na koniec{' '}
          {ym(mzp.used_until)}
          {mzp.fromKedu ? ` + ${mzp.fromKedu} z pobranych plików KEDU` : ''}). Zostało {mzp.left} razem z tym miesiącem.
          {mzp.verified_at && (
            <span className="text-muted-foreground"> Zatwierdzone {fmtDate(mzp.verified_at.slice(0, 10))}.</span>
          )}
        </p>
      ) : (
        <>
          <p className="text-muted-foreground">
            Ulga jest dobrowolna, CEIDG jej nie zapisuje, a eZUS nie ma połączenia dla programów – sprawdź raz w eZUS
            (Dokumenty i wiadomości → deklaracje z kodem 05 90) i zatwierdź. Potem program sam dolicza miesiące z
            pobranych plików KEDU.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <Button size="sm" variant="outline" className="h-8" onClick={estimate} disabled={!!busy}>
              {busy === 'est' && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Oszacuj z ksiąg
            </Button>
            <div className="space-y-1">
              <Label htmlFor="mzp-n" className="text-xs">
                Wykorzystane miesiące
              </Label>
              <Input
                id="mzp-n"
                className="h-8 w-24"
                inputMode="numeric"
                value={n}
                onChange={e => setN(e.target.value.replace(/\D/g, '').slice(0, 2))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mzp-until" className="text-xs">
                Stan na koniec miesiąca
              </Label>
              <Input
                id="mzp-until"
                className="h-8 w-36"
                type="month"
                value={until}
                onChange={e => setUntil(e.target.value)}
              />
            </div>
            <Button size="sm" className="h-8" onClick={save} disabled={!!busy || n === '' || !until}>
              {busy === 'save' && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Zatwierdź
            </Button>
            {mzp.verified && (
              <Button size="sm" variant="ghost" className="h-8" onClick={() => setEdit(false)}>
                Anuluj
              </Button>
            )}
          </div>
          {est && (
            <p>
              Szacunek {est.from ? `${ym(est.from)}–${ym(est.to)}` : ''}: mógł wykorzystać najwyżej{' '}
              <b>{est.possible}</b> mies. (po okresie preferencyjnym, gdy przychód z poprzedniego roku był w limicie)
              {est.unknown
                ? `; ${est.unknown} mies. bez danych – brak ksiąg w MiSK za ${est.missingYears.join(', ')}`
                : ''}
              . To górna granica – faktyczną liczbę sprawdź w eZUS.
            </p>
          )}
        </>
      )}
    </div>
  )
}

export function KeduDialog({
  row,
  month,
  onClose,
  onDone,
}: {
  row: Row
  month: string
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const [data, setData] = useState<KeduPreview | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [pesel, setPesel] = useState('')
  const [rate, setRate] = useState('')
  const [start, setStart] = useState('')
  const [startBusy, setStartBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [passing, setPassing] = useState<'draft' | 'send' | null>(null)

  const load = useCallback(
    async (c: string | null) => {
      try {
        const d = await api<KeduPreview>(
          `/api/office/zus/kedu?company_id=${row.id}&month=${month}${c ? `&title_code=${c}` : ''}`,
        )
        setData(d)
        setCode(d.input?.titleCode ?? d.employer?.titleCode ?? c)
        setPesel(p => p || d.owner_pesel || '')
        setStart(d.business_start ?? '')
        setRate(r => r || (d.accident_rate ? String(d.accident_rate).replace('.', ',') : ''))
      } catch (e) {
        toast.error((e as Error).message)
      }
    },
    [row.id, month],
  )
  useEffect(() => {
    load(null)
  }, [load])

  const saveSettings = async () => {
    setSaving(true)
    try {
      await api('/api/office/zus/kedu', {
        method: 'POST',
        body: JSON.stringify({
          company_id: row.id,
          owner_pesel: pesel,
          title_code: code,
          accident_rate: rate.trim() || null,
        }),
      })
      toast.success('Zapisano dane do pliku')
      await load(code)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  // wybrany kod zapamiętuje się od razu – przy kolejnym pliku będzie domyślny
  const chooseCode = async (v: string) => {
    try {
      await api('/api/office/zus/kedu', {
        method: 'POST',
        body: JSON.stringify({ action: 'title_code', company_id: row.id, title_code: v }),
      })
    } catch (e) {
      toast.error((e as Error).message)
    }
    await load(v)
  }

  const saveStart = async (lookup: boolean) => {
    if (!lookup && start === (data?.business_start ?? '')) return
    setStartBusy(true)
    try {
      const r = await api<{ business_start: string | null }>('/api/office/zus/kedu', {
        method: 'POST',
        body: JSON.stringify(
          lookup
            ? { action: 'business_start_lookup', company_id: row.id }
            : { action: 'business_start', company_id: row.id, value: start },
        ),
      })
      setStart(r.business_start ?? '')
      if (lookup) toast.success('Data rozpoczęcia pobrana z CEIDG')
      await load(code)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setStartBusy(false)
    }
  }

  const setPaysBenefits = async (value: boolean) => {
    try {
      await api('/api/office/zus/kedu', {
        method: 'POST',
        body: JSON.stringify({ action: 'pays_benefits', company_id: row.id, value }),
      })
      await load(code)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const passOn = async (send: boolean) => {
    setPassing(send ? 'send' : 'draft')
    try {
      const r = await api<{ amount: number }>('/api/office/zus/kedu', {
        method: 'POST',
        body: JSON.stringify({ action: 'obligation', company_id: row.id, month, title_code: code, send }),
      })
      toast.success(
        send
          ? `Kwota ${fmtAmount(r.amount)} zł wysłana klientowi`
          : `Kwota ${fmtAmount(r.amount)} zł zapisana w „Składki i podatki klientów”`,
      )
      await load(code)
      await onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPassing(null)
    }
  }

  const i = data?.input
  const t = data?.totals
  const line = (label: string, v: number | undefined) => (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{fmtAmount(v ?? 0)} zł</span>
    </div>
  )

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Plik KEDU ({data?.mode === 'employer' ? 'DRA i RCA' : 'DRA'}) – {row.name}
          </DialogTitle>
          <DialogDescription>
            {data?.mode === 'employer'
              ? `Deklaracja DRA i raporty RCA za ${monthLabelLower(month)} (pracownicy i zleceniobiorcy${data.is_jdg ? ' oraz właściciel' : ''})`
              : `Deklaracja DRA właściciela za ${monthLabelLower(month)}`}{' '}
            do importu w ePłatniku (eZUS → Dokumenty → „Import KEDU”) albo w Płatniku. Dokumenty trafią tam jako robocze
            – sprawdź je, podpisz i wyślij.
          </DialogDescription>
        </DialogHeader>
        {!data ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            {data.blockers.length > 0 && (
              <div className="space-y-1 rounded bg-red-50 p-2 text-red-800 dark:bg-red-500/15 dark:text-red-200">
                {data.blockers.map(b => (
                  <p key={b}>{b}</p>
                ))}
              </div>
            )}
            {data.warnings.map(w => (
              <p
                key={w}
                className="rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-100"
              >
                {w}
              </p>
            ))}
            {i && t && (
              <div className="space-y-1 rounded border p-3">
                {line(
                  `Podstawa składek społecznych (wypadkowa ${String(i.accidentRatePct).replace('.', ',')}%)`,
                  i.socialBase,
                )}
                {line('Emerytalna', i.emerytalna)}
                {line('Rentowa', i.rentowa)}
                {line('Chorobowa', i.chorobowa)}
                {line('Wypadkowa', i.wypadkowa)}
                {line('Fundusz Pracy i FS', i.fp)}
                {line(
                  `Zdrowotna (${HEALTH_FORM[i.health.form] ?? i.health.form}, podstawa ${fmtAmount(i.health.base)} zł)`,
                  i.health.amount,
                )}
                <div className="flex justify-between gap-3 border-t pt-1 font-medium">
                  <span>Do zapłaty (termin do {i.dueDay}.)</span>
                  <span className="tabular-nums">{fmtAmount(t.toPay)} zł</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Kwoty z ustawień ZUS właściciela i z księgi (KPiR / ewidencji) – zmienisz je w „KPiR i zaliczki PIT” →
                  ustawienia.
                </p>
                <p className="text-[11px] italic text-muted-foreground">
                  Wyliczone przez aplikację: składki od podstawy z ustawień, zdrowotna{' '}
                  {i.health.form === 'ryczalt'
                    ? 'wg progu przychodu od początku roku'
                    : 'od dochodu z poprzedniego miesiąca (minimum, gdy niższa)'}
                  , FP tylko przy podstawie co najmniej minimalnej.
                </p>
              </div>
            )}
            {data.employer && (
              <div className="space-y-2 rounded border p-3">
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {data.employer.persons.map((p, n) => (
                    <div
                      key={`${p.name}-${p.titleCode}-${n}`}
                      className="flex justify-between gap-3 border-b pb-1 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate">{p.name || '(bez nazwiska)'}</p>
                        <p className="text-xs text-muted-foreground">
                          {p.source} · kod {p.titleCode} · podstawa {fmtAmount(p.base)} zł
                        </p>
                        {!!p.computed?.length && (
                          <p className="text-[11px] italic text-muted-foreground">wyliczone: {p.computed.join(', ')}</p>
                        )}
                      </div>
                      <span className="shrink-0 tabular-nums">
                        {fmtAmount(p.insured + p.payer + p.health + p.funds)} zł
                      </span>
                    </div>
                  ))}
                </div>
                {line('Społeczne – część ubezpieczonych', data.employer.totals.socialInsured)}
                {line(
                  `Społeczne – część płatnika (wypadkowa ${String(data.employer.accidentRatePct).replace('.', ',')}%)`,
                  data.employer.totals.socialPayer,
                )}
                {line('Zdrowotna', data.employer.totals.health)}
                {line('Fundusz Pracy i FS', data.employer.totals.fp)}
                {line('FGŚP', data.employer.totals.fgsp)}
                {data.employer.totals.deduct > 0 &&
                  line('Minus zasiłki wypłacone przez płatnika (blok V)', -data.employer.totals.deduct)}
                <div className="flex justify-between gap-3 border-t pt-1 font-medium">
                  <span>
                    Do zapłaty za {data.employer.totals.persons}{' '}
                    {data.employer.totals.persons === 1 ? 'osobę' : 'osoby'} (termin do {data.employer.dueDay}.)
                  </span>
                  <span className="tabular-nums">{fmtAmount(data.employer.totals.toPay)} zł</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Osoby i kwoty z list płac (Kadry → Płace) i rachunków do umów zlecenia wystawionych w tym miesiącu.
                </p>
                {data.employer.rsa.length > 0 && (
                  <div className="space-y-1 border-t pt-2">
                    <p className="text-xs font-medium">
                      Raport RSA (zwolnienia lekarskie i przerwy z Kadry → Nieobecności)
                    </p>
                    {data.employer.rsa.map((r, n) => (
                      <div key={`${r.name}-${r.from}-${n}`} className="flex justify-between gap-3 text-xs">
                        <span className="min-w-0 truncate">
                          {r.name} · kod {r.code} · {fmtDate(r.from)}–{fmtDate(r.to)}
                          {r.days ? ` · ${r.days} dni` : ''}
                        </span>
                        <span className="shrink-0 tabular-nums">{r.amount ? `${fmtAmount(r.amount)} zł` : '–'}</span>
                      </div>
                    ))}
                  </div>
                )}
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox checked={data.employer.pays_benefits} onCheckedChange={v => setPaysBenefits(v === true)} />
                  Płatnik sam wypłaca zasiłki (ponad 20 osób zgłoszonych do ubezpieczenia chorobowego)
                </label>
                <p className="text-[11px] italic text-muted-foreground">
                  Wyliczone przez aplikację: składki od przychodu wg stawek ZUS (część pracownika i płatnika osobno),
                  zdrowotna 9% od przychodu po składkach, FP od podstawy co najmniej minimalnej, bez FP i FGŚP dla
                  kobiet 55+ i mężczyzn 60+ (wiek z PESEL), studenci do 26 lat pominięci. Wynagrodzenie chorobowe tylko
                  w zdrowotnej; zasiłki płacone przez płatnika wykazane w RSA w miesiącu wypłaty, płacone przez ZUS –
                  same okresy.
                </p>
              </div>
            )}
            {(t || data.employer) && data.blockers.length === 0 && (
              <div className="space-y-2 rounded border p-3">
                <p className="text-xs text-muted-foreground">
                  {data.obligation
                    ? `W „Składki i podatki klientów”: ${fmtAmount(data.obligation.amount)} zł${data.obligation.sent_at ? `, wysłane klientowi ${fmtDate(data.obligation.sent_at.slice(0, 10))}` : ' (szkic)'}.`
                    : 'Kwoty ZUS za ten miesiąc nie ma jeszcze w „Składki i podatki klientów”.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={!!passing} onClick={() => passOn(false)}>
                    {passing === 'draft' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz kwotę jako szkic
                  </Button>
                  <Button size="sm" disabled={!!passing} onClick={() => passOn(true)}>
                    {passing === 'send' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz i wyślij klientowi
                  </Button>
                </div>
                <p className="text-[11px] italic text-muted-foreground">
                  Kwota do zapłaty z tej deklaracji, termin {data.employer?.dueDay ?? i?.dueDay}. następnego miesiąca.
                  Klient dostaje ją jak inne podatki (powiadomienie, przelew dopasowany z wyciągu).
                </p>
              </div>
            )}
            {data.is_jdg &&
              data.code_advice &&
              (data.code_advice.change || data.code_advice.reason || data.code_advice.mzp) && (
                <div
                  className={`space-y-1 rounded p-2 text-xs ${data.code_advice.change ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100' : 'border text-muted-foreground'}`}
                >
                  {data.code_advice.change && <p className="font-medium">{data.code_advice.change}</p>}
                  {data.code_advice.reason && <p>{data.code_advice.reason}</p>}
                  {data.code_advice.mzp && (
                    <p>
                      {data.code_advice.mzp.note}
                      {data.code_advice.mzp.baseEstimate
                        ? ` Podstawa z księgi około ${fmtAmount(data.code_advice.mzp.baseEstimate)} zł.`
                        : ''}
                    </p>
                  )}
                  {data.code_advice.change && data.code_advice.expected && data.code_advice.expected !== code && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-1 h-7"
                      onClick={() => {
                        setCode(data.code_advice!.expected)
                        void chooseCode(data.code_advice!.expected!)
                      }}
                    >
                      Ustaw kod {data.code_advice.expected.slice(0, 2)} {data.code_advice.expected.slice(2)}
                    </Button>
                  )}
                </div>
              )}
            <div className="grid gap-2 sm:grid-cols-2">
              {data.is_jdg && (
                <div className="space-y-1">
                  <Label>Kod tytułu ubezpieczenia właściciela</Label>
                  <Select
                    value={code ?? undefined}
                    onValueChange={v => {
                      setCode(v)
                      void chooseCode(v)
                    }}
                  >
                    <SelectTrigger aria-label="Kod tytułu ubezpieczenia właściciela">
                      <SelectValue placeholder="Wybierz" />
                    </SelectTrigger>
                    <SelectContent>
                      {TITLE_CODES.map(c => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {data.is_jdg && (
                <div className="space-y-1">
                  <Label htmlFor="kedu-start">Data rozpoczęcia działalności</Label>
                  <div className="flex gap-1">
                    <Input
                      id="kedu-start"
                      type="date"
                      value={start}
                      disabled={startBusy}
                      onChange={e => setStart(e.target.value)}
                      onBlur={() => void saveStart(false)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 shrink-0"
                      disabled={startBusy}
                      onClick={() => void saveStart(true)}
                    >
                      {startBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Z CEIDG'}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Z niej aplikacja podpowiada kod: ulga na start, preferencyjny, potem Mały ZUS Plus albo pełny ZUS.
                  </p>
                </div>
              )}
              {data.is_jdg && (
                <div className="space-y-1">
                  <Label htmlFor="kedu-pesel">PESEL właściciela</Label>
                  <Input
                    id="kedu-pesel"
                    inputMode="numeric"
                    maxLength={11}
                    value={pesel}
                    onChange={e => setPesel(e.target.value.replace(/\D/g, ''))}
                  />
                  {data.owner_pesel && pesel === data.owner_pesel && data.owner_pesel_source && (
                    <p className="text-xs text-muted-foreground">PESEL {data.owner_pesel_source}</p>
                  )}
                </div>
              )}
              <div className="space-y-1">
                <Label htmlFor="kedu-rate">Stopa wypadkowa, %</Label>
                <Input
                  id="kedu-rate"
                  inputMode="decimal"
                  placeholder="1,67"
                  value={rate}
                  onChange={e => setRate(e.target.value.replace(/[^\d,.]/g, ''))}
                />
              </div>
            </div>
            {data.is_jdg && data.mzp && (
              <MzpSection companyId={row.id} month={month} mzp={data.mzp} onSaved={() => load(code)} />
            )}
            <Button variant="outline" size="sm" onClick={saveSettings} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapamiętaj dane dla tego klienta
            </Button>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            disabled={!data || data.blockers.length > 0}
            onClick={() =>
              window.open(
                `/hr/kedu?company_id=${row.id}&month=${month}${code ? `&title_code=${code}` : ''}`,
                '_blank',
                'noopener',
              )
            }
          >
            <Eye className="mr-2 h-4 w-4" /> Podgląd jak w Płatniku
          </Button>
          <Button
            disabled={!data || data.blockers.length > 0}
            onClick={async () => {
              // wpisany, a niezapamiętany PESEL właściciela zapisujemy przed pobraniem, żeby trafił do pliku
              if (data?.is_jdg && pesel.length === 11 && pesel !== (data.owner_pesel ?? '')) {
                try {
                  await api('/api/office/zus/kedu', {
                    method: 'POST',
                    body: JSON.stringify({
                      company_id: row.id,
                      owner_pesel: pesel,
                      title_code: code,
                      accident_rate: rate.trim() || null,
                    }),
                  })
                } catch (e) {
                  toast.error((e as Error).message)
                  return
                }
              }
              if (data?.is_jdg && code)
                await api('/api/office/zus/kedu', {
                  method: 'POST',
                  body: JSON.stringify({ action: 'title_code', company_id: row.id, title_code: code }),
                }).catch(() => null)
              window.location.href = `/api/office/zus/kedu?company_id=${row.id}&month=${month}&download=1${code ? `&title_code=${code}` : ''}`
              setTimeout(() => onDone(), 1500)
            }}
          >
            <FileCode2 className="mr-2 h-4 w-4" /> Pobierz plik KEDU
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
