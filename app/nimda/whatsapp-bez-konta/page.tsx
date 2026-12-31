'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Download, Loader2, MessageCircle, RefreshCw, Scale, UserCheck } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { noFormula } from '@/lib/security/csv-safe'
import { leadWaHref, type GuestLead } from '@/lib/whatsapp/guest-leads-core'

interface Data {
  stats: { people: number; messages: number; law_questions: number; with_account: number }
  leads: GuestLead[]
}

const KIND: Record<GuestLead['items'][number]['kind'], { label: string; cls: string }> = {
  przepisy: { label: 'Przepisy', cls: 'border-emerald-500/50 text-emerald-300' },
  program: { label: 'Program', cls: 'border-sky-500/50 text-sky-300' },
  limit: { label: 'Limit', cls: 'border-amber-500/50 text-amber-300' },
  inne: { label: 'Inne', cls: 'border-zinc-600 text-zinc-400' },
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString(APP_LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function toCsv(leads: GuestLead[]): string {
  const esc = (v: unknown) => `"${noFormula(String(v ?? '')).replace(/"/g, '""')}"`
  const head = [
    'numer',
    'nazwa w WhatsAppie',
    'ma konto',
    'pierwsza wiadomość',
    'ostatnia',
    'wiadomości',
    'pytania o przepisy',
    'pytania',
  ]
  return [
    head.join(';'),
    ...leads.map(l =>
      [
        l.phone,
        l.name,
        l.hasAccount ? 'tak' : 'nie',
        l.first_at,
        l.last_at,
        l.messages,
        l.law_questions,
        l.items.map(i => i.question).join(' | '),
      ]
        .map(esc)
        .join(';'),
    ),
  ].join('\n')
}

/** Superadmin: kto bez konta pisał do MiSKi na WhatsAppie (numer, pytania, daty) – żeby można było się odezwać. */
export default function WhatsAppGuestsPage() {
  const [days, setDays] = useState(30)
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [onlyLaw, setOnlyLaw] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/nimda/whatsapp-bez-konta?days=${days}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setData(d)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => {
    load()
  }, [load])

  const leads = (data?.leads ?? []).filter(l => !onlyLaw || l.law_questions > 0)

  const exportCsv = () => {
    const blob = new Blob(['\uFEFF' + toCsv(leads)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `whatsapp-bez-konta-${new Date().toISOString().slice(0, 10)}.csv`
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
          <h1 className="text-2xl font-bold">WhatsApp: osoby bez konta</h1>
          <p className="text-sm text-zinc-400">
            Kto pisał do MiSKi z numeru spoza MiSK: pytania o przepisy (3 dziennie z kompendium) i o program. Przycisk
            „Napisz” otwiera rozmowę w Twoim WhatsAppie.{' '}
            <Link href="/nimda/rozmowy-miska" className="underline hover:text-zinc-200">
              Wszystkie rozmowy z MiSKą
            </Link>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Okres" className={select} value={days} onChange={e => setDays(Number(e.target.value))}>
            <option value={7}>7 dni</option>
            <option value={30}>30 dni</option>
            <option value={90}>90 dni</option>
            <option value={365}>rok</option>
          </select>
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={!leads.length}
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
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ['Osoby', s.people],
            ['Wiadomości', s.messages],
            ['Pytania o przepisy', s.law_questions],
            ['Założyli już konto', s.with_account],
          ].map(([label, value]) => (
            <Card key={label} className="border-zinc-800 bg-zinc-900/60">
              <CardContent className="p-4">
                <div className="text-xs text-zinc-400">{label}</div>
                <div className="text-2xl font-semibold">{value}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <label className="flex items-center gap-2 text-sm text-zinc-300">
        <input type="checkbox" checked={onlyLaw} onChange={e => setOnlyLaw(e.target.checked)} />
        Tylko osoby, które pytały o przepisy
      </label>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {loading && !data && (
        <p className="flex items-center gap-2 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytuję…
        </p>
      )}
      {data && !leads.length && <p className="text-sm text-zinc-400">Nikt bez konta nie pisał w tym okresie.</p>}

      <div className="space-y-3">
        {leads.map(l => (
          <Card key={l.phone} className="border-zinc-800 bg-zinc-900/60">
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base">{l.phone}</span>
                    {l.name && <span className="text-zinc-300">{l.name}</span>}
                    {l.hasAccount && (
                      <Badge variant="outline" className="border-emerald-500/50 text-emerald-300">
                        <UserCheck className="mr-1 h-3 w-3" /> ma już konto
                      </Badge>
                    )}
                  </div>
                  <div className="text-xs text-zinc-400">
                    {fmt(l.first_at)} – {fmt(l.last_at)} · wiadomości: {l.messages}
                    {l.law_questions > 0 && (
                      <>
                        {' · '}
                        <Scale className="inline h-3 w-3" /> o przepisy: {l.law_questions}
                      </>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-zinc-700 bg-zinc-900"
                    onClick={() => setOpen(open === l.phone ? null : l.phone)}
                  >
                    {open === l.phone ? 'Zwiń' : 'Pytania'}
                  </Button>
                  <Button asChild size="sm" className="bg-emerald-700 hover:bg-emerald-600">
                    <a href={leadWaHref(l.phone)} target="_blank" rel="noopener noreferrer">
                      <MessageCircle className="mr-2 h-4 w-4" /> Napisz
                    </a>
                  </Button>
                </div>
              </div>
              {open === l.phone && (
                <ul className="space-y-2 border-t border-zinc-800 pt-3">
                  {l.items.map((it, i) => (
                    <li key={i} className="space-y-1 text-sm">
                      <div className="flex items-center gap-2 text-xs text-zinc-400">
                        <span>{fmt(it.at)}</span>
                        <Badge variant="outline" className={KIND[it.kind].cls}>
                          {KIND[it.kind].label}
                        </Badge>
                      </div>
                      <p className="whitespace-pre-wrap text-zinc-100">{it.question || '(plik)'}</p>
                      {it.answer && (
                        <p className="whitespace-pre-wrap border-l-2 border-zinc-700 pl-3 text-zinc-400">{it.answer}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
