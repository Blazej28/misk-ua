'use client'

import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'

import { APP_LOCALE, IS_UA } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Banknote,
  Calculator,
  ExternalLink,
  GitBranch,
  Recycle,
  FileUp,
  Hash,
  Loader2,
  Mail,
  Package,
  Pencil,
  Plus,
  Star,
  Tags,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { InvoicingModeNotice } from '@/components/company/invoicing-mode-notice'
import { CompanyLogoCard } from '@/components/invoicing/company-logo-card'
import { EmailSettingsTab } from '@/components/invoicing/email-settings-tab'
import { CategoriesSettingsTab } from '@/components/invoicing/categories-settings-tab'
import { OnlyAppSetting } from '@/components/invoicing/only-app-setting'
import { CashRegisterSetting } from '@/components/invoicing/cash-register-setting'
import { ApprovalPathsSettings } from '@/components/approvals/approval-paths-settings'
import { formatInvoiceNumber } from '@/lib/invoicing/numbering'
import { VAT_RATES, getVatRate } from '@/lib/invoicing/vat'
import { formatAccount } from '@/lib/invoicing/validators'
import { CURRENCIES } from '@/lib/invoicing/nbu'
import { PAYMENT_METHODS } from '@/lib/invoicing/labels'
import { bdoRegistryUrl } from '@/lib/invoicing/bdo'
import { INVOICE_LANGUAGES, cleanInvoiceLanguage } from '@/lib/invoicing/bilingual'
import { todayInCountry } from '@/lib/today'

interface Settings {
  number_pattern: string
  number_reset: 'monthly' | 'yearly' | 'never'
  correction_pattern: string
  default_payment_days: number
  default_payment_method: string
  default_place_of_issue: string | null
  default_calc_from: 'net' | 'gross'
  default_notes: string | null
  seller_email: string | null
  seller_phone: string | null
  seller_country: string
  bdo_number: string | null
  eori_number?: string | null
  invoice_language?: string | null
}

interface NumberingInfo {
  series?: { pattern: string; main: boolean; next: string; last: string | null; count: number }[]
  detected: {
    pattern: string
    reset: Settings['number_reset']
    last_number: number
    last_full_number: string
    last_issue_date: string
    sample_size: number
  } | null
  next_number: string
  last_used_number: number
  saved: boolean
}

interface BankAccount {
  id: string
  name: string | null
  account_number: string
  bank_name: string | null
  swift: string | null
  currency: string
  is_default: boolean
}

interface Product {
  id: string
  name: string
  kind: 'product' | 'service'
  unit: string
  net_price: number
  vat_rate: string
  currency: string
  pkwiu: string | null
  gtu: string | null
  active: boolean
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`)
  return json as T
}

export default function InvoiceSettingsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState('numbering')
  // Link z innej strony: /settings/invoices?tab=categories
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    if (t && ['numbering', 'accounts', 'products', 'email', 'categories', 'approvals', 'cash', 'import'].includes(t))
      setTab(t)
  }, [])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [numbering, setNumbering] = useState<NumberingInfo | null>(null)
  const [accounts, setAccounts] = useState<BankAccount[]>([])
  const [products, setProducts] = useState<Product[]>([])

  const load = useCallback(async () => {
    if (!companyId) return
    setLoading(true)
    setLoadError(null)
    try {
      const [s, p] = await Promise.all([
        api<{ settings: Settings; bank_accounts: BankAccount[] } & NumberingInfo>(
          `/api/invoicing/settings?company_id=${companyId}`,
        ),
        api<{ products: Product[] }>(`/api/invoicing/products?company_id=${companyId}&all=1`),
      ])
      setSettings(s.settings)
      setNumbering({
        series: s.series,
        detected: s.detected,
        next_number: s.next_number,
        last_used_number: s.last_used_number,
        saved: s.saved,
      })
      setAccounts(s.bank_accounts)
      setProducts(p.products)
    } catch (e) {
      setLoadError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId])

  useEffect(() => {
    load()
  }, [load])

  if (!activeCompany) {
    return <div className="p-6 text-center text-muted-foreground">Wybierz firmę, aby zobaczyć ustawienia faktur.</div>
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      {KSEF_ENABLED && <InvoicingModeNotice companyId={activeCompany.id} />}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/settings" title="Wróć do Ustawień">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold">Ustawienia faktur</h1>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </div>
      ) : loadError ? (
        <Card className="border-destructive/40">
          <CardContent className="pt-6 text-sm">
            <p className="font-medium text-destructive">Nie udało się wczytać ustawień</p>
            <p className="mt-1 text-muted-foreground">{loadError}</p>
          </CardContent>
        </Card>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="flex h-auto flex-wrap">
            <TabsTrigger value="numbering">
              <Hash className="mr-1.5 h-4 w-4" /> Numeracja i domyślne
            </TabsTrigger>
            <TabsTrigger value="accounts">
              <Banknote className="mr-1.5 h-4 w-4" /> Konta bankowe ({accounts.length})
            </TabsTrigger>
            <TabsTrigger value="products">
              <Package className="mr-1.5 h-4 w-4" /> Katalog ({products.length})
            </TabsTrigger>
            <TabsTrigger value="email">
              <Mail className="mr-1.5 h-4 w-4" /> E-mail i przypomnienia
            </TabsTrigger>
            <TabsTrigger value="categories">
              <Tags className="mr-1.5 h-4 w-4" /> Kategorie kosztów
            </TabsTrigger>
            <TabsTrigger value="approvals">
              <GitBranch className="mr-1.5 h-4 w-4" /> Akceptacja
            </TabsTrigger>
            <TabsTrigger value="cash">
              <Calculator className="mr-1.5 h-4 w-4" /> Kasa fiskalna
            </TabsTrigger>
            <TabsTrigger value="import">
              <FileUp className="mr-1.5 h-4 w-4" /> Przeniesienie z innego programu
            </TabsTrigger>
          </TabsList>
          <TabsContent value="numbering" className="mt-4">
            {settings && (
              <NumberingTab
                companyId={activeCompany.id}
                companyNip={activeCompany.nip}
                initial={settings}
                info={numbering}
                onSaved={() => load()}
              />
            )}
          </TabsContent>
          <TabsContent value="accounts" className="mt-4">
            <AccountsTab companyId={activeCompany.id} accounts={accounts} reload={load} />
          </TabsContent>
          <TabsContent value="products" className="mt-4">
            <ProductsTab companyId={activeCompany.id} products={products} reload={load} />
          </TabsContent>
          <TabsContent value="email" className="mt-4">
            <EmailSettingsTab companyId={activeCompany.id} />
          </TabsContent>
          <TabsContent value="categories" className="mt-4 space-y-3">
            <p className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
              Kategorie zmienia administrator firmy w{' '}
              <Link href="/settings/program#kategorie" className="font-medium text-primary hover:underline">
                Ustawienia → Ustawienia programu
              </Link>
              . Tu widzisz aktualną listę.
            </p>
            <CategoriesSettingsTab companyId={activeCompany.id} readOnly />
          </TabsContent>
          <TabsContent value="approvals" className="mt-4">
            <ApprovalPathsSettings companyId={activeCompany.id} />
          </TabsContent>
          <TabsContent value="cash" className="mt-4">
            <CashRegisterSetting companyId={activeCompany.id} />
          </TabsContent>
          <TabsContent value="import" className="mt-4 space-y-4">
            <OnlyAppSetting companyId={activeCompany.id} onChange={() => load()} />
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Przenieś dane z innego programu</CardTitle>
                <CardDescription>
                  Fakturownia, fakturowo.pl, inFakt, wFirma i inne: historia faktur (ZIP lub PDF z fakturami, także z
                  wpłatami i kaucjami, albo plik JPK), kontrahenci i produkty (CSV lub Excel). Duplikaty pomijamy, a
                  import można cofnąć. Faktury trafiają na listę Sprzedaż w Fakturach (ze znacznikiem „import”).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild>
                  <Link href="/invoices/import">
                    <FileUp className="mr-2 h-4 w-4" /> Przenieś z innego programu
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

// Numeracja

function NumberingTab({
  companyId,
  companyNip,
  initial,
  info,
  onSaved,
}: {
  companyId: string
  companyNip?: string | null
  initial: Settings
  info: NumberingInfo | null
  onSaved: () => void
}) {
  const [s, setS] = useState<Settings>(initial)
  const [lastUsed, setLastUsed] = useState<string>(info ? String(info.last_used_number) : '')
  const [saving, setSaving] = useState(false)
  const det = info?.detected
  const today = todayInCountry()
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS(prev => ({ ...prev, [k]: v }))

  const save = async () => {
    setSaving(true)
    try {
      const r = await api<{ settings: Settings }>('/api/invoicing/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...s,
          company_id: companyId,
          ...(info && lastUsed !== String(info.last_used_number) ? { last_used_number: lastUsed } : {}),
        }),
      })
      void r
      onSaved()
      toast.success('Zapisano ustawienia')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <CompanyLogoCard companyId={companyId} />

      {info && (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle className="text-base">Kontynuacja numeracji</CardTitle>
            <CardDescription>
              {det ? (
                <>
                  Ostatnia faktura sprzedaży w KSeF: <b>{det.last_full_number}</b> z {det.last_issue_date}. Wykryty
                  wzór: <code>{det.pattern}</code>, numeracja{' '}
                  {det.reset === 'monthly'
                    ? 'od nowa co miesiąc'
                    : det.reset === 'yearly'
                      ? 'od nowa co rok'
                      : 'ciągła'}
                  .
                </>
              ) : (
                'Nie znaleziono faktur sprzedaży pobranych z KSeF, więc numeracja zaczyna się według wzoru poniżej.'
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Następna faktura dostanie numer</Label>
              <p className="text-lg font-semibold">{info.next_number}</p>
              {det && (s.number_pattern !== det.pattern || s.number_reset !== det.reset) && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setS(prev => ({ ...prev, number_pattern: det.pattern, number_reset: det.reset }))}
                >
                  Użyj wzoru z KSeF ({det.pattern})
                </Button>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Ostatni wykorzystany numer (w tym okresie)</Label>
              <Input
                aria-label="Ostatni wykorzystany numer (w tym okresie)"
                type="number"
                min={0}
                value={lastUsed}
                onChange={e => setLastUsed(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Popraw, jeśli numery były wystawiane też poza KSeF. Następna faktura dostanie ten numer + 1 (nigdy
                niższy niż numery już użyte w KSeF i w aplikacji). Zmiany wzoru i numeru zapisz przyciskiem na dole.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Numeracja</CardTitle>
          <CardDescription>
            Znaczniki: {'{NR}'} numer kolejny, {'{NR3}'} z zerami (001), {'{MM}'} miesiąc, {'{RRRR}'} rok, {'{DD}'}{' '}
            dzień. Numer nadajemy w chwili wystawienia faktury, szkice go nie mają.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Wzór numeru faktury</Label>
            <Input
              aria-label="Wzór numeru faktury"
              value={s.number_pattern}
              onChange={e => set('number_pattern', e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Np. {formatInvoiceNumber(s.number_pattern, 1, today)}, {formatInvoiceNumber(s.number_pattern, 2, today)}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Numeracja od nowa</Label>
            <Select value={s.number_reset} onValueChange={v => set('number_reset', v as Settings['number_reset'])}>
              <SelectTrigger aria-label="Numeracja od nowa">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="monthly">co miesiąc</SelectItem>
                <SelectItem value="yearly">co rok</SelectItem>
                <SelectItem value="never">ciągła (bez zerowania)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Wzór numeru korekty</Label>
            <Input
              aria-label="Wzór numeru korekty"
              value={s.correction_pattern}
              onChange={e => set('correction_pattern', e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Np. {formatInvoiceNumber(s.correction_pattern, 1, today)}</p>
          </div>
          {(info?.series ?? []).filter(x => !x.main).length > 0 && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Inne serie z historii KSeF</Label>
              <ul className="space-y-1 text-sm">
                {(info?.series ?? [])
                  .filter(x => !x.main)
                  .map(x => (
                    <li key={x.pattern} className="flex flex-wrap gap-x-2">
                      <span className="font-mono">{x.pattern}</span>
                      <span className="text-muted-foreground">
                        ostatnia {x.last ?? '—'} · następna {x.next}
                      </span>
                    </li>
                  ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Każda seria ma własny licznik. Na fakturze wybierasz ją w polu „Numeracja”. Domyślnie podpowiadamy serię
                ostatniej faktury danego nabywcy.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Recycle className="h-4 w-4" /> {IS_UA ? 'Numer EORI' : 'Numer BDO'}
          </CardTitle>
          <CardDescription>
            {IS_UA
              ? 'Номер для зовнішньоекономічної діяльності з ЄС. Друкується на рахунках.'
              : 'Numer rejestrowy z Bazy danych o odpadach. Firma wpisana do rejestru BDO musi go podawać na fakturach, więc drukujemy go pod NIP-em sprzedawcy i wysyłamy do KSeF.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {!IS_UA && (
            <>
              <div className="space-y-1.5">
                <Label>Numer rejestrowy BDO</Label>
                <Input
                  aria-label="Numer rejestrowy BDO"
                  inputMode="numeric"
                  maxLength={11}
                  placeholder="np. 000673271"
                  value={s.bdo_number ?? ''}
                  onChange={e => set('bdo_number', e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  9 cyfr. Zostaw puste, jeśli firmy nie ma w rejestrze BDO.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>Sprawdź w rejestrze</Label>
                <Button variant="outline" asChild>
                  <a href={bdoRegistryUrl(companyNip)} target="_blank" rel="noreferrer">
                    <ExternalLink className="mr-2 h-4 w-4" /> Szukaj po NIP w rejestrze BDO
                  </a>
                </Button>
                <p className="text-xs text-muted-foreground">
                  Otwiera publiczny rejestr BDO z wpisanym NIP-em firmy. Skopiuj „Numer rejestrowy” z wiersza z Twoim
                  NIP-em.
                </p>
              </div>
            </>
          )}
          <div className="space-y-1.5">
            <Label>Numer EORI</Label>
            <Input
              aria-label="Numer EORI"
              maxLength={17}
              placeholder="np. PL123456789000000"
              value={s.eori_number ?? ''}
              onChange={e => set('eori_number', e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {IS_UA
                ? 'Залиште порожнім, якщо компанія не має EORI.'
                : 'Dla firm w handlu poza UE (cło). Trafia do KSeF przy sprzedawcy. Zostaw puste, jeśli firma nie ma EORI.'}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Wartości domyślne nowej faktury</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Termin płatności (dni)</Label>
            <Input
              aria-label="Termin płatności (dni)"
              type="number"
              min={0}
              max={365}
              value={s.default_payment_days}
              onChange={e => set('default_payment_days', Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Sposób płatności</Label>
            <Select value={s.default_payment_method} onValueChange={v => set('default_payment_method', v)}>
              <SelectTrigger aria-label="Sposób płatności">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Liczenie ceny</Label>
            <Select value={s.default_calc_from} onValueChange={v => set('default_calc_from', v as 'net' | 'gross')}>
              <SelectTrigger aria-label="Liczenie ceny">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="net">od netto (firmy)</SelectItem>
                <SelectItem value="gross">od brutto (konsumenci)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Miejsce wystawienia</Label>
            <Input
              aria-label="Miejsce wystawienia"
              value={s.default_place_of_issue ?? ''}
              placeholder="np. Poznań"
              onChange={e => set('default_place_of_issue', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>E-mail sprzedawcy na fakturze</Label>
            <Input
              aria-label="E-mail sprzedawcy na fakturze"
              value={s.seller_email ?? ''}
              onChange={e => set('seller_email', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Telefon sprzedawcy na fakturze</Label>
            <Input
              aria-label="Telefon sprzedawcy na fakturze"
              value={s.seller_phone ?? ''}
              onChange={e => set('seller_phone', e.target.value)}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Uwagi na każdej fakturze</Label>
            <Textarea
              aria-label="Uwagi na każdej fakturze"
              rows={2}
              value={s.default_notes ?? ''}
              onChange={e => set('default_notes', e.target.value)}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Język faktury</Label>
            <Select value={cleanInvoiceLanguage(s.invoice_language)} onValueChange={v => set('invoice_language', v)}>
              <SelectTrigger aria-label="Język faktury" className="max-w-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INVOICE_LANGUAGES.map(l => (
                  <SelectItem key={l.code} value={l.code}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Faktura dwujęzyczna ma wszystkie etykiety pól po polsku i w drugim języku: niemieckim, angielskim albo
              czeskim (np. „Sprzedawca / Verkäufer”, „Sprzedawca / Seller”, „Sprzedawca / Prodávající”), a kwotę słownie
              w obu językach. Treść pozycji i waluta zostają takie, jak je wpiszesz. To ustawienie domyślne dla nowych
              faktur; na każdej fakturze możesz je zmienić w opcjach płatności.
            </p>
          </div>
        </CardContent>
      </Card>
      <div className="flex justify-end">
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Zapisz ustawienia
        </Button>
      </div>
    </div>
  )
}

// Konta bankowe

const EMPTY_ACCOUNT = { name: '', account_number: '', bank_name: '', swift: '', currency: 'UAH', is_default: false }

function AccountsTab({
  companyId,
  accounts,
  reload,
}: {
  companyId: string
  accounts: BankAccount[]
  reload: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_ACCOUNT)
  const [saving, setSaving] = useState(false)

  const startNew = () => {
    setEditId(null)
    setForm(EMPTY_ACCOUNT)
    setOpen(true)
  }
  const startEdit = (a: BankAccount) => {
    setEditId(a.id)
    setForm({
      name: a.name ?? '',
      account_number: formatAccount(a.account_number),
      bank_name: a.bank_name ?? '',
      swift: a.swift ?? '',
      currency: a.currency,
      is_default: a.is_default,
    })
    setOpen(true)
  }
  const save = async () => {
    setSaving(true)
    try {
      if (editId) {
        await api(`/api/invoicing/bank-accounts/${editId}`, { method: 'PATCH', body: JSON.stringify(form) })
      } else {
        await api('/api/invoicing/bank-accounts', {
          method: 'POST',
          body: JSON.stringify({ ...form, company_id: companyId }),
        })
      }
      setOpen(false)
      toast.success('Zapisano konto')
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const makeDefault = async (id: string) => {
    try {
      await api(`/api/invoicing/bank-accounts/${id}`, { method: 'PATCH', body: JSON.stringify({ is_default: true }) })
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const remove = async (id: string) => {
    if (!window.confirm('Usunąć to konto? Wystawione faktury zachowają swój numer konta.')) return
    try {
      await api(`/api/invoicing/bank-accounts/${id}`, { method: 'DELETE' })
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="text-base">Konta bankowe</CardTitle>
          <CardDescription>Domyślne konto trafia na nowe faktury. Na fakturze można wybrać inne.</CardDescription>
        </div>
        <Button size="sm" onClick={startNew}>
          <Plus className="mr-1.5 h-4 w-4" /> Dodaj konto
        </Button>
      </CardHeader>
      <CardContent>
        {accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Brak kont. Dodaj konto, żeby trafiało na faktury przelewowe.</p>
        ) : (
          <div className="space-y-2">
            {accounts.map(a => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{a.name || a.bank_name || 'Konto'}</span>
                    <Badge variant="outline">{a.currency}</Badge>
                    {a.is_default && <Badge>domyślne</Badge>}
                  </div>
                  <p className="break-all font-mono text-sm text-muted-foreground">{formatAccount(a.account_number)}</p>
                </div>
                <div className="flex gap-1">
                  {!a.is_default && (
                    <Button size="sm" variant="ghost" onClick={() => makeDefault(a.id)} title="Ustaw jako domyślne">
                      <Star className="h-4 w-4" />
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => startEdit(a)} title="Edytuj">
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(a.id)} title="Usuń">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editId ? 'Edytuj konto' : 'Nowe konto bankowe'}</DialogTitle>
            <DialogDescription>Numer rachunku sprawdzamy cyfrą kontrolną.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label>Numer rachunku (NRB lub IBAN)</Label>
              <Input
                aria-label="Numer rachunku (NRB lub IBAN)"
                value={form.account_number}
                placeholder="12 3456 7890 1234 5678 9012 3456"
                onChange={e => setForm({ ...form, account_number: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Nazwa (opcjonalnie)</Label>
                <Input
                  aria-label="Nazwa (opcjonalnie)"
                  value={form.name}
                  placeholder="np. Główne"
                  onChange={e => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Bank</Label>
                <Input
                  aria-label="Bank"
                  value={form.bank_name}
                  onChange={e => setForm({ ...form, bank_name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Waluta</Label>
                <Select value={form.currency} onValueChange={v => setForm({ ...form, currency: v })}>
                  <SelectTrigger aria-label="Waluta">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map(c => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>SWIFT (dla zagranicy)</Label>
                <Input
                  aria-label="SWIFT (dla zagranicy)"
                  value={form.swift}
                  onChange={e => setForm({ ...form, swift: e.target.value })}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving || !form.account_number.trim()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// Katalog

const EMPTY_PRODUCT = {
  name: '',
  kind: 'service' as 'product' | 'service',
  unit: 'szt.',
  net_price: '',
  vat_rate: DEFAULT_VAT,
  currency: 'UAH',
  pkwiu: '',
  gtu: '',
  active: true,
}

function ProductsTab({
  companyId,
  products,
  reload,
}: {
  companyId: string
  products: Product[]
  reload: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_PRODUCT)
  const [saving, setSaving] = useState(false)
  const [q, setQ] = useState('')

  const startNew = () => {
    setEditId(null)
    setForm(EMPTY_PRODUCT)
    setOpen(true)
  }
  const startEdit = (p: Product) => {
    setEditId(p.id)
    setForm({
      name: p.name,
      kind: p.kind,
      unit: p.unit,
      net_price: String(p.net_price),
      vat_rate: p.vat_rate,
      currency: p.currency,
      pkwiu: p.pkwiu ?? '',
      gtu: p.gtu ?? '',
      active: p.active,
    })
    setOpen(true)
  }
  const save = async () => {
    setSaving(true)
    try {
      const body = { ...form, gtu: form.gtu === 'none' ? '' : form.gtu }
      if (editId) {
        await api(`/api/invoicing/products/${editId}`, { method: 'PATCH', body: JSON.stringify(body) })
      } else {
        await api('/api/invoicing/products', {
          method: 'POST',
          body: JSON.stringify({ ...body, company_id: companyId }),
        })
      }
      setOpen(false)
      toast.success('Zapisano pozycję')
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const remove = async (id: string) => {
    if (!window.confirm('Usunąć z katalogu? Faktury, na których była, zostają bez zmian.')) return
    try {
      await api(`/api/invoicing/products/${id}`, { method: 'DELETE' })
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const shown = products.filter(p => !q || p.name.toLowerCase().includes(q.toLowerCase()))

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="text-base">Katalog produktów i usług</CardTitle>
          <CardDescription>Pozycje z katalogu wybierzesz na fakturze jednym kliknięciem.</CardDescription>
        </div>
        <Button size="sm" onClick={startNew}>
          <Plus className="mr-1.5 h-4 w-4" /> Dodaj pozycję
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {products.length > 5 && <Input placeholder="Szukaj…" value={q} onChange={e => setQ(e.target.value)} />}
        {products.length === 0 ? (
          <p className="text-sm text-muted-foreground">Katalog jest pusty.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nazwa</TableHead>
                  <TableHead>J.m.</TableHead>
                  <TableHead className="text-right">Cena netto</TableHead>
                  <TableHead>VAT</TableHead>
                  <TableHead>GTU</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(p => (
                  <TableRow key={p.id} className={p.active ? '' : 'opacity-50'}>
                    <TableCell className="max-w-[280px]">
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {p.kind === 'product' ? 'towar' : 'usługa'}
                        {p.pkwiu ? ` · PKWiU ${p.pkwiu}` : ''}
                        {!p.active ? ' · nieaktywna' : ''}
                      </div>
                    </TableCell>
                    <TableCell>{p.unit}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {Number(p.net_price).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2 })} {p.currency}
                    </TableCell>
                    <TableCell>{getVatRate(p.vat_rate).label}</TableCell>
                    <TableCell>{p.gtu ?? ''}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <Button aria-label="Edytuj" size="sm" variant="ghost" onClick={() => startEdit(p)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button aria-label="Usuń" size="sm" variant="ghost" onClick={() => remove(p.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editId ? 'Edytuj pozycję' : 'Nowa pozycja katalogu'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label>Nazwa</Label>
              <Input aria-label="Nazwa" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Rodzaj</Label>
                <Select value={form.kind} onValueChange={v => setForm({ ...form, kind: v as 'product' | 'service' })}>
                  <SelectTrigger aria-label="Rodzaj">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="service">usługa</SelectItem>
                    <SelectItem value="product">towar</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Jednostka</Label>
                <Input
                  aria-label="Jednostka"
                  value={form.unit}
                  onChange={e => setForm({ ...form, unit: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Cena netto</Label>
                <Input
                  aria-label="Cena netto"
                  inputMode="decimal"
                  value={form.net_price}
                  onChange={e => setForm({ ...form, net_price: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Waluta</Label>
                <Select value={form.currency} onValueChange={v => setForm({ ...form, currency: v })}>
                  <SelectTrigger aria-label="Waluta">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map(c => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Stawka VAT</Label>
                <Select value={form.vat_rate} onValueChange={v => setForm({ ...form, vat_rate: v })}>
                  <SelectTrigger aria-label="Stawka VAT">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VAT_RATES.map(r => (
                      <SelectItem key={r.code} value={r.code}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>GTU (JPK)</Label>
                <Select
                  value={form.gtu || 'none'}
                  onValueChange={v => setForm({ ...form, gtu: v === 'none' ? '' : v })}
                >
                  <SelectTrigger aria-label="GTU (JPK)">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">brak</SelectItem>
                    {Array.from({ length: 13 }, (_, i) => `GTU_${String(i + 1).padStart(2, '0')}`).map(g => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>PKWiU / CN (opcjonalnie)</Label>
                <Input
                  aria-label="PKWiU / CN (opcjonalnie)"
                  value={form.pkwiu}
                  onChange={e => setForm({ ...form, pkwiu: e.target.value })}
                />
              </div>
            </div>
            {editId && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={e => setForm({ ...form, active: e.target.checked })}
                />
                Aktywna (widoczna przy wystawianiu faktury)
              </label>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving || !form.name.trim()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
