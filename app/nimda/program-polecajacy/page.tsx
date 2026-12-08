'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { BLOCK_REASON_LABEL, fmtMoney } from '@/lib/referral-program/texts'

interface Settings {
  enabled: boolean
  l1Pct: number
  l2Pct: number
  discountPct: number
  startDate: string
}
interface Person {
  name: string
  email: string
}
interface CodeRow {
  userId: string
  user: Person | null
  code: string
  creditCompany: string | null
  l1Pct: number | null
  l2Pct: number | null
  blocked: boolean
  note: string | null
  referrals: number
  earned: number
  used: number
  balance: number
}
interface RefRow {
  id: string
  createdAt: string
  referrer: Person | null
  level2: Person | null
  referredUser: Person | null
  referredCompany: { name: string; nip: string | null } | null
  nip: string | null
  kind: string
  status: string
  blockReason: string | null
  l1: number
  l2: number
}

const reasonLabel = (r: string | null) => (r ? (BLOCK_REASON_LABEL as Record<string, string>)[r] ?? r : '')

/** Panel superadmina → „Program polecający”: stawki, indywidualne stawki, salda, blokady nadużyć. */
export default function NimdaReferralPage() {
  const [tab, setTab] = useState<'codes' | 'refs'>('codes')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [codes, setCodes] = useState<CodeRow[]>([])
  const [refs, setRefs] = useState<RefRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch('/api/nimda/program-polecajacy', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Błąd')
      setSettings(d.settings)
      setCodes(d.codes)
      setRefs(d.referrals)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const call = async (method: string, body?: unknown, ok = 'Zapisano') => {
    setBusy(true)
    const r = await fetch('/api/nimda/program-polecajacy', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return toast.error(d?.error || 'Nie udało się zapisać')
    toast.success(method === 'POST' ? `Przeliczono: ${d.added ?? 0} nowych, ${d.changed ?? 0} zmienionych` : ok)
    void load()
  }

  const s = q.trim().toLowerCase()
  const match = (...v: (string | null | undefined)[]) => !s || v.some(x => (x ?? '').toLowerCase().includes(s))
  const codeList = useMemo(() => codes.filter(c => match(c.user?.name, c.user?.email, c.code, c.creditCompany)), [codes, s]) // eslint-disable-line react-hooks/exhaustive-deps
  const refList = useMemo(
    () => refs.filter(r => match(r.referrer?.name, r.referrer?.email, r.referredUser?.name, r.referredUser?.email, r.referredCompany?.name, r.nip)),
    [refs, s], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const blockedCount = refs.filter(r => r.status === 'blocked').length

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/nimda">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-white">Program polecający</h1>
            <p className="text-sm text-zinc-400">Prowizje od faktur MiSK poleconych firm: poziom 1 i 2, odliczanie od faktur, blokady nadużyć</p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void call('POST')}>
          <RefreshCw className="mr-1 h-4 w-4" /> Przelicz prowizje teraz
        </Button>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      {settings ? (
        <div className="rounded-lg border border-zinc-800 p-4">
          <p className="mb-3 font-medium text-white">Ustawienia ogólne</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="space-y-1 text-sm text-zinc-300">
              Poziom 1 (%)
              <Input type="number" step="0.1" value={settings.l1Pct} onChange={e => setSettings({ ...settings, l1Pct: Number(e.target.value) })} />
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              Poziom 2 (%)
              <Input type="number" step="0.1" value={settings.l2Pct} onChange={e => setSettings({ ...settings, l2Pct: Number(e.target.value) })} />
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              Liczymy faktury od
              <Input type="date" value={settings.startDate} onChange={e => setSettings({ ...settings, startDate: e.target.value })} />
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm text-zinc-300">
              <input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })} />
              Program włączony
            </label>
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            Prowizja od pełnej kwoty netto opłaconej faktury MiSK poleconej firmy. Najpierw pomniejsza fakturę polecającego (pozycja na fakturze cyklicznej), nadwyżka zostaje w saldzie. Wypłaty salda – do ustalenia z księgową.
          </p>
          <Button className="mt-3" size="sm" disabled={busy} onClick={() => void call('PUT', settings)}>
            Zapisz ustawienia
          </Button>
        </div>
      ) : (
        !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-lg border border-zinc-800 p-1" role="tablist">
          <Button size="sm" variant={tab === 'codes' ? 'secondary' : 'ghost'} onClick={() => setTab('codes')}>
            Polecający ({codes.length})
          </Button>
          <Button size="sm" variant={tab === 'refs' ? 'secondary' : 'ghost'} onClick={() => setTab('refs')}>
            Polecenia ({refs.length}
            {blockedCount ? `, zablokowane ${blockedCount}` : ''})
          </Button>
        </div>
        <Input className="max-w-xs" placeholder="Szukaj: osoba, e-mail, firma, ЄДРПОУ/РНОКПП, kod" value={q} onChange={e => setQ(e.target.value)} />
      </div>

      {tab === 'codes' ? (
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-sm text-zinc-300">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="p-2">Osoba</th>
                <th className="p-2">Kod</th>
                <th className="p-2">Odliczanie od firmy</th>
                <th className="p-2">Poleceń</th>
                <th className="p-2">Stawka 1 / 2 (%)</th>
                <th className="p-2 text-right">Naliczone</th>
                <th className="p-2 text-right">Odliczone</th>
                <th className="p-2 text-right">Saldo</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {codeList.map(c => (
                <CodeLine key={c.userId} row={c} settings={settings} busy={busy} onSave={b => void call('PATCH', { type: 'code', userId: c.userId, ...b })} />
              ))}
              {!codeList.length && (
                <tr>
                  <td colSpan={9} className="p-4 text-center text-zinc-500">
                    Brak linków polecających
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-sm text-zinc-300">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="p-2">Data</th>
                <th className="p-2">Polecający (poz. 1)</th>
                <th className="p-2">Poziom 2</th>
                <th className="p-2">Polecona firma / osoba</th>
                <th className="p-2">Rodzaj</th>
                <th className="p-2 text-right">Prowizja 1 / 2</th>
                <th className="p-2">Status</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {refList.map(r => (
                <tr key={r.id} className="border-t border-zinc-800">
                  <td className="p-2 whitespace-nowrap">{r.createdAt.slice(0, 10)}</td>
                  <td className="p-2">{r.referrer?.name ?? '—'}<div className="text-xs text-zinc-500">{r.referrer?.email}</div></td>
                  <td className="p-2">{r.level2?.name ?? '—'}</td>
                  <td className="p-2">
                    {r.referredCompany?.name ?? r.referredUser?.name ?? '—'}
                    <div className="text-xs text-zinc-500">{[r.nip && `Kod ${r.nip}`, r.referredUser?.email].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="p-2">{r.kind === 'office' ? 'Biuro' : 'Firma'}</td>
                  <td className="p-2 text-right whitespace-nowrap">
                    {fmtMoney(r.l1)} / {fmtMoney(r.l2)}
                  </td>
                  <td className="p-2">
                    {r.status === 'active' ? <Badge variant="secondary">Aktywne</Badge> : <Badge variant="destructive">Zablokowane</Badge>}
                    {r.blockReason && <div className="text-xs text-zinc-500">{reasonLabel(r.blockReason)}</div>}
                  </td>
                  <td className="p-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void call('PATCH', { type: 'referral', id: r.id, status: r.status === 'active' ? 'blocked' : 'active', reason: 'admin' }, r.status === 'active' ? 'Zablokowano, prowizje cofnięte' : 'Odblokowano')}
                    >
                      {r.status === 'active' ? 'Zablokuj' : 'Odblokuj'}
                    </Button>
                  </td>
                </tr>
              ))}
              {!refList.length && (
                <tr>
                  <td colSpan={8} className="p-4 text-center text-zinc-500">
                    Brak poleceń
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function CodeLine({ row, settings, busy, onSave }: { row: CodeRow; settings: Settings | null; busy: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [l1, setL1] = useState(row.l1Pct === null ? '' : String(row.l1Pct))
  const [l2, setL2] = useState(row.l2Pct === null ? '' : String(row.l2Pct))
  const dirty = l1 !== (row.l1Pct === null ? '' : String(row.l1Pct)) || l2 !== (row.l2Pct === null ? '' : String(row.l2Pct))
  return (
    <tr className="border-t border-zinc-800">
      <td className="p-2">
        {row.user?.name ?? '—'}
        <div className="text-xs text-zinc-500">{row.user?.email}</div>
        {row.blocked && <Badge variant="destructive">Link zablokowany</Badge>}
      </td>
      <td className="p-2 font-mono">{row.code}</td>
      <td className="p-2">{row.creditCompany ?? '—'}</td>
      <td className="p-2">{row.referrals}</td>
      <td className="p-2">
        <div className="flex items-center gap-1">
          <Input className="h-8 w-16" placeholder={String(settings?.l1Pct ?? '')} value={l1} onChange={e => setL1(e.target.value)} />
          <Input className="h-8 w-16" placeholder={String(settings?.l2Pct ?? '')} value={l2} onChange={e => setL2(e.target.value)} />
          {dirty && (
            <Button size="sm" className="h-8" disabled={busy} onClick={() => onSave({ l1Pct: l1, l2Pct: l2 })}>
              Zapisz
            </Button>
          )}
        </div>
      </td>
      <td className="p-2 text-right whitespace-nowrap">{fmtMoney(row.earned)}</td>
      <td className="p-2 text-right whitespace-nowrap">{fmtMoney(row.used)}</td>
      <td className="p-2 text-right whitespace-nowrap font-medium text-white">{fmtMoney(row.balance)}</td>
      <td className="p-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onSave({ blocked: !row.blocked })}>
          {row.blocked ? 'Odblokuj link' : 'Zablokuj link'}
        </Button>
      </td>
    </tr>
  )
}
