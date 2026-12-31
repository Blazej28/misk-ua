'use client'

import { useState } from 'react'
import { ExternalLink, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { HOME_CURRENCY } from '@/lib/country'
import { api } from '@/lib/http/client'
import { CURRENCIES } from '@/lib/invoicing/nbu'
import {
  COST_MODE_LABEL,
  PROVIDERS,
  SERVICE_CATEGORIES,
  providerDef,
  type CostMode,
  type ProviderKey,
  type ServiceView,
} from '@/lib/it-projects/core'

export const SELECT_CLASS = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm'

const localDay = () => new Date().toLocaleDateString('sv-SE')

function initialForm(s: ServiceView | null) {
  return {
    provider: (s?.provider ?? 'vercel') as ProviderKey,
    name: s?.name ?? '',
    category: s?.category ?? providerDef('vercel').category,
    panel_url: s?.panel_url ?? '',
    account_login: s?.account_login ?? '',
    notes: s?.notes ?? '',
    status: s?.status ?? 'active',
    cost_mode: (s?.cost_mode ?? 'manual') as CostMode,
    fixed_amount: s?.fixed_amount != null ? String(s.fixed_amount).replace('.', ',') : '',
    fixed_period: s?.fixed_period ?? 'month',
    fixed_since: s?.fixed_since ?? localDay(),
    currency: s?.currency ?? HOME_CURRENCY,
    renewal_date: s?.renewal_date ?? '',
    config: { account: s?.config.account ?? '', filter: s?.config.filter ?? '' },
    api_key: '',
  }
}

/** „Dodaj usługę” / „Popraw”: portal, gdzie to jest i skąd bierze się koszt. */
export function ServiceDialog({
  projectId,
  service,
  canManageKeys,
  onClose,
  onSaved,
}: {
  projectId: string
  service: ServiceView | null
  canManageKeys: boolean
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [v, setV] = useState(() => initialForm(service))
  const [busy, setBusy] = useState(false)
  const def = providerDef(v.provider)
  const set = (k: keyof ReturnType<typeof initialForm>) => (e: { target: { value: string } }) =>
    setV(p => ({ ...p, [k]: e.target.value }))

  const save = async () => {
    setBusy(true)
    try {
      const r = await api<{ sync: { ok: boolean; months: number; error?: string } | null }>(
        `/api/projects/${projectId}/services${service ? `/${service.id}` : ''}`,
        { method: service ? 'PATCH' : 'POST', body: JSON.stringify(v) },
      )
      if (r.sync && !r.sync.ok) toast.error(`Usługa zapisana, ale koszt się nie pobrał. ${r.sync.error ?? ''}`)
      else toast.success(r.sync ? 'Zapisano i pobrano koszty' : 'Zapisano usługę')
      await onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{service ? 'Popraw usługę' : 'Dodaj usługę'}</DialogTitle>
          <DialogDescription>
            Serwer, domena, baza, tokeny AI, program… Zapisz, gdzie to jest i ile kosztuje.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={e => {
            e.preventDefault()
            void save()
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="srv-provider">Portal</Label>
            <select
              id="srv-provider"
              className={SELECT_CLASS}
              value={v.provider}
              onChange={e => {
                const provider = e.target.value as ProviderKey
                const d = providerDef(provider)
                setV(p => ({
                  ...p,
                  provider,
                  category: d.category,
                  cost_mode: p.cost_mode === 'auto' && !d.auto ? 'manual' : p.cost_mode,
                  config: { account: '', filter: '' },
                  api_key: '',
                }))
              }}
            >
              {Object.entries(PROVIDERS).map(([k, d]) => (
                <option key={k} value={k}>
                  {d.label}
                  {'auto' in d ? ' – koszt sam się pobiera' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="srv-name">Nazwa</Label>
            <Input
              id="srv-name"
              value={v.name}
              onChange={set('name')}
              required={v.provider === 'other'}
              placeholder={v.provider === 'other' ? 'np. Domena moja-aplikacja.pl' : def.label}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="srv-category">Co to jest</Label>
            <select id="srv-category" className={SELECT_CLASS} value={v.category} onChange={set('category')}>
              {Object.entries(SERVICE_CATEGORIES).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="srv-login">Login albo konto</Label>
            <Input
              id="srv-login"
              value={v.account_login}
              onChange={set('account_login')}
              placeholder="na jakim koncie to jest"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="srv-url">Link do panelu</Label>
            <Input
              id="srv-url"
              value={v.panel_url}
              onChange={set('panel_url')}
              placeholder={def.panel ?? 'https://…'}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="srv-renewal">Odnowienie (jeśli jest)</Label>
            <Input id="srv-renewal" type="date" value={v.renewal_date} onChange={set('renewal_date')} />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label>Koszt</Label>
            <div className="flex flex-wrap gap-2">
              {(['manual', 'fixed', 'auto'] as const).map(m => (
                <Button
                  key={m}
                  type="button"
                  size="sm"
                  variant={v.cost_mode === m ? 'default' : 'outline'}
                  aria-pressed={v.cost_mode === m}
                  disabled={m === 'auto' && (!def.auto || !canManageKeys)}
                  onClick={() => setV(p => ({ ...p, cost_mode: m }))}
                >
                  {COST_MODE_LABEL[m]}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {!def.auto
                ? 'Ten portal nie ma jeszcze automatycznego pobierania. Wpisz kwotę ręcznie albo użyj „Zgłoś, czego brakuje”.'
                : !canManageKeys
                  ? 'Automatyczne pobieranie włącza właściciel albo administrator firmy.'
                  : v.cost_mode === 'auto'
                    ? 'MiSK pobiera koszt raz dziennie. Od razu po zapisaniu pobierze trzy ostatnie miesiące.'
                    : v.cost_mode === 'fixed'
                      ? 'Kwota dopisuje się sama w każdym okresie. Zmiana kwoty działa od bieżącego miesiąca.'
                      : 'Kwotę i zużycie wpisujesz przy wybranym miesiącu na liście usług.'}
            </p>
          </div>

          {v.cost_mode === 'fixed' && (
            <>
              <div className="space-y-1">
                <Label htmlFor="srv-amount">Kwota</Label>
                <div className="flex gap-2">
                  <Input
                    id="srv-amount"
                    inputMode="decimal"
                    required
                    value={v.fixed_amount}
                    onChange={set('fixed_amount')}
                    placeholder="np. 49,90"
                  />
                  <select
                    aria-label="Waluta"
                    className={`${SELECT_CLASS} max-w-24`}
                    value={v.currency}
                    onChange={set('currency')}
                  >
                    {CURRENCIES.map(c => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="srv-period">Jak często</Label>
                  <select
                    id="srv-period"
                    className={SELECT_CLASS}
                    value={v.fixed_period}
                    onChange={set('fixed_period')}
                  >
                    <option value="month">co miesiąc</option>
                    <option value="year">raz w roku</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="srv-since">Pierwsza opłata</Label>
                  <Input id="srv-since" type="date" required value={v.fixed_since} onChange={set('fixed_since')} />
                </div>
              </div>
            </>
          )}

          {v.cost_mode === 'auto' && def.auto && (
            <div className="grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-2">
              {def.auto.fields.map(f => (
                <div key={f.key} className="space-y-1">
                  <Label htmlFor={`srv-${f.key}`}>{f.label}</Label>
                  <Input
                    id={`srv-${f.key}`}
                    required={f.required}
                    value={v.config[f.key]}
                    placeholder={f.placeholder}
                    autoComplete="off"
                    onChange={e => setV(p => ({ ...p, config: { ...p.config, [f.key]: e.target.value } }))}
                  />
                </div>
              ))}
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="srv-key">{def.auto.keyLabel}</Label>
                <Input
                  id="srv-key"
                  type="password"
                  autoComplete="new-password"
                  value={v.api_key}
                  onChange={set('api_key')}
                  required={!service?.has_key || service.provider !== v.provider}
                  placeholder={
                    service?.has_key && service.provider === v.provider
                      ? `zapisany (${service.api_key_hint}), wklej nowy, żeby zmienić`
                      : 'wklej klucz'
                  }
                />
                <p className="text-xs text-muted-foreground">
                  {def.auto.keyHelp}{' '}
                  <a
                    href={def.auto.keyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-primary hover:underline"
                  >
                    Otwórz <ExternalLink className="h-3 w-3" />
                  </a>
                </p>
                <p className="text-xs text-muted-foreground">
                  Klucz zapisujemy zaszyfrowany i używamy tylko do odczytu kosztów.
                </p>
              </div>
            </div>
          )}

          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="srv-notes">Uwagi</Label>
            <Textarea
              id="srv-notes"
              rows={2}
              value={v.notes}
              onChange={set('notes')}
              placeholder="np. kto ma dostęp, co tam stoi. Haseł tu nie wpisuj, mają osobne miejsce."
            />
          </div>
          {service && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={v.status === 'ended'}
                onChange={e => setV(p => ({ ...p, status: e.target.checked ? 'ended' : 'active' }))}
              />
              Usługa zakończona (nowe koszty się nie dopisują, historia zostaje)
            </label>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Anuluj
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
