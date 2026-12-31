'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, KeyRound, Loader2, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

interface Col {
  table: string
  column: string
  total: number
  current: number
  old: number
  plain: number
  unreadable: number
  updated: number
  missing?: boolean
}

/** Klucze szyfrowania danych: ile wartości jest zapisanych nowym kluczem (MISK_DATA_KEY) i przeszyfrowanie starych. */
export default function DataKeysPage() {
  const [cols, setCols] = useState<Col[]>([])
  const [configured, setConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch('/api/nimda/klucze-szyfrowania', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setCols(d.columns)
      setConfigured(d.configured)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const run = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await fetch('/api/nimda/klucze-szyfrowania', { method: 'POST' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      const n = (d.columns as Col[]).reduce((s, c) => s + c.updated, 0)
      setMsg(`Przeszyfrowano ${n} wartości.`)
      await load()
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const live = cols.filter(c => !c.missing)
  const todo = live.reduce((s, c) => s + c.old + c.plain, 0)
  const bad = live.reduce((s, c) => s + c.unreadable, 0)

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div>
        <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-4 w-4" /> Panel
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <KeyRound className="h-6 w-6" /> Klucze szyfrowania danych
        </h1>
        <p className="text-sm text-zinc-400">
          Tokeny banku, KSeF, poczty i integracji oraz numery PESEL są w bazie zaszyfrowane. Gdy w Vercelu jest
          ustawiony osobny klucz MISK_DATA_KEY, nowe zapisy idą nim, a stare nadal się odczytują. „Przeszyfruj” szyfruje
          jeszcze jawne numery PESEL i zapisuje stare wartości nowym kluczem – dopiero potem można zmienić
          SESSION_SECRET albo klucz Supabase.
        </p>
      </div>

      <Card className="border-zinc-800 bg-zinc-900">
        <CardContent className="space-y-3 p-4 text-sm">
          <p>
            Osobny klucz MISK_DATA_KEY:{' '}
            <b className={configured ? 'text-emerald-400' : 'text-amber-400'}>
              {configured ? 'ustawiony' : 'brak (szyfrowanie sekretem sesji)'}
            </b>
          </p>
          <p>
            Do przeszyfrowania: <b>{todo}</b> · Nie da się odczytać: <b className={bad ? 'text-red-400' : ''}>{bad}</b>
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={load} disabled={loading}>
              <RefreshCw className="mr-1 h-4 w-4" /> Sprawdź
            </Button>
            <Button size="sm" onClick={run} disabled={busy || todo === 0}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <KeyRound className="mr-1 h-4 w-4" />}{' '}
              Przeszyfruj
            </Button>
          </div>
          {msg && <p className="text-zinc-300">{msg}</p>}
        </CardContent>
      </Card>

      <Card className="border-zinc-800 bg-zinc-900">
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-zinc-400">
              <tr>
                <th className="p-2">Tabela.kolumna</th>
                <th className="p-2 text-right">Razem</th>
                <th className="p-2 text-right">Bieżący klucz</th>
                <th className="p-2 text-right">Stary klucz</th>
                <th className="p-2 text-right">Jawnie</th>
                <th className="p-2 text-right">Nieczytelne</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td className="p-4 text-zinc-400" colSpan={6}>
                    <Loader2 className="inline h-4 w-4 animate-spin" /> Sprawdzam…
                  </td>
                </tr>
              ) : (
                cols.map(c => (
                  <tr key={`${c.table}.${c.column}`} className="border-t border-zinc-800">
                    <td className="p-2 font-mono text-xs">
                      {c.table}.{c.column}
                      {c.missing && <span className="ml-2 text-zinc-400">(brak tabeli)</span>}
                    </td>
                    <td className="p-2 text-right">{c.total}</td>
                    <td className="p-2 text-right">{c.current}</td>
                    <td className="p-2 text-right">{c.old}</td>
                    <td className="p-2 text-right">{c.plain}</td>
                    <td className="p-2 text-right">{c.unreadable}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
