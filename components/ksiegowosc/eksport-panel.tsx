'use client'

import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

type Format = 'symfonia' | 'csv' | 'kontrahenci'

/** Eksport ksiąg do Symfonii FK, enova365 i innych programów; Optima wczytuje rejestry VAT z JPK_V7. */
export function EksportPanel({ companyId, year }: { companyId: string; year: number }) {
  const [busy, setBusy] = useState<Format | null>(null)

  const download = async (format: Format) => {
    setBusy(format)
    try {
      const res = await fetch(`/api/ksiegowosc/eksport?company_id=${companyId}&year=${year}&format=${format}`, {
        cache: 'no-store',
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie udało się utworzyć pliku')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `eksport-${year}`
      a.click()
      URL.revokeObjectURL(url)
      const n = res.headers.get('X-Export-Count')
      toast.success(format === 'kontrahenci' ? `Pobrano kontrahentów: ${n}` : `Pobrano dowody: ${n}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const btn = (format: Format, label: string) => (
    <Button variant="outline" onClick={() => download(format)} disabled={busy !== null}>
      {busy === format ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}{' '}
      {label}
    </Button>
  )

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Symfonia Finanse i Księgowość</CardTitle>
          <CardDescription>
            Plik importu specjalnego (format AMS, Windows-1250) z zaksięgowanymi dowodami roku {year}: każdy dowód z
            zapisami Wn/Ma na kontach. Bilans otwarcia i zamknięcie roku zrób w Symfonii jej funkcjami.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2">{btn('symfonia', 'Pobierz plik dla Symfonii')}</div>
          <p className="text-muted-foreground">
            W Symfonii FK uruchom funkcję „Import specjalny” i wskaż plik. Plan kont w Symfonii musi mieć te same numery
            kont. Pierwszy raz sprawdź import na kopii firmy.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>enova365 i inne programy (CSV)</CardTitle>
          <CardDescription>
            Dekrety: jeden wiersz na zapis (dowód, daty, dziennik, konto, strona, kwota, kontrahent, numer KSeF).
            Kontrahenci: kod, nazwa, NIP, adres, e-mail. Separator średnik, polskie znaki UTF-8, otwiera się też w
            Excelu.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2">
            {btn('csv', 'Pobierz dekrety (CSV)')}
            {btn('kontrahenci', 'Pobierz kontrahentów (CSV)')}
          </div>
          <p className="text-muted-foreground">
            W enova365 dekrety wczytasz importem zapisów księgowych z pliku CSV (dopasuj kolumny przy pierwszym
            imporcie), kontrahentów importem kartoteki kontrahentów.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Comarch ERP Optima</CardTitle>
          <CardDescription>
            Optima nie przyjmuje dekretów z zewnątrz, ale wczytuje rejestry VAT z pliku JPK_V7, który program już
            tworzy.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Pobierz plik JPK_V7 w Faktury → VAT. W Optimie: Rejestry VAT → „Import do rej. VAT” → wskaż plik i zaznacz
          „Załóż karty kontrahentów (na podstawie numeru NIP)”. Faktury trafią do rejestrów sprzedaży i zakupu, a
          kontrahenci do kartoteki.
        </CardContent>
      </Card>
    </div>
  )
}
