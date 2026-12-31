'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { SIGNUP_SOURCE_LABEL } from '@/lib/signup-source/core'

interface Row {
  id: number
  source: string | null
  details: string | null
  program_code: string | null
  account_type: string | null
  created_at: string
  user: { name: string; email: string } | null
  known_referrer: { name: string; email: string } | null
}

const KIND: Record<string, string> = { office: 'Biuro', new: 'Bez firmy', company: 'Firma' }
const dt = (v: string) => new Date(v).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })
const srcLabel = (s: string | null) => (s ? (SIGNUP_SOURCE_LABEL[s] ?? s) : 'Nie podano')

export default function SignupSourcesPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<string>('all')

  const load = useCallback(async () => {
    setError(null)
    const r = await fetch('/api/nimda/skad-klienci', { cache: 'no-store' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.success) {
      setError(j.error ?? 'Nie udało się wczytać odpowiedzi')
      setRows([])
      return
    }
    setRows(j.rows)
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows ?? []) m.set(r.source ?? '', (m.get(r.source ?? '') ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [rows])
  const shown = (rows ?? []).filter(r => filter === 'all' || (r.source ?? '') === filter)

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/nimda" aria-label="Wróć do panelu superadmina" className="text-zinc-400 hover:text-white">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-white">Skąd klienci</h1>
            <p className="text-sm text-zinc-400">
              Odpowiedzi na pytanie „Skąd się o nas dowiedziałeś?” z rejestracji. „Znamy” = osoba wpisana jako
              polecająca ma konto w MiSK (ten sam e-mail albo imię i nazwisko).
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={load} className="border-zinc-700 bg-zinc-900 text-zinc-200">
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={filter === 'all' ? 'default' : 'outline'}
          className={filter === 'all' ? '' : 'border-zinc-700 bg-zinc-900 text-zinc-300'}
          onClick={() => setFilter('all')}
        >
          Wszystkie ({rows?.length ?? 0})
        </Button>
        {counts.map(([s, n]) => (
          <Button
            key={s || 'none'}
            size="sm"
            variant={filter === s ? 'default' : 'outline'}
            className={filter === s ? '' : 'border-zinc-700 bg-zinc-900 text-zinc-300'}
            onClick={() => setFilter(s)}
          >
            {srcLabel(s || null)} ({n})
          </Button>
        ))}
      </div>

      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!rows ? (
        <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
      ) : shown.length === 0 ? (
        <p className="text-zinc-400">Brak odpowiedzi.</p>
      ) : (
        <div className="space-y-2">
          {shown.map(r => (
            <Card key={r.id} className="border-zinc-800 bg-zinc-900">
              <CardContent className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-white">
                    {r.user?.name ?? 'Konto usunięte'}
                    {r.user?.email && <span className="font-normal text-zinc-400"> · {r.user.email}</span>}
                  </p>
                  <p className="text-sm text-zinc-200">
                    {srcLabel(r.source)}
                    {r.details && <span className="text-zinc-300">: {r.details}</span>}
                  </p>
                  {r.known_referrer && (
                    <p className="text-xs text-emerald-300">
                      Znamy: {r.known_referrer.name} ({r.known_referrer.email}) ma konto w MiSK
                    </p>
                  )}
                  {r.program_code && <p className="text-xs text-zinc-400">Link polecający: {r.program_code}</p>}
                </div>
                <div className="flex flex-col items-end gap-1 text-xs text-zinc-400">
                  <span>{dt(r.created_at)}</span>
                  {r.account_type && (
                    <Badge className="bg-zinc-800 text-zinc-300">{KIND[r.account_type] ?? r.account_type}</Badge>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
