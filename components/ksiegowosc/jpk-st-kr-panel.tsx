'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CalendarClock, Download, FileUp, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SendToMfDialog } from '@/components/mf/send-to-mf-dialog'
import type { JpkStRow } from '@/lib/gl/jpk-st-kr'
import { ST_KR_EXEMPTION } from '@/lib/gl/jpk-deadline'

interface JpkFileRow {
  id: string
  kind: 'kr_pd' | 'st_kr'
  year: number
  purpose: number
  file_name: string
  warnings: string[] | null
  created_at: string
}
interface Data {
  missing: string[]
  rows: JpkStRow[]
  warnings: string[]
  previewError: string | null
  deadline: { due: string; days: number; note: string | null; stKrExempt?: boolean }
  filesReady: boolean
  files: JpkFileRow[]
  canEdit: boolean
}

const pln = (v: number) =>
  v ? v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''
const KIND = { kr_pd: 'JPK_KR_PD', st_kr: 'JPK_ST_KR' } as const

/** Zakładka „JPK_ST_KR i wysyłka”: ewidencja środków trwałych do pliku, pobranie, przygotowanie i wysyłka JPK_KR_PD / JPK_ST_KR do MF z UPO, termin. */
export function JpkStKrPanel({
  companyId,
  year,
  nip,
  onGoToJpk,
}: {
  companyId: string
  year: number
  nip?: string
  onGoToJpk?: () => void
}) {
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setData(null)
    try {
      const res = await fetch(`/api/ksiegowosc/jpk-st-kr?company_id=${companyId}&year=${year}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
      setData(json)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [companyId, year])
  useEffect(() => {
    load()
  }, [load])

  const download = async (purpose: 1 | 2) => {
    setBusy('xml')
    try {
      const res = await fetch(
        `/api/ksiegowosc/jpk-st-kr?company_id=${companyId}&year=${year}&format=xml&purpose=${purpose}`,
        { cache: 'no-store' },
      )
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie udało się utworzyć pliku')
      const blob = await res.blob()
      const name =
        /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `JPK_ST_KR-${year}.xml`
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = name
      a.click()
      URL.revokeObjectURL(a.href)
      toast.success('Plik JPK_ST_KR pobrany')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const prepare = async (kind: 'kr_pd' | 'st_kr', purpose: 1 | 2) => {
    setBusy(kind)
    try {
      const res = await fetch('/api/ksiegowosc/jpk-st-kr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, action: 'prepare', kind, year, purpose }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(`${KIND[kind]} przygotowany. Kliknij ikonę wysyłki przy pliku.`)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!data)
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  const t = data.rows.reduce(
    (a, r) => ({
      ty: a.ty + r.taxYear,
      tt: a.tt + r.taxTotal,
      by: a.by + r.bookYear,
      bt: a.bt + r.bookTotal,
      n: a.n + r.nkup,
    }),
    { ty: 0, tt: 0, by: 0, bt: 0, n: 0 },
  )
  const late = data.deadline.days < 0
  const soon = !late && data.deadline.days <= 30

  return (
    <div className="space-y-4">
      <Card className={late ? 'border-destructive/50' : soon ? 'border-amber-500/50' : ''}>
        <CardContent className="flex flex-wrap items-start gap-3 p-4 text-sm">
          <CalendarClock
            className={`mt-0.5 h-5 w-5 ${late ? 'text-destructive' : soon ? 'text-amber-700 dark:text-amber-400' : 'text-primary'}`}
          />
          <div className="flex-1">
            <div className="font-medium">
              Termin {data.deadline.stKrExempt ? 'JPK_KR_PD' : 'JPK_KR_PD i JPK_ST_KR'} za {year}:{' '}
              {new Date(data.deadline.due).toLocaleDateString(APP_LOCALE)}{' '}
              {late ? `(minął ${-data.deadline.days} dni temu)` : `(za ${data.deadline.days} dni)`}
            </div>
            <div className="text-xs text-muted-foreground">
              Do końca 7. miesiąca po zakończeniu roku podatkowego
              {data.deadline.stKrExempt ? ' (JPK_ST_KR za ten rok – zwolnienie, niżej).' : ', oba pliki razem.'}{' '}
              {data.deadline.note}
            </div>
          </div>
        </CardContent>
      </Card>

      {data.missing.length > 0 && (
        <Card className="border-amber-500/40">
          <CardContent className="flex flex-wrap items-center gap-2 p-4 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Brakuje danych firmy:{' '}
            {data.missing.join(', ')}. Uzupełnij je w zakładce{' '}
            {onGoToJpk ? (
              <button type="button" className="underline" onClick={onGoToJpk}>
                JPK_KR_PD
              </button>
            ) : (
              'JPK_KR_PD'
            )}{' '}
            (te same dane trafiają do obu plików).
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">JPK_ST_KR: ewidencja środków trwałych i WNiP {year}</CardTitle>
          <CardDescription>
            Środki trwałe i WNiP z zakładki „Środki trwałe i wyposażenie” (bez wyposażenia): plan podatkowy (E_9–E_20) i
            bilansowy (E_21–E_27), wykreślenia (E_28–E_31).
          </CardDescription>
          {data.deadline.stKrExempt && <p className="text-xs text-amber-700">{ST_KR_EXEMPTION}</p>}
        </CardHeader>
        <CardContent className="space-y-3 p-0">
          {data.previewError && <p className="px-6 text-sm text-muted-foreground">{data.previewError}</p>}
          {data.rows.length > 0 && (
            <div className="overflow-x-auto">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Nr inw.</TableHead>
                    <TableHead>Nazwa</TableHead>
                    <TableHead className="text-right">Odpisy podatkowe {year}</TableHead>
                    <TableHead className="text-right">Podatkowe narastająco</TableHead>
                    <TableHead className="text-right">W tym NKUP</TableHead>
                    <TableHead className="text-right">Odpisy bilansowe {year}</TableHead>
                    <TableHead className="text-right">Bilansowe narastająco</TableHead>
                    <TableHead>Wykreślony</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rows.map(r => (
                    <TableRow key={r.id}>
                      <TableCell>{r.inventory}</TableCell>
                      <TableCell>{r.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.taxYear)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.taxTotal)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.nkup)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.bookYear)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.bookTotal)}</TableCell>
                      <TableCell>{r.disposed}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell colSpan={2}>Razem ({data.rows.length})</TableCell>
                    {[t.ty, t.tt, t.n, t.by, t.bt].map((v, i) => (
                      <TableCell key={i} className="text-right tabular-nums">
                        {pln(v)}
                      </TableCell>
                    ))}
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
          {data.warnings.length > 0 && (
            <ul className="space-y-1 px-6 text-xs text-amber-700 dark:text-amber-400">
              {data.warnings.map(w => (
                <li key={w} className="flex gap-1">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2 px-6 pb-6">
            <Button onClick={() => download(1)} disabled={!!busy || data.missing.length > 0 || !data.rows.length}>
              {busy === 'xml' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}{' '}
              Pobierz JPK_ST_KR
            </Button>
            <Button
              variant="outline"
              onClick={() => download(2)}
              disabled={!!busy || data.missing.length > 0 || !data.rows.length}
            >
              Pobierz korektę
            </Button>
            <Button variant="ghost" size="icon" onClick={load} title="Odśwież">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Wysyłka do MF z UPO</CardTitle>
          <CardDescription>
            Przygotuj plik (zapisuje się jego wersja z tej chwili), potem kliknij ikonę wysyłki. Spółka podpisuje
            metadane podpisem kwalifikowanym albo zaufanym osoby reprezentującej: pobierz plik metadanych, podpisz,
            wgraj podpisany. Po wysyłce przycisk sprawdzania statusu pobiera UPO.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!data.filesReady ? (
            <p className="text-sm text-muted-foreground">
              Wysyłka zacznie działać po uruchomieniu skryptu SQL 188-amortyzacja-bilansowa.sql. Pliki możesz już
              pobrać.
            </p>
          ) : (
            <>
              {data.canEdit && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => prepare('kr_pd', 1)}
                    disabled={!!busy || data.missing.length > 0}
                  >
                    {busy === 'kr_pd' ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <FileUp className="mr-2 h-4 w-4" />
                    )}{' '}
                    Przygotuj JPK_KR_PD do wysyłki
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => prepare('st_kr', 1)}
                    disabled={!!busy || data.missing.length > 0 || !data.rows.length}
                  >
                    {busy === 'st_kr' ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <FileUp className="mr-2 h-4 w-4" />
                    )}{' '}
                    Przygotuj JPK_ST_KR do wysyłki
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => prepare('kr_pd', 2)}
                    disabled={!!busy || data.missing.length > 0}
                  >
                    Korekta JPK_KR_PD
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => prepare('st_kr', 2)}
                    disabled={!!busy || data.missing.length > 0 || !data.rows.length}
                  >
                    Korekta JPK_ST_KR
                  </Button>
                </div>
              )}
              {data.files.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nie ma jeszcze przygotowanych plików za {year}.</p>
              ) : (
                <Table className="text-sm">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Plik</TableHead>
                      <TableHead>Przygotowany</TableHead>
                      <TableHead>Uwagi</TableHead>
                      <TableHead className="text-right">Wysyłka</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.files.map(f => (
                      <TableRow key={f.id}>
                        <TableCell>
                          <div className="font-medium">
                            {KIND[f.kind]} {f.purpose === 2 && <Badge variant="outline">korekta</Badge>}
                          </div>
                          <div className="text-xs text-muted-foreground">{f.file_name}</div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs">
                          {new Date(f.created_at).toLocaleString(APP_LOCALE)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {f.warnings?.length ? `${f.warnings.length} ostrzeżeń` : ''}
                        </TableCell>
                        <TableCell className="text-right">
                          <SendToMfDialog
                            companyId={companyId}
                            source={`jpk_${f.kind}`}
                            sourceId={f.id}
                            title={`${KIND[f.kind]} ${f.year}${f.purpose === 2 ? ' (korekta)' : ''}`}
                            owner={{ nip }}
                            defaultMethod="signature"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
