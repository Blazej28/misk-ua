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
  l3Pct: number
  discountPct: number
  startDate: string
}
interface Person {
  name: string
  email: string
}
/** Właściciel linku: osoba (link prywatny) albo firma (link firmy). */
interface Owner {
  kind: 'private' | 'company'
  name: string
  detail: string | null
}
interface CodeRow {
  id: string
  owner: Owner | null
  code: string
  l1Pct: number | null
  l2Pct: number | null
  l3Pct: number | null
  blocked: boolean
  note: string | null
  partnerPct: number | null
  partnerMonths: number | null
  partnerSince: string | null
  referrals: number
  /** Ile link ma „pod sobą”: polecone na poziomie 1 (firmy, osoby), 2 i 3 – tylko aktywne. */
  downline: { l1: number; l1Companies: number; l1People: number; l2: number; l3: number; total: number }
  earnedByLevel: { l1: number; l2: number; l3: number }
  earned: number
  used: number
  balance: number
}
interface RefRow {
  id: string
  createdAt: string
  source: 'link' | 'admin'
  referrer: Owner | null
  /** Linki poziomu 1, 2 i 3 tego polecenia (do filtra „polecenia linku”). */
  codeIds: string[]
  level2: Owner | null
  level3: Owner | null
  referredUser: Person | null
  referredCompany: { name: string; nip: string | null } | null
  nip: string | null
  kind: string
  status: string
  blockReason: string | null
  l1: number
  l2: number
  l3: number
}

interface Summary {
  referrers: number
  referredCompanies: number
  referredPeople: number
  withLevel2: number
  blocked: number
  earned: { l1: number; l2: number; l3: number }
  used: number
  balance: number
}

const ownerLabel = (o: Owner | null) => (o ? `${o.name}${o.kind === 'private' ? ' (prywatnie)' : ''}` : '—')
const reasonLabel = (r: string | null) => (r ? ((BLOCK_REASON_LABEL as Record<string, string>)[r] ?? r) : '')

/** Panel superadmina → „Program polecający”: stawki, indywidualne stawki, salda, blokady nadużyć. */
export default function NimdaReferralPage() {
  const [tab, setTab] = useState<'codes' | 'refs'>('codes')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [codes, setCodes] = useState<CodeRow[]>([])
  const [refs, setRefs] = useState<RefRow[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [onlyActive, setOnlyActive] = useState(true)
  const [codeFilter, setCodeFilter] = useState<CodeRow | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [assign, setAssign] = useState({ referrer: '', referredNip: '' })

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch('/api/nimda/program-polecajacy', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Błąd')
      setSettings(d.settings)
      setCodes(d.codes)
      setRefs(d.referrals)
      setSummary(d.summary ?? null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const call = async (method: string, body?: unknown, ok = 'Zapisano', query = '') => {
    setBusy(true)
    const r = await fetch(`/api/nimda/program-polecajacy${query}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) {
      toast.error(d?.error || 'Nie udało się zapisać')
      return false
    }
    toast.success(
      method === 'POST' && !body ? `Przeliczono: ${d.added ?? 0} nowych, ${d.changed ?? 0} zmienionych` : ok,
    )
    void load()
    return true
  }

  const s = q.trim().toLowerCase()
  const match = (...v: (string | null | undefined)[]) => !s || v.some(x => (x ?? '').toLowerCase().includes(s))
  // Najpierw ci, którzy mają najwięcej pod sobą; linki bez poleceń i prowizji domyślnie ukryte
  const codeList = useMemo(
    () =>
      codes
        .filter(c => !onlyActive || c.downline.total > 0 || c.earned > 0 || c.partnerPct !== null || c.blocked)
        .filter(c => match(c.owner?.name, c.owner?.detail, c.code))
        .sort((a, b) => b.downline.total - a.downline.total || b.earned - a.earned),
    [codes, s, onlyActive], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const refList = useMemo(
    () =>
      refs.filter(
        r =>
          (!codeFilter || r.codeIds.includes(codeFilter.id)) &&
          match(
            r.referrer?.name,
            r.referrer?.detail,
            r.level2?.name,
            r.level3?.name,
            r.referredUser?.name,
            r.referredUser?.email,
            r.referredCompany?.name,
            r.nip,
          ),
      ),
    [refs, s, codeFilter], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const blockedCount = refs.filter(r => r.status === 'blocked').length

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link aria-label="Wstecz" href="/nimda">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-white">Program polecający</h1>
            <p className="text-sm text-zinc-400">
              Prowizje od faktur MiSK poleconych firm: poziomy 1–3, linki osób i firm, odliczanie od faktur, blokady
              nadużyć.{' '}
              <a href="/polecaj" target="_blank" rel="noreferrer" className="underline">
                Publiczny opis programu
              </a>
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void call('POST')}>
          <RefreshCw className="mr-1 h-4 w-4" /> Przelicz prowizje teraz
        </Button>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      {summary && (
        <div className="grid gap-3 sm:grid-cols-4">
          <SummaryCard
            label="Polecający z poleceniami"
            value={String(summary.referrers)}
            hint={`polecone firmy: ${summary.referredCompanies}, osoby: ${summary.referredPeople}`}
          />
          <SummaryCard
            label="Polecenia z łańcucha (poziom 2+)"
            value={String(summary.withLevel2)}
            hint={summary.blocked ? `zablokowane: ${summary.blocked}` : 'bez zablokowanych'}
          />
          <SummaryCard
            label="Prowizje naliczone"
            value={fmtMoney(summary.earned.l1 + summary.earned.l2 + summary.earned.l3)}
            hint={`poz. 1: ${fmtMoney(summary.earned.l1)} · 2: ${fmtMoney(summary.earned.l2)} · 3: ${fmtMoney(summary.earned.l3)}`}
          />
          <SummaryCard
            label="Do rozliczenia (saldo)"
            value={fmtMoney(summary.balance)}
            hint={`odliczone od faktur MiSK: ${fmtMoney(summary.used)}`}
          />
        </div>
      )}

      {settings ? (
        <div className="rounded-lg border border-zinc-800 p-4">
          <p className="mb-3 font-medium text-white">Ustawienia ogólne</p>
          <div className="grid gap-3 sm:grid-cols-5">
            <label className="space-y-1 text-sm text-zinc-300">
              Poziom 1 (%)
              <Input
                type="number"
                step="0.1"
                value={settings.l1Pct}
                onChange={e => setSettings({ ...settings, l1Pct: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              Poziom 2 (%)
              <Input
                type="number"
                step="0.1"
                value={settings.l2Pct}
                onChange={e => setSettings({ ...settings, l2Pct: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              Poziom 3 (%, 0 = brak)
              <Input
                type="number"
                step="0.1"
                value={settings.l3Pct}
                onChange={e => setSettings({ ...settings, l3Pct: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              Liczymy faktury od
              <Input
                type="date"
                value={settings.startDate}
                onChange={e => setSettings({ ...settings, startDate: e.target.value })}
              />
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={e => setSettings({ ...settings, enabled: e.target.checked })}
              />
              Program włączony
            </label>
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            Prowizja od pełnej kwoty netto opłaconej faktury MiSK poleconej firmy. Prowizja należy do linku: link firmy
            pomniejsza fakturę MiSK tej firmy (pozycja na fakturze cyklicznej), link prywatny zbiera saldo osoby.
            Nadwyżka zostaje w saldzie. Wypłaty salda – do ustalenia z księgową.
          </p>
          <Button className="mt-3" size="sm" disabled={busy} onClick={() => void call('PUT', settings)}>
            Zapisz ustawienia
          </Button>
        </div>
      ) : (
        !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      )}

      <div className="rounded-lg border border-zinc-800 p-4">
        <p className="mb-1 font-medium text-white">Przypisz polecenie ręcznie</p>
        <p className="mb-3 text-xs text-zinc-500">
          Np. firma przyszła z polecenia przed startem programu. Polecający: kod firmy (ЄДРПОУ/РНОКПП) (link firmy) albo
          e-mail osoby (link prywatny). Prowizje liczą się od faktur od daty startu programu.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-sm text-zinc-300">
            Polecający (kod firmy (ЄДРПОУ/РНОКПП) albo e-mail)
            <Input
              className="w-64"
              value={assign.referrer}
              onChange={e => setAssign({ ...assign, referrer: e.target.value })}
            />
          </label>
          <label className="space-y-1 text-sm text-zinc-300">
            Polecona firma (kod ЄДРПОУ/РНОКПП)
            <Input
              className="w-48"
              value={assign.referredNip}
              onChange={e => setAssign({ ...assign, referredNip: e.target.value })}
            />
          </label>
          <Button
            size="sm"
            disabled={busy || !assign.referrer.trim() || !assign.referredNip.trim()}
            onClick={async () => {
              if (await call('POST', { type: 'assign', ...assign }, 'Przypisano polecenie'))
                setAssign({ referrer: '', referredNip: '' })
            }}
          >
            Przypisz
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-lg border border-zinc-800 p-1" role="tablist">
          <Button size="sm" variant={tab === 'codes' ? 'secondary' : 'ghost'} onClick={() => setTab('codes')}>
            Polecający ({codeList.length})
          </Button>
          <Button
            size="sm"
            variant={tab === 'refs' ? 'secondary' : 'ghost'}
            onClick={() => {
              setCodeFilter(null)
              setTab('refs')
            }}
          >
            Polecenia ({refs.length}
            {blockedCount ? `, zablokowane ${blockedCount}` : ''})
          </Button>
        </div>
        {tab === 'codes' && (
          <label className="flex items-center gap-1 text-sm text-zinc-400">
            <input type="checkbox" checked={onlyActive} onChange={e => setOnlyActive(e.target.checked)} />
            Tylko z poleceniami ({codes.filter(c => c.downline.total > 0).length})
          </label>
        )}
        {tab === 'refs' && codeFilter && (
          <Badge variant="secondary" className="gap-1">
            Pod linkiem: {ownerLabel(codeFilter.owner)} ({codeFilter.code}), poziomy 1–3
            <button type="button" aria-label="Pokaż wszystkie" className="ml-1" onClick={() => setCodeFilter(null)}>
              ×
            </button>
          </Badge>
        )}
        <Input
          className="max-w-xs"
          placeholder="Szukaj: osoba, e-mail, firma, ЄДРПОУ/РНОКПП, kod"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>

      {tab === 'codes' ? (
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-sm text-zinc-300">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="p-2">Link (firma / osoba)</th>
                <th className="p-2">Kod</th>
                <th
                  className="p-2"
                  title="Polecone bezpośrednio (poziom 1) / przez poleconych (poziom 2) / poziom niżej (3)"
                >
                  Pod sobą 1 / 2 / 3
                </th>
                <th className="p-2">Stawka 1 / 2 / 3 (%)</th>
                <th
                  className="p-2"
                  title="Np. agencja, która sama opłaca kampanie: procent poziomu 1 przez N miesięcy od przyjścia każdej firmy z tego linku, potem zwykła stawka"
                >
                  Stawka partnerska (% / mies. / od)
                </th>
                <th className="p-2 text-right">Naliczone</th>
                <th className="p-2 text-right">Odliczone</th>
                <th className="p-2 text-right">Saldo</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {codeList.map(c => (
                <CodeLine
                  key={c.id}
                  row={c}
                  settings={settings}
                  busy={busy}
                  onSave={b => void call('PATCH', { type: 'code', codeId: c.id, ...b })}
                  onShowRefs={() => {
                    setCodeFilter(c)
                    setTab('refs')
                  }}
                />
              ))}
              {!codeList.length && (
                <tr>
                  <td colSpan={9} className="p-4 text-center text-zinc-500">
                    {onlyActive && codes.length ? 'Nikt jeszcze nikogo nie polecił' : 'Brak linków polecających'}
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
                <th className="p-2">Poziom 2 / 3</th>
                <th className="p-2">Polecona firma / osoba</th>
                <th className="p-2">Rodzaj</th>
                <th className="p-2 text-right">Prowizja 1 / 2 / 3</th>
                <th className="p-2">Status</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {refList.map(r => (
                <tr key={r.id} className="border-t border-zinc-800">
                  <td className="p-2 whitespace-nowrap">
                    {r.createdAt.slice(0, 10)}
                    {r.source === 'admin' && <div className="text-xs text-zinc-500">ręcznie</div>}
                  </td>
                  <td className="p-2">
                    {ownerLabel(r.referrer)}
                    <div className="text-xs text-zinc-500">{r.referrer?.detail}</div>
                  </td>
                  <td className="p-2">
                    {ownerLabel(r.level2)}
                    {r.level3 && <div className="text-xs text-zinc-500">{ownerLabel(r.level3)}</div>}
                  </td>
                  <td className="p-2">
                    {r.referredCompany?.name ?? r.referredUser?.name ?? '—'}
                    <div className="text-xs text-zinc-500">
                      {[r.nip && `NIP ${r.nip}`, r.referredUser?.email].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td className="p-2">{r.kind === 'office' ? 'Biuro' : 'Firma'}</td>
                  <td className="p-2 text-right whitespace-nowrap">
                    {fmtMoney(r.l1)} / {fmtMoney(r.l2)} / {fmtMoney(r.l3)}
                  </td>
                  <td className="p-2">
                    {r.status === 'active' ? (
                      <Badge variant="secondary">Aktywne</Badge>
                    ) : (
                      <Badge variant="destructive">Zablokowane</Badge>
                    )}
                    {r.blockReason && <div className="text-xs text-zinc-500">{reasonLabel(r.blockReason)}</div>}
                  </td>
                  <td className="p-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void call(
                          'PATCH',
                          {
                            type: 'referral',
                            id: r.id,
                            status: r.status === 'active' ? 'blocked' : 'active',
                            reason: 'admin',
                          },
                          r.status === 'active' ? 'Zablokowano, prowizje cofnięte' : 'Odblokowano',
                        )
                      }
                    >
                      {r.status === 'active' ? 'Zablokuj' : 'Odblokuj'}
                    </Button>
                    {r.source === 'admin' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-1 text-red-400"
                        disabled={busy}
                        onClick={() =>
                          void call('DELETE', undefined, 'Usunięto polecenie', `?id=${encodeURIComponent(r.id)}`)
                        }
                      >
                        Usuń
                      </Button>
                    )}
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

function CodeLine({
  row,
  settings,
  busy,
  onSave,
  onShowRefs,
}: {
  row: CodeRow
  settings: Settings | null
  busy: boolean
  onSave: (b: Record<string, unknown>) => void
  onShowRefs: () => void
}) {
  const [l1, setL1] = useState(row.l1Pct === null ? '' : String(row.l1Pct))
  const [l2, setL2] = useState(row.l2Pct === null ? '' : String(row.l2Pct))
  const [l3, setL3] = useState(row.l3Pct === null ? '' : String(row.l3Pct))
  const str = (v: number | null) => (v === null ? '' : String(v))
  const dirty = l1 !== str(row.l1Pct) || l2 !== str(row.l2Pct) || l3 !== str(row.l3Pct)
  const [pp, setPp] = useState(str(row.partnerPct))
  const [pm, setPm] = useState(row.partnerMonths === null ? '24' : String(row.partnerMonths))
  const [ps, setPs] = useState(row.partnerSince ?? '')
  const partnerDirty =
    pp !== str(row.partnerPct) ||
    (pp !== '' && (pm !== String(row.partnerMonths ?? '') || ps !== (row.partnerSince ?? '')))
  return (
    <tr className="border-t border-zinc-800">
      <td className="p-2">
        {ownerLabel(row.owner)}
        <div className="text-xs text-zinc-500">
          {row.owner?.kind === 'company' && row.owner.detail ? `NIP ${row.owner.detail}` : row.owner?.detail}
        </div>
        {row.blocked && <Badge variant="destructive">Link zablokowany</Badge>}
      </td>
      <td className="p-2 font-mono">{row.code}</td>
      <td className="p-2 whitespace-nowrap">
        {row.downline.total ? (
          <button type="button" className="text-left underline-offset-2 hover:underline" onClick={onShowRefs}>
            <span className="font-medium text-white">{row.downline.l1}</span> / {row.downline.l2} / {row.downline.l3}
            <div className="text-xs text-zinc-500">
              firmy {row.downline.l1Companies} · osoby {row.downline.l1People}
            </div>
          </button>
        ) : (
          <span className="text-zinc-500">0 / 0 / 0</span>
        )}
      </td>
      <td className="p-2">
        <div className="flex items-center gap-1">
          <Input
            className="h-8 w-16"
            placeholder={String(settings?.l1Pct ?? '')}
            value={l1}
            onChange={e => setL1(e.target.value)}
          />
          <Input
            className="h-8 w-16"
            placeholder={String(settings?.l2Pct ?? '')}
            value={l2}
            onChange={e => setL2(e.target.value)}
          />
          <Input
            className="h-8 w-16"
            placeholder={String(settings?.l3Pct ?? '')}
            value={l3}
            onChange={e => setL3(e.target.value)}
          />
          {dirty && (
            <Button
              size="sm"
              className="h-8"
              disabled={busy}
              onClick={() => onSave({ l1Pct: l1, l2Pct: l2, l3Pct: l3 })}
            >
              Zapisz
            </Button>
          )}
        </div>
      </td>
      <td className="p-2">
        <div className="flex items-center gap-1">
          <Input
            className="h-8 w-14"
            placeholder="—"
            value={pp}
            onChange={e => setPp(e.target.value)}
            aria-label="Stawka partnerska %"
          />
          <Input className="h-8 w-14" value={pm} onChange={e => setPm(e.target.value)} aria-label="Liczba miesięcy" />
          <Input
            className="h-8 w-36"
            type="date"
            value={ps}
            onChange={e => setPs(e.target.value)}
            aria-label="Od kiedy (puste = dziś)"
          />
          {partnerDirty && (
            <Button
              size="sm"
              className="h-8"
              disabled={busy}
              onClick={() => onSave({ partnerPct: pp, partnerMonths: pm, partnerSince: ps })}
            >
              Zapisz
            </Button>
          )}
        </div>
        {row.partnerPct !== null && (
          <Badge className="mt-1 bg-amber-500/20 text-amber-300">
            Partner: {row.partnerPct}% przez {row.partnerMonths} mies.
            {row.partnerSince ? ` (firmy od ${row.partnerSince})` : ''}
          </Badge>
        )}
      </td>
      <td className="p-2 text-right whitespace-nowrap">
        {fmtMoney(row.earned)}
        {row.earned > 0 && (
          <div className="text-xs text-zinc-500">
            1: {fmtMoney(row.earnedByLevel.l1)} · 2: {fmtMoney(row.earnedByLevel.l2)} · 3:{' '}
            {fmtMoney(row.earnedByLevel.l3)}
          </div>
        )}
      </td>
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

function SummaryCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 p-3">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="text-2xl font-semibold text-white">{value}</p>
      <p className="text-xs text-zinc-500">{hint}</p>
    </div>
  )
}
