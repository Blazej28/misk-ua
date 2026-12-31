'use client'

import { useState } from 'react'
import { Archive, FileText, Loader2, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

const DEFAULT_VALUATION =
  'Środki trwałe i WNiP – według cen nabycia lub kosztu wytworzenia pomniejszonych o odpisy amortyzacyjne i z tytułu trwałej utraty wartości. Należności i zobowiązania – w kwocie wymagającej zapłaty, z zachowaniem zasady ostrożności. Środki pieniężne – w wartości nominalnej; w walutach obcych po kursie średnim NBP z ostatniego dnia roboczego. Zapasy – według cen nabycia (rozchód metodą FIFO). Wynik finansowy ustala się w wariancie porównawczym rachunku zysków i strat.'

/** Zakładka „Dokumentacja i archiwum”: zasady (polityka) rachunkowości z planem kont i opisem systemu, archiwum roku ZIP. */
export function ArchivePanel({ companyId, year }: { companyId: string; year: number }) {
  const [manager, setManager] = useState('')
  const [effective, setEffective] = useState(`${year}-01-01`)
  const [valuation, setValuation] = useState(DEFAULT_VALUATION)
  const [busy, setBusy] = useState<string | null>(null)
  const qs = () =>
    `company_id=${companyId}&year=${year}&manager=${encodeURIComponent(manager)}&effective=${encodeURIComponent(effective)}&valuation=${encodeURIComponent(valuation)}`

  const openDoc = () => window.open(`/api/ksiegowosc/archiwum?${qs()}&format=doc`, '_blank', 'noopener')
  const downloadZip = async () => {
    setBusy('zip')
    try {
      const res = await fetch(`/api/ksiegowosc/archiwum?${qs()}&format=zip`, { cache: 'no-store' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie udało się utworzyć archiwum')
      const blob = await res.blob()
      const name =
        /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `archiwum-ksiag-${year}.zip`
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = name
      a.click()
      URL.revokeObjectURL(a.href)
      toast.success('Archiwum roku pobrane')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-primary" /> Zasady (polityka) rachunkowości i opis systemu
          </CardTitle>
          <CardDescription>
            Dokumentacja wymagana przez art. 10 ustawy o rachunkowości: rok obrotowy, metody wyceny, wykaz ksiąg i
            dzienników, zakładowy plan kont z bieżącego planu kont, metody amortyzacji z ewidencji, opis systemu
            przetwarzania danych i ochrony danych. Podpisuje kierownik jednostki.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Kierownik jednostki (podpis)</Label>
              <Input
                aria-label="Kierownik jednostki (podpis)"
                value={manager}
                onChange={e => setManager(e.target.value)}
                placeholder="np. Jan Kowalski, Prezes Zarządu"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Obowiązuje od</Label>
              <Input
                aria-label="Obowiązuje od"
                type="date"
                value={effective}
                onChange={e => setEffective(e.target.value)}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs">Metody wyceny aktywów i pasywów oraz ustalania wyniku</Label>
              <Textarea
                aria-label="Metody wyceny aktywów i pasywów oraz ustalania wyniku"
                rows={5}
                value={valuation}
                onChange={e => setValuation(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={openDoc}>
              <Printer className="mr-2 h-4 w-4" /> Otwórz dokumentację do druku
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Archive className="h-4 w-4 text-primary" /> Archiwum roku {year}
          </CardTitle>
          <CardDescription>
            Plik ZIP do przechowania przez okres z art. 74 UoR: dziennik (CSV), zestawienie obrotów i sald, plan kont z
            roku, zestawienia zapisane przy zamknięciach miesięcy, JPK_KR_PD i JPK_ST_KR, historia zmian ksiąg,
            dokumentacja zasad rachunkowości oraz plik sum kontrolnych SHA-256 każdego pliku. Pobierz po zamknięciu
            roku; wcześniej archiwum ma dopisek „roboczy”.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={downloadZip} disabled={!!busy}>
            {busy === 'zip' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Archive className="mr-2 h-4 w-4" />}{' '}
            Pobierz archiwum roku (ZIP)
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
