'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Loader2, Plus, Save, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/components/invoicing/api'
import { checkAccount, KIND_LABEL, prettyAccount, tailOf, type AccountKind } from '@/lib/bank/accounts'

interface Stats {
  count: number
  inflow: number
  outflow: number
  transfersIn: number
  transfersOut: number
  first: string | null
  last: string | null
  imports: number
  lastImport: string | null
  /** wpływy i wydatki rozbite na netto / VAT / brutto (z faktur lub kwoty VAT w tytule MPP) */
  inBreak?: Split
  outBreak?: Split
}

interface Split {
  net: number
  vat: number
  gross: number
  unsplit: number
  fromTitle: number
}

interface Account {
  id: string
  name: string | null
  account_number: string
  bank_name: string | null
  currency: string
  is_default: boolean
  kind: AccountKind
  source: 'manual' | 'statement' | 'detected'
  status: 'active' | 'rejected'
  check: { valid: boolean; bank: string | null; problem: string | null }
  stats: Stats
}

interface Flow {
  id: string
  paired_tx_id: string | null
  kind: 'own' | 'vat'
  manual: boolean
  date: string
  pair_date: string | null
  amount: number
  currency: string
  from_account_id: string | null
  to_account_id: string | null
  missing_side: 'from' | 'to' | null
  title: string | null
}

interface Overview {
  accounts: Account[]
  flows: Flow[]
  flow_count: number
  unassigned: number
  invalid_counterparty: number
}

const money = (v: number, c = 'PLN') => `${v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`
const selectCls = 'h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const SOURCE_LABEL: Record<Account['source'], string> = { manual: 'dodany ręcznie', statement: 'dodany z wyciągu', detected: 'rozpoznany w operacjach' }
const KINDS: AccountKind[] = ['main', 'additional', 'vat']

export default function BankAccountsPage() {
  return (
    <Suspense>
      <BankAccounts />
    </Suspense>
  )
}

function BankAccounts() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const sp = useSearchParams()
  const highlight = sp.get('rename')
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [flowAccount, setFlowAccount] = useState('')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ account_number: '', name: '', kind: 'additional' as AccountKind })
  const nameRefs = useRef<Record<string, HTMLInputElement | null>>({})

  const load = useCallback(async () => {
    if (!cid) return
    try {
      const r = await api<Overview>(`/api/invoicing/bank/accounts?company_id=${cid}`)
      setData(r)
      setNames(Object.fromEntries(r.accounts.map(a => [a.id, a.name ?? ''])))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [cid])

  useEffect(() => {
    load()
  }, [load])

  // Wejście z komunikatu „Dodano nowy rachunek” — od razu pole nazwy
  useEffect(() => {
    if (!highlight || !data) return
    const el = nameRefs.current[highlight]
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.focus()
    }
  }, [highlight, data])

  const byId = useMemo(() => new Map((data?.accounts ?? []).map(a => [a.id, a])), [data])
  const active = (data?.accounts ?? []).filter(a => a.status === 'active')
  const rejected = (data?.accounts ?? []).filter(a => a.status === 'rejected')
  const order: Record<AccountKind, number> = { main: 0, additional: 1, vat: 2 }
  active.sort((a, b) => order[a.kind] - order[b.kind])
  const label = (id: string | null) => {
    const a = id ? byId.get(id) : undefined
    return a ? `${a.name || KIND_LABEL[a.kind]} ${tailOf(a.account_number)}` : 'rachunek spoza listy'
  }

  const patch = async (a: Account, body: Record<string, unknown>, ok?: string) => {
    setBusy(a.id)
    try {
      await api(`/api/invoicing/bank-accounts/${a.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      if (ok) toast.success(ok)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  /** „To nie jest rachunek firmy” — z możliwością cofnięcia od razu w komunikacie i później w sekcji „Usunięte rachunki”. */
  const reject = async (a: Account) => {
    setBusy(a.id)
    try {
      await api(`/api/invoicing/bank-accounts/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'rejected' }) })
      toast.success(`Usunięto rachunek ${a.name ? `${a.name} ` : ''}${tailOf(a.account_number)} z listy`, {
        description: 'Przelewy na ten rachunek nie są już traktowane jako własne. Możesz to cofnąć tutaj albo w sekcji „Usunięte rachunki”.',
        duration: 20000,
        action: { label: 'Cofnij', onClick: () => patch(a, { status: 'active' }, 'Przywrócono rachunek wraz z przelewami własnymi') },
      })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const formCheck = form.account_number.trim() ? checkAccount(form.account_number) : null
  const add = async () => {
    if (!cid || !formCheck?.valid) return
    setAdding(true)
    try {
      const r = await api<{ existed?: boolean }>('/api/invoicing/bank-accounts', {
        method: 'POST',
        body: JSON.stringify({ company_id: cid, account_number: formCheck.number, name: form.name, kind: form.kind, bank_name: formCheck.bank }),
      })
      toast.success(r.existed ? 'Ten rachunek już był na liście — zaktualizowano go' : 'Dodano rachunek')
      setForm({ account_number: '', name: '', kind: 'additional' })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setAdding(false)
    }
  }

  const flows = (data?.flows ?? []).filter(f => !flowAccount || f.from_account_id === flowAccount || f.to_account_id === flowAccount)

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/invoices/bank" aria-label="Wyciągi bankowe">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold">Rachunki firmy</h1>
          <p className="text-sm text-muted-foreground">
            Rachunek z nowego wyciągu dodaje się sam. Nadaj rachunkom nazwy robocze i wskaż, który jest główny, dodatkowy, a który jest rachunkiem VAT. Przelewy między nimi (także w różnych bankach) nie są przychodem ani kosztem.
          </p>
        </div>
      </div>

      {error && <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {!data && !error && (
        <div className="flex justify-center p-8">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}

      {data && (
        <>
          {active.length === 0 && <p className="text-sm text-muted-foreground">Nie ma jeszcze rachunków. Wgraj wyciąg na stronie Wyciągi bankowe albo dodaj rachunek poniżej.</p>}
          <div className="grid gap-4 lg:grid-cols-2">
            {active.map(a => {
              const s = a.stats
              const nameChanged = (names[a.id] ?? '') !== (a.name ?? '')
              return (
                <Card key={a.id} className={highlight === a.id ? 'ring-2 ring-primary' : ''}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={a.kind === 'main' ? 'default' : 'secondary'}>{KIND_LABEL[a.kind]}</Badge>
                      <Badge variant="outline">{SOURCE_LABEL[a.source]}</Badge>
                      {a.check.valid ? (
                        <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> numer poprawny
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400" title={a.check.problem ?? ''}>
                          <AlertTriangle className="h-3.5 w-3.5" /> {a.check.problem}
                        </span>
                      )}
                    </div>
                    <div>
                      <div className="font-mono text-sm tabular-nums break-all">{prettyAccount(a.account_number)}</div>
                      <div className="text-xs text-muted-foreground">{a.bank_name || a.check.bank || 'bank nierozpoznany'} · {a.currency}</div>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                      <div className="flex gap-2">
                        <Input
                          ref={el => {
                            nameRefs.current[a.id] = el
                          }}
                          placeholder="Nazwa robocza, np. PKO główny, mBank zapasowy"
                          value={names[a.id] ?? ''}
                          onChange={e => setNames(n => ({ ...n, [a.id]: e.target.value }))}
                          onKeyDown={e => e.key === 'Enter' && nameChanged && patch(a, { name: names[a.id] }, 'Zapisano nazwę')}
                          aria-label="Nazwa robocza rachunku"
                        />
                        {nameChanged && (
                          <Button size="icon" onClick={() => patch(a, { name: names[a.id] }, 'Zapisano nazwę')} disabled={busy === a.id} aria-label="Zapisz nazwę">
                            <Save className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                      <select
                        className={selectCls}
                        value={a.kind}
                        disabled={busy === a.id}
                        onChange={e => patch(a, { kind: e.target.value }, e.target.value === 'main' ? 'Ustawiono rachunek główny (domyślny na fakturach)' : 'Zmieniono rodzaj rachunku')}
                        aria-label="Rodzaj rachunku"
                      >
                        {KINDS.map(k => (
                          <option key={k} value={k}>
                            {KIND_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    </div>
                    {a.kind !== 'vat' && s.inBreak && s.outBreak ? (
                      <NetVatGross currency={a.currency} inflow={s.inflow} outflow={s.outflow} inBreak={s.inBreak} outBreak={s.outBreak} />
                    ) : null}
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                      {(a.kind === 'vat' || !s.inBreak) && (
                        <>
                          <span className="text-muted-foreground">Wpływy</span>
                          <span className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">{money(s.inflow, a.currency)}</span>
                          <span className="text-muted-foreground">Wydatki</span>
                          <span className="text-right tabular-nums">{money(s.outflow, a.currency)}</span>
                        </>
                      )}
                      <span className="text-muted-foreground">Przelewy własne: przyszło</span>
                      <span className="text-right tabular-nums">{money(s.transfersIn, a.currency)}</span>
                      <span className="text-muted-foreground">Przelewy własne: wyszło</span>
                      <span className="text-right tabular-nums">{money(s.transfersOut, a.currency)}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {s.count ? `${s.count} operacji z wyciągów, ${s.first} – ${s.last}` : a.source === 'detected' ? 'Brak wyciągu z tego rachunku. Widzimy go tylko jako drugą stronę przelewów.' : 'Brak operacji z wyciągów.'}
                      {s.imports ? ` · wyciągów: ${s.imports}` : ''}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {s.count > 0 && (
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/invoices/bank?account=${a.id}&filter=all`}>Pokaż operacje</Link>
                        </Button>
                      )}
                      {a.source === 'detected' && (
                        <Button size="sm" variant="ghost" onClick={() => reject(a)} disabled={busy === a.id}>
                          To nie jest rachunek firmy
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {rejected.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Usunięte rachunki ({rejected.length})</CardTitle>
                <p className="text-sm text-muted-foreground">Oznaczone jako „to nie jest rachunek firmy”. Przywrócenie oznacza znowu przelewy na ten rachunek jako własne.</p>
              </CardHeader>
              <CardContent className="space-y-2">
                {rejected.map(a => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
                    <div className="min-w-0">
                      {a.name && <div className="font-medium">{a.name}</div>}
                      <div className="font-mono tabular-nums break-all">{prettyAccount(a.account_number)}</div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => patch(a, { status: 'active' }, 'Przywrócono rachunek wraz z przelewami własnymi')} disabled={busy === a.id}>
                      <Undo2 className="mr-1 h-4 w-4" /> Przywróć
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {(data.unassigned > 0 || data.invalid_counterparty > 0) && (
            <div className="space-y-1 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
              {data.unassigned > 0 && <p>{data.unassigned} operacji z wyciągów bez numeru rachunku (np. CSV bez numeru). Przy kolejnym imporcie wybierz rachunek na stronie Wyciągi bankowe.</p>}
              {data.invalid_counterparty > 0 && <p>{data.invalid_counterparty} operacji ma błędny numer rachunku kontrahenta (suma kontrolna się nie zgadza, zwykle błąd odczytu PDF). Są oznaczone na liście operacji.</p>}
            </div>
          )}

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Przepływy między rachunkami ({data.flow_count})</CardTitle>
              {active.length > 1 && (
                <select className={selectCls} value={flowAccount} onChange={e => setFlowAccount(e.target.value)} aria-label="Pokaż przepływy rachunku">
                  <option value="">Wszystkie rachunki</option>
                  {active.map(a => (
                    <option key={a.id} value={a.id}>
                      {label(a.id)}
                    </option>
                  ))}
                </select>
              )}
            </CardHeader>
            <CardContent className="space-y-2">
              {flows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nie znaleziono przelewów między rachunkami firmy.</p>
              ) : (
                flows.map(f => (
                  <div key={f.id} className="flex flex-col gap-1 rounded-md border p-3 text-sm md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-nums text-muted-foreground">{f.date}</span>
                        <span className="font-medium">{label(f.from_account_id)}</span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="font-medium">{label(f.to_account_id)}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant="secondary">{f.kind === 'vat' ? 'przeksięgowanie VAT' : 'przelew własny'}</Badge>
                        {f.paired_tx_id ? (
                          <span className="text-emerald-700 dark:text-emerald-400">obie strony w wyciągach{f.pair_date && f.pair_date !== f.date ? ` (wpływ ${f.pair_date})` : ''}</span>
                        ) : (
                          <span className="text-muted-foreground">
                            {(() => {
                              const missing = f.missing_side === 'to' ? f.to_account_id : f.from_account_id
                              const acc = missing ? byId.get(missing) : undefined
                              return acc && acc.stats.count > 0
                                ? `nie znaleziono drugiej strony na ${label(missing)} (inna kwota lub data?)`
                                : `brak wyciągu z ${label(missing)}`
                            })()}
                          </span>
                        )}
                        {f.manual && <span className="text-muted-foreground">oznaczone ręcznie</span>}
                      </div>
                      {f.title && <div className="truncate text-xs text-muted-foreground">{f.title}</div>}
                    </div>
                    <div className="shrink-0 font-semibold tabular-nums">{money(f.amount, f.currency)}</div>
                  </div>
                ))
              )}
              {data.flow_count > data.flows.length && <p className="text-xs text-muted-foreground">Pokazano {data.flows.length} najnowszych.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dodaj rachunek ręcznie</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-[2fr_1.5fr_1fr_auto] md:items-end">
              <div className="space-y-1">
                <Label htmlFor="acc-number">Numer rachunku (NRB lub IBAN)</Label>
                <Input id="acc-number" value={form.account_number} onChange={e => setForm(f => ({ ...f, account_number: e.target.value }))} placeholder="12 3456 7890 …" />
                {formCheck && (
                  <p className={`text-xs ${formCheck.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                    {formCheck.valid ? `Numer poprawny${formCheck.bank ? ` · ${formCheck.bank}` : ''}` : formCheck.problem}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="acc-name">Nazwa robocza</Label>
                <Input id="acc-name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="np. Rachunek VAT PKO" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="acc-kind">Rodzaj</Label>
                <select id="acc-kind" className={`${selectCls} w-full`} value={form.kind} onChange={e => setForm(f => ({ ...f, kind: e.target.value as AccountKind }))}>
                  {KINDS.map(k => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </div>
              <Button onClick={add} disabled={adding || !formCheck?.valid}>
                {adding ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Dodaj
              </Button>
            </CardContent>
          </Card>

        </>
      )}
    </div>
  )
}

/** Wpływy i wydatki rachunku głównego / dodatkowego rozbite na netto, VAT i brutto. */
function NetVatGross({ currency, inflow, outflow, inBreak, outBreak }: { currency: string; inflow: number; outflow: number; inBreak: Split; outBreak: Split }) {
  const n = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const row = (label: string, total: number, b: Split, cls: string) => (
    <>
      <tr>
        <td className="py-1 text-muted-foreground">{label}</td>
        <td className="py-1 text-right tabular-nums">{n(b.net)}</td>
        <td className="py-1 text-right tabular-nums">{n(b.vat)}</td>
        <td className={`py-1 text-right font-medium tabular-nums ${cls}`}>{n(b.gross)}</td>
      </tr>
      {b.unsplit > 0.005 && (
        <tr className="text-xs text-muted-foreground">
          <td className="pb-1 pl-3" colSpan={3}>
            bez rozbicia (operacje bez faktury)
          </td>
          <td className="pb-1 text-right tabular-nums">{n(b.unsplit)}</td>
        </tr>
      )}
      {b.unsplit > 0.005 && (
        <tr className="text-xs text-muted-foreground">
          <td className="pb-1 pl-3" colSpan={3}>
            razem {label.toLowerCase()}
          </td>
          <td className="pb-1 text-right tabular-nums">{n(total)}</td>
        </tr>
      )}
    </>
  )
  const fromTitle = inBreak.fromTitle + outBreak.fromTitle
  return (
    <div className="space-y-1">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="text-left font-normal">{currency}</th>
            <th className="text-right font-normal">Netto</th>
            <th className="text-right font-normal">VAT</th>
            <th className="text-right font-normal">Brutto</th>
          </tr>
        </thead>
        <tbody>
          {row('Wpływy', inflow, inBreak, 'text-emerald-700 dark:text-emerald-400')}
          {row('Wydatki', outflow, outBreak, '')}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">
        Netto i VAT z faktur, z którymi rozliczono operacje{fromTitle > 0.005 ? ', a przy płatności podzielonej bez faktury z kwoty VAT w tytule przelewu' : ''}.
      </p>
    </div>
  )
}
