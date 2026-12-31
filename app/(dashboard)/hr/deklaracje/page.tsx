'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, FileStack, Printer, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { PayerYear, Pit11 } from '@/lib/payer/declarations'
import { InfoTip } from '@/components/personal/info-tip'
import { SendToMfDialog } from '@/components/mf/send-to-mf-dialog'

const MONTHS = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
]
const pln = (v: number) => (v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function Pit11Card({
  p,
  year,
  company,
  companyId,
  taxOffice,
}: {
  p: Pit11
  year: number
  company: string
  companyId: string
  taxOffice?: string | null
}) {
  const rows: [string, Pit11['employment']][] = [
    ['Stosunek pracy (umowa o pracę)', p.employment],
    ['Działalność wykonywana osobiście (zlecenie, dzieło)', p.civil],
  ]
  return (
    <Card className="break-inside-avoid">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-base">
            PIT-11 za {year}: {p.person.name}
          </CardTitle>
          {(p.employment.revenue > 0 || p.civil.revenue > 0) && (
            <div className="print:hidden">
              <SendToMfDialog
                companyId={companyId}
                source="pit11"
                sourceId={`${year}:${p.person.employee_id}`}
                title={`PIT-11 za ${year}: ${p.person.name}`}
                triggerLabel="Wyślij PIT-11"
                gateway="edek"
                fields={[
                  {
                    key: 'taxOffice',
                    label: 'Urząd skarbowy pracownika (kod 4 cyfry, wg miejsca zamieszkania)',
                    inputMode: 'numeric',
                    defaultValue: taxOffice ?? '',
                  },
                ]}
                note="Dane autoryzujące działają tylko, gdy płatnikiem jest jednoosobowa działalność. Spółka podpisuje PIT-11 podpisem kwalifikowanym."
              />
            </div>
          )}
        </div>
        <CardDescription>
          PESEL {p.person.pesel || 'brak'} · {p.person.address || 'brak adresu'} · płatnik: {company} · miesiące wypłat:{' '}
          {p.months.join(', ')}
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <Table className="text-xs">
          <TableHeader>
            <TableRow>
              <TableHead>Źródło</TableHead>
              <TableHead className="text-right">Przychód</TableHead>
              <TableHead className="text-right">Koszty</TableHead>
              <TableHead className="text-right">Dochód</TableHead>
              <TableHead className="text-right">Zaliczka</TableHead>
              <TableHead className="text-right">Składki społ.</TableHead>
              <TableHead className="text-right">Zdrowotna</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows
              .filter(([, v]) => v.revenue)
              .map(([l, v]) => (
                <TableRow key={l}>
                  <TableCell>{l}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(v.revenue)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(v.costs)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(v.income)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Math.round(v.advance).toLocaleString(APP_LOCALE)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{pln(v.social)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(v.health)}</TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
        {p.flat.revenue > 0 && (
          <p className="px-4 py-2 text-xs text-muted-foreground">
            Umowy do 200 грн opodatkowane ryczałtem: {pln(p.flat.revenue)} грн (podatek {pln(p.flat.tax)} грн, w
            PIT-8AR, nie w PIT-11).
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export default function PayerDeclarationsPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(() => new Date().getFullYear() - (new Date().getMonth() < 3 ? 1 : 0))
  const [data, setData] = useState<PayerYear | null>(null)
  const [loading, setLoading] = useState(false)
  const cid = activeCompany?.id
  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    try {
      const res = await fetch(`/api/hr/declarations?company_id=${cid}&year=${year}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się policzyć deklaracji')
      setData(json)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [cid, year])
  useEffect(() => {
    load()
  }, [load])

  if (!activeCompany)
    return <div className="flex h-[50vh] items-center justify-center text-muted-foreground">Wybierz firmę u góry.</div>
  const sum = <T,>(arr: T[], f: (x: T) => number) => arr.reduce((s, x) => s + f(x), 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <FileStack className="h-6 w-6 text-primary" /> Deklaracje płatnika{' '}
            <InfoTip icon="help" label="Co tu widać?">
              PIT-11, PIT-4R, PIT-8AR i składki ZUS z list płac. Termin do urzędu: 31 stycznia {year + 1}, PIT-11
              pracownikom do końca lutego.
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Rok</Label>
            <Input
              aria-label="Rok"
              type="number"
              className="w-24"
              value={year}
              onChange={e => setYear(Number(e.target.value) || year)}
            />
          </div>
          <Button aria-label="Odśwież" variant="outline" size="icon" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Drukuj
          </Button>
        </div>
      </div>

      {data?.warnings.map(w => (
        <p key={w} className="flex items-start gap-2 text-sm text-muted-foreground print:hidden">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
          {w}
        </p>
      ))}

      {data && (
        <Tabs defaultValue="pit11">
          <TabsList className="print:hidden">
            <TabsTrigger value="pit11">PIT-11 ({data.pit11.length})</TabsTrigger>
            <TabsTrigger value="pit4r">PIT-4R</TabsTrigger>
            <TabsTrigger value="pit8ar">PIT-8AR</TabsTrigger>
            <TabsTrigger value="zus">Składki ZUS</TabsTrigger>
          </TabsList>
          <TabsContent value="pit11" className="space-y-4">
            {data.pit11.length === 0 && <p className="text-sm text-muted-foreground">Brak wypłat w tym roku.</p>}
            {data.pit11.map(p => (
              <Pit11Card
                key={p.person.employee_id}
                p={p}
                year={data.year}
                company={activeCompany.name}
                companyId={activeCompany.id}
                taxOffice={p.person.tax_office_code}
              />
            ))}
          </TabsContent>
          <TabsContent value="pit4r">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <CardTitle className="text-base">
                    PIT-4R za {data.year}: zaliczki pobrane wg miesięcy wypłaty
                  </CardTitle>
                  <div className="print:hidden">
                    <SendToMfDialog
                      companyId={activeCompany.id}
                      source="pit4r"
                      sourceId={String(data.year)}
                      title={`PIT-4R za ${data.year}`}
                      triggerLabel="Wyślij PIT-4R"
                      gateway="edek"
                      note="Dane autoryzujące działają tylko, gdy płatnikiem jest jednoosobowa działalność. Spółka podpisuje PIT-4R podpisem kwalifikowanym."
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Miesiąc</TableHead>
                      <TableHead className="text-right">Stosunek pracy</TableHead>
                      <TableHead className="text-right">Zlecenia i dzieło</TableHead>
                      <TableHead className="text-right">Razem do wpłaty</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.pit4r.map(r => (
                      <TableRow key={r.month}>
                        <TableCell>{MONTHS[r.month - 1]}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.employment}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.civil}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{r.total}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell>Razem</TableCell>
                      <TableCell className="text-right">{sum(data.pit4r, r => r.employment)}</TableCell>
                      <TableCell className="text-right">{sum(data.pit4r, r => r.civil)}</TableCell>
                      <TableCell className="text-right">{sum(data.pit4r, r => r.total)}</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="pit8ar">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">PIT-8AR za {data.year}: ryczałt od umów do 200 грн</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Miesiąc</TableHead>
                      <TableHead className="text-right">Przychód</TableHead>
                      <TableHead className="text-right">Podatek 12%</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.pit8ar.map(r => (
                      <TableRow key={r.month}>
                        <TableCell>{MONTHS[r.month - 1]}</TableCell>
                        <TableCell className="text-right tabular-nums">{pln(r.revenue)}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.tax}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell>Razem</TableCell>
                      <TableCell className="text-right">{pln(sum(data.pit8ar, r => r.revenue))}</TableCell>
                      <TableCell className="text-right">{sum(data.pit8ar, r => r.tax)}</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="zus">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Składki z list płac do kontroli ZUS DRA</CardTitle>
                <CardDescription>
                  Wg miesiąca wypłaty. Składki właściciela firmy są w Rozliczeniu miesiąca.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Miesiąc</TableHead>
                      <TableHead className="text-right">Pracownik</TableHead>
                      <TableHead className="text-right">Pracodawca</TableHead>
                      <TableHead className="text-right">Zdrowotna</TableHead>
                      <TableHead className="text-right">PPK</TableHead>
                      <TableHead className="text-right">Razem</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.zus.map(z => (
                      <TableRow key={z.month}>
                        <TableCell>{MONTHS[z.month - 1]}</TableCell>
                        <TableCell className="text-right tabular-nums">{pln(z.employee)}</TableCell>
                        <TableCell className="text-right tabular-nums">{pln(z.employer)}</TableCell>
                        <TableCell className="text-right tabular-nums">{pln(z.health)}</TableCell>
                        <TableCell className="text-right tabular-nums">{pln(z.ppk)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{pln(z.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
