'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, PlayCircle, Scale, Search, Sparkles, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import { APP_LOCALE } from '@/lib/country'
import { api } from '@/lib/http/client'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { TaxFormAnalysisDialog } from '@/components/company/tax-form-analysis'
import { ReviewBadge } from '@/components/company/tax-form-review-history'
import { COMPANY_TAX_FORM_SHORT, normalizeTaxForm } from '@/lib/tax-forms'
import { MIN_SAVINGS, OPEN_STATUSES, type ReviewRow } from '@/lib/tax-form-review/core'
import { ClientsPageTabs } from '@/components/nav/page-tabs'

interface CompanyRow {
  id: string
  name: string
  nip: string | null
  tax_form: string | null
  latest: ReviewRow | null
}
interface Overview {
  ready: boolean
  notReady: string | null
  companies: CompanyRow[]
  resolved: ReviewRow[]
  stats: {
    recommended: number
    waiting: number
    hits: number
    other: number
    hitSavings: number
    waitingSavings: number
  }
}
interface BulkResult {
  total: number
  skippedRecent: number
  checked: number
  changes: number
  failed: number
  remaining: number
}

const zl = (n: number | null | undefined) => `${Math.round(Number(n ?? 0)).toLocaleString(APP_LOCALE)} zł`
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(APP_LOCALE) : '–')

/**
 * Panel biura → „Przegląd form opodatkowania”: MiSKa sprawdza, czy klienci mają najkorzystniejszą formę
 * opodatkowania, i zapisuje rekomendacje w historii. Gdy klient zmieni formę, widać, czy MiSKa miała rację.
 */
export default function TaxFormReviewPage() {
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [onlyChanges, setOnlyChanges] = useState(false)
  const [details, setDetails] = useState<CompanyRow | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>('/api/tax-form-review'))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się wczytać')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const runAll = async () => {
    setRunning(true)
    let checked = 0
    let changes = 0
    try {
      // serwer liczy partiami (limit czasu); klikamy dalej, dopóki zostają niesprawdzeni klienci
      for (let round = 0; round < 10; round++) {
        setProgress(`Sprawdzam klientów… (sprawdzono ${checked})`)
        const r = await api<BulkResult>('/api/tax-form-review/wszyscy', { method: 'POST' })
        checked += r.checked
        changes += r.changes
        if (!r.remaining || !r.checked) break
      }
      toast.success(
        checked
          ? `Sprawdzono klientów: ${checked}. Propozycja zmiany formy: ${changes}.`
          : 'Wszyscy klienci byli sprawdzeni w ostatnich 7 dniach.',
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się sprawdzić klientów')
    } finally {
      setRunning(false)
      setProgress(null)
      void load()
    }
  }

  const mark = async (r: ReviewRow, status: 'przekazana' | 'odrzucona' | 'nowa') => {
    let note: string | null = null
    if (status === 'odrzucona') note = window.prompt('Dlaczego klient nie chce zmiany? (opcjonalnie)') ?? null
    try {
      await api('/api/tax-form-review', {
        method: 'PATCH',
        body: JSON.stringify({ id: r.id, companyId: r.company_id, status, note }),
      })
      void load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    }
  }

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (data?.companies ?? [])
      .filter(c => !t || c.name.toLowerCase().includes(t) || (c.nip ?? '').includes(t))
      .filter(c => !onlyChanges || (c.latest?.verdict === 'zmiana' && OPEN_STATUSES.includes(c.latest.status)))
      .sort(
        (a, b) =>
          Number(b.latest?.verdict === 'zmiana' ? b.latest.savings : -1) -
          Number(a.latest?.verdict === 'zmiana' ? a.latest.savings : -1),
      )
  }, [data, q, onlyChanges])

  if (loading)
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Wczytuję…
      </div>
    )

  const s = data?.stats
  return (
    <div className="space-y-6">
      <ClientsPageTabs />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Scale className="h-6 w-6" /> Przegląd form opodatkowania
          </h1>
          <p className="text-sm text-muted-foreground">
            MiSKa liczy, czy klienci mają najkorzystniejszą formę (dane z księgi z ostatnich 12 miesięcy) i zapisuje
            rekomendacje w historii. Nic nie zmienia sama – decyzję podejmujesz Ty z klientem.
          </p>
        </div>
        <Button onClick={() => void runAll()} disabled={running || !data?.ready}>
          {running ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlayCircle className="mr-2 h-4 w-4" />}
          {progress ?? 'Sprawdź wszystkich klientów'}
        </Button>
      </div>

      {data?.notReady && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">{data.notReady}</p>
      )}

      {s && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Propozycje zmiany czekają</p>
              <p className="text-2xl font-semibold">{s.waiting}</p>
              <p className="text-xs text-muted-foreground">razem ok. {zl(s.waitingSavings)} rocznie</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Trophy className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" /> MiSKa trafiła
              </p>
              <p className="text-2xl font-semibold text-emerald-700">{s.hits}</p>
              <p className="text-xs text-muted-foreground">klienci zmienili formę zgodnie z MiSKą</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Oszczędność klientów po zmianie</p>
              <p className="text-2xl font-semibold">{zl(s.hitSavings)}</p>
              <p className="text-xs text-muted-foreground">rocznie, wg wyliczeń z dnia rekomendacji</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Klient wybrał inną formę</p>
              <p className="text-2xl font-semibold">{s.other}</p>
              <p className="text-xs text-muted-foreground">z {s.recommended} propozycji zmiany</p>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Klienci</CardTitle>
          <CardDescription>
            Propozycja zmiany pojawia się, gdy inna forma daje co najmniej {zl(MIN_SAVINGS)} rocznie mniej podatku i
            składki zdrowotnej. „Szczegóły” otwiera wyliczenie, analizę AI i historię klienta.
          </CardDescription>
          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
            <div className="relative sm:w-72">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder="Szukaj klienta lub NIP"
                className="pl-8"
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch id="only-changes" checked={onlyChanges} onCheckedChange={setOnlyChanges} />
              <Label htmlFor="only-changes" className="text-sm">
                Tylko z propozycją zmiany
              </Label>
            </div>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-left font-medium">Klient</th>
                <th className="p-2 text-left font-medium">Obecna forma</th>
                <th className="p-2 text-left font-medium">MiSKa proponuje</th>
                <th className="p-2 text-right font-medium">Oszczędność / rok</th>
                <th className="p-2 text-left font-medium">Sprawdzono</th>
                <th className="p-2 text-left font-medium">Status</th>
                <th className="p-2 text-right font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(c => {
                const r = c.latest
                const open = r && r.verdict === 'zmiana' && OPEN_STATUSES.includes(r.status)
                return (
                  <tr key={c.id} className="border-t align-top">
                    <td className="p-2">
                      <div className="font-medium">{c.name}</div>
                      {c.nip && <div className="text-xs text-muted-foreground">NIP {c.nip}</div>}
                    </td>
                    <td className="p-2">{COMPANY_TAX_FORM_SHORT[normalizeTaxForm(c.tax_form)]}</td>
                    <td className="p-2">
                      {r ? (r.verdict === 'zmiana' || r.verdict === 'brak_formy' ? r.recommended_label : '–') : '–'}
                    </td>
                    <td className="p-2 text-right tabular-nums">{r?.verdict === 'zmiana' ? zl(r.savings) : '–'}</td>
                    <td className="p-2">{day(r?.created_at ?? null)}</td>
                    <td className="p-2">
                      {r ? (
                        <ReviewBadge r={r} />
                      ) : (
                        <span className="text-xs text-muted-foreground">Nie sprawdzono</span>
                      )}
                    </td>
                    <td className="p-2 text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button size="sm" variant="outline" onClick={() => setDetails(c)}>
                          <Sparkles className="mr-1 h-3.5 w-3.5" /> Szczegóły
                        </Button>
                        {open && r.status !== 'przekazana' && (
                          <Button size="sm" variant="ghost" onClick={() => void mark(r, 'przekazana')}>
                            Przekazane klientowi
                          </Button>
                        )}
                        {open && r.status !== 'odrzucona' && (
                          <Button size="sm" variant="ghost" onClick={() => void mark(r, 'odrzucona')}>
                            Klient nie chce
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-muted-foreground">
                    Brak klientów do pokazania.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {!!data?.resolved.length && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Historia: klienci, którzy zmienili formę</CardTitle>
            <CardDescription>Kiedy MiSKa coś zaproponowała i co klient potem wybrał.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.resolved.map(r => {
              const name = data.companies.find(c => c.id === r.company_id)?.name ?? 'Klient'
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
                  <ReviewBadge r={r} />
                  <span className="font-medium">{name}</span>
                  <span className="text-muted-foreground">
                    {day(r.created_at)}: MiSKa{' '}
                    {r.verdict === 'zmiana'
                      ? `proponowała ${r.recommended_label} (ok. ${zl(r.savings)} rocznie)`
                      : 'nie proponowała zmiany'}
                    {' → '}
                    {day(r.changed_at)}: klient przeszedł na {COMPANY_TAX_FORM_SHORT[normalizeTaxForm(r.changed_to)]}
                  </span>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      <TaxFormAnalysisDialog
        companyId={details?.id ?? null}
        companyName={details?.name}
        open={!!details}
        onOpenChange={o => {
          if (!o) {
            setDetails(null)
            void load()
          }
        }}
      />
    </div>
  )
}
