'use client'

import { APP_LOCALE } from '@/lib/country'
import { useState } from 'react'
import { AlertTriangle, FileText, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { fullMonthOf } from '@/lib/bank/statement-files-core'
import { uploadStatementFile } from '@/lib/bank/statement-files-client'

/**
 * Wspólny import wyciągu bankowego: używany na stronie Wyciągi bankowe i w „Moje dokumenty”.
 * MT940 / camt / CSV zapisują się od razu, PDF najpierw pokazuje podgląd (PdfPreviewDialog).
 * Duplikaty pomija baza (lib/bank/dedupe.ts).
 */

const money = (v: number, c = 'UAH') =>
  `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`

/** Rozszerzenia plików, które traktujemy jako wyciąg (PDF osobno — może być też fakturą). */
export const STATEMENT_EXT = /\.(sta|mt940|940|exp|xml|csv|txt)$/i
export const STATEMENT_ACCEPT = '.csv,.txt,.sta,.mt940,.940,.xml,.exp,.pdf,application/pdf'

export type SendResult = { preview: PdfPreview } | { result: ImportResult } | { error: string }

/** Wysyła jeden plik wyciągu: PDF → odczyt do podglądu, pozostałe → zapis od razu. */
export async function sendStatement(file: File, companyId: string, accountId: string | null): Promise<SendResult> {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('company_id', companyId)
  if (accountId) fd.append('bank_account_id', accountId)
  if (isPdf(file)) {
    if (file.size > 4 * 1024 * 1024) return { error: 'PDF jest za duży (maks. 4 MB)' }
    const res = await fetch('/api/invoicing/bank/pdf-preview', { method: 'POST', body: fd })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      return {
        error:
          j.error ??
          (res.status === 504
            ? 'odczyt trwał za długo, spróbuj krótszy okres wyciągu'
            : res.status === 413
              ? 'plik jest za duży'
              : `nie udało się odczytać PDF (błąd ${res.status})`),
      }
    }
    return { preview: { ...(j as PdfPreview), file } }
  }
  let res = await fetch('/api/invoicing/bank/import', { method: 'POST', body: fd })
  let j = await res.json().catch(() => ({}))
  // Rachunek z pliku nie jest rachunkiem firmy (często wyciąg innej firmy) – zapis dopiero po potwierdzeniu
  if (res.status === 409 && j.needs_confirm) {
    if (
      !window.confirm(
        `${j.error}\n\nCzy to na pewno rachunek tej firmy? „OK” zapisze wyciąg, „Anuluj” nic nie zapisze.`,
      )
    )
      return { error: 'nie zapisano – rachunek z pliku nie należy do tej firmy' }
    fd.append('confirm_account', '1')
    res = await fetch('/api/invoicing/bank/import', { method: 'POST', body: fd })
    j = await res.json().catch(() => ({}))
  }
  if (!res.ok) return { error: j.error ?? 'błąd importu' }
  return { result: j as ImportResult }
}

export interface ImportResult {
  new: number
  duplicates: number
  matched: number
  incoming: number
  outgoing?: number
  matched_purchases?: number
  /** wydatki rozpoznane jako zasilenia kont przedpłatowych i faktury rozliczone z salda */
  prepaid_top_ups?: number
  prepaid_settled?: number
  uncovered?: { count: number; outgoing: number; incoming: number }
  import_id?: string
  warnings?: string[]
  /** przelewy między rachunkami firmy (nie są przychodem ani kosztem) */
  transfers?: number
  /** rachunek dopisany do firmy przy tym wyciągu */
  new_account?: { id: string; account_number: string; bank_name: string | null; kind: string } | null
  /** rachunki firmy rozpoznane w operacjach (np. rachunek VAT) */
  detected_accounts?: { id: string; account_number: string; kind: string }[]
  /** numer rachunku z wyciągu jest błędny (suma kontrolna) */
  account_problem?: string | null
}

/** Komunikat po zapisaniu wyciągu: ile nowych, ile dopasowano, ile zostało bez pokrycia. */
export function importMessage(name: string, j: ImportResult) {
  const parts = [`${name}: ${j.new} nowych operacji${j.duplicates ? `, ${j.duplicates} już było` : ''}.`]
  parts.push(
    `Dopasowano ${j.matched} z ${j.incoming} wpływów${j.outgoing ? ` i ${j.matched_purchases ?? 0} z ${j.outgoing} wydatków do faktur zakupowych` : ''}.`,
  )
  if (j.prepaid_top_ups)
    parts.push(
      `Поповнення передоплат постачальникам: ${j.prepaid_top_ups}${j.prepaid_settled ? `, з балансу зараховано рахунків: ${j.prepaid_settled}` : ''}.`,
    )
  if (j.transfers) parts.push(`Przelewy między rachunkami firmy: ${j.transfers} (nie są przychodem ani kosztem).`)
  if (j.uncovered?.count) parts.push(`Bez pokrycia w fakturach: ${j.uncovered.count} (szczegóły w powiadomieniach).`)
  return parts.join(' ')
}

const tail = (n: string) => `…${n.slice(-6)}`
const goAccounts = (id: string) => {
  window.location.href = `/invoices/bank/accounts/${encodeURIComponent(id)}?rename=1`
}

/** Komunikaty po zapisaniu wyciągu, w tym „Dodano nowy rachunek” z przyciskiem nadania nazwy roboczej. */
export function announceImport(name: string, j: ImportResult) {
  toast.success(importMessage(name, j))
  if (j.new_account) {
    const a = j.new_account
    toast.info(
      `Dodano nowy rachunek firmy ${tail(a.account_number)}${a.bank_name ? ` (${a.bank_name})` : ''}${a.kind === 'main' ? ' jako główny' : ''}.`,
      {
        description: 'Nadaj mu nazwę roboczą i wskaż, czy to rachunek główny, dodatkowy czy VAT.',
        duration: 15000,
        action: { label: 'Nazwij rachunek', onClick: () => goAccounts(a.id) },
      },
    )
  }
  for (const d of j.detected_accounts ?? []) {
    toast.info(
      `Rozpoznano rachunek firmy ${tail(d.account_number)}${d.kind === 'vat' ? ' (rachunek VAT)' : ''} w operacjach z wyciągu.`,
      {
        duration: 15000,
        action: { label: 'Sprawdź', onClick: () => goAccounts(d.id) },
      },
    )
  }
  if (j.account_problem) toast.warning(j.account_problem)
  for (const w of j.warnings ?? []) toast.warning(w)
}

export interface PreviewTx {
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  counterparty_account: string | null
  title: string | null
  bank_ref: string | null
  duplicate?: boolean
  /** Data spoza okresu wyciągu — do weryfikacji, domyślnie odznaczona. */
  suspicious?: boolean
}

export interface PdfPreview {
  file_name: string
  account: string | null
  opening_balance: number | null
  closing_balance: number | null
  transactions: PreviewTx[]
  warnings: string[]
  file_hash?: string
  duplicates?: number
  /** 'history' — historia rachunku / zestawienie operacji (odczyt bez AI). */
  source?: 'history' | 'ai'
  /** Okres wyciągu z nagłówka PDF (albo z nazwy pliku) */
  period?: { from: string; to: string } | null
  /** Wgrany plik (tylko w przeglądarce): po zapisie operacji trafia też do wyciągów dla księgowej */
  file?: File
}

export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

export function PdfPreviewDialog({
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
  const [rows, setRows] = useState(() =>
    preview.transactions.map(t => ({ ...t, on: !t.duplicate && !t.suspicious, amountText: t.amount.toFixed(2) })),
  )
  const [saving, setSaving] = useState(false)
  const chosen = rows.filter(r => r.on)
  const amountOf = (r: { amountText: string }) => Number(r.amountText.replace(/\s/g, '').replace(',', '.'))
  const bad = chosen.some(
    r => !Number.isFinite(amountOf(r)) || amountOf(r) === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(r.booking_date),
  )
  const inSum = chosen.reduce((s, r) => s + (amountOf(r) > 0 ? amountOf(r) : 0), 0)
  const outSum = chosen.reduce((s, r) => s + (amountOf(r) < 0 ? amountOf(r) : 0), 0)
  const cur = rows[0]?.currency ?? 'UAH'
  const set = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(list => list.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const save = async () => {
    setSaving(true)
    try {
      // Wysyłamy całą listę (odznaczone w oryginalnej postaci) i indeksy odznaczonych, żeby klucze duplikatów zgadzały się z podglądem
      const transactions = rows.map(({ on, amountText, duplicate: _d, suspicious: _s, ...t }, i) =>
        on
          ? { ...t, amount: Number(amountText.replace(/\s/g, '').replace(',', '.')) }
          : (({ duplicate: _x, suspicious: _y, ...o }) => o)(preview.transactions[i]),
      )
      const exclude = rows.flatMap((r, i) => (r.on ? [] : [i]))
      const j = await api<ImportResult>('/api/invoicing/bank/import', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          bank_account_id: accountId || null,
          file_name: preview.file_name,
          file_hash: preview.file_hash,
          account: preview.account,
          source: preview.source,
          transactions,
          exclude,
        }),
      })
      announceImport(preview.file_name, j)
      // Ten sam PDF jest wyciągiem z banku dla księgowej, gdy obejmuje pełny miesiąc – bez wgrywania drugi raz
      const month = fullMonthOf(preview.period)
      if (preview.file && month)
        await uploadStatementFile({
          companyId,
          month,
          file: preview.file,
          accountId,
          accountNumber: preview.account,
          auto: true,
        }).catch(() => null)
      onSaved(j.uncovered?.count ? (j.import_id ?? null) : null)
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
            <FileText className="mt-0.5 h-5 w-5 shrink-0" />{' '}
            <span className="min-w-0 break-all">Sprawdź operacje z {preview.file_name}</span>
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {preview.source === 'history'
            ? 'Operacje odczytane z historii rachunku (liczba i sumy zgodne z podsumowaniem banku). Odznacz to, czego nie chcesz zapisać.'
            : 'Operacje odczytała sztuczna inteligencja. Porównaj je z wyciągiem, popraw kwoty lub daty i odznacz to, czego nie chcesz zapisać.'}
          {preview.account ? ` Rachunek z wyciągu: ${preview.account}.` : ''}
        </p>
        {preview.warnings.map((w, i) => (
          <div
            key={i}
            className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {w}
          </div>
        ))}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-md border">
          <div className="sticky top-0 z-10 hidden grid-cols-[2rem_9.5rem_9rem_minmax(0,1fr)] gap-3 border-b bg-muted px-3 py-2 text-xs text-muted-foreground md:grid">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={chosen.length === rows.length}
              onChange={e => setRows(l => l.map(r => ({ ...r, on: e.target.checked })))}
            />
            <span>Data</span>
            <span className="text-right">Kwota</span>
            <span>Kontrahent / tytuł</span>
          </div>
          <label className="flex items-center gap-2 border-b bg-muted px-3 py-2 text-xs text-muted-foreground md:hidden">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={chosen.length === rows.length}
              onChange={e => setRows(l => l.map(r => ({ ...r, on: e.target.checked })))}
            />
            Zaznacz wszystkie
          </label>
          {rows.map((r, i) => (
            <div
              key={i}
              className={`grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-2 gap-y-1 border-b px-3 py-2 last:border-b-0 md:grid-cols-[2rem_9.5rem_9rem_minmax(0,1fr)] md:gap-x-3 ${r.on ? '' : 'opacity-50'}`}
            >
              <input
                type="checkbox"
                className="mt-2 h-4 w-4"
                checked={r.on}
                onChange={e => set(i, { on: e.target.checked })}
              />
              <Input
                type="date"
                className="h-8 w-full min-w-0 text-sm"
                value={r.booking_date}
                onChange={e => set(i, { booking_date: e.target.value })}
              />
              <Input
                inputMode="decimal"
                className={`h-8 w-full min-w-0 text-right text-sm tabular-nums ${amountOf(r) > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}
                value={r.amountText}
                onChange={e => set(i, { amountText: e.target.value })}
              />
              <div className="col-span-2 col-start-2 min-w-0 md:col-span-1 md:col-start-auto">
                <div className="break-words text-sm font-medium">
                  {r.duplicate && (
                    <Badge variant="outline" className="mr-2 border-amber-400 text-amber-700 dark:text-amber-300">
                      już jest w systemie
                    </Badge>
                  )}
                  {r.suspicious && (
                    <Badge variant="outline" className="mr-2 border-red-400 text-red-700 dark:text-red-300">
                      do weryfikacji: data spoza okresu
                    </Badge>
                  )}
                  {r.counterparty_name ?? '—'}
                </div>
                <div className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {r.title ?? ''}
                </div>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter className="items-center gap-3 sm:justify-between">
          <span className="text-sm text-muted-foreground">
            {chosen.length} z {rows.length} operacji · wpływy {money(inSum, cur)} · wydatki {money(outSum, cur)}
            {preview.opening_balance !== null && preview.closing_balance !== null
              ? ` · saldo ${money(preview.opening_balance, cur)} → ${money(preview.closing_balance, cur)}`
              : ''}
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
