'use client'

import { useProgramPaths } from '@/lib/platform/program-paths'
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { OC_HOME_CURRENCY } from '@/lib/office-commission/texts'
import { MissingOfficeInvoices } from './missing-invoices'
import { OutsideAccountingInvoices } from './outside-invoices'
import { isCorrectionKind } from '@/lib/invoicing/kinds'

interface Settings {
  enabled: boolean
  pct: number
  startDate: string
  vatRate: string
  promoPct: number
  promoMonths: number
  promoRegisterUntil: string
}
interface Office {
  companyId: string
  name: string
  nip: string | null
  enabled: boolean
  status: 'pending' | 'verified' | 'own_accountant' | 'rejected'
  verifiedAt: string | null
  statusNote: string | null
  ownClients: number
  foreignClients: number
  suspendedAt: string | null
  suspendedReason: string | null
  pct: number | null
  promo: { pct: number; until: string; targetPct: number; registeredAt: string } | null
  clients: number
  month: number
  total: number
}
interface Row {
  id: string
  createdAt: string
  office: string
  client: string | null
  sourceNumber: string | null
  reason: string
  baseNet: number
  pct: number
  amount: number
  currency: string
  invoice: { number: string | null; kind: string; status: string } | null
  invoiceId: string | null
  status: string
  zeroReason: string | null
  error: string | null
}

const money = (n: number, c = OC_HOME_CURRENCY) =>
  new Intl.NumberFormat(APP_LOCALE, { style: 'currency', currency: c }).format(n || 0)
const OFFICE_STATUS: Record<string, string> = {
  pending: 'Do weryfikacji',
  verified: 'Biuro (płaci 11%)',
  own_accountant: 'Własna księgowa – klient',
  rejected: 'Nie biuro',
}
const STATUS: Record<string, string> = {
  issued: 'Wystawiona',
  draft: 'Szkic',
  error: 'Błąd',
  pending: 'W toku',
  skipped: 'Bez zmiany',
}

const ZERO_REASON: Record<string, string> = {
  rate_zero: 'stawka 0%',
  base_zero: 'kwota 0 zł',
  root_zero: 'pierwotna faktura bez opłaty',
  floor: 'opłata już na zerze',
  cancelled_by_misk: 'faktura za opłatę anulowana ręcznie',
}

/** Panel superadmina → „Opłata biur (11%)”: MiSK pobiera % od faktur biur dla obsługiwanych klientów. */
export default function NimdaOfficeCommissionPage() {
  const P = useProgramPaths()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [offices, setOffices] = useState<Office[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [nip, setNip] = useState('')

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch('/api/nimda/prowizja-biur', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Błąd')
      setSettings(d.settings)
      setOffices(d.offices)
      setRows(d.commissions)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const call = async (method: string, body?: unknown, ok = 'Zapisano') => {
    setBusy(true)
    const r = await fetch('/api/nimda/prowizja-biur', {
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
      method === 'POST'
        ? `Przeliczono: ${d.processed ?? 0} faktur, ${d.cancelled ?? 0} anulowań${d.failed ? `, błędy: ${d.failed} (szczegóły na liście niżej)` : ''}`
        : ok,
    )
    void load()
    return true
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link aria-label="Wstecz" href={P.href('/nimda')}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-foreground">Opłata biur (11% od ich faktur)</h1>
            <p className="text-sm text-muted-foreground">
              Od każdej faktury, którą biuro wystawi klientowi obsługiwanemu w MiSK, MiSK zatrzymuje procent netto i od
              razu wystawia biuru fakturę prowizyjną
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void call('POST')}>
          <RefreshCw className="mr-1 h-4 w-4" /> Przelicz teraz
        </Button>
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}

      {settings ? (
        <div className="rounded-lg border border-border p-4">
          <p className="mb-3 font-medium text-foreground">Ustawienia ogólne</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="space-y-1 text-sm text-foreground/85">
              Stawka docelowa (% netto faktury biura)
              <Input
                type="number"
                step="0.1"
                value={settings.pct}
                onChange={e => setSettings({ ...settings, pct: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-1 text-sm text-foreground/85">
              Faktury biur od
              <Input
                type="date"
                value={settings.startDate}
                onChange={e => setSettings({ ...settings, startDate: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-sm text-foreground/85">
              Stawka VAT faktury prowizyjnej
              <Input value={settings.vatRate} onChange={e => setSettings({ ...settings, vatRate: e.target.value })} />
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm text-foreground/85">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={e => setSettings({ ...settings, enabled: e.target.checked })}
              />
              Opłata włączona
            </label>
          </div>
          <p className="mt-4 mb-2 text-sm font-medium text-foreground">Promocja dla nowych biur</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="space-y-1 text-sm text-foreground/85">
              Stawka w promocji (%)
              <Input
                type="number"
                step="0.1"
                value={settings.promoPct}
                onChange={e => setSettings({ ...settings, promoPct: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-1 text-sm text-foreground/85">
              Promocja trwa (miesięcy od rejestracji, 0 = bez promocji)
              <Input
                type="number"
                step="1"
                min={0}
                value={settings.promoMonths}
                onChange={e => setSettings({ ...settings, promoMonths: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-1 text-sm text-foreground/85">
              Nabór do promocji do (włącznie, 23:59)
              <Input
                type="date"
                value={settings.promoRegisterUntil}
                onChange={e => setSettings({ ...settings, promoRegisterUntil: e.target.value })}
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Biura z programu pojawiają się na liście same jako „Do weryfikacji”. Opłata liczy się tylko dla biur
            zweryfikowanych przyciskiem „Biuro rachunkowe” (obsługują cudze firmy); „Własna księgowa” to klient (firma,
            w której właściciel sam jest księgową albo ma własną księgową) – bez opłaty 11%; jej firmom ustaw pakiet
            „Własna księgowa” (stała kwota) w Administrator MiSK → Klienci → „Zmień pakiet”. Liczy się tylko dla biur
            włączonych niżej i tylko od faktur dla firm, w których osoba z biura ma w MiSK rolę księgowej. Korekta
            faktury biura zmienia opłatę (korekta faktury za opłatę) według stawki i VAT z pierwotnej faktury,
            anulowanie ją cofa. Wyłączenie opłaty albo biura zatrzymuje tylko nowe obciążenia: korekty w dół i
            anulowania wcześniejszych faktur rozliczają się dalej. Faktury prowizyjne wystawia firma MiSK; do KSeF idą
            jak inne faktury MiSK, z terminem płatności na koniec miesiąca (najmniej 14 dni). Od 28.12.2026 nowe biura
            nie mają promocji. Gdy ją włączysz: biuro zarejestrowane do ostatniego dnia naboru dostaje przy rejestracji
            zapis (stawka w promocji, koniec promocji, stawka docelowa); zmiana tych pól dotyczy biur rejestrujących się
            później, zapisane promocje zostają. Te same liczby pokazuje strona /dla-biur i „Cennik”.
          </p>
          <Button className="mt-3" size="sm" disabled={busy} onClick={() => void call('PUT', settings)}>
            Zapisz ustawienia
          </Button>
        </div>
      ) : (
        !error && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      )}

      <div className="rounded-lg border border-border">
        <div className="flex flex-wrap items-end justify-between gap-2 p-4">
          <p className="font-medium text-foreground">Biura</p>
          <div className="flex items-end gap-2">
            <Input
              className="w-48"
              placeholder="Kod ЄДРПОУ/РНОКПП biura"
              value={nip}
              onChange={e => setNip(e.target.value)}
            />
            <Button
              size="sm"
              disabled={busy || !nip.trim()}
              onClick={async () => {
                if (await call('PATCH', { nip, enabled: true, status: 'verified' }, 'Biuro dodane i zweryfikowane'))
                  setNip('')
              }}
            >
              Dodaj biuro
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-foreground/85">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-2">Biuro</th>
                <th className="p-2">Weryfikacja</th>
                <th className="p-2">Klienci w MiSK</th>
                <th className="p-2">Procent (puste = ogólny / promocja)</th>
                <th className="p-2 text-right">Ten miesiąc</th>
                <th className="p-2 text-right">Razem</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {offices.map(o => (
                <OfficeLine
                  key={o.companyId}
                  row={o}
                  general={settings?.pct ?? 0}
                  busy={busy}
                  onSave={b => void call('PATCH', { companyId: o.companyId, ...b })}
                />
              ))}
              {!offices.length && (
                <tr>
                  <td colSpan={7} className="p-4 text-center text-muted-foreground">
                    Brak biur
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <MissingOfficeInvoices />

      <OutsideAccountingInvoices />

      <div className="overflow-x-auto rounded-lg border border-border">
        <p className="p-4 font-medium text-foreground">Ostatnie opłaty biur</p>
        <table className="w-full text-sm text-foreground/85">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-2">Data</th>
              <th className="p-2">Biuro</th>
              <th className="p-2">Faktura biura / klient</th>
              <th className="p-2 text-right">Podstawa</th>
              <th className="p-2 text-right">Opłata</th>
              <th className="p-2">Faktura MiSK</th>
              <th className="p-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-t border-border">
                <td className="p-2 whitespace-nowrap">{r.createdAt.slice(0, 10)}</td>
                <td className="p-2">{r.office}</td>
                <td className="p-2">
                  {r.sourceNumber ?? '—'}
                  {r.reason === 'cancel' && (
                    <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">anulowana</span>
                  )}
                  <div className="text-xs text-muted-foreground">{r.client}</div>
                </td>
                <td className="p-2 text-right whitespace-nowrap">
                  {r.reason === 'cancel' ? '—' : `${money(r.baseNet, r.currency)} × ${r.pct}%`}
                </td>
                <td className="p-2 text-right whitespace-nowrap font-medium text-foreground">
                  {money(r.amount, r.currency)}
                </td>
                <td className="p-2">
                  {r.invoiceId ? (
                    <Link
                      className="text-emerald-700 dark:text-emerald-400 hover:underline"
                      href={`/invoices/${r.invoiceId}`}
                      target="_blank"
                    >
                      {r.invoice?.number ?? 'szkic'}
                      {isCorrectionKind(r.invoice?.kind) ? ' (korekta)' : ''}
                      {r.invoice?.status === 'cancelled' ? ' (anulowana)' : ''}
                    </Link>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="p-2">
                  <Badge
                    variant={r.status === 'issued' ? 'secondary' : r.status === 'error' ? 'destructive' : 'outline'}
                  >
                    {STATUS[r.status] ?? r.status}
                  </Badge>
                  {r.zeroReason && (
                    <div className="text-xs text-muted-foreground">{ZERO_REASON[r.zeroReason] ?? r.zeroReason}</div>
                  )}
                  {r.error && <div className="max-w-xs text-xs text-red-700 dark:text-red-400">{r.error}</div>}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="p-4 text-center text-muted-foreground">
                  Brak opłat
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** promo_until to pierwszy dzień po promocji – pokazujemy ostatni dzień promocji. */
function lastDay(until: string) {
  const d = new Date(until + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

function OfficeLine({
  row,
  general,
  busy,
  onSave,
}: {
  row: Office
  general: number
  busy: boolean
  onSave: (b: Record<string, unknown>) => void
}) {
  const [pct, setPct] = useState(row.pct === null ? '' : String(row.pct))
  const dirty = pct !== (row.pct === null ? '' : String(row.pct))
  return (
    <tr className="border-t border-border">
      <td className="p-2">
        {row.name}
        <div className="text-xs text-muted-foreground">{row.nip ? `NIP ${row.nip}` : ''}</div>
        {row.suspendedAt && (
          <div className="text-xs font-medium text-red-700 dark:text-red-400">
            Zawieszone od {row.suspendedAt.slice(0, 10)}
            {row.suspendedReason ? ` – ${row.suspendedReason}` : ''}
          </div>
        )}
      </td>
      <td className="p-2">
        <Badge variant={row.status === 'verified' ? 'secondary' : row.status === 'pending' ? 'destructive' : 'outline'}>
          {OFFICE_STATUS[row.status] ?? row.status}
        </Badge>
        {row.statusNote && <div className="max-w-[14rem] text-xs text-muted-foreground">{row.statusNote}</div>}
        <div className="mt-1 flex flex-wrap gap-1">
          {row.status !== 'verified' && (
            <Button size="sm" className="h-7" disabled={busy} onClick={() => onSave({ status: 'verified' })}>
              Biuro rachunkowe
            </Button>
          )}
          {row.status !== 'own_accountant' && (
            <Button
              size="sm"
              variant="outline"
              className="h-7"
              disabled={busy}
              onClick={() => {
                const statusNote = window.prompt(
                  `„${row.name}” to firma z własną księgową (albo właściciel sam jest księgową) – klient, bez opłaty 11%. Kto księguje i dlaczego (notatka):`,
                  '',
                )
                if (statusNote !== null) onSave({ status: 'own_accountant', statusNote })
              }}
            >
              Własna księgowa
            </Button>
          )}
          {row.status !== 'rejected' && row.status !== 'pending' && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7"
              disabled={busy}
              onClick={() => onSave({ status: 'pending' })}
            >
              Do weryfikacji
            </Button>
          )}
          {row.status === 'pending' && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7"
              disabled={busy}
              onClick={() => onSave({ status: 'rejected' })}
            >
              Nie biuro
            </Button>
          )}
        </div>
      </td>
      <td className="p-2">
        {row.clients}
        {row.clients > 0 && (
          <div className="text-xs text-muted-foreground">
            cudze: {row.foreignClients}, własne firmy: {row.ownClients}
          </div>
        )}
      </td>
      <td className="p-2">
        <div className="flex items-center gap-1">
          <Input
            className="h-8 w-20"
            placeholder={String(general)}
            value={pct}
            onChange={e => setPct(e.target.value)}
          />
          {dirty && (
            <Button size="sm" className="h-8" disabled={busy} onClick={() => onSave({ pct })}>
              Zapisz
            </Button>
          )}
        </div>
        {row.promo && (
          <div className="mt-1 text-xs text-muted-foreground">
            Promocja {String(row.promo.pct).replace('.', ',')}% do {lastDay(row.promo.until)}, potem{' '}
            {String(row.promo.targetPct).replace('.', ',')}%
          </div>
        )}
      </td>
      <td className="p-2 text-right whitespace-nowrap">{money(row.month)}</td>
      <td className="p-2 text-right whitespace-nowrap">{money(row.total)}</td>
      <td className="p-2">
        <Button
          size="sm"
          variant={row.enabled ? 'outline' : 'default'}
          disabled={busy}
          onClick={() => onSave({ enabled: !row.enabled })}
        >
          {row.enabled ? 'Wyłącz' : 'Włącz opłatę'}
        </Button>
        <Button
          size="sm"
          variant={row.suspendedAt ? 'default' : 'outline'}
          className="ml-2"
          disabled={busy}
          onClick={() => {
            if (row.suspendedAt) return onSave({ suspend: false })
            const reason = window.prompt(
              `Zawiesić biuro „${row.name}”? Biuro i jego ludzie będą widzieć dane, ale nie zmienią niczego (u siebie i u klientów). Powód:`,
              'Brak opłaty za MiSK',
            )
            if (reason !== null) onSave({ suspend: true, reason })
          }}
        >
          {row.suspendedAt ? 'Przywróć' : 'Zawieś'}
        </Button>
      </td>
    </tr>
  )
}
