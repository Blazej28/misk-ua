'use client'

import { useEffect, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { postCzuwanie } from './czuwanie-parts'

/** Ustawienia programu → „MiSKa proponuje”: pokazuje albo chowa propozycje faktur tylko tej osobie. */
export function CzuwanieSetting({ companyId }: { companyId: string }) {
  const [off, setOff] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let gone = false
    setOff(null)
    fetch(`/api/czuwanie?company_id=${encodeURIComponent(companyId)}&settings=1`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => !gone && d && setOff(!!d.off))
      .catch(() => undefined)
    return () => {
      gone = true
    }
  }, [companyId])
  // Brak dostępu do księgowości tej firmy albo błąd odczytu: bez przełącznika
  if (off === null) return null
  const change = async (on: boolean) => {
    setBusy(true)
    if (await postCzuwanie({ action: 'settings', company_id: companyId, off: !on })) setOff(!on)
    setBusy(false)
  }
  return (
    <section id="miska-proponuje" className="scroll-mt-20">
      <Card>
        <CardContent>
          <label htmlFor="miska-proponuje-wl" className="flex cursor-pointer items-center justify-between gap-4">
            <span>
              <span className="block font-semibold">MiSKa proponuje</span>
              <span className="block text-sm text-muted-foreground">
                Podpowiada fakturę dla stałego odbiorcy, gdy w tym miesiącu jeszcze jej nie ma. Zmiana dotyczy tylko
                Ciebie.
              </span>
            </span>
            <Switch id="miska-proponuje-wl" checked={!off} disabled={busy} onCheckedChange={change} />
          </label>
        </CardContent>
      </Card>
    </section>
  )
}
