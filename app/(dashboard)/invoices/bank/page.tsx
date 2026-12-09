'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowLeft, ArrowRightLeft, Check, ExternalLink, EyeOff, Landmark, Loader2, RefreshCw, Undo2, Upload, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { TxNoteChip, TxNotesDialog } from '@/components/bank/tx-notes'
import { useCommentCounts } from '@/components/comments/comment-count'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api, matchBankTx } from '@/components/invoicing/api'
import { BANKS, bankForAccount } from '@/lib/bank/banks'
import type { Candidate } from '@/lib/bank/matching'
import type { PurchaseCandidate } from '@/lib/bank/purchase-rank'
import { announceImport, isPdf, PdfPreviewDialog, type ImportResult, type PdfPreview } from '@/components/bank/statement-import'
import { checkAccount, KIND_LABEL, prettyAccount, tailOf, type AccountKind } from '@/lib/bank/accounts'
import { InfoTip } from '@/components/personal/info-tip'
import { BankPageTabs } from '@/components/nav/page-tabs'
import { AccountantHiddenNote } from '@/components/bank/accounts-shared'
import { PrepaidDialog, PrepaidPanel, settledToast } from '@/components/bank/prepaid'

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
  kind?: AccountKind
  status?: 'active' | 'rejected'
}

const accountLabel = (a: Account | undefined | null) =>
  a ? `${a.name || (a.kind ? KIND_LABEL[a.kind] : null) || a.bank_name || bankForAccount(a.account_number)?.name || 'Rachunek'} ${tailOf(a.account_number)}` : 'nieznany rachunek'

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
  /** Rozliczona automatycznie (numer faktury w tytule i ta sama kwota itp.) – bez klikania propozycji */
  auto_matched?: boolean
  transfer_kind?: 'own' | 'vat' | 'none' | null
  transfer_manual?: boolean
  counter_account_id?: string | null
  paired_tx_id?: string | null
  candidates?: AnyCandidate[]
  no_invoice_reason?: string | null
  /** Przelew do US/ZUS: zobowiązanie od księgowej (null = księgowa nie podała zobowiązania) */
  tax?: { obligation_id: string; tax_type: string; month: string; amount: number; paid_amount: number; state: 'unpaid' | 'partial' | 'paid' | 'overpaid'; paid_here: number; settled?: boolean } | null
  payments: { invoice_id: string | null; ksef_invoice_id: string | null; amount: number; number?: string | null; purchase?: boolean; split_payment?: boolean }[]
  /** Zasilenie konta przedpłatowego u dostawcy */
  prepaid?: { account_id: string; seller_name: string | null }
  /** Wydatek wygląda na zasilenie (znane konto przedpłatowe albo tytuł typu „zasilenie konta”) */
  prepaid_suggest?: { account_id: string | null; seller_name: string | null; reason: string }
}


type Filter = 'todo' | 'uncovered' | 'tax' | 'matched' | 'ignored' | 'outgoing' | 'transfers' | 'prepaid' | 'all'
const FILTERS: Filter[] = ['todo', 'uncovered', 'tax', 'matched', 'ignored', 'outgoing', 'transfers', 'prepaid', 'all']

const TAX_LABEL: Record<string, string> = { PIT4: 'PIT-4', ZUS_SPOLKA: 'ZUS wspólnicy' }
const TAX_STATE: Record<string, { text: string; cls: string }> = {
  paid: { text: 'zapłacone w całości', cls: 'border-emerald-300 text-emerald-700 dark:text-emerald-400' },
  partial: { text: 'zapłacone częściowo', cls: 'border-amber-400 text-amber-700 dark:text-amber-400' },
  overpaid: { text: 'nadpłata', cls: 'border-sky-300 text-sky-700 dark:text-sky-400' },
  unpaid: { text: 'nieopłacone', cls: '' },
}

const money = (v: number, c = 'UAH') => `${v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

/** Operacja z proponowaną fakturą (przycisk z numerem faktury) — do zatwierdzenia jednym kliknięciem. */
function hasSuggestion(tx: Tx) {
  const free = Math.round((Math.abs(tx.amount) - tx.matched_amount) * 100) / 100
  const isTransfer = tx.transfer_kind === 'own' || tx.transfer_kind === 'vat'
  const top = tx.candidates?.[0]
  return !isTransfer && !tx.prepaid && tx.amount !== 0 && free > 0.005 && tx.status !== 'ignored' && !!top && top.score >= 30
}

/** Operacje z propozycją faktury na początku; poza tym kolejność bez zmian (data). */
function sortSuggestedFirst(list: Tx[]) {
  return [...list.filter(hasSuggestion), ...list.filter(t => !hasSuggestion(t))]
}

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
  const [allAccounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState<string>('')
  const [filter, setFilter] = useState<Filter>(() => (FILTERS.includes(sp.get('filter') as Filter) ? (sp.get('filter') as Filter) : 'todo'))
  const [importId, setImportId] = useState<string | null>(() => sp.get('import'))
  const [rows, setRows] = useState<Tx[] | null>(null)
  const [todo, setTodo] = useState(0)
  const [uncovered, setUncovered] = useState(0)
  const [transfers, setTransfers] = useState(0)
  // Księgowa: rachunki ukryte przez właściciela (bez salda i wyciągów)
  const [hiddenFromAccountant, setHiddenFromAccountant] = useState(0)
  const [visibleIds, setVisibleIds] = useState<string[] | null>(null)
  // Lista operacji: wszystkie rachunki albo jeden (wybór rachunku na górze strony)
  const [viewAccount, setViewAccount] = useState<string>(() => sp.get('account') ?? '')
  const [uploading, setUploading] = useState(false)
  const [drag, setDrag] = useState(false)
  const [bankDialog, setBankDialog] = useState(false)
  const [bankChoice, setBankChoice] = useState('')
  const [customUrl, setCustomUrl] = useState('')
  const [matchTx, setMatchTx] = useState<Tx | null>(null)
  const [prepaidTx, setPrepaidTx] = useState<Tx | null>(null)
  // Opis operacji dla księgowej (komentarze z typem, np. „Zwrot”); ?tx=<id> z powiadomienia otwiera okno
  const [notesTx, setNotesTx] = useState<Tx | null>(null)
  const { counts: notes, reload: reloadNotes } = useCommentCounts(cid, 'bank_tx')
  const [busy, setBusy] = useState<string | null>(null)
  const [previews, setPreviews] = useState<PdfPreview[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  // Księgowa: tylko rachunki udostępnione przez właściciela (lista z serwera przy operacjach)
  const accounts = useMemo(() => (visibleIds ? allAccounts.filter(a => visibleIds.includes(a.id)) : allAccounts), [allAccounts, visibleIds])
  useEffect(() => {
    if (visibleIds && accountId && !visibleIds.includes(accountId)) setAccountId(visibleIds.find(id => allAccounts.some(a => a.id === id)) ?? '')
  }, [visibleIds, accountId, allAccounts])
  const account = accounts.find(a => a.id === accountId) ?? null
  const detected = useMemo(() => bankForAccount(account?.account_number), [account])
  const hint = (account?.online_banking_url ? BANKS.find(b => account.online_banking_url?.startsWith(b.url)) : detected)?.exportHint

  const loadAccounts = useCallback(async () => {
    if (!cid) return
    try {
      const r = await api<{ bank_accounts: Account[] }>(`/api/invoicing/settings?company_id=${cid}`)
      setAccounts(r.bank_accounts)
      const fromUrl = sp.get('account')
      setAccountId(prev => prev || (fromUrl && r.bank_accounts.some(a => a.id === fromUrl) ? fromUrl : '') || r.bank_accounts.find(a => a.is_default)?.id || r.bank_accounts[0]?.id || '')
    } catch (e) {
      toast.error((e as Error).message)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cid])

  const load = useCallback(async () => {
    if (!cid) return
    try {
      const imp = importId ? `&import_id=${encodeURIComponent(importId)}` : ''
      const acc = viewAccount ? `&bank_account_id=${encodeURIComponent(viewAccount)}` : ''
      const r = await api<{ transactions: Tx[]; todo: number; uncovered: number; transfers?: number; hidden_from_accountant?: number; visible_account_ids?: string[] | null }>(`/api/invoicing/bank/transactions?company_id=${cid}&status=${filter}${imp}${acc}`)
      setHiddenFromAccountant(r.hidden_from_accountant ?? 0)
      setVisibleIds(r.visible_account_ids ?? null)
      setRows(r.transactions)
      setTodo(r.todo)
      setUncovered(r.uncovered ?? 0)
      setTransfers(r.transfers ?? 0)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [cid, filter, importId, viewAccount])

  useEffect(() => {
    loadAccounts()
  }, [loadAccounts])
  const wantTx = sp.get('tx')
  useEffect(() => {
    if (!wantTx || !rows) return
    const t = rows.find(r => r.id === wantTx)
    if (t) setNotesTx(t)
  }, [wantTx, rows])
  // Wejście z powiadomienia (dzwonek) na już otwartej stronie
  useEffect(() => {
    const f = sp.get('filter') as Filter
    if (FILTERS.includes(f)) setFilter(f)
    setImportId(sp.get('import'))
  }, [sp])
  useEffect(() => {
    load()
  }, [load])

  const rematchTaxes = async () => {
    if (!cid) return
    setBusy('tax')
    try {
      const r = await api<{ linked: number; missing: number }>('/api/tax-obligations/payments', { method: 'POST', body: JSON.stringify({ company_id: cid }) })
      toast.success(r.linked ? `Przypisano ${r.linked} przelewów do zobowiązań` : 'Brak nowych przelewów do przypisania')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const openBank = () => {
    // Zapisany adres otwieramy od razu; bez niego najpierw potwierdzenie banku/serwisu (np. iPKO czy iPKO biznes)
    if (account?.online_banking_url) window.open(account.online_banking_url, '_blank', 'noopener,noreferrer')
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
        announceImport(file.name, j as ImportResult)
        const r = j as ImportResult
        if (r.new_account || r.detected_accounts?.length) loadAccounts()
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

  const act = async (tx: Tx, action: 'ignore' | 'restore' | 'undo' | 'transfer' | 'not_transfer' | 'auto_transfer' | 'prepaid' | 'not_prepaid', extra?: Record<string, unknown>) => {
    setBusy(tx.id)
    try {
      if (action === 'undo') await api(`/api/invoicing/bank/transactions/${tx.id}`, { method: 'DELETE' })
      else {
        const r = await api<{ settled?: number; amount?: number }>(`/api/invoicing/bank/transactions/${tx.id}`, { method: 'POST', body: JSON.stringify({ action, ...extra }) })
        if (action === 'prepaid') settledToast(r)
      }
      if (action === 'transfer') toast.success('Oznaczono jako przelew między rachunkami firmy')
      if (action === 'not_transfer') toast.success('Operacja wraca do rozliczenia z fakturami')
      if (action === 'not_prepaid') toast.success('Операція повертається до звірки з рахунками')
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
      const r = await matchBankTx(tx.id, { action: 'match', parts: [{ source: c.source, id: c.id, amount: c.amount }] })
      if (!r) return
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
      const r = await api<{ checked: number; matched: number; matched_purchases: number; prepaid_top_ups?: number; prepaid_settled?: number; warnings: string[] }>(
        '/api/invoicing/bank/rematch',
        { method: 'POST', body: JSON.stringify({ company_id: cid }) },
      )
      if (!r.checked) toast.info('Brak nierozliczonych operacji do sprawdzenia.')
      else if (!r.matched && !r.matched_purchases && !r.prepaid_top_ups) toast.info(`Sprawdzono ${r.checked} nierozliczonych operacji. Nie znaleziono pewnych dopasowań — zobacz podpowiedzi przy operacjach.`)
      else toast.success(`Sprawdzono ${r.checked} nierozliczonych operacji. Dopasowano ${r.matched} wpływów i ${r.matched_purchases} wydatków.`)
      if (r.prepaid_top_ups || r.prepaid_settled) toast.success(`Передоплати постачальникам: нових поповнень ${r.prepaid_top_ups ?? 0}, з балансу зараховано рахунків ${r.prepaid_settled ?? 0}.`)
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
      <BankPageTabs />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/invoices?tab=sales">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold">Wyciągi bankowe <InfoTip icon="help" label="Co tu widać?">Wgraj wyciąg: wpłaty rozliczą faktury sprzedaży, a wydatki faktury zakupowe. Operacje bez faktury trafią do powiadomień.</InfoTip></h1>
        </div>
      </div>

      {hiddenFromAccountant > 0 && <AccountantHiddenNote count={hiddenFromAccountant} any={accounts.length > 0} />}

      <Card>
        <CardContent className="grid gap-4 p-4 md:grid-cols-[1fr_auto] md:items-end">
          <div className="space-y-1">
            <Label>Rachunek</Label>
            {accounts.length ? (
              <select className={selectCls} value={accountId} onChange={e => setAccountId(e.target.value)}>
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {(a.name || a.bank_name || bankForAccount(a.account_number)?.name || 'Rachunek') + (a.kind ? ` (${KIND_LABEL[a.kind].toLowerCase()})` : '') + ' · ' + prettyAccount(a.account_number)}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm text-muted-foreground">
                Brak rachunków. Wgraj wyciąg, a rachunek z wyciągu doda się sam, albo dodaj go w <Link href="/invoices/bank/accounts" className="underline">rachunkach firmy</Link>.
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
          <TabsTrigger value="tax">Podatki i ZUS</TabsTrigger>
          <TabsTrigger value="matched">Rozliczone</TabsTrigger>
          <TabsTrigger value="ignored">Pominięte</TabsTrigger>
          <TabsTrigger value="outgoing">Wydatki</TabsTrigger>
          <TabsTrigger value="transfers">Przelewy własne {transfers ? `(${transfers})` : ''}</TabsTrigger>
          <TabsTrigger value="prepaid">Передоплати</TabsTrigger>
          <TabsTrigger value="all">Wszystkie</TabsTrigger>
        </TabsList>
      </Tabs>
        <div className="flex flex-wrap items-center gap-2">
        {accounts.length > 1 && (
          <select className="h-8 rounded-md border border-input bg-transparent px-2 text-sm" value={viewAccount} onChange={e => setViewAccount(e.target.value)} aria-label="Pokaż operacje z rachunku">
            <option value="">Wszystkie rachunki</option>
            {accounts.map(a => (
              <option key={a.id} value={a.id}>
                {accountLabel(a)}
              </option>
            ))}
          </select>
        )}
        <Button variant="outline" size="sm" onClick={rematch} disabled={rematching || !cid} title="Sprawdza tylko operacje jeszcze nierozliczone. Rozliczone i pominięte zostają bez zmian.">
          {rematching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Dopasuj ponownie
        </Button>
        </div>
      </div>

      {filter === 'transfers' && (
        <p className="text-sm text-muted-foreground">
          Przelewy między rachunkami tej firmy (zasilenia, przelewy własne, przeksięgowania VAT z płatności podzielonej), także między różnymi bankami. Nie są przychodem ani kosztem i nie wymagają faktury.
        </p>
      )}
      {filter === 'prepaid' && cid && <PrepaidPanel companyId={cid} onChanged={load} />}
      {filter === 'uncovered' && (
        <p className="text-sm text-muted-foreground">
          Wpływy bez faktury sprzedaży i wydatki bez faktury zakupowej. Pomijamy ZUS, podatki, wynagrodzenia, opłaty bankowe i przelewy własne. Dopasuj operację do faktury albo ją pomiń.
        </p>
      )}
      {filter === 'tax' && (
        <div className="flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            Przelewy do urzędu skarbowego i ZUS porównujemy z kwotami, które wyliczyła i wysłała księgowa: czy zapłacono w całości, częściowo, czy z nadpłatą.
            Gdy księgowa nie podała kwoty, przelew ma oznaczenie „brak informacji od księgowej”.
          </p>
          <Button size="sm" variant="outline" className="shrink-0" onClick={rematchTaxes} disabled={busy === 'tax'}>
            {busy === 'tax' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
            Dopasuj do zobowiązań
          </Button>
        </div>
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
          {filter === 'todo' ? 'Wszystkie operacje są rozliczone.' : filter === 'uncovered' ? 'Nie ma operacji bez pokrycia w fakturach.' : filter === 'tax' ? 'Brak przelewów do urzędu skarbowego i ZUS.' : filter === 'transfers' ? 'Nie znaleziono przelewów między rachunkami firmy.' : filter === 'prepaid' ? 'Поповнень передоплат постачальникам немає.' : 'Brak operacji.'}
        </p>
      ) : (
        <div className="space-y-2">
          {sortSuggestedFirst(rows).map(tx => {
            const free = Math.round((Math.abs(tx.amount) - tx.matched_amount) * 100) / 100
            const top = tx.candidates?.[0]
            const isTransfer = tx.transfer_kind === 'own' || tx.transfer_kind === 'vat'
            const isPrepaid = !!tx.prepaid
            const suggested = hasSuggestion(tx)
            const needsInvoice = free > 0.005 && tx.status !== 'ignored' && !tx.no_invoice_reason && !isTransfer && !isPrepaid && !suggested && !tx.prepaid_suggest?.account_id
            const canPrepaid = !isTransfer && !isPrepaid && tx.amount < 0 && tx.status === 'new' && tx.matched_amount === 0
            const self = accounts.find(a => a.id === tx.bank_account_id)
            const other = accounts.find(a => a.id === tx.counter_account_id)
            const cpCheck = tx.counterparty_account ? checkAccount(tx.counterparty_account) : null
            return (
              <Card key={tx.id}>
                <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-semibold tabular-nums ${tx.amount > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>{money(tx.amount, tx.currency)}</span>
                      <span className="text-sm text-muted-foreground">{tx.booking_date}</span>
                      {tx.status === 'matched' && !isPrepaid && <Badge variant="secondary">{free > 0.005 ? `rozliczono ${money(tx.matched_amount, tx.currency)}` : 'rozliczona'}</Badge>}
                      {tx.status === 'matched' && !isPrepaid && tx.auto_matched && (
                        <Badge variant="outline" className="gap-1 border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400" title="MiSK сам зіставив цю операцію з рахунком (номер рахунку в призначенні платежу і та сама сума). Якщо це помилка, натисніть «Cofnij».">
                          <Check className="h-3 w-3" /> зіставлено автоматично
                        </Badge>
                      )}
                      {isPrepaid && (
                        <Badge variant="secondary" title="Рахунки цього постачальника списуються з цього поповнення">
                          поповнення передоплати{tx.prepaid?.seller_name ? `: ${tx.prepaid.seller_name}` : ''} · {free > 0.005 ? `залишок ${money(free, tx.currency)}` : 'використано'}
                        </Badge>
                      )}
                      {canPrepaid && tx.prepaid_suggest && (
                        <Badge variant="outline" className="border-violet-300 text-violet-700 dark:text-violet-300" title={tx.prepaid_suggest.reason}>
                          {tx.prepaid_suggest.account_id ? `поповнення передоплати ${tx.prepaid_suggest.seller_name ?? ''}?` : 'схоже на передоплату постачальнику'}
                        </Badge>
                      )}
                      {tx.status === 'ignored' && <Badge variant="outline">pominięta</Badge>}
                      {isTransfer && (
                        <Badge variant="secondary" className="gap-1" title={tx.paired_tx_id ? 'Obie strony przelewu są w wyciągach' : 'Druga strona przelewu nie jest jeszcze w żadnym wyciągu'}>
                          <ArrowRightLeft className="h-3 w-3" />
                          {tx.transfer_kind === 'vat' ? 'przeksięgowanie VAT' : 'przelew własny'}: {tx.amount < 0 ? `${accountLabel(self)} → ${accountLabel(other)}` : `${accountLabel(other)} → ${accountLabel(self)}`}
                          {tx.paired_tx_id ? ' · sparowany' : ''}
                        </Badge>
                      )}
                      {!isTransfer && accounts.length > 1 && self && <span className="text-xs text-muted-foreground">{accountLabel(self)}</span>}
                      {cpCheck && !cpCheck.valid && (
                        <Badge variant="outline" className="gap-1 border-amber-400 text-amber-700 dark:text-amber-400" title={cpCheck.problem ?? ''}>
                          <AlertTriangle className="h-3 w-3" /> błędny numer rachunku kontrahenta
                        </Badge>
                      )}
                      {!isTransfer && !isPrepaid && tx.status !== 'ignored' && free > 0.005 && tx.no_invoice_reason && (
                        <Badge variant="outline" title="Ta operacja zwykle nie ma faktury">bez faktury: {tx.no_invoice_reason}</Badge>
                      )}
                      {tx.tax && (
                        <Badge variant="outline" className={TAX_STATE[tx.tax.state]?.cls} title={`Zobowiązanie od księgowej: ${money(tx.tax.amount)}, zapłacono ${money(tx.tax.paid_amount)}`}>
                          {TAX_LABEL[tx.tax.tax_type] ?? tx.tax.tax_type} za {tx.tax.month}: {TAX_STATE[tx.tax.state]?.text}
                          {tx.tax.state === 'partial' ? ` (brakuje ${money(Math.round((tx.tax.amount - tx.tax.paid_amount) * 100) / 100)})` : ''}
                          {tx.tax.state === 'overpaid' ? ` (${money(Math.round((tx.tax.paid_amount - tx.tax.amount) * 100) / 100)})` : ''}
                        </Badge>
                      )}
                      {tx.tax?.settled && (
                        <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
                          miesiąc {tx.tax.month.slice(5)}/{tx.tax.month.slice(0, 4)} rozliczony podatkowo
                        </Badge>
                      )}
                      {tx.tax === null && tx.status !== 'ignored' && (
                        <Badge variant="outline" className="border-amber-400 text-amber-700 dark:text-amber-400" title="Księgowa nie wpisała kwoty tego podatku lub składki w zakładce Zobowiązania podatkowe">
                          brak informacji od księgowej o zobowiązaniu podatkowym
                        </Badge>
                      )}
                      {suggested && top && (
                        <Badge variant="outline" className="border-blue-300 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300" title={`Proponowana faktura ${top.number ?? ''}: ${top.reasons.join(', ')}. Kliknij przycisk z numerem faktury, żeby zatwierdzić.`}>
                          propozycja dopasowania
                        </Badge>
                      )}
                      {needsInvoice && (
                        <Badge variant="outline" className="border-amber-400 text-amber-700 dark:text-amber-400">
                          {tx.amount < 0 ? 'brak faktury zakupowej' : 'brak faktury sprzedaży'}
                        </Badge>
                      )}
                    </div>
                    <div className="truncate text-sm font-medium">{tx.counterparty_name ?? '—'}</div>
                    <div className="break-words text-sm text-muted-foreground">{tx.title ?? ''}</div>
                    <div>
                      <TxNoteChip counts={notes[tx.id]} onOpen={() => setNotesTx(tx)} />
                    </div>
                    {tx.payments.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-xs">
                        {tx.payments.map((p, i) => (
                          <Link
                            key={i}
                            href={p.invoice_id ? `/invoices/sales/${p.invoice_id}?back=%2Finvoices%2Fbank` : p.ksef_invoice_id ? `/ksef/${p.ksef_invoice_id}?from=invoices&back=%2Finvoices%2Fbank` : `/invoices?tab=sales`}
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
                    {isTransfer && (
                      <Button size="sm" variant="ghost" onClick={() => act(tx, 'not_transfer')} disabled={busy === tx.id} title="To nie jest przelew między rachunkami firmy — wróci do rozliczenia z fakturami">
                        To nie przelew własny
                      </Button>
                    )}
                    {tx.transfer_manual && (
                      <Button size="sm" variant="ghost" onClick={() => act(tx, 'auto_transfer')} disabled={busy === tx.id} title="Przywróć rozpoznawanie automatyczne">
                        Rozpoznaj automatycznie
                      </Button>
                    )}
                    {!isTransfer && tx.status === 'new' && tx.matched_amount === 0 && accounts.length > 1 && (
                      <Button size="sm" variant="ghost" onClick={() => act(tx, 'transfer')} disabled={busy === tx.id} title="Przelew między rachunkami firmy (zasilenie, przelew własny) — nie przychód ani koszt">
                        <ArrowRightLeft className="mr-1 h-4 w-4" /> Przelew własny
                      </Button>
                    )}
                    {canPrepaid && tx.prepaid_suggest?.account_id && (
                      <Button size="sm" variant={suggested ? 'outline' : 'default'} onClick={() => act(tx, 'prepaid', { account_id: tx.prepaid_suggest!.account_id })} disabled={busy === tx.id} title={`Розпізнано: ${tx.prepaid_suggest.reason}`}>
                        <Check className="mr-1 h-4 w-4" /> Поповнення: {tx.prepaid_suggest.seller_name}
                      </Button>
                    )}
                    {canPrepaid && (
                      <Button size="sm" variant="ghost" onClick={() => setPrepaidTx(tx)} disabled={busy === tx.id} title="Цей платіж поповнює передоплату у постачальника (напр. ОККО, WOG, Київстар). Його рахунки списуватимуться з балансу.">
                        Передоплата постачальнику…
                      </Button>
                    )}
                    {isPrepaid && (
                      <Button size="sm" variant="ghost" onClick={() => act(tx, 'not_prepaid')} disabled={busy === tx.id} title="Скасовує зарахування рахунків з цього поповнення і повертає операцію до звірки">
                        <Undo2 className="mr-1 h-4 w-4" /> Це не передоплата
                      </Button>
                    )}
                    {!isTransfer && !isPrepaid && tx.amount !== 0 && free > 0.005 && tx.status !== 'ignored' && (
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
                    {tx.matched_amount > 0 && !isPrepaid && (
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

      {notesTx && (
        <TxNotesDialog
          txId={notesTx.id}
          title={`${notesTx.booking_date} · ${notesTx.counterparty_name || notesTx.title || ''} · ${money(notesTx.amount, notesTx.currency)}`}
          onClose={() => setNotesTx(null)}
          onChange={reloadNotes}
        />
      )}
      {prepaidTx && cid && (
        <PrepaidDialog
          companyId={cid}
          tx={prepaidTx}
          onClose={() => setPrepaidTx(null)}
          onDone={() => {
            setPrepaidTx(null)
            load()
          }}
        />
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
            {bankChoice.startsWith('pko') && (
              <p className="text-xs text-muted-foreground">
                PKO ma dwa serwisy: <b>iPKO</b> (www.ipko.pl) dla większości małych firm i JDG oraz <b>iPKO biznes</b> (www.ipkobiznes.pl) dla firm z osobną umową na iPKO biznes. Wybierz ten, w którym się logujesz — zapamiętamy go dla tego rachunku.
              </p>
            )}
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
      const r = await matchBankTx(tx.id, { action: 'match', parts })
      if (!r) return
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
