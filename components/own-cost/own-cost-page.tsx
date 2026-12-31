'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2, RefreshCw, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { OwnCostReport } from '@/lib/billing/own-cost'
import type { OwnCostSettings } from '@/lib/billing/own-cost-core'
import { todayInCountry } from '@/lib/today'

type Report = OwnCostReport & { can_edit: boolean }

const thisMonth = () => todayInCountry().slice(0, 7)
const shiftMonth = (m: string, delta: number) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1 + delta, 1)).toISOString().slice(0, 7)
}
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString(APP_LOCALE, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
const zl = (n: number) => `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
const num = (n: number) => n.toLocaleString(APP_LOCALE)

/** Rachunki i budżety u dostawców (logowanie na koncie właściciela). */
const BILLING_LINKS = [
  { label: 'GitHub – budżet testów (Actions)', href: 'https://github.com/settings/billing' },
  { label: 'Vercel – zużycie', href: 'https://vercel.com/rama-a9a04a41/~/usage' },
  { label: 'Supabase – rachunki', href: 'https://supabase.com/dashboard/organizations' },
]

const PROVIDER: Record<string, string> = {
  vercel: 'Vercel',
  ai_gateway: 'AI (bramka Vercel)',
  meta_whatsapp: 'WhatsApp MiSKi (Meta)',
  supabase: 'Supabase',
  other: 'Inne',
}
const KIND: Record<string, string> = { run: 'działanie', fixed: 'stały', dev: 'rozwój' }

function Card({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={`mt-1 text-lg font-semibold ${tone === 'good' ? 'text-emerald-700 dark:text-emerald-400' : tone === 'bad' ? 'text-red-600' : ''}`}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

/**
 * Koszt własny MiSK: ile kosztuje cała aplikacja (Vercel, AI, Supabase, wiadomości, pliki) i każda firma.
 * companyId = firma z zakładką „Koszt MiSK” (THE GOLDFISH); null = panel superadmina.
 */
export function OwnCostPage({ companyId }: { companyId: string | null }) {
  const [month, setMonth] = useState(thisMonth)
  const [data, setData] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [form, setForm] = useState<OwnCostSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [showAll, setShowAll] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const q = new URLSearchParams({ month })
      if (companyId) q.set('companyId', companyId)
      const res = await fetch(`/api/koszt-wlasny?${q}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się pobrać kosztów')
      setData(json)
      setForm(json.settings)
    } catch (e) {
      toast.error((e as Error).message)
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [month, companyId])

  useEffect(() => {
    void load()
  }, [load])

  const sync = async () => {
    setSyncing(true)
    try {
      const res = await fetch('/api/koszt-wlasny', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, days: 31 }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się pobrać kosztów')
      const errs = [json.vercel?.error, json.ai_gateway?.error, json.meta_whatsapp?.error].filter(Boolean)
      if (errs.length) toast.warning(`Pobrano częściowo: ${errs.join('; ')}`)
      else toast.success('Koszty pobrane z Vercel i bramki AI')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSyncing(false)
    }
  }

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      const res = await fetch('/api/koszt-wlasny', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: form }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się zapisać')
      toast.success('Zapisano')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const t = data?.totals
  const rows = data ? data.rows.filter(r => showAll || r.active || r.revenue_pln > 0) : []

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Koszt MiSK</h1>
          <p className="text-sm text-muted-foreground">
            Ile naprawdę kosztuje działanie MiSK: serwery, AI, baza, wiadomości i pliki – razem i na każdą firmę.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setMonth(m => shiftMonth(m, -1))}
            aria-label="Poprzedni miesiąc"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="w-36 text-center text-sm font-medium capitalize">{monthLabel(month)}</span>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setMonth(m => shiftMonth(m, 1))}
            disabled={month >= thisMonth()}
            aria-label="Następny miesiąc"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" onClick={sync} disabled={syncing} className="sm:ml-2">
            {syncing ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
            Pobierz koszty teraz
          </Button>
        </div>
      </div>

      {loading && !data && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Liczę koszty…
        </div>
      )}

      {data && (
        <>
          {(!data.table_ready || !data.vercel_configured) && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {!data.table_ready && (
                <div>Tabela kosztów jeszcze nie istnieje w bazie – koszty serwerów pojawią się po migracji.</div>
              )}
              {!data.vercel_configured && (
                <div>
                  Brak klucza do rozliczeń Vercel (VERCEL_BILLING_TOKEN) – koszty Vercel nie są pobierane, koszty AI z
                  bramki tak.
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="text-muted-foreground">Rachunki u dostawców:</span>
            {BILLING_LINKS.map(l => (
              <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {l.label}
              </a>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Card
              label="Koszty firm w miesiącu"
              value={zl(t!.direct_pln + t!.pool_pln)}
              hint={`bezpośrednie ${zl(t!.direct_pln)} + stałe ${zl(t!.pool_pln)}`}
            />
            <Card label="Przychód z faktur MiSK" value={zl(t!.revenue_pln)} hint="netto, faktury za ten miesiąc" />
            <Card
              label="Wynik (bez rozwoju)"
              value={zl(t!.result_pln)}
              tone={t!.result_pln >= 0 ? 'good' : 'bad'}
              hint={`aktywnych firm: ${data.active_companies}`}
            />
            <Card
              label="Wszystkie koszty z rozwojem"
              value={zl(t!.all_costs_pln)}
              hint={`budowanie zmian i AI poza firmami: ${zl(t!.dev_pln)}`}
            />
          </div>

          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Card
              label="AI wg bramki"
              value={t!.ai_gateway_pln === null ? '—' : zl(t!.ai_gateway_pln)}
              hint="bez Claude z konta Anthropic"
            />
            <Card label="AI przypisane firmom" value={zl(t!.ai_companies_pln)} />
            <Card label="Serwery – działanie" value={zl(t!.run_pln)} />
            <Card
              label="Stałe (abonamenty, Supabase, inne)"
              value={zl(t!.fixed_pln + t!.supabase_pln + t!.other_pln)}
            />
            <Card
              label="WhatsApp MiSKi (Meta)"
              value={zl(t!.meta_whatsapp_pln ?? 0)}
              hint="szczegóły: /nimda/whatsapp-koszty"
            />
          </div>

          <section className="rounded-lg border">
            <div className="border-b p-3 text-sm font-medium">Usługi</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">Dostawca</th>
                    <th className="p-2 text-left">Usługa</th>
                    <th className="p-2 text-left">Rodzaj</th>
                    <th className="p-2 text-right">USD</th>
                    <th className="p-2 text-right">zł</th>
                  </tr>
                </thead>
                <tbody>
                  {data.services.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-3 text-center text-muted-foreground">
                        Brak danych z usług w tym miesiącu – kliknij „Pobierz koszty teraz”.
                      </td>
                    </tr>
                  )}
                  {data.services.map(s => (
                    <tr key={`${s.provider}:${s.service}`} className="border-t">
                      <td className="p-2">{PROVIDER[s.provider] ?? s.provider}</td>
                      <td className="p-2">{s.service}</td>
                      <td className="p-2">{KIND[s.kind] ?? s.kind}</td>
                      <td className="p-2 text-right">{s.usd.toFixed(2)}</td>
                      <td className="p-2 text-right">{zl(s.pln)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-lg border">
            <div className="flex items-center justify-between border-b p-3 text-sm">
              <span className="font-medium">Firmy</span>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
                Pokaż też nieaktywne
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">Firma</th>
                    <th className="p-2 text-right">Pytania MiSKi</th>
                    <th className="p-2 text-right">Dokumenty</th>
                    <th className="p-2 text-right">Koszt AI</th>
                    <th className="p-2 text-right">Wiadomości</th>
                    <th className="p-2 text-right">Pliki i baza</th>
                    <th className="p-2 text-right" title="Koszty stałe podzielone po równo na aktywne firmy">
                      Udział w stałych
                    </th>
                    <th className="p-2 text-right">Razem</th>
                    <th className="p-2 text-right">Przychód</th>
                    <th className="p-2 text-right">Wynik</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id} className="border-t">
                      <td className="max-w-[16rem] truncate p-2" title={r.name}>
                        {r.name}
                        {r.is_demo && <span className="ml-1 text-xs text-muted-foreground">(demo)</span>}
                      </td>
                      <td className="p-2 text-right">{num(r.miska_questions)}</td>
                      <td className="p-2 text-right">{num(r.documents)}</td>
                      <td className="p-2 text-right">{zl(r.ai_pln)}</td>
                      <td className="p-2 text-right">{zl(r.messages_pln)}</td>
                      <td className="p-2 text-right">{zl(r.files_pln + r.db_pln)}</td>
                      <td className="p-2 text-right">{zl(r.shared_pln)}</td>
                      <td className="p-2 text-right font-medium">{zl(r.total_pln)}</td>
                      <td className="p-2 text-right">{zl(r.revenue_pln)}</td>
                      <td
                        className={`p-2 text-right ${r.result_pln >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}
                      >
                        {zl(r.result_pln)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {data.can_edit && form && (
            <section className="space-y-3 rounded-lg border p-3">
              <div className="text-sm font-medium">Ustawienia (tylko superadmin)</div>
              <div className="grid gap-3 md:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">Rachunek Supabase, USD / mies.</span>
                  <Input
                    type="number"
                    step="0.01"
                    value={form.supabase_usd}
                    onChange={e => setForm({ ...form, supabase_usd: Number(e.target.value) })}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">Inne koszty stałe, zł / mies.</span>
                  <Input
                    type="number"
                    step="0.01"
                    value={form.other_pln}
                    onChange={e => setForm({ ...form, other_pln: Number(e.target.value) })}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">NIP firmy z zakładką „Koszt MiSK”</span>
                  <Input value={form.company_nip} onChange={e => setForm({ ...form, company_nip: e.target.value })} />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">Pliki: USD za GB / mies.</span>
                  <Input
                    type="number"
                    step="0.001"
                    value={form.storage_usd_gb}
                    onChange={e => setForm({ ...form, storage_usd_gb: Number(e.target.value) })}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">Transfer plików: USD za GB</span>
                  <Input
                    type="number"
                    step="0.001"
                    value={form.transfer_usd_gb}
                    onChange={e => setForm({ ...form, transfer_usd_gb: Number(e.target.value) })}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">Baza: USD za GB / mies.</span>
                  <Input
                    type="number"
                    step="0.001"
                    value={form.db_usd_gb}
                    onChange={e => setForm({ ...form, db_usd_gb: Number(e.target.value) })}
                  />
                </label>
              </div>
              <Button onClick={save} disabled={saving}>
                {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
                Zapisz
              </Button>
            </section>
          )}

          <p className="text-xs text-muted-foreground">
            Kurs USD: {data.usd_pln.toFixed(4)} zł ({data.rate_source === 'nbp' ? 'NBP' : 'zapasowy'}). Dni z danymi z
            usług: {data.days_with_data}. Ostatnie pobranie:{' '}
            {data.last_sync ? new Date(data.last_sync).toLocaleString(APP_LOCALE) : 'jeszcze nie'}. Koszty serwerów
            pobierają się same raz dziennie.
          </p>
        </>
      )}
    </div>
  )
}
