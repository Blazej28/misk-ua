'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'

interface MissingRow {
  officeId: string
  office: string
  clientId: string
  client: string
  nip: string
  documents: number
  lastInvoice: { number: string | null; date: string | null } | null
}

const ID_LABEL = 'NIP'

/**
 * Panel superadmina → „Opłata biur (11%)” → „Klienci bez faktury biura”: biuro prowadzi firmę w MiSK,
 * a nie wystawiło jej faktury za miesiąc (np. rozlicza się gotówką poza aplikacją) – do wyjaśnienia z biurem.
 */
export function MissingOfficeInvoices() {
  const [month, setMonth] = useState('')
  const [data, setData] = useState<{
    month: string
    from: string
    invoiceWindowEnd: string
    rows: MissingRow[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (m: string) => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch(`/api/nimda/prowizja-biur/bez-faktury${m ? `?month=${m}` : ''}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Błąd')
      setData(d)
      if (!m) setMonth(d.month)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load('')
  }, [load])

  const active = (data?.rows ?? []).filter(r => r.documents > 0).length

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <div className="flex flex-wrap items-end justify-between gap-2 p-4">
        <div>
          <p className="font-medium text-foreground">
            Klienci bez faktury biura
            {active > 0 && (
              <Badge variant="destructive" className="ml-2">
                {active} do sprawdzenia
              </Badge>
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            Biuro prowadzi firmę w MiSK, a nie wystawiło jej faktury za miesiąc (liczą się faktury wystawione od
            początku miesiąca do końca kolejnego). Bez faktury nie ma opłaty 11% – wyjaśnij z biurem, czy nie rozlicza
            się poza aplikacją. Na górze firmy, które w tym miesiącu miały dokumenty.
          </p>
        </div>
        <label className="space-y-1 text-sm text-foreground/85">
          Miesiąc
          <Input
            type="month"
            className="w-40"
            value={month}
            onChange={e => {
              setMonth(e.target.value)
              if (e.target.value) void load(e.target.value)
            }}
          />
        </label>
      </div>
      {error && <p className="px-4 pb-4 text-sm text-red-700 dark:text-red-400">{error}</p>}
      {loading && !data ? (
        <Loader2 className="m-4 h-5 w-5 animate-spin text-muted-foreground" />
      ) : (
        <table className="w-full text-sm text-foreground/85">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-2">Biuro</th>
              <th className="p-2">Klient</th>
              <th className="p-2 text-right">Dokumenty w miesiącu</th>
              <th className="p-2">Ostatnia faktura biura dla klienta</th>
            </tr>
          </thead>
          <tbody>
            {(data?.rows ?? []).map(r => (
              <tr key={`${r.officeId}:${r.clientId}`} className="border-t border-border">
                <td className="p-2">{r.office}</td>
                <td className="p-2">
                  {r.client}
                  <div className="text-xs text-muted-foreground">
                    {ID_LABEL} {r.nip}
                  </div>
                </td>
                <td className="p-2 text-right">
                  {r.documents > 0 ? (
                    <span className="font-medium text-amber-700 dark:text-amber-400">{r.documents}</span>
                  ) : (
                    <span className="text-muted-foreground">0</span>
                  )}
                </td>
                <td className="p-2">
                  {r.lastInvoice ? (
                    <>
                      {r.lastInvoice.number ?? '—'}{' '}
                      <span className="text-xs text-muted-foreground">{r.lastInvoice.date}</span>
                    </>
                  ) : (
                    <span className="text-red-700 dark:text-red-400">nigdy</span>
                  )}
                </td>
              </tr>
            ))}
            {data && !data.rows.length && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-muted-foreground">
                  Wszyscy klienci biur z opłatą 11% mają fakturę za ten miesiąc
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  )
}
