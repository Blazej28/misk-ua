'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, RefreshCw, ShieldAlert } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

interface Attempt {
  id: string
  company_id: string
  company_name: string | null
  company_nip: string | null
  actor_id: string | null
  actor_name: string | null
  created_at: string
  details: {
    email?: string | null
    phone?: string | null
    message?: string | null
    source?: 'register' | 'add_company'
    join_requested?: boolean
    ip?: string | null
    user_agent?: string | null
    device?: string | null
    abuse_report?: boolean
    attempts?: number
    reported_by_name?: string | null
    note?: string | null
  } | null
}

const fmt = (s: string) =>
  new Date(s).toLocaleString(APP_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Panel superadmina: kto próbował dołączyć do cudzej firmy przez jej NIP (zabezpieczenie przed przejęciem). */
export function NipAttemptsPanel({ onCount }: { onCount?: (n: number) => void }) {
  const [rows, setRows] = useState<Attempt[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch('/api/nimda/nip-attempts', { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się pobrać listy')
      setRows(json.attempts)
      const dayAgo = Date.now() - 86400000
      onCount?.((json.attempts as Attempt[]).filter(a => new Date(a.created_at).getTime() > dayAgo).length)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Błąd')
      setRows([])
    }
  }, [onCount])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!rows) return []
    if (!t) return rows
    return rows.filter(r =>
      [
        r.company_name,
        r.company_nip,
        r.actor_name,
        r.details?.email,
        r.details?.phone,
        r.details?.ip,
        r.details?.abuse_report ? 'nadużycie' : null,
      ]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(t)),
    )
  }, [rows, q])

  return (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2 text-white">
            <ShieldAlert className="h-5 w-5 text-amber-400" /> Próby dołączenia przez NIP
          </CardTitle>
          <CardDescription className="text-zinc-400">
            Każda rejestracja lub dodanie firmy z NIP-em, który już jest w systemie. Te osoby nie dostały dostępu do
            danych firmy. Widać, kto, kiedy, skąd i do jakiej firmy próbował się dostać.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-4 w-4 mr-1" /> Odśwież
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input
          placeholder="Szukaj: firma, NIP, osoba, e-mail, telefon, IP"
          value={q}
          onChange={e => setQ(e.target.value)}
          className="max-w-md bg-zinc-950 border-zinc-800 text-white"
        />
        {error && <p className="text-sm text-red-400">{error}</p>}
        {!rows ? (
          <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
        ) : filtered.length === 0 ? (
          <p className="text-sm text-zinc-400">Brak prób.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-800">
                  <TableHead className="text-zinc-400">Kiedy</TableHead>
                  <TableHead className="text-zinc-400">Firma</TableHead>
                  <TableHead className="text-zinc-400">Kto</TableHead>
                  <TableHead className="text-zinc-400">Skąd</TableHead>
                  <TableHead className="text-zinc-400">Co</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map(r => (
                  <TableRow key={r.id} className="border-zinc-800 align-top">
                    <TableCell className="text-zinc-300 whitespace-nowrap">{fmt(r.created_at)}</TableCell>
                    <TableCell className="text-zinc-200">
                      <div className="font-medium">{r.company_name ?? '—'}</div>
                      <div className="text-xs text-zinc-400">NIP {r.company_nip ?? '—'}</div>
                    </TableCell>
                    <TableCell className="text-zinc-200">
                      <div>{r.actor_name ?? 'nie podano'}</div>
                      <div className="text-xs text-zinc-400">{r.details?.email ?? 'bez e-maila'}</div>
                      {r.details?.phone && <div className="text-xs text-zinc-400">{r.details.phone}</div>}
                      {r.actor_id && <div className="text-xs text-zinc-400">konto {r.actor_id}</div>}
                    </TableCell>
                    <TableCell className="text-zinc-300">
                      <div className="text-xs">IP {r.details?.ip ?? 'nieznane'}</div>
                      <div className="text-xs text-zinc-400" title={r.details?.user_agent ?? ''}>
                        {r.details?.device ?? 'nieznane urządzenie'}
                      </div>
                    </TableCell>
                    <TableCell className="text-zinc-300">
                      <Badge variant="outline" className="border-zinc-700 text-zinc-300">
                        {r.details?.source === 'add_company' ? 'dodanie firmy (zalogowany)' : 'rejestracja'}
                      </Badge>
                      {r.details?.join_requested && (
                        <Badge variant="outline" className="ml-1 border-amber-700 text-amber-300">
                          zgłoszono właścicielowi
                        </Badge>
                      )}
                      {r.details?.abuse_report && (
                        <div className="mt-1">
                          <Badge variant="outline" className="border-red-700 text-red-300">
                            nadużycie zgłoszone przez {r.details.reported_by_name ?? 'właściciela'}
                          </Badge>
                          <div className="mt-1 text-xs text-zinc-400">prób tej osoby: {r.details.attempts ?? 0}</div>
                          {r.details.note && <div className="text-xs text-zinc-400">„{r.details.note}”</div>}
                        </div>
                      )}
                      {r.details?.message && <div className="mt-1 text-xs text-zinc-400">„{r.details.message}”</div>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
