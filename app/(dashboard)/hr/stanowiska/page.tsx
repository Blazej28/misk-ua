'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RecordLoading } from '@/components/ui/record-loading'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import {
  GAP_THRESHOLD,
  VALUATION_CRITERIA,
  score,
  type CriterionKey,
  type payGapReport,
} from '@/lib/hr/pay-transparency'

interface Valuation {
  id: string
  position: string
  skills: number
  effort: number
  responsibility: number
  conditions: number
  pay_from: number | null
  pay_to: number | null
  notes: string | null
}
interface Data {
  valuations: Valuation[]
  positions: string[]
  report: ReturnType<typeof payGapReport>
  employees: number
  missing: boolean
}

const EMPTY = {
  position: '',
  skills: 3,
  effort: 3,
  responsibility: 3,
  conditions: 3,
  pay_from: '',
  pay_to: '',
  notes: '',
}
const zl = (n: number | null | undefined) =>
  n ? `${Number(n).toLocaleString(APP_LOCALE, { maximumFractionDigits: 0 })} грн` : '–'
const pct = (n: number | null) => (n === null ? '–' : `${n.toLocaleString(APP_LOCALE, { maximumFractionDigits: 1 })}%`)

export default function JobValuationPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [data, setData] = useState<Data | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    if (!companyId) return
    api<Data>(`/api/hr/pay-transparency?companyId=${companyId}`)
      .then(setData)
      .catch(e => {
        setLoadError((e as Error).message)
        toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(load, [load])

  const save = async () => {
    if (!companyId) return
    setBusy(true)
    try {
      await api('/api/hr/pay-transparency', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...form }),
      })
      toast.success('Zapisano wartościowanie stanowiska')
      setForm(EMPTY)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    if (!companyId) return
    await api(`/api/hr/pay-transparency?companyId=${companyId}&id=${id}`, { method: 'DELETE' }).catch(e =>
      toast.error((e as Error).message),
    )
    load()
  }

  if (!companyId) return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę.</p>
  if (!data) return <RecordLoading error={loadError} />
  const r = data.report
  const points = score(form as unknown as Record<CriterionKey, number>)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Stanowiska i jawność wynagrodzeń</h1>
        <p className="text-sm text-muted-foreground">
          Przygotowanie do jawności płac (dyrektywa UE 2023/970, polska ustawa – od 2027 r.): wartościowanie stanowisk,
          widełki dla kandydatów i luka płacowa kobiet i mężczyzn.
        </p>
      </div>
      {data.missing && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          Zapisywanie wartościowania czeka na uruchomienie skryptu bazy 160. Analiza luki płacowej działa już teraz.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Luka płacowa</CardTitle>
          <CardDescription>
            Z aktywnych umów o pracę ({data.employees}): pensja zasadnicza przeliczona na pełny etat, płeć z numeru
            PESEL. Luka = (średnia mężczyzn − średnia kobiet) / średnia mężczyzn.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="flex flex-wrap gap-6">
            <div>
              <p className="text-xs text-muted-foreground">Luka średnia</p>
              <p className="text-xl font-semibold">{pct(r.overall.mean)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Luka medianowa</p>
              <p className="text-xl font-semibold">{pct(r.overall.median)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Kobiety / mężczyźni</p>
              <p className="text-xl font-semibold">
                {r.overall.women} / {r.overall.men}
              </p>
            </div>
          </div>
          {r.unknownGender > 0 && (
            <p className="text-xs text-muted-foreground">
              Bez PESEL (płeć nieznana): {r.unknownGender} os. – nie liczone do luki.
            </p>
          )}
          {r.byValue.some(g => g.alert) && (
            <p className="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-2 text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />W grupie pracy o tej samej wartości luka wynosi co
              najmniej {GAP_THRESHOLD}%. Jeśli nie ma obiektywnego uzasadnienia (np. staż, wyniki), dyrektywa wymaga
              wspólnej oceny wynagrodzeń z przedstawicielami pracowników.
            </p>
          )}
          {r.byValue.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Praca o tej samej wartości</TableHead>
                  <TableHead className="text-right">Kobiety</TableHead>
                  <TableHead className="text-right">Mężczyźni</TableHead>
                  <TableHead className="text-right">Luka</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.byValue.map(g => (
                  <TableRow key={g.group}>
                    <TableCell>
                      Kategoria {g.group}: {g.positions.join(', ')}
                    </TableCell>
                    <TableCell className="text-right">{g.women ? `${g.women} · ${zl(g.avgWomen)}` : '–'}</TableCell>
                    <TableCell className="text-right">{g.men ? `${g.men} · ${zl(g.avgMen)}` : '–'}</TableCell>
                    <TableCell className="text-right">
                      {g.alert ? <Badge variant="destructive">{pct(g.mean)}</Badge> : pct(g.mean)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Stanowisko</TableHead>
                <TableHead className="text-right">Punkty</TableHead>
                <TableHead className="text-right">Kobiety</TableHead>
                <TableHead className="text-right">Mężczyźni</TableHead>
                <TableHead className="text-right">Luka</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.byPosition.map(p => (
                <TableRow key={p.position}>
                  <TableCell>
                    {p.position}
                    {p.outsideRange > 0 && (
                      <span className="ml-2 text-xs text-amber-700">poza widełkami: {p.outsideRange}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{p.points ?? 'brak'}</TableCell>
                  <TableCell className="text-right">{p.women ? `${p.women} · ${zl(p.avgWomen)}` : '–'}</TableCell>
                  <TableCell className="text-right">{p.men ? `${p.men} · ${zl(p.avgMen)}` : '–'}</TableCell>
                  <TableCell className="text-right">{pct(p.mean)}</TableCell>
                </TableRow>
              ))}
              {!r.byPosition.length && (
                <TableRow>
                  <TableCell colSpan={5} className="text-muted-foreground">
                    Brak aktywnych umów o pracę z pensją. Uzupełnij stanowisko w kartotece pracownika i umowę w Kadrach.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Wartościowanie stanowiska</CardTitle>
          <CardDescription>
            Oceń każde kryterium od 1 do 5. Stanowiska z podobną sumą punktów to praca o tej samej wartości – tam
            porównuje się płace kobiet i mężczyzn. Widełki pokażesz kandydatom w ogłoszeniu.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-1">
              <Label>Stanowisko</Label>
              <Input
                aria-label="Stanowisko"
                list="job-positions"
                value={form.position}
                onChange={e => setForm({ ...form, position: e.target.value })}
                placeholder="np. Specjalista ds. kadr"
              />
              <datalist id="job-positions">
                {data.positions.map(p => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              {data.report.notValued.length > 0 && (
                <p className="text-xs text-muted-foreground">Bez oceny: {data.report.notValued.join(', ')}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label>Widełki od (грн brutto)</Label>
              <Input
                aria-label="Widełki od (грн brutto)"
                inputMode="decimal"
                value={form.pay_from}
                onChange={e => setForm({ ...form, pay_from: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Widełki do (грн brutto)</Label>
              <Input
                aria-label="Widełki do (грн brutto)"
                inputMode="decimal"
                value={form.pay_to}
                onChange={e => setForm({ ...form, pay_to: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {VALUATION_CRITERIA.map(c => (
              <div key={c.key} className="space-y-1">
                <Label>{c.label}</Label>
                <Select value={String(form[c.key])} onValueChange={v => setForm({ ...form, [c.key]: Number(v) })}>
                  <SelectTrigger aria-label={c.label}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 4, 5].map(n => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">{c.hint}</p>
              </div>
            ))}
          </div>
          <Input
            placeholder="Uwagi (np. uzasadnienie różnic w płacy)"
            value={form.notes}
            onChange={e => setForm({ ...form, notes: e.target.value })}
          />
          <div className="flex items-center gap-3">
            <Button disabled={busy || !form.position.trim()} onClick={save}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz stanowisko
            </Button>
            <span className="text-muted-foreground">Suma: {points} pkt</span>
          </div>
          {data.valuations.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Stanowisko</TableHead>
                  {VALUATION_CRITERIA.map(c => (
                    <TableHead key={c.key} className="text-right">
                      {c.label}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Suma</TableHead>
                  <TableHead>Widełki</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.valuations.map(v => (
                  <TableRow key={v.id}>
                    <TableCell>{v.position}</TableCell>
                    {VALUATION_CRITERIA.map(c => (
                      <TableCell key={c.key} className="text-right">
                        {v[c.key]}
                      </TableCell>
                    ))}
                    <TableCell className="text-right font-medium">{score(v)}</TableCell>
                    <TableCell>
                      {zl(v.pay_from)} – {zl(v.pay_to)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Edytuj"
                        onClick={() =>
                          setForm({
                            ...EMPTY,
                            ...v,
                            pay_from: v.pay_from ? String(v.pay_from) : '',
                            pay_to: v.pay_to ? String(v.pay_to) : '',
                            notes: v.notes ?? '',
                          })
                        }
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" aria-label="Usuń" onClick={() => remove(v.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
