'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Download,
  FileText,
  Loader2,
  MessageCircle,
  Monitor,
  RefreshCw,
  Search,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { noFormula } from '@/lib/security/csv-safe'

interface Item {
  id: string
  created_at: string
  channel: 'whatsapp' | 'app'
  company_id: string | null
  company_name: string | null
  user_name: string | null
  phone: string | null
  question: string
  answer: string | null
  route: string | null
  intent: string | null
  confidence: number | null
  status: 'ok' | 'pending' | 'error'
  error: string | null
  response_ms: number | null
  has_media: boolean
  invoice_id: string | null
  model: string | null
  input_tokens: number | null
  output_tokens: number | null
}
interface Data {
  stats: {
    total: number
    channel: Record<string, number>
    route: Record<string, number>
    status: Record<string, number>
  }
  companies: { id: string; name: string; count: number }[]
  items: Item[]
}

const ROUTE: Record<string, { label: string; cls: string; hint: string }> = {
  miska: {
    label: 'MiSKa (AI)',
    cls: 'border-violet-500/50 text-violet-300',
    hint: 'Odpowiedział model AI z danymi firmy i narzędziami',
  },
  regula: {
    label: 'Reguła słów',
    cls: 'border-amber-500/50 text-amber-300',
    hint: 'Sztywna reguła słów kluczowych (ZUS, VAT, PIT…)',
  },
  wzorzec: { label: 'Wzorzec', cls: 'border-sky-500/50 text-sky-300', hint: 'Wzorzec odpowiedzi z bazy' },
  akcja: {
    label: 'Akcja',
    cls: 'border-emerald-500/50 text-emerald-300',
    hint: 'Akcja WhatsApp: dokument, protokół, wiadomość do księgowej, oferta…',
  },
  nieznany_numer: {
    label: 'Nieznany numer',
    cls: 'border-zinc-600 text-zinc-400',
    hint: 'Numer nie jest przypisany do konta',
  },
  superadmin: {
    label: 'Tryb SA',
    cls: 'border-fuchsia-500/50 text-fuchsia-300',
    hint: 'Superadmin na WhatsAppie („SA …”), dane całego systemu, tylko odczyt',
  },
  blad: { label: 'Błąd', cls: 'border-red-500/50 text-red-300', hint: 'Błąd modelu' },
}

const fmtMs = (ms: number | null) => (ms === null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)

function toCsv(items: Item[]): string {
  const cols: (keyof Item)[] = [
    'created_at',
    'channel',
    'company_name',
    'user_name',
    'phone',
    'route',
    'intent',
    'confidence',
    'status',
    'response_ms',
    'model',
    'input_tokens',
    'output_tokens',
    'question',
    'answer',
    'error',
  ]
  const esc = (v: unknown) => `"${noFormula(String(v ?? '')).replace(/"/g, '""')}"`
  return [cols.join(';'), ...items.map(it => cols.map(c => esc(it[c])).join(';'))].join('\n')
}

export default function MiskaConversationsPage() {
  const [days, setDays] = useState(7)
  const [channel, setChannel] = useState('')
  const [route, setRoute] = useState('')
  const [status, setStatus] = useState('')
  const [company, setCompany] = useState('')
  const [q, setQ] = useState('')
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ days: String(days) })
      if (channel) p.set('channel', channel)
      if (route) p.set('route', route)
      if (status) p.set('status', status)
      if (company) p.set('company', company)
      if (q.trim()) p.set('q', q.trim())
      const r = await fetch(`/api/nimda/rozmowy-miska?${p}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setData(d)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [days, channel, route, status, company, q])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, channel, route, status, company])

  const exportCsv = () => {
    if (!data) return
    const blob = new Blob(['﻿' + toCsv(data.items)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `rozmowy-miska-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const s = data?.stats
  const select = 'h-9 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm'

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="text-2xl font-bold">Rozmowy z MiSKa</h1>
          <p className="text-sm text-zinc-400">
            Każde pytanie użytkownika i odpowiedź (WhatsApp i czat w aplikacji) z wybraną ścieżką – do testów i
            poprawiania MiSKi.{' '}
            <Link href="/nimda/si-msk" className="underline hover:text-zinc-200">
              Oceny i zgłoszenia
            </Link>
            {' · '}
            <Link href="/nimda/koszt-miski" className="underline hover:text-zinc-200">
              Koszt na firmy
            </Link>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={!data?.items.length}
            className="border-zinc-700 bg-zinc-900"
          >
            <Download className="mr-2 h-4 w-4" /> CSV
          </Button>
          <Button variant="outline" size="sm" onClick={load} className="border-zinc-700 bg-zinc-900">
            <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
          </Button>
        </div>
      </div>

      {s && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
          {[
            ['Wiadomości', s.total, ''],
            ['WhatsApp', s.channel.whatsapp ?? 0, 'text-emerald-400'],
            ['Czat w aplikacji', s.channel.app ?? 0, 'text-sky-400'],
            ['Odpowiedział model AI', s.route.miska ?? 0, 'text-violet-400'],
            ['Reguły i wzorce', (s.route.regula ?? 0) + (s.route.wzorzec ?? 0), 'text-amber-400'],
            ['Błędy / bez odpowiedzi', (s.status.error ?? 0) + (s.status.pending ?? 0), 'text-red-400'],
          ].map(([label, value, cls]) => (
            <Card key={label as string} className="border-zinc-800 bg-zinc-900">
              <CardContent className="p-4">
                <div className={`text-2xl font-bold ${cls}`}>{value}</div>
                <div className="text-xs text-zinc-400">{label}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select value={days} onChange={e => setDays(Number(e.target.value))} className={select} aria-label="Okres">
          <option value={1}>Dziś i wczoraj</option>
          <option value={7}>7 dni</option>
          <option value={30}>30 dni</option>
          <option value={90}>90 dni</option>
          <option value={365}>rok</option>
        </select>
        <select value={channel} onChange={e => setChannel(e.target.value)} className={select} aria-label="Kanał">
          <option value="">Wszystkie kanały</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="app">Czat w aplikacji</option>
        </select>
        <select value={route} onChange={e => setRoute(e.target.value)} className={select} aria-label="Ścieżka">
          <option value="">Wszystkie ścieżki</option>
          {Object.entries(ROUTE).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <select value={status} onChange={e => setStatus(e.target.value)} className={select} aria-label="Status">
          <option value="">Każdy status</option>
          <option value="ok">Odpowiedziano</option>
          <option value="pending">Bez odpowiedzi końcowej</option>
          <option value="error">Błąd</option>
        </select>
        <select
          value={company}
          onChange={e => setCompany(e.target.value)}
          className={`${select} max-w-[220px]`}
          aria-label="Firma"
        >
          <option value="">Wszystkie firmy</option>
          {data?.companies.map(c => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.count})
            </option>
          ))}
        </select>
        <form
          className="flex flex-1 gap-2"
          onSubmit={e => {
            e.preventDefault()
            load()
          }}
        >
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Szukaj w pytaniach, odpowiedziach, intencjach…"
            className="min-w-[180px] border-zinc-700 bg-zinc-900"
          />
          <Button
            type="submit"
            size="icon"
            variant="outline"
            className="border-zinc-700 bg-zinc-900"
            aria-label="Szukaj"
          >
            <Search className="h-4 w-4" />
          </Button>
        </form>
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
        </div>
      ) : error ? (
        <p className="py-8 text-center text-sm text-zinc-400">{error}</p>
      ) : !data?.items.length ? (
        <p className="py-8 text-center text-sm text-zinc-400">
          Brak rozmów w tym widoku. Log zbiera wiadomości od wdrożenia tej funkcji.
        </p>
      ) : (
        <div className="space-y-3">
          {data.items.map(it => {
            const r = it.route ? ROUTE[it.route] : null
            return (
              <Card key={it.id} className="border-zinc-800 bg-zinc-900">
                <CardContent className="space-y-2 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    {it.channel === 'whatsapp' ? (
                      <MessageCircle className="h-4 w-4 text-emerald-400" aria-label="WhatsApp" />
                    ) : (
                      <Monitor className="h-4 w-4 text-sky-400" aria-label="Czat w aplikacji" />
                    )}
                    <span>{new Date(it.created_at).toLocaleString(APP_LOCALE)}</span>
                    <span>·</span>
                    <span className="text-zinc-200">{it.company_name ?? 'bez firmy'}</span>
                    <span>·</span>
                    <span>{it.user_name || it.phone || 'nieznany'}</span>
                    {r && (
                      <Badge variant="outline" className={r.cls} title={r.hint}>
                        {r.label}
                      </Badge>
                    )}
                    {it.intent && (
                      <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-300">{it.intent}</code>
                    )}
                    {it.confidence !== null && it.route !== 'miska' && <span>pewność {it.confidence}%</span>}
                    {it.response_ms !== null && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {fmtMs(it.response_ms)}
                      </span>
                    )}
                    {(it.input_tokens !== null || it.output_tokens !== null) && (
                      <span title={it.model ?? undefined}>
                        {(it.input_tokens ?? 0).toLocaleString(APP_LOCALE)} /{' '}
                        {(it.output_tokens ?? 0).toLocaleString(APP_LOCALE)} tok.
                      </span>
                    )}
                    {it.status === 'error' && (
                      <Badge variant="outline" className="border-red-500/50 text-red-300">
                        <AlertTriangle className="mr-1 h-3 w-3" /> błąd
                      </Badge>
                    )}
                    {it.status === 'pending' && (
                      <Badge variant="outline" className="border-amber-500/50 text-amber-300">
                        bez odpowiedzi końcowej
                      </Badge>
                    )}
                    {it.invoice_id && (
                      <Badge variant="outline" className="border-emerald-500/50 text-emerald-300">
                        <FileText className="mr-1 h-3 w-3" /> szkic faktury
                      </Badge>
                    )}
                  </div>
                  <div>
                    <span className="text-zinc-400">Pytanie: </span>
                    <span className="whitespace-pre-wrap">
                      {it.question || (it.has_media ? '(plik bez opisu)' : '')}
                    </span>
                    {it.has_media && it.question && <span className="text-zinc-400"> (z plikiem)</span>}
                  </div>
                  <div className="rounded-md bg-zinc-950/60 p-2 text-zinc-300">
                    <span className="text-zinc-400">Odpowiedź: </span>
                    <span className="whitespace-pre-wrap">{it.answer ?? '(brak)'}</span>
                  </div>
                  {it.error && <div className="text-xs text-red-300/80">Błąd: {it.error}</div>}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
