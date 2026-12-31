'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Ban, Check, Loader2, MailWarning, RefreshCw, ShieldCheck, X } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import type { BlockRow, QuarantineRow, RejectedRow } from '@/lib/email/inbound-guard'
import { FLOOD_LIMIT, PROBE_LIMIT, AUTO_BLOCK_HOURS } from '@/lib/email/inbound-guard-limits'

const fmt = (s: string) =>
  new Date(s).toLocaleString(APP_LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

const REASON_LABEL: Record<RejectedRow['reason'], string> = {
  unknown_address: 'Nieistniejący adres',
  blocked: 'Nadawca zablokowany',
  dangerous_file: 'Niebezpieczny plik',
  quarantine_rejected: 'Odrzucony z kwarantanny',
}

/** Superadmin: ochrona adresów firm …@pl.misk.work – kwarantanna, zgadywanie adresów, blokady nadawców. */
export default function MailGuardPage() {
  const [days, setDays] = useState(7)
  const [data, setData] = useState<{
    quarantine: QuarantineRow[]
    rejected: RejectedRow[]
    blocks: BlockRow[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [newBlock, setNewBlock] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch(`/api/nimda/poczta?days=${days}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się pobrać danych')
      setData(json)
    } catch (e) {
      setError((e as Error).message)
      setData({ quarantine: [], rejected: [], blocks: [] })
    }
  }, [days])

  useEffect(() => {
    void load()
  }, [load])

  const act = async (key: string, body: Record<string, unknown>, ok: string) => {
    setBusy(key)
    setInfo(null)
    setError(null)
    try {
      const res = await fetch('/api/nimda/poczta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się')
      setInfo(ok)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const pending = useMemo(() => (data?.quarantine ?? []).filter(q => q.status === 'pending'), [data])
  const decided = useMemo(() => (data?.quarantine ?? []).filter(q => q.status !== 'pending'), [data])

  const stats = useMemo(() => {
    const r = data?.rejected ?? []
    const dayAgo = Date.now() - 86400_000
    const unknown = r.filter(x => x.reason === 'unknown_address')
    const bySender = new Map<string, { from: string; count: number; addresses: Set<string>; last: string }>()
    for (const x of unknown) {
      const k = x.from_email ?? '?'
      const v = bySender.get(k) ?? { from: k, count: 0, addresses: new Set<string>(), last: x.created_at }
      v.count++
      if (x.recipient) v.addresses.add(x.recipient)
      bySender.set(k, v)
    }
    return {
      unknown24: unknown.filter(x => new Date(x.created_at).getTime() > dayAgo).length,
      blocked24: r.filter(x => x.reason === 'blocked' && new Date(x.created_at).getTime() > dayAgo).length,
      files: r.filter(x => x.reason === 'dangerous_file').length,
      top: [...bySender.values()].sort((a, b) => b.addresses.size - a.addresses.size).slice(0, 10),
    }
  }, [data])

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
            <ShieldCheck className="h-6 w-6 text-emerald-400" /> Ochrona poczty
          </h1>
          <p className="max-w-3xl text-sm text-zinc-400">
            Maile na adresy firm …@pl.misk.work. Podejrzane (niebezpieczny załącznik, podszywanie się pod nadawcę,
            archiwum od niepotwierdzonego nadawcy, ponad {FLOOD_LIMIT} maili w godzinę) czekają tu na decyzję – firma
            ich nie widzi. Nadawca, który w godzinę trafi w {PROBE_LIMIT} nieistniejących adresów, jest blokowany na{' '}
            {AUTO_BLOCK_HOURS} h automatycznie.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {[1, 7, 30].map(d => (
            <Button key={d} size="sm" variant={days === d ? 'default' : 'outline'} onClick={() => setDays(d)}>
              {d === 1 ? 'Doba' : `${d} dni`}
            </Button>
          ))}
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="mr-1 h-4 w-4" /> Odśwież
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {info && <p className="text-sm text-emerald-400">{info}</p>}

      {!data ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              {
                label: 'W kwarantannie',
                value: pending.length,
                tone: pending.length ? 'text-amber-300' : 'text-white',
              },
              { label: 'Nieistniejące adresy (24 h)', value: stats.unknown24, tone: 'text-white' },
              { label: 'Od zablokowanych (24 h)', value: stats.blocked24, tone: 'text-white' },
              { label: 'Zatrzymane pliki', value: stats.files, tone: stats.files ? 'text-red-300' : 'text-white' },
            ].map(s => (
              <Card key={s.label} className="border-zinc-800 bg-zinc-900">
                <CardContent className="p-4">
                  <p className="text-xs text-zinc-400">{s.label}</p>
                  <p className={`text-2xl font-semibold ${s.tone}`}>{s.value}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-white">
                <MailWarning className="h-5 w-5 text-amber-400" /> Kwarantanna – do sprawdzenia
              </CardTitle>
              <CardDescription className="text-zinc-400">
                „Wpuść” – mail trafia do firmy jak zwykle (pliki dalej sprawdza skaner). „Odrzuć” – firma go nie
                dostanie. Resend trzyma maile kilka dni, więc decyzję podejmij szybko.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {pending.length === 0 ? (
                <p className="text-sm text-zinc-400">Nic nie czeka.</p>
              ) : (
                pending.map(q => (
                  <div key={q.id} className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2 text-zinc-400">
                      <span className="text-zinc-300">{fmt(q.created_at)}</span>
                      <span>·</span>
                      <span className="font-medium text-zinc-100">{q.company_name ?? q.company_id}</span>
                      <span>({q.token}@…)</span>
                      <span>·</span>
                      <span>od {q.from_email || 'nieznanego nadawcy'}</span>
                    </div>
                    <p className="text-zinc-200">{q.subject || '(bez tematu)'}</p>
                    <ul className="list-disc pl-5 text-amber-300">
                      {q.reasons.map(r => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                    <p className="text-xs text-zinc-400">Weryfikacja nadawcy: {q.auth ?? '—'}</p>
                    {q.attachment_list && q.attachment_list.length > 0 && (
                      <p className="text-xs text-zinc-400">
                        Załączniki: {q.attachment_list.map(a => a.name).join(', ')}
                      </p>
                    )}
                    {q.body_text && (
                      <div>
                        <button
                          type="button"
                          className="text-xs text-sky-400 hover:underline"
                          onClick={() => setOpen(open === q.id ? null : q.id)}
                        >
                          {open === q.id ? 'Ukryj treść' : 'Pokaż treść (jako tekst, linki nieaktywne)'}
                        </button>
                        {open === q.id && (
                          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-zinc-900 p-2 text-xs text-zinc-300">
                            {q.body_text}
                          </pre>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        size="sm"
                        disabled={!!busy}
                        onClick={() =>
                          act(`r-${q.id}`, { action: 'release', id: q.id }, 'Wpuszczono – mail trafia do firmy.')
                        }
                      >
                        {busy === `r-${q.id}` ? (
                          <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                        ) : (
                          <Check className="mr-1 h-4 w-4" />
                        )}
                        Wpuść
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!!busy}
                        onClick={() => act(`x-${q.id}`, { action: 'reject', id: q.id }, 'Odrzucono.')}
                      >
                        <X className="mr-1 h-4 w-4" /> Odrzuć
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={!!busy || !q.from_email}
                        onClick={() =>
                          act(
                            `b-${q.id}`,
                            { action: 'reject', id: q.id, block: true },
                            `Odrzucono i zablokowano ${q.from_email}.`,
                          )
                        }
                      >
                        <Ban className="mr-1 h-4 w-4" /> Odrzuć i zablokuj nadawcę
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader>
              <CardTitle className="text-white">Zablokowani nadawcy (wszystkie firmy)</CardTitle>
              <CardDescription className="text-zinc-400">
                Maile od nich nie trafiają do żadnej firmy, zostaje tylko ślad w historii. Blokady automatyczne kończą
                się same po {AUTO_BLOCK_HOURS} h.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex max-w-lg gap-2">
                <Input
                  placeholder="jan@firma.pl albo @firma.pl"
                  value={newBlock}
                  onChange={e => setNewBlock(e.target.value)}
                  className="border-zinc-800 bg-zinc-950 text-white"
                />
                <Button
                  disabled={!!busy || !newBlock.trim()}
                  onClick={async () => {
                    await act('block', { action: 'block', sender: newBlock }, 'Zablokowano.')
                    setNewBlock('')
                  }}
                >
                  Zablokuj
                </Button>
              </div>
              {data.blocks.length === 0 ? (
                <p className="text-sm text-zinc-400">Brak blokad.</p>
              ) : (
                data.blocks.map(b => (
                  <div key={b.sender} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium text-zinc-100">{b.sender}</span>
                    <Badge variant="outline" className="border-zinc-700 text-zinc-400">
                      {b.created_by === 'auto' ? 'auto' : 'ręcznie'}
                    </Badge>
                    <span className="text-zinc-400">{b.reason}</span>
                    <span className="text-xs text-zinc-400">
                      {b.expires_at ? `do ${fmt(b.expires_at)}` : 'bez końca'} · zatrzymano {b.hits}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!!busy}
                      onClick={() => act(`u-${b.sender}`, { action: 'unblock', sender: b.sender }, 'Odblokowano.')}
                    >
                      Odblokuj
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {stats.top.length > 0 && (
            <Card className="border-zinc-800 bg-zinc-900">
              <CardHeader>
                <CardTitle className="text-white">Kto trafia w nieistniejące adresy</CardTitle>
                <CardDescription className="text-zinc-400">
                  Wielu różnych adresów od jednego nadawcy = zgadywanie adresów firm.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {stats.top.map(t => (
                  <div key={t.from} className="flex flex-wrap items-center gap-3">
                    <span className="w-56 truncate text-zinc-100" title={t.from}>
                      {t.from}
                    </span>
                    <span className="text-zinc-400">
                      {t.count} maili · {t.addresses.size} adresów
                    </span>
                    <span className="truncate text-xs text-zinc-400">{[...t.addresses].slice(0, 5).join(', ')}</span>
                    {t.from.includes('@') && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!!busy}
                        onClick={() => act(`t-${t.from}`, { action: 'block', sender: t.from }, 'Zablokowano.')}
                      >
                        Zablokuj
                      </Button>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader>
              <CardTitle className="text-white">Historia: maile, które nie trafiły do firm</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {data.rejected.length === 0 && decided.length === 0 ? (
                <p className="text-zinc-400">Brak w tym okresie.</p>
              ) : (
                <>
                  {decided.map(q => (
                    <div key={q.id} className="flex flex-wrap gap-2 text-zinc-400">
                      <span className="text-zinc-300">{fmt(q.created_at)}</span>
                      <Badge
                        variant="outline"
                        className={q.status === 'released' ? 'border-emerald-700 text-emerald-300' : 'border-zinc-700'}
                      >
                        {q.status === 'released' ? 'Wpuszczony' : 'Odrzucony'}
                      </Badge>
                      <span>{q.from_email}</span>
                      <span>→ {q.company_name ?? q.token}</span>
                      <span className="text-zinc-400">{q.subject}</span>
                      {q.decided_by_name && <span className="text-xs text-zinc-400">({q.decided_by_name})</span>}
                    </div>
                  ))}
                  {data.rejected.slice(0, 300).map(r => (
                    <div key={r.id} className="flex flex-wrap gap-2 text-zinc-400">
                      <span className="text-zinc-300">{fmt(r.created_at)}</span>
                      <Badge
                        variant="outline"
                        className={r.reason === 'dangerous_file' ? 'border-red-700 text-red-300' : 'border-zinc-700'}
                      >
                        {REASON_LABEL[r.reason] ?? r.reason}
                      </Badge>
                      <span>{r.from_email || '—'}</span>
                      <span>→ {r.recipient || '—'}</span>
                      {r.subject && <span className="text-zinc-400">{r.subject}</span>}
                      {r.detail && <span className="text-xs text-zinc-400">{r.detail}</span>}
                    </div>
                  ))}
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
