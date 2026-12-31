'use client'

import { useLoadTicket } from '@/lib/use-current-load'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { JPK_PD_MARKERS, JPK_POZ_MARKERS } from '@/lib/gl/jpk-kr-markers'
import { missingSettings } from '@/lib/gl/jpk-kr-pd'

const selectCls = 'h-8 w-full rounded-md border border-input bg-transparent px-2 text-xs shadow-xs'

type Settings = Record<
  'tax_office_code' | 'voivodeship' | 'county' | 'commune' | 'street' | 'house_no' | 'flat_no' | 'city' | 'postal_code',
  string
>
interface Row {
  number: string
  name: string
  jpk_marker: string | null
  jpk_marker2: string | null
  jpk_pd: string | null
  poz: string
  poz2: string | null
  pd: string | null
}
interface Data {
  ready: boolean
  saved: boolean
  settings: Settings
  subject: { nip: string; name: string }
  missing: string[]
  accounts: Row[]
  canEdit: boolean
}

const FIELDS: [keyof Settings, string, string][] = [
  ['tax_office_code', 'Kod urzędu skarbowego', 'w-40'],
  ['voivodeship', 'Województwo', 'w-44'],
  ['county', 'Powiat', 'w-44'],
  ['commune', 'Gmina', 'w-44'],
  ['street', 'Ulica', 'w-56'],
  ['house_no', 'Nr domu', 'w-24'],
  ['flat_no', 'Nr lokalu', 'w-24'],
  ['postal_code', 'Kod pocztowy', 'w-28'],
  ['city', 'Miejscowość', 'w-44'],
]

const POZ_OPTIONS = Object.entries(JPK_POZ_MARKERS)
const PD_OPTIONS = Object.entries(JPK_PD_MARKERS)

export function JpkKrPdPanel({ companyId, year }: { companyId: string; year: number }) {
  const [data, setData] = useState<Data | null>(null)
  const [form, setForm] = useState<Settings | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  const ticket = useLoadTicket(`${companyId}|${year}`)
  useEffect(() => {
    setData(null)
    setForm(null)
  }, [companyId])
  const load = useCallback(async () => {
    const isCurrent = ticket(`${companyId}|${year}`)
    const res = await fetch(`/api/ksiegowosc/jpk-kr-pd?company_id=${companyId}&year=${year}`, { cache: 'no-store' })
    const json = await res.json()
    if (!isCurrent()) return
    if (!res.ok) return toast.error(json.error || 'Nie udało się wczytać')
    setData(json)
    setForm(json.settings)
  }, [companyId, year, ticket])
  useEffect(() => {
    load()
  }, [load])

  const post = async (payload: Record<string, unknown>, ok: string) => {
    setBusy(String(payload.action) + (payload.number ?? ''))
    try {
      const res = await fetch('/api/ksiegowosc/jpk-kr-pd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, ...payload }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const download = async (purpose: 1 | 2) => {
    setBusy('xml')
    try {
      const res = await fetch(
        `/api/ksiegowosc/jpk-kr-pd?company_id=${companyId}&year=${year}&format=xml&purpose=${purpose}&settings=${encodeURIComponent(JSON.stringify(form))}`,
        { cache: 'no-store' },
      )
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie udało się utworzyć pliku')
      const warnings = decodeURIComponent(res.headers.get('X-Jpk-Warnings') ?? '')
      const [entries, lines, accounts] = (res.headers.get('X-Jpk-Summary') ?? '').split(';')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download =
        /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `JPK_KR_PD-${year}.xml`
      a.click()
      URL.revokeObjectURL(url)
      toast.success(`Pobrano JPK_KR_PD: ${entries} dowodów, ${lines} zapisów, ${accounts} kont`)
      for (const w of warnings.split(' | ').filter(Boolean)) toast.warning(w, { duration: 10000 })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return (data?.accounts ?? []).filter(
      a => !q || a.number.toLowerCase().includes(q) || a.name.toLowerCase().includes(q),
    )
  }, [data, filter])

  const formMissing = data && form ? missingSettings(form, data.subject) : []
  if (!data || !form)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
        Wczytywanie…
      </p>
    )
  const edit = data.canEdit && data.ready

  return (
    <div className="space-y-4">
      {!data.ready && (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/20">
          <CardContent className="flex items-center gap-2 p-4 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Plik możesz już pobrać: wpisz dane
            poniżej i kliknij „Pobierz JPK_KR_PD” (znaczniki domyślne). Żeby zapamiętać dane i zmieniać znaczniki kont,
            uruchom skrypt SQL 152-jpk-kr-pd.sql.
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">JPK_KR_PD za {year}</CardTitle>
          <CardDescription>
            Księgi rachunkowe do CIT-8: dziennik z zapisami, zestawienie obrotów i sald ze znacznikami kont, kontrahenci
            i rozliczenie podatku (RPD). Plik powstaje z zaksięgowanych dowodów (bez bufora) i jest zgodny ze schematem
            MF JPK_KR_PD(1). Wysyłasz go razem z CIT-8, np. przez Klienta JPK.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            {FIELDS.map(([k, label, w]) => (
              <div key={k} className={w}>
                <Label className="text-xs">{label}</Label>
                <Input
                  aria-label={label}
                  value={form[k] ?? ''}
                  disabled={!data.canEdit}
                  onChange={e => setForm({ ...form, [k]: e.target.value })}
                />
              </div>
            ))}
            {data.canEdit && (
              <Button
                variant="outline"
                onClick={() => post({ action: 'settings', settings: form }, 'Zapisano dane do JPK')}
                disabled={!data.ready || busy === 'settings'}
              >
                Zapisz dane
              </Button>
            )}
          </div>
          {formMissing.length > 0 && (
            <p className="flex items-center gap-2 text-sm text-amber-700">
              <AlertTriangle className="h-4 w-4" /> Brakuje: {formMissing.join(', ')}.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => download(1)} disabled={busy === 'xml' || formMissing.length > 0}>
              {busy === 'xml' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}{' '}
              Pobierz JPK_KR_PD
            </Button>
            <Button variant="outline" onClick={() => download(2)} disabled={busy === 'xml' || formMissing.length > 0}>
              Pobierz korektę
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            RPD: K_4 to konta oznaczone jako NKUP i korekty NKUP, K_2 konta NPNP i korekty NPNP, K_6 korekty „dodatkowe
            KUP”, K_7 korekty „dodatkowe przychody” (zakładka CIT). Numer KSeF (D_12) bierzemy z faktur sprzedaży.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Znaczniki kont</CardTitle>
          <CardDescription>
            Każde konto dostaje znacznik pozycji bilansu lub RZiS ze słownika MF (S_12_1, dla kont rozrachunkowych także
            drugi, S_12_2) i ewentualnie znacznik podatkowy PD (S_12_3). Domyślne wynikają z planu kont; zmień je tylko,
            gdy konto znaczy coś innego. Analityka dziedziczy znaczniki konta syntetycznego.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Input
            placeholder="Szukaj konta"
            value={filter}
            onChange={e => setFilter(e.target.value)}
            className="max-w-xs"
          />
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-1 pr-2">Konto</th>
                  <th className="pr-2">Znacznik (S_12_1)</th>
                  <th className="pr-2">Drugi znacznik (S_12_2)</th>
                  <th>Podatkowy (S_12_3)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(a => (
                  <tr key={a.number} className="border-t align-top">
                    <td className="py-1 pr-2">
                      <span className="font-mono">{a.number}</span>{' '}
                      <span className="text-muted-foreground">{a.name}</span>
                    </td>
                    {(['jpk_marker', 'jpk_marker2', 'jpk_pd'] as const).map(k => {
                      const current = k === 'jpk_marker' ? a.poz : k === 'jpk_marker2' ? a.poz2 : a.pd
                      const options = k === 'jpk_pd' ? PD_OPTIONS : POZ_OPTIONS
                      return (
                        <td key={k} className="py-1 pr-2">
                          <select
                            className={`${selectCls} ${a[k] ? 'border-amber-500' : ''}`}
                            disabled={!edit || busy === 'marker' + a.number}
                            value={a[k] ?? ''}
                            title={
                              current
                                ? `${current}: ${(k === 'jpk_pd' ? JPK_PD_MARKERS : JPK_POZ_MARKERS)[current] ?? ''}`
                                : ''
                            }
                            onChange={e =>
                              post(
                                {
                                  action: 'marker',
                                  number: a.number,
                                  jpk_marker: a.jpk_marker,
                                  jpk_marker2: a.jpk_marker2,
                                  jpk_pd: a.jpk_pd,
                                  [k]: e.target.value || null,
                                },
                                'Zapisano znacznik',
                              )
                            }
                          >
                            <option value="">{current ? `domyślny: ${current}` : 'brak'}</option>
                            {options.map(([code, label]) => (
                              <option key={code} value={code}>
                                {code} – {label}
                              </option>
                            ))}
                          </select>
                        </td>
                      )
                    })}
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td className="py-2 text-muted-foreground">
                      Brak kont. Załóż plan kont w module Pełna księgowość.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
