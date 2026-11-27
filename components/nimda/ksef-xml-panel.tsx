'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

interface Row {
  company_id: string
  name: string
  total: number
  with_xml: number
}

/** Panel superadmina: ręczne uruchomienie pobierania treści (pozycji) faktur zakupowych z KSeF i postęp. */
export function KsefXmlPanel() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [last, setLast] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/nimda/ksef-xml', { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || 'Błąd')
      setRows(json.companies)
      setLast(json.last_download)
    } catch {
      setRows([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function start() {
    setBusy(true)
    try {
      const res = await fetch('/api/nimda/ksef-xml', { method: 'POST' })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się uruchomić')
      toast.success(json.started ? 'Pobieranie ruszyło – odświeżaj, żeby zobaczyć postęp' : json.message)
      setRows(json.companies)
      setLast(json.last_download)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Błąd')
    } finally {
      setBusy(false)
    }
  }

  const total = (rows ?? []).reduce((n, r) => n + r.total, 0)
  const done = (rows ?? []).reduce((n, r) => n + r.with_xml, 0)

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="text-base">Treść faktur zakupowych z KSeF</CardTitle>
          <CardDescription>
            Pozycje faktur (potrzebne np. MiSCE do „policz pozycje ze słowem rigips”). Pobierane co noc; tu możesz uruchomić od razu.
            {rows && ` Pobrano ${done} z ${total}.`}
            {last && ` Ostatnio: ${new Date(last).toLocaleString('pl-PL')}.`}
          </CardDescription>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="icon" onClick={load} aria-label="Odśwież">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button onClick={start} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Pobierz treść faktur z KSeF
          </Button>
        </div>
      </CardHeader>
      {rows && rows.length > 0 && (
        <CardContent className="space-y-1 text-sm">
          {rows.map(r => (
            <div key={r.company_id} className="flex justify-between gap-4">
              <span className="truncate">{r.name}</span>
              <span className="tabular-nums text-muted-foreground">
                {r.with_xml} / {r.total}
              </span>
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  )
}
