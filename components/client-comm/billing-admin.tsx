'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CC_COUNTRY } from '@/lib/client-comm/country'

/**
 * Superadmin → Komunikacja klientów → Rozliczenia (28E): włączenie, kursy walut, warianty, cennik wiadomości
 * (koszt dostawcy osobno od ceny dla klienta), pakiety, salda i limity firm, zamówienia doładowań, historia, statystyki.
 * Teksty superadmina po polsku we wszystkich wersjach (jak inne ekrany /nimda).
 */

type Rec = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
interface Data {
  currency: string
  month: string
  settings: { enabled: boolean; fx: Record<string, number>; globalDailyCap: number; settleAfterHours: number }
  plans: Rec[]
  rates: Rec[]
  packages: Rec[]
  wallets: Rec[]
  requests: Rec[]
  ledger: Rec[]
  stats: { month: string; rows: Rec[]; total: Rec }
  names: Record<string, string>
}

const TABS = [
  ['settings', 'Ustawienia'],
  ['rates', 'Cennik wiadomości'],
  ['plans', 'Warianty i pakiety'],
  ['wallets', 'Firmy: saldo i limity'],
  ['requests', 'Zamówienia'],
  ['ledger', 'Historia rozliczeń'],
  ['stats', 'Statystyki'],
] as const

const CAT: Record<string, string> = {
  service: 'obsługa (okno 24 h)',
  utility: 'użytkowa',
  marketing: 'marketing',
  authentication: 'uwierzytelnianie',
  sms: 'SMS',
}
const PLAN: Record<string, string> = {
  '*': 'każdy',
  basic: 'Basic',
  business: 'Business',
  business_plus: 'Business Plus',
}
const KIND: Record<string, string> = {
  topup: 'Doładowanie',
  package_buy: 'Zakup pakietu',
  package_use: 'Wiadomość z pakietu',
  package_return: 'Zwrot do pakietu',
  hold: 'Blokada (wysyłka)',
  release: 'Zwrot blokady',
  charge_diff: 'Dopłata po statusie',
  refund_diff: 'Zwrot różnicy',
  number_fee: 'Opłata za numer',
  plan_fee: 'Opłata za wariant',
  adjustment: 'Korekta',
}

const nonce = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
const money = (v: unknown, cur = '') =>
  `${Number(v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}${cur ? ` ${cur}` : ''}`
const cls = 'border-border bg-card'
const sel = 'h-9 rounded-md border border-border bg-card px-2 text-sm'

async function post(body: Rec): Promise<boolean> {
  const res = await fetch('/api/nimda/comm-billing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) {
    toast.error(j.error ?? 'Błąd')
    return false
  }
  toast.success('Zapisano')
  return true
}

export function BillingAdmin() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('settings')
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [company, setCompany] = useState('')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    const qs = new URLSearchParams({ month, ...(company ? { company } : {}) })
    fetch(`/api/nimda/comm-billing?${qs}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.error ?? 'Błąd')
        setData(j)
        setError(null)
      })
      .catch(e => setError((e as Error).message))
  }, [month, company])
  useEffect(load, [load])
  if (error) return <p className="text-sm text-amber-700 dark:text-amber-400">{error}</p>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin" />
  const cur = data.currency
  const name = (id: string) => data.names[id] || id
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {TABS.map(([k, l]) => (
          <Button
            key={k}
            size="sm"
            variant={tab === k ? 'default' : 'outline'}
            className={tab === k ? '' : 'border-border bg-transparent'}
            onClick={() => setTab(k)}
          >
            {l}
            {k === 'requests' && data.requests.some(r => r.status === 'pending') && (
              <Badge className="ml-1">{data.requests.filter(r => r.status === 'pending').length}</Badge>
            )}
          </Button>
        ))}
      </div>
      {!data.settings.enabled && (
        <p className="rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-2 text-sm text-amber-800 dark:text-amber-200">
          Rozliczanie jest wyłączone – wiadomości wychodzą bez blokady salda. Włącz je w „Ustawienia”, gdy cennik i
          salda są gotowe.
        </p>
      )}
      {tab === 'settings' && <SettingsTab data={data} onSaved={load} />}
      {tab === 'rates' && <RatesTab data={data} onSaved={load} />}
      {tab === 'plans' && <PlansTab data={data} onSaved={load} />}
      {tab === 'wallets' && <WalletsTab data={data} onSaved={load} name={name} />}
      {tab === 'requests' && (
        <div className="space-y-2">
          {data.requests.length === 0 && <p className="text-sm text-muted-foreground">Brak zamówień.</p>}
          {data.requests.map(r => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded border border-border p-2 text-sm">
              <b>{name(r.company_id)}</b>
              <span>{r.kind === 'package' ? 'pakiet' : 'doładowanie'}</span>
              <span>{money(r.amount, r.currency)}</span>
              <span className="text-muted-foreground">
                {new Date(r.created_at).toLocaleString(APP_LOCALE)} · {r.requested_by_name ?? ''}
              </span>
              <Badge variant="outline">
                {r.status === 'pending' ? 'czeka na wpłatę' : r.status === 'paid' ? 'zaksięgowane' : 'anulowane'}
              </Badge>
              {r.status === 'pending' && (
                <>
                  <Button
                    size="sm"
                    onClick={async () =>
                      (await post({ action: 'request_decide', id: r.id, decision: 'paid' })) && load()
                    }
                  >
                    Wpłata otrzymana – zaksięguj
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () =>
                      (await post({ action: 'request_decide', id: r.id, decision: 'cancelled' })) && load()
                    }
                  >
                    Anuluj
                  </Button>
                </>
              )}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Fakturę za doładowanie wystaw w /nimda/rozliczenia (faktura MiSK). Saldo zmienia się dopiero po kliknięciu
            „zaksięguj”.
          </p>
        </div>
      )}
      {tab === 'ledger' && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <select className={sel} value={company} onChange={e => setCompany(e.target.value)}>
              <option value="">Wszystkie firmy</option>
              {data.wallets.map(w => (
                <option key={w.company_id} value={w.company_id}>
                  {name(w.company_id)}
                </option>
              ))}
            </select>
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th>Data</th>
                <th>Firma</th>
                <th>Operacja</th>
                <th className="text-right">Kwota</th>
                <th className="text-right">Saldo po</th>
                <th>Opis</th>
              </tr>
            </thead>
            <tbody>
              {data.ledger.map(l => (
                <tr key={l.id} className="border-t border-border">
                  <td>{new Date(l.created_at).toLocaleString(APP_LOCALE)}</td>
                  <td>{name(l.company_id)}</td>
                  <td>{KIND[l.kind] ?? l.kind}</td>
                  <td className="text-right">{money(l.amount)}</td>
                  <td className="text-right">{l.balance_after == null ? '' : money(l.balance_after)}</td>
                  <td className="text-xs text-muted-foreground">
                    {l.note ??
                      (l.meta?.category ? `${CAT[l.meta.category] ?? l.meta.category} ${l.meta.country ?? ''}` : '')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'stats' && (
        <div className="space-y-2">
          <Input type="month" className={`${cls} w-48`} value={month} onChange={e => setMonth(e.target.value)} />
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th>Firma</th>
                <th className="text-right">Wiadomości</th>
                <th className="text-right">Przychód z wiadomości i opłat</th>
                <th className="text-right">Pakiety</th>
                <th className="text-right">Koszt dostawców</th>
                <th className="text-right">Marża</th>
              </tr>
            </thead>
            <tbody>
              {data.stats.rows.map(r => (
                <tr key={r.company_id} className="border-t border-border">
                  <td>
                    {r.company_name}
                    {r.costMissing > 0 && (
                      <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">
                        (brak kursu dla {r.costMissing} poz.)
                      </span>
                    )}
                  </td>
                  <td className="text-right">{r.messages}</td>
                  <td className="text-right">{money(r.revenue)}</td>
                  <td className="text-right">{money(r.packages)}</td>
                  <td className="text-right">{money(r.cost)}</td>
                  <td className={`text-right ${r.margin < 0 ? 'text-red-700 dark:text-red-400' : ''}`}>
                    {money(r.margin)}
                  </td>
                </tr>
              ))}
              <tr className="border-t border-border font-semibold">
                <td>Razem ({cur})</td>
                <td className="text-right">{data.stats.total.messages}</td>
                <td className="text-right">{money(data.stats.total.revenue)}</td>
                <td className="text-right">{money(data.stats.total.packages)}</td>
                <td className="text-right">{money(data.stats.total.cost)}</td>
                <td className="text-right">{money(data.stats.total.margin)}</td>
              </tr>
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground">
            Koszt dostawców liczony tylko dla numerów od MiSK (Business Plus): Meta wg kategorii z webhooka i stawki z
            cennika, numery wg kosztu w zakładce Numery. Kwoty w walucie dostawcy przeliczone kursem z „Ustawień”.
            Pakiety liczone w miesiącu zakupu.
          </p>
        </div>
      )}
    </div>
  )
}

function SettingsTab({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const s = data.settings
  const [f, setF] = useState({
    enabled: s.enabled,
    usd: String(s.fx.USD ?? ''),
    eur: String(s.fx.EUR ?? ''),
    cap: String(s.globalDailyCap),
    hours: String(s.settleAfterHours),
  })
  return (
    <div className="max-w-xl space-y-3 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={f.enabled} onChange={e => setF({ ...f, enabled: e.target.checked })} />
        Rozliczanie włączone (blokada z salda przed wysyłką, pakiety, limity)
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label>
          Kurs USD → {data.currency}
          <Input className={cls} value={f.usd} onChange={e => setF({ ...f, usd: e.target.value })} />
        </label>
        <label>
          Kurs EUR → {data.currency}
          <Input className={cls} value={f.eur} onChange={e => setF({ ...f, eur: e.target.value })} />
        </label>
        <label>
          Dzienny limit kosztów MiSK (Business Plus, 0 = brak)
          <Input className={cls} value={f.cap} onChange={e => setF({ ...f, cap: e.target.value })} />
        </label>
        <label>
          Rozlicz wiadomość bez statusu po (h)
          <Input className={cls} value={f.hours} onChange={e => setF({ ...f, hours: e.target.value })} />
        </label>
      </div>
      <Button
        size="sm"
        onClick={async () =>
          (await post({
            action: 'settings',
            settings: {
              enabled: f.enabled,
              fx: { USD: Number(f.usd.replace(',', '.')), EUR: Number(f.eur.replace(',', '.')) },
              globalDailyCap: f.cap,
              settleAfterHours: f.hours,
            },
          })) && onSaved()
        }
      >
        Zapisz ustawienia
      </Button>
    </div>
  )
}

const EMPTY_RATE = {
  id: '',
  plan: 'business_plus',
  channel: 'whatsapp',
  country: CC_COUNTRY.code,
  category: 'utility',
  provider_cost: '',
  cost_currency: 'USD',
  client_price: '',
  margin_pct: '',
  valid_from: '',
  valid_to: '',
  active: true,
  note: '',
}

function RatesTab({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const [f, setF] = useState<Rec>(EMPTY_RATE)
  const fx = data.settings.fx
  const margin = (r: Rec) => {
    const cost = Number(r.provider_cost) * (fx[r.cost_currency] ?? 0)
    const price = r.client_price != null ? Number(r.client_price) : cost * (1 + Number(r.margin_pct ?? 0) / 100)
    return { cost, price, margin: price - cost }
  }
  const field = (k: string, ph: string, w = '') => (
    <Input
      className={`${cls} ${w}`}
      placeholder={ph}
      value={f[k] ?? ''}
      onChange={e => setF({ ...f, [k]: e.target.value })}
    />
  )
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 text-sm font-semibold">{f.id ? 'Edytuj stawkę' : 'Nowa stawka'}</p>
        <div className="grid gap-2 md:grid-cols-6">
          <select className={sel} value={f.plan} onChange={e => setF({ ...f, plan: e.target.value })}>
            {Object.entries(PLAN).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select
            className={sel}
            value={f.channel}
            onChange={e =>
              setF({ ...f, channel: e.target.value, category: e.target.value === 'sms' ? 'sms' : 'utility' })
            }
          >
            <option value="whatsapp">WhatsApp</option>
            <option value="sms">SMS</option>
          </select>
          <select className={sel} value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>
            {Object.entries(CAT)
              .filter(([k]) => (f.channel === 'sms' ? k === 'sms' : k !== 'sms'))
              .map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
          </select>
          {field('country', 'Kraj odbiorcy (PL, SK, UA, *)')}
          {field('provider_cost', 'Koszt dostawcy / szt.')}
          {field('cost_currency', 'Waluta kosztu')}
          {field('client_price', `Cena dla klienta (${data.currency})`)}
          {field('margin_pct', 'albo marża % (gdy brak ceny)')}
          <Input
            type="date"
            className={cls}
            value={f.valid_from ?? ''}
            onChange={e => setF({ ...f, valid_from: e.target.value })}
            title="Obowiązuje od"
          />
          <Input
            type="date"
            className={cls}
            value={f.valid_to ?? ''}
            onChange={e => setF({ ...f, valid_to: e.target.value })}
            title="Obowiązuje do"
          />
          {field('note', 'Notatka')}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.active !== false}
              onChange={e => setF({ ...f, active: e.target.checked })}
            />{' '}
            aktywna
          </label>
        </div>
        <div className="mt-2 flex gap-2">
          <Button
            size="sm"
            onClick={async () =>
              (await post({ action: 'rate_save', ...f, id: f.id || undefined })) && (setF(EMPTY_RATE), onSaved())
            }
          >
            Zapisz stawkę
          </Button>
          {f.id && (
            <Button size="sm" variant="ghost" onClick={() => setF(EMPTY_RATE)}>
              Nowa
            </Button>
          )}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Wybór stawki: wariant + kraj → wariant + * → każdy + kraj → każdy + *. Business Plus bez stawki nie wysyła
          automatycznie (MiSK nie dopłaca). Business bez stawki = 0 (firma płaci dostawcy sama). Meta: płatne tylko
          doręczone szablony; odpowiedź w oknie 24 h = kategoria „obsługa”.
        </p>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th>Wariant</th>
            <th>Kanał / kategoria</th>
            <th>Kraj</th>
            <th className="text-right">Koszt dostawcy</th>
            <th className="text-right">Cena klienta</th>
            <th className="text-right">Marża / szt.</th>
            <th>Obowiązuje</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.rates.map(r => {
            const m = margin(r)
            return (
              <tr key={r.id} className={`border-t border-border ${r.active ? '' : 'text-muted-foreground'}`}>
                <td>{PLAN[r.plan] ?? r.plan}</td>
                <td>
                  {r.channel === 'sms' ? 'SMS' : 'WhatsApp'} · {CAT[r.category] ?? r.category}
                </td>
                <td>{r.country}</td>
                <td className="text-right">{money(r.provider_cost, r.cost_currency)}</td>
                <td className="text-right">
                  {r.client_price != null ? money(r.client_price, data.currency) : `+${r.margin_pct}%`}
                </td>
                <td className={`text-right ${m.margin < 0 ? 'text-red-700 dark:text-red-400' : ''}`}>
                  {fx[r.cost_currency] || !Number(r.provider_cost) ? money(m.margin) : 'brak kursu'}
                </td>
                <td className="text-xs">
                  {r.valid_from}
                  {r.valid_to ? ` – ${r.valid_to}` : ''} {r.active ? '' : '(nieaktywna)'}
                </td>
                <td className="whitespace-nowrap">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setF({
                        ...r,
                        client_price: r.client_price ?? '',
                        margin_pct: r.margin_pct ?? '',
                        valid_to: r.valid_to ?? '',
                        note: r.note ?? '',
                      })
                    }
                  >
                    Edytuj
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => (await post({ action: 'rate_save', ...r, active: !r.active })) && onSaved()}
                  >
                    {r.active ? 'Wyłącz' : 'Włącz'}
                  </Button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function PlansTab({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const [pk, setPk] = useState<Rec>({
    id: '',
    name: '',
    channel: 'whatsapp',
    category: 'utility',
    quantity: '',
    price: '',
    validity_days: '365',
    active: true,
    sort: '0',
  })
  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-3">
        {data.plans.map(p => (
          <PlanCard key={p.code} plan={p} currency={data.currency} onSaved={onSaved} />
        ))}
      </div>
      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 text-sm font-semibold">{pk.id ? 'Edytuj pakiet' : 'Nowy pakiet'}</p>
        <div className="grid gap-2 md:grid-cols-4">
          <Input
            className={cls}
            placeholder="Nazwa (np. Przypomnienia 300)"
            value={pk.name}
            onChange={e => setPk({ ...pk, name: e.target.value })}
          />
          <select
            className={sel}
            value={pk.channel}
            onChange={e =>
              setPk({ ...pk, channel: e.target.value, category: e.target.value === 'sms' ? 'sms' : 'utility' })
            }
          >
            <option value="whatsapp">WhatsApp</option>
            <option value="sms">SMS</option>
          </select>
          <select
            className={sel}
            value={pk.category ?? ''}
            onChange={e => setPk({ ...pk, category: e.target.value || null })}
          >
            <option value="">każda kategoria</option>
            {Object.entries(CAT)
              .filter(([k]) => (pk.channel === 'sms' ? k === 'sms' : k !== 'sms'))
              .map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
          </select>
          <Input
            className={cls}
            placeholder="Liczba wiadomości"
            value={pk.quantity}
            onChange={e => setPk({ ...pk, quantity: e.target.value })}
          />
          <Input
            className={cls}
            placeholder={`Cena (${data.currency})`}
            value={pk.price}
            onChange={e => setPk({ ...pk, price: e.target.value })}
          />
          <Input
            className={cls}
            placeholder="Ważność (dni)"
            value={pk.validity_days}
            onChange={e => setPk({ ...pk, validity_days: e.target.value })}
          />
          <Input
            className={cls}
            placeholder="Kolejność"
            value={pk.sort}
            onChange={e => setPk({ ...pk, sort: e.target.value })}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={pk.active !== false}
              onChange={e => setPk({ ...pk, active: e.target.checked })}
            />{' '}
            w sprzedaży
          </label>
        </div>
        <Button
          size="sm"
          className="mt-2"
          onClick={async () =>
            (await post({ action: 'package_save', ...pk, id: pk.id || undefined })) &&
            (setPk({
              id: '',
              name: '',
              channel: 'whatsapp',
              category: 'utility',
              quantity: '',
              price: '',
              validity_days: '365',
              active: true,
              sort: '0',
            }),
            onSaved())
          }
        >
          Zapisz pakiet
        </Button>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th>Pakiet</th>
            <th>Kanał</th>
            <th className="text-right">Wiadomości</th>
            <th className="text-right">Cena</th>
            <th className="text-right">Ważność</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.packages.map(p => (
            <tr key={p.id} className={`border-t border-border ${p.active ? '' : 'text-muted-foreground'}`}>
              <td>{p.name}</td>
              <td>
                {p.channel === 'sms' ? 'SMS' : 'WhatsApp'} {p.category ? `· ${CAT[p.category]}` : ''}
              </td>
              <td className="text-right">{p.quantity}</td>
              <td className="text-right">{money(p.price, p.currency)}</td>
              <td className="text-right">{p.validity_days} dni</td>
              <td>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setPk({
                      ...p,
                      quantity: String(p.quantity),
                      price: String(p.price),
                      validity_days: String(p.validity_days),
                      sort: String(p.sort),
                    })
                  }
                >
                  Edytuj
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PlanCard({ plan, currency, onSaved }: { plan: Rec; currency: string; onSaved: () => void }) {
  const [f, setF] = useState({
    name: plan.name,
    description: plan.description ?? '',
    monthly_fee: String(plan.monthly_fee),
    number_fee: String(plan.number_fee),
    active: plan.active,
  })
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <Input className={cls} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
      <textarea
        className="w-full rounded-md border border-border bg-card p-2 text-xs"
        rows={3}
        value={f.description}
        onChange={e => setF({ ...f, description: e.target.value })}
      />
      <label className="block">
        Abonament / mies. ({currency})
        <Input className={cls} value={f.monthly_fee} onChange={e => setF({ ...f, monthly_fee: e.target.value })} />
      </label>
      {plan.code === 'business_plus' && (
        <label className="block">
          Opłata za numer od MiSK / mies. ({currency})
          <Input className={cls} value={f.number_fee} onChange={e => setF({ ...f, number_fee: e.target.value })} />
        </label>
      )}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> aktywny
      </label>
      <Button size="sm" onClick={async () => (await post({ action: 'plan_save', code: plan.code, ...f })) && onSaved()}>
        Zapisz {plan.code === 'basic' ? 'Basic' : plan.code === 'business' ? 'Business' : 'Business Plus'}
      </Button>
    </div>
  )
}

function WalletsTab({ data, onSaved, name }: { data: Data; onSaved: () => void; name: (id: string) => string }) {
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Rec[]>([])
  const search = async () => {
    const r = await fetch(`/api/nimda/comm-billing?q=${encodeURIComponent(q)}`)
      .then(x => x.json())
      .catch(() => ({ companies: [] }))
    setFound(r.companies ?? [])
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input
          className={`${cls} w-72`}
          placeholder="Dodaj firmę: nazwa albo NIP"
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && search()}
        />
        <Button size="sm" variant="outline" className="border-border bg-transparent" onClick={search}>
          Szukaj
        </Button>
        {found.map(c => (
          <Button
            key={c.id}
            size="sm"
            variant="ghost"
            onClick={async () => (await post({ action: 'wallet_save', company_id: c.id })) && (setFound([]), onSaved())}
          >
            + {c.name}
          </Button>
        ))}
      </div>
      {data.wallets.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Żadna firma nie ma jeszcze salda. Saldo zakłada się też samo przy pierwszej wysyłce po włączeniu rozliczania.
        </p>
      )}
      {data.wallets.map(w => (
        <WalletRow key={w.company_id} w={w} title={name(w.company_id)} data={data} onSaved={onSaved} />
      ))}
    </div>
  )
}

function WalletRow({ w, title, data, onSaved }: { w: Rec; title: string; data: Data; onSaved: () => void }) {
  const [f, setF] = useState<Rec>({
    plan_code: w.plan_code ?? '',
    low_balance_threshold: String(w.low_balance_threshold),
    daily_limit: String(w.daily_limit),
    monthly_limit: String(w.monthly_limit),
    hourly_messages: String(w.hourly_messages),
    daily_messages: String(w.daily_messages),
    blocked: w.blocked,
    blocked_reason: w.blocked_reason ?? '',
  })
  const [credit, setCredit] = useState({ amount: '', note: '', kind: 'topup' })
  const [grant, setGrant] = useState('')
  const inp = (k: string, l: string) => (
    <label className="block text-xs text-muted-foreground">
      {l}
      <Input className={cls} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />
    </label>
  )
  const low = Number(w.low_balance_threshold) > 0 && Number(w.balance) <= Number(w.low_balance_threshold)
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <b>{title}</b>
        <span
          className={
            Number(w.balance) < 0 ? 'text-red-700 dark:text-red-400' : low ? 'text-amber-700 dark:text-amber-400' : ''
          }
        >
          saldo {money(w.balance, w.currency)}
        </span>
        {w.blocked && <Badge variant="destructive">wstrzymana</Badge>}
      </div>
      <div className="grid gap-2 md:grid-cols-7">
        <label className="block text-xs text-muted-foreground">
          Wariant (opłata miesięczna)
          <select
            className={`${sel} w-full`}
            value={f.plan_code}
            onChange={e => setF({ ...f, plan_code: e.target.value })}
          >
            <option value="">bez opłaty</option>
            {data.plans.map(p => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {inp('low_balance_threshold', 'Próg ostrzeżenia')}
        {inp('daily_limit', 'Limit wydatków / dzień')}
        {inp('monthly_limit', 'Limit wydatków / mies.')}
        {inp('hourly_messages', 'Wiadomości / godz.')}
        {inp('daily_messages', 'Wiadomości / dobę')}
        <label className="flex items-end gap-2 text-xs">
          <input type="checkbox" checked={f.blocked} onChange={e => setF({ ...f, blocked: e.target.checked })} />{' '}
          wstrzymaj wysyłkę
        </label>
      </div>
      {f.blocked && (
        <Input
          className={cls}
          placeholder="Powód wstrzymania"
          value={f.blocked_reason}
          onChange={e => setF({ ...f, blocked_reason: e.target.value })}
        />
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Button
          size="sm"
          onClick={async () => (await post({ action: 'wallet_save', company_id: w.company_id, ...f })) && onSaved()}
        >
          Zapisz limity
        </Button>
        <select className={sel} value={credit.kind} onChange={e => setCredit({ ...credit, kind: e.target.value })}>
          <option value="topup">Doładowanie (wpłata)</option>
          <option value="adjustment">Korekta (+/−)</option>
        </select>
        <Input
          className={`${cls} w-28`}
          placeholder="Kwota"
          value={credit.amount}
          onChange={e => setCredit({ ...credit, amount: e.target.value })}
        />
        <Input
          className={`${cls} w-56`}
          placeholder="Opis (np. nr faktury)"
          value={credit.note}
          onChange={e => setCredit({ ...credit, note: e.target.value })}
        />
        <Button
          size="sm"
          variant="outline"
          className="border-border bg-transparent"
          onClick={async () =>
            (await post({ action: 'wallet_credit', company_id: w.company_id, ...credit, nonce: nonce() })) &&
            (setCredit({ amount: '', note: '', kind: 'topup' }), onSaved())
          }
        >
          Zaksięguj
        </Button>
        <select className={sel} value={grant} onChange={e => setGrant(e.target.value)}>
          <option value="">Pakiet gratis…</option>
          {data.packages
            .filter(p => p.active)
            .map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
        {grant && (
          <Button
            size="sm"
            variant="outline"
            className="border-border bg-transparent"
            onClick={async () =>
              (await post({ action: 'package_grant', company_id: w.company_id, package_id: grant, nonce: nonce() })) &&
              (setGrant(''), onSaved())
            }
          >
            Przyznaj pakiet
          </Button>
        )}
      </div>
    </div>
  )
}
