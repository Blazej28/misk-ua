'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowLeft, Check, ExternalLink, EyeOff, FileText, Landmark, Loader2, RefreshCw, Undo2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/components/invoicing/api'
import { BANKS, bankForAccount } from '@/lib/bank/banks'
import type { Candidate } from '@/lib/bank/matching'
import type { PurchaseCandidate } from '@/lib/bank/purchase-rank'

type AnyCandidate = Candidate | PurchaseCandidate
const partyOf = (c: AnyCandidate) => (c.source === 'purchase' ? c.seller_name : c.buyer_name)

interface Account {
  id: string
  name: string | null
  account_number: string
  bank_name: string | null
  currency: string
  is_default: boolean
  online_banking_url: string | null
}

interface Tx {
  id: string
  bank_account_id: string | null
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  counterparty_account: string | null
  title: string | null
  status: 'new' | 'matched' | 'ignored'
  matched_amount: number
  candidates?: AnyCandidate[]
  no_invoice_reason?: string | null
  payments: { invoice_id: string | null; ksef_invoice_id: string | null; amount: number; number?: string | null; purchase?: boolean; split_payment?: boolean }[]
}

interface ImportResult {
  new: number
  duplicates: number
  matched: number
  incoming: number
  outgoing?: number
  matched_purchases?: number
  uncovered?: { count: number; outgoing: number; incoming: number }
  import_id?: string
  warnings?: string[]
}

/** Komunikat po zapisaniu wyciągu: ile nowych, ile dopasowano, ile zostało bez pokrycia. */
function importMessage(name: string, j: ImportResult) {
  const parts = [`${name}: ${j.new} nowych operacji${j.duplicates ? `, ${j.duplicates} już było` : ''}.`]
  parts.push(`Dopasowano ${j.matched} z ${j.incoming} wpływów${j.outgoing ? ` i ${j.matched_purchases ?? 0} z ${j.outgoing} wydatków do faktur zakupowych` : ''}.`)
  if (j.uncovered?.count) parts.push(`Bez pokrycia w fakturach: ${j.uncovered.count} (szczegóły w powiadomieniach).`)
  return parts.join(' ')
}

interface PreviewTx {
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  counterparty_account: string | null
  title: string | null
  bank_ref: string | null
  duplicate?: boolean
}

interface PdfPreview {
  file_name: string
  account: string | null
  opening_balance: number | null
  closing_balance: number | null
  transactions: PreviewTx[]
  warnings: string[]
  file_hash?: string
  duplicates?: number
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

type Filter = 'todo' | 'uncovered' | 'matched' | 'ignored' | 'outgoing' | 'all'
const FILTERS: Filter[] = ['todo', 'uncovered', 'matched', 'ignored', 'outgoing', 'all']

const money = (v: number, c = 'PLN') => `${v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

export default function BankStatementsPage() {
  return (
    <Suspense>
      <BankStatements />
    </Suspense>
  )
}

function BankStatements() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const sp = useSearchParams()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState<string>('')
  const [filter, setFilter] = useState<Filter>(() => (FILTERS.includes(sp.get('filter') as Filter) ? (sp.get('filter') as Filter) : 'todo'))
  const [importId, setImportId] = useState<string | null>(() => sp.get('import'))
  const [rows, setRows] = useState<Tx[] | null>(null)
  const [todo, setTodo] = useState(0)
  const [uncovered, setUncovered] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [drag, setDrag] = useState(false)
  const [bankDialog, setBankDialog] = useState(false)
  const [bankChoice, setBankChoice] = useState('')
  const [customUrl, setCustomUrl] = useState('')
  const [matchTx, setMatchTx] = useState<Tx | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [previews, setPreviews] = useState<PdfPreview[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  const account = accounts.find(a => a.id === accountId) ?? null
  const detected = useMemo(() => bankForAccount(account?.account_number), [account])
  const bankUrl = account?.online_banking_url || detected?.url || null
  const hint = (account?.online_banking_url ? BANKS.find(b => account.online_banking_url?.startsWith(b.url)) : detected)?.exportHint

  const loadAccounts = useCallback(async () => {
    if (!cid) return
    try {
      const r = await api<{ bank_accounts: Account[] }>(`/api/invoicing/settings?company_id=${cid}`)
      setAccounts(r.bank_accounts)
      setAccountId(prev => prev || r.bank_accounts[0]?.id || '')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [cid])

  const load = useCallback(async () => {
    if (!cid) return
    try {
      const imp = importId ? `&import_id=${encodeURIComponent(importId)}` : ''
      const r = await api<{ transactions: Tx[]; todo: number; uncovered: number }>(`/api/invoicing/bank/transactions?company_id=${cid}&status=${filter}${imp}`)
      setRows(r.transactions)
      setTodo(r.todo)
      setUncovered(r.uncovered ?? 0)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [cid, filter, importId])

  useEffect(() => {
    loadAccounts()
  }, [loadAccounts])
  // Wejście z powiadomienia (dzwonek) na już otwartej stronie
  useEffect(() => {
    const f = sp.get('filter') as Filter
    if (FILTERS.includes(f)) setFilter(f)
    setImportId(sp.get('import'))
  }, [sp])
  useEffect(() => {
    load()
  }, [load])

  const openBank = () => {
    if (bankUrl) window.open(bankUrl, '_blank', 'noopener,noreferrer')
    else {
      setBankChoice(detected?.key ?? '')
      setCustomUrl('')
      setBankDialog(true)
    }
  }

  const saveBank = async () => {
    if (!account) return
    const url = bankChoice === 'other' ? customUrl.trim() : BANKS.find(b => b.key === bankChoice)?.url
    if (!url) return toast.error('Wybierz bank albo wpisz adres')
    try {
      const bank = BANKS.find(b => b.key === bankChoice)
      await api(`/api/invoicing/bank-accounts/${account.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ online_banking_url: url, ...(bank && !account.bank_name ? { bank_name: bank.name } : {}) }),
      })
      setAccounts(list => list.map(a => (a.id === account.id ? { ...a, online_banking_url: url } : a)))
      setBankDialog(false)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const upload = async (files: FileList | File[] | null) => {
    const list = Array.from(files ?? [])
    if (!list.length || !cid) return
    setUploading(true)
    const uncoveredImports: string[] = []
    try {
      for (const file of list) {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('company_id', cid)
        if (isPdf(file)) {
          // PDF: najpierw odczyt i podgląd, zapis dopiero po zatwierdzeniu
          if (file.size > 4 * 1024 * 1024) {
            toast.error(`${file.name}: PDF jest za duży (maks. 4 MB)`)
            continue
          }
          if (accountId) fd.append('bank_account_id', accountId)
          const res = await fetch('/api/invoicing/bank/pdf-preview', { method: 'POST', body: fd })
          const j = await res.json().catch(() => ({}))
          if (!res.ok) {
            const why = j.error ?? (res.status === 504 ? 'odczyt trwał za długo, spróbuj krótszy okres wyciągu' : res.status === 413 ? 'plik jest za duży' : `nie udało się odczytać PDF (błąd ${res.status})`)
            toast.error(`${file.name}: ${why}`)
          }
          else setPreviews(p => [...p, j as PdfPreview])
          continue
        }
        if (accountId) fd.append('bank_account_id', accountId)
        const res = await fetch('/api/invoicing/bank/import', { method: 'POST', body: fd })
        const j = await res.json().catch(() => ({}))
        if (!res.ok) {
          toast.error(`${file.name}: ${j.error ?? 'błąd importu'}`)
          continue
        }
        toast.success(importMessage(file.name, j as ImportResult))
        for (const w of j.warnings ?? []) toast.warning(w)
        const r = j as ImportResult
        if (r.uncovered?.count && r.import_id) uncoveredImports.push(r.import_id)
      }
      // Po wgraniu pokaż od razu operacje bez pokrycia (z jednego pliku — tylko z niego)
      setImportId(uncoveredImports.length === 1 ? uncoveredImports[0] : null)
      setFilter(uncoveredImports.length ? 'uncovered' : 'todo')
      load()
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const act = async (tx: Tx, action: 'ignore' | 'restore' | 'undo') => {
    setBusy(tx.id)
    try {
      if (action === 'undo') await api(`/api/invoicing/bank/transactions/${tx.id}`, { method: 'DELETE' })
      else await api(`/api/invoicing/bank/transactions/${tx.id}`, { method: 'POST', body: JSON.stringify({ action }) })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const quickMatch = async (tx: Tx, c: AnyCandidate) => {
    setBusy(tx.id)
    try {
      await api(`/api/invoicing/bank/transactions/${tx.id}`, {
        method: 'POST',
        body: JSON.stringify({ action: 'match', parts: [{ source: c.source, id: c.id, amount: c.amount }] }),
      })
      toast.success(`Rozliczono ${c.number ?? 'fakturę'}`)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const [rematching, setRematching] = useState(false)
  const rematch = async () => {
    if (!cid) return
    setRematching(true)
    try {
      const r = await api<{ checked: number; matched: number; matched_purchases: number; warnings: string[] }>(
        '/api/invoicing/bank/rematch',
        { method: 'POST', body: JSON.stringify({ company_id: cid }) },
      )
      if (!r.checked) toast.info('Brak nierozliczonych operacji do sprawdzenia.')
      else if (!r.matched && !r.matched_purchases) toast.info(`Sprawdzono ${r.checked} nierozliczonych operacji. Nie znaleziono pewnych dopasowań — zobacz podpowiedzi przy operacjach.`)
      else toast.success(`Sprawdzono ${r.checked} nierozliczonych operacji. Dopasowano ${r.matched} wpływów i ${r.matched_purchases} wydatków.`)
      for (const w of r.warnings ?? []) toast.warning(w)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRematching(false)
    }
  }

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/invoices/sales">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold">Wyciągi bankowe</h1>
          <p className="text-sm text-muted-foreground">Wgraj wyciąg: wpłaty rozliczą faktury sprzedaży, a wydatki faktury zakupowe. Operacje bez faktury trafią do powiadomień.</p>
        </div>
      </div>

      <Card>
        <CardContent className="grid gap-4 p-4 md:grid-cols-[1fr_auto] md:items-end">
          <div className="space-y-1">
            <Label>Rachunek</Label>
            {accounts.length ? (
              <select className={selectCls} value={accountId} onChange={e => setAccountId(e.target.value)}>
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {(a.name || a.bank_name || bankForAccount(a.account_number)?.name || 'Rachunek') + ' · ' + a.account_number.replace(/(\d{2})(\d{4})(\d{4})(\d{4})(\d{4})(\d{4})(\d{4})/, '$1 $2 $3 $4 $5 $6 $7')}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm text-muted-foreground">
                Brak rachunków. Dodaj je w <Link href="/invoices/settings" className="underline">ustawieniach faktur</Link> (wyciąg wgrasz też bez tego).
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={openBank} disabled={!account}>
              <Landmark className="mr-2 h-4 w-4" /> Pobierz z banku <ExternalLink className="ml-2 h-3 w-3" />
            </Button>
            {account?.online_banking_url && (
              <Button variant="ghost" size="sm" onClick={() => { setBankChoice(BANKS.find(b => account.online_banking_url?.startsWith(b.url))?.key ?? 'other'); setCustomUrl(account.online_banking_url ?? ''); setBankDialog(true) }}>
                Zmień bank
              </Button>
            )}
          </div>
          {hint && <p className="text-xs text-muted-foreground md:col-span-2">Jak pobrać wyciąg: {hint}. Zapisz plik i przeciągnij go poniżej.</p>}
        </CardContent>
      </Card>

      <div
        onDragOver={e => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={e => {
          e.preventDefault()
          setDrag(false)
          upload(e.dataTransfer.files)
        }}
        onClick={() => fileRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition ${drag ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 hover:border-primary/50'}`}
      >
        {uploading ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6 text-muted-foreground" />}
        {uploading && <div className="text-xs text-muted-foreground">Odczyt PDF może potrwać 1–2 minuty…</div>}
        <div className="font-medium">Przeciągnij tutaj wyciąg z banku</div>
        <div className="text-sm text-muted-foreground">MT940 (.sta, .txt, .mt940), camt.053 (.xml), CSV z historii rachunku albo PDF (pokażemy podgląd do sprawdzenia). Ponowne wgranie nie dubluje operacji.</div>
        <input ref={fileRef} type="file" multiple accept=".csv,.txt,.sta,.mt940,.940,.xml,.exp,.pdf,application/pdf" className="hidden" onChange={e => upload(e.target.files)} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
      <Tabs value={filter} onValueChange={v => setFilter(v as Filter)}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="todo">Do rozliczenia {todo ? `(${todo})` : ''}</TabsTrigger>
          <TabsTrigger value="uncovered" className={uncovered ? 'text-amber-700 dark:text-amber-400' : ''}>
            Bez pokrycia {uncovered ? `(${uncovered})` : ''}
          </TabsTrigger>
          <TabsTrigger value="matched">Rozliczone</TabsTrigger>
          <TabsTrigger value="ignored">Pominięte</TabsTrigger>
          <TabsTrigger value="outgoing">Wydatki</TabsTrigger>
          <TabsTrigger value="all">Wszystkie</TabsTrigger>
        </TabsList>
      </Tabs>
        <Button variant="outline" size="sm" onClick={rematch} disabled={rematching || !cid} title="Sprawdza tylko operacje jeszcze nierozliczone. Rozliczone i pominięte zostają bez zmian.">
          {rematching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Dopasuj ponownie
        </Button>
      </div>

      {filter === 'uncovered' && (
        <p className="text-sm text-muted-foreground">
          Wpływy bez faktury sprzedaży i wydatki bez faktury zakupowej. Pomijamy ZUS, podatki, wynagrodzenia, opłaty bankowe i przelewy własne. Dopasuj operację do faktury albo ją pomiń.
        </p>
      )}
      {importId && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          Pokazuję operacje z jednego wyciągu.
          <Button size="sm" variant="ghost" onClick={() => setImportId(null)}>
            Pokaż wszystkie
          </Button>
        </div>
      )}

      {rows === null ? (
        <div className="flex justify-center p-8">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {filter === 'todo' ? 'Wszystkie operacje są rozliczone.' : filter === 'uncovered' ? 'Nie ma operacji bez pokrycia w fakturach.' : 'Brak operacji.'}
        </p>
      ) : (
        <div className="space-y-2">
          {rows.map(tx => {
            const free = Math.round((Math.abs(tx.amount) - tx.matched_amount) * 100) / 100
            const top = tx.candidates?.[0]
            const needsInvoice = free > 0.005 && tx.status !== 'ignored' && !tx.no_invoice_reason
            return (
              <Card key={tx.id}>
                <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-semibold tabular-nums ${tx.amount > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>{money(tx.amount, tx.currency)}</span>
                      <span className="text-sm text-muted-foreground">{tx.booking_date}</span>
                      {tx.status === 'matched' && <Badge variant="secondary">{free > 0.005 ? `rozliczono ${money(tx.matched_amount, tx.currency)}` : 'rozliczona'}</Badge>}
                      {tx.status === 'ignored' && <Badge variant="outline">pominięta</Badge>}
                      {tx.status !== 'ignored' && free > 0.005 && tx.no_invoice_reason && (
                        <Badge variant="outline" title="Ta operacja zwykle nie ma faktury">bez faktury: {tx.no_invoice_reason}</Badge>
                      )}
                      {needsInvoice && (
                        <Badge variant="outline" className="border-amber-400 text-amber-700 dark:text-amber-400">
                          {tx.amount < 0 ? 'brak faktury zakupowej' : 'brak faktury sprzedaży'}
                        </Badge>
                      )}
                    </div>
                    <div className="truncate text-sm font-medium">{tx.counterparty_name ?? '—'}</div>
                    <div className="break-words text-sm text-muted-foreground">{tx.title ?? ''}</div>
                    {tx.payments.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-xs">
                        {tx.payments.map((p, i) => (
                          <Link
                            key={i}
                            href={p.invoice_id ? `/invoices/sales/${p.invoice_id}` : p.ksef_invoice_id ? `/ksef/${p.ksef_invoice_id}?from=invoices` : `/invoices/sales`}
                            className="rounded bg-muted px-2 py-0.5 hover:underline"
                            title={p.purchase ? 'Faktura zakupowa' : 'Faktura sprzedaży'}
                          >
                            {p.purchase ? 'zakup ' : ''}
                            {p.number ?? 'faktura'}: {money(p.amount, tx.currency)}
                            {p.split_payment ? ' · split payment' : ''}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {tx.amount !== 0 && free > 0.005 && tx.status !== 'ignored' && (
                      <>
                        {top && top.score >= 30 && (
                          <Button size="sm" onClick={() => quickMatch(tx, top)} disabled={busy === tx.id} title={top.reasons.join(', ')}>
                            <Check className="mr-1 h-4 w-4" /> {top.number ?? 'Faktura'} ({money(top.amount, tx.currency)})
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => setMatchTx(tx)}>
                          Dopasuj…
                        </Button>
                      </>
                    )}
                    {tx.matched_amount > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => act(tx, 'undo')} disabled={busy === tx.id}>
                        <Undo2 className="mr-1 h-4 w-4" /> Cofnij
                      </Button>
                    )}
                    {tx.status === 'new' && tx.matched_amount === 0 && (
                      <Button size="sm" variant="ghost" onClick={() => act(tx, 'ignore')} disabled={busy === tx.id} title="Pomiń (np. wpłata własna, zwrot)">
                        <EyeOff className="h-4 w-4" />
                      </Button>
                    )}
                    {tx.status === 'ignored' && (
                      <Button size="sm" variant="ghost" onClick={() => act(tx, 'restore')} disabled={busy === tx.id}>
                        Przywróć
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog open={bankDialog} onOpenChange={setBankDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Twój bank</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <select className={selectCls} value={bankChoice} onChange={e => setBankChoice(e.target.value)}>
              <option value="">Wybierz bank…</option>
              {BANKS.map(b => (
                <option key={b.key} value={b.key}>
                  {b.name}
                </option>
              ))}
              <option value="other">Inny (wpiszę adres)</option>
            </select>
            {bankChoice === 'other' && <Input placeholder="https://…" value={customUrl} onChange={e => setCustomUrl(e.target.value)} />}
            <p className="text-xs text-muted-foreground">
              Strona banku otworzy się w nowej karcie. Logujesz się tam jak zwykle, aplikacja nie widzi Twojego hasła ani konta.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={saveBank}>Zapisz i otwórz bank</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {previews[0] && cid && (
        <PdfPreviewDialog
          key={previews[0].file_name + previews.length}
          preview={previews[0]}
          companyId={cid}
          accountId={accountId}
          onClose={() => setPreviews(p => p.slice(1))}
          onSaved={imp => {
            setPreviews(p => p.slice(1))
            setImportId(imp)
            setFilter(imp ? 'uncovered' : 'todo')
            load()
          }}
        />
      )}

      {matchTx && <MatchDialog tx={matchTx} onClose={() => setMatchTx(null)} onDone={() => { setMatchTx(null); load() }} />}
    </div>
  )
}

function MatchDialog({ tx, onClose, onDone }: { tx: Tx; onClose: () => void; onDone: () => void }) {
  const free = Math.round((Math.abs(tx.amount) - tx.matched_amount) * 100) / 100
  const cands = tx.candidates ?? []
  const [sel, setSel] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const key = (c: AnyCandidate) => `${c.source}:${c.id}`
  const total = Object.values(sel).reduce((s, v) => s + (Number(v.replace(',', '.')) || 0), 0)

  const toggle = (c: AnyCandidate) =>
    setSel(s => {
      const n = { ...s }
      if (n[key(c)] !== undefined) delete n[key(c)]
      else {
        const left = Math.max(0, free - Object.values(n).reduce((t, v) => t + (Number(v.replace(',', '.')) || 0), 0))
        n[key(c)] = Math.min(left, c.remaining).toFixed(2)
      }
      return n
    })

  const save = async () => {
    const parts = Object.entries(sel).map(([k, v]) => {
      const [source, id] = k.split(':')
      return { source, id, amount: Number(v.replace(',', '.')) }
    })
    setSaving(true)
    try {
      await api(`/api/invoicing/bank/transactions/${tx.id}`, { method: 'POST', body: JSON.stringify({ action: 'match', parts }) })
      toast.success(tx.amount < 0 ? 'Powiązano wydatek z fakturą' : 'Rozliczono wpłatę')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {tx.amount < 0 ? 'Dopasuj wydatek do faktury zakupowej' : 'Dopasuj wpłatę'} {money(free, tx.currency)} · {tx.counterparty_name ?? ''}
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{tx.title}</p>
        {cands.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {tx.amount < 0
              ? 'Nie znaleziono pasującej niezapłaconej faktury zakupowej z KSeF. Jeśli faktura nie jest potrzebna (np. ZUS, podatek), pomiń operację.'
              : `Nie ma nieopłaconej faktury w tej walucie na kwotę do ${money(free, tx.currency)}.`}
          </p>
        ) : (
          <div className="max-h-[50vh] space-y-2 overflow-y-auto">
            {cands.map(c => {
              const on = sel[key(c)] !== undefined
              return (
                <div key={key(c)} className={`flex items-center gap-3 rounded-md border p-3 ${on ? 'border-primary' : ''}`}>
                  <input type="checkbox" checked={on} onChange={() => toggle(c)} className="h-4 w-4" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">
                      {c.number ?? '—'} <span className="text-sm font-normal text-muted-foreground">{partyOf(c)}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      zostało {money(c.remaining, c.currency)}
                      {c.source !== 'purchase' && c.remainingNow !== c.remaining ? ` (bez kaucji ${money(c.remainingNow, c.currency)})` : ''}
                      {c.source !== 'purchase' && c.due_date ? ` · termin ${c.due_date}` : ''}
                      {c.source === 'purchase' && c.issue_date ? ` · wystawiona ${c.issue_date}` : ''} · {c.reasons.join(', ')}
                    </div>
                  </div>
                  {on && (
                    <Input className="w-28 text-right" value={sel[key(c)]} onChange={e => setSel(s => ({ ...s, [key(c)]: e.target.value }))} />
                  )}
                </div>
              )
            })}
          </div>
        )}
        <DialogFooter className="items-center gap-3">
          <span className={`text-sm ${total > free + 0.005 ? 'text-destructive' : 'text-muted-foreground'}`}>
            Wybrano {money(total, tx.currency)} z {money(free, tx.currency)}
          </span>
          <Button onClick={save} disabled={saving || total <= 0 || total > free + 0.005}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Rozlicz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PdfPreviewDialog({
  preview,
  companyId,
  accountId,
  onClose,
  onSaved,
}: {
  preview: PdfPreview
  companyId: string
  accountId: string
  onClose: () => void
  onSaved: (uncoveredImport: string | null) => void
}) {
  // Operacje, które już są w systemie, są domyślnie odznaczone
  const [rows, setRows] = useState(() => preview.transactions.map(t => ({ ...t, on: !t.duplicate, amountText: t.amount.toFixed(2) })))
  const [saving, setSaving] = useState(false)
  const chosen = rows.filter(r => r.on)
  const amountOf = (r: { amountText: string }) => Number(r.amountText.replace(/\s/g, '').replace(',', '.'))
  const bad = chosen.some(r => !Number.isFinite(amountOf(r)) || amountOf(r) === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(r.booking_date))
  const inSum = chosen.reduce((s, r) => s + (amountOf(r) > 0 ? amountOf(r) : 0), 0)
  const outSum = chosen.reduce((s, r) => s + (amountOf(r) < 0 ? amountOf(r) : 0), 0)
  const cur = rows[0]?.currency ?? 'PLN'
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows(list => list.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const save = async () => {
    setSaving(true)
    try {
      // Wysyłamy całą listę (odznaczone w oryginalnej postaci) i indeksy odznaczonych, żeby klucze duplikatów zgadzały się z podglądem
      const transactions = rows.map(({ on, amountText, duplicate: _d, ...t }, i) =>
        on ? { ...t, amount: Number(amountText.replace(/\s/g, '').replace(',', '.')) } : (({ duplicate: _x, ...o }) => o)(preview.transactions[i]),
      )
      const exclude = rows.flatMap((r, i) => (r.on ? [] : [i]))
      const j = await api<ImportResult>('/api/invoicing/bank/import', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, bank_account_id: accountId || null, file_name: preview.file_name, file_hash: preview.file_hash, account: preview.account, transactions, exclude }),
      })
      toast.success(importMessage(preview.file_name, j))
      for (const w of j.warnings ?? []) toast.warning(w)
      onSaved(j.uncovered?.count ? j.import_id ?? null : null)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && !saving && onClose()}>
      <DialogContent className="flex max-h-[94vh] w-[calc(100%-1rem)] max-w-none flex-col gap-3 p-4 sm:max-w-[min(1280px,calc(100%-3rem))] sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2 pr-6 text-left text-base sm:text-lg">
            <FileText className="mt-0.5 h-5 w-5 shrink-0" /> <span className="min-w-0 break-all">Sprawdź operacje z {preview.file_name}</span>
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Operacje odczytała sztuczna inteligencja. Porównaj je z wyciągiem, popraw kwoty lub daty i odznacz to, czego nie chcesz zapisać.
          {preview.account ? ` Rachunek z wyciągu: ${preview.account}.` : ''}
        </p>
        {preview.warnings.map((w, i) => (
          <div key={i} className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {w}
          </div>
        ))}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-md border">
          <div className="sticky top-0 z-10 hidden grid-cols-[2rem_9.5rem_9rem_minmax(0,1fr)] gap-3 border-b bg-muted px-3 py-2 text-xs text-muted-foreground md:grid">
            <input type="checkbox" className="h-4 w-4" checked={chosen.length === rows.length} onChange={e => setRows(l => l.map(r => ({ ...r, on: e.target.checked })))} />
            <span>Data</span>
            <span className="text-right">Kwota</span>
            <span>Kontrahent / tytuł</span>
          </div>
          <label className="flex items-center gap-2 border-b bg-muted px-3 py-2 text-xs text-muted-foreground md:hidden">
            <input type="checkbox" className="h-4 w-4" checked={chosen.length === rows.length} onChange={e => setRows(l => l.map(r => ({ ...r, on: e.target.checked })))} />
            Zaznacz wszystkie
          </label>
          {rows.map((r, i) => (
            <div
              key={i}
              className={`grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-2 gap-y-1 border-b px-3 py-2 last:border-b-0 md:grid-cols-[2rem_9.5rem_9rem_minmax(0,1fr)] md:gap-x-3 ${r.on ? '' : 'opacity-50'}`}
            >
              <input type="checkbox" className="mt-2 h-4 w-4" checked={r.on} onChange={e => set(i, { on: e.target.checked })} />
              <Input type="date" className="h-8 w-full min-w-0 text-sm" value={r.booking_date} onChange={e => set(i, { booking_date: e.target.value })} />
              <Input
                inputMode="decimal"
                className={`h-8 w-full min-w-0 text-right text-sm tabular-nums ${amountOf(r) > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}
                value={r.amountText}
                onChange={e => set(i, { amountText: e.target.value })}
              />
              <div className="col-span-2 col-start-2 min-w-0 md:col-span-1 md:col-start-auto">
                <div className="break-words text-sm font-medium">
                  {r.duplicate && <Badge variant="outline" className="mr-2 border-amber-400 text-amber-700 dark:text-amber-300">już jest w systemie</Badge>}
                  {r.counterparty_name ?? '—'}
                </div>
                <div className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.title ?? ''}</div>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter className="items-center gap-3 sm:justify-between">
          <span className="text-sm text-muted-foreground">
            {chosen.length} z {rows.length} operacji · wpływy {money(inSum, cur)} · wydatki {money(outSum, cur)}
            {preview.opening_balance !== null && preview.closing_balance !== null ? ` · saldo ${money(preview.opening_balance, cur)} → ${money(preview.closing_balance, cur)}` : ''}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving || !chosen.length || bad}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz {chosen.length} operacji
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
