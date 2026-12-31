'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ClipboardCopy, Download, Loader2, Save, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { elixirBlobParts, validateBatch, validateTransfer, type ElixirTransfer } from '@/lib/bank/elixir'
import {
  lastMonths,
  refundTitle,
  type RefundGroup,
  type RefundPayee,
  type RefundPerson,
} from '@/lib/invoicing/refunds-core'
import { round2 } from '@/lib/utils'

const pln = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dpl = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')
const localToday = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const MONTH_NAMES = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]
const monthLabel = (m: string) => `${MONTH_NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`
const selectCls = 'h-9 rounded-md border border-input bg-background px-2 text-sm'

interface Data {
  groups: RefundGroup[]
  company: { name: string; address: string } | null
  ownAccounts: { number: string; name: string | null; isDefault: boolean }[]
}

function download(transfers: ElixirTransfer[], name: string) {
  const { bytes, type } = elixirBlobParts(transfers)
  const blob = new Blob([bytes as BlobPart], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}
const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()

/**
 * Faktury → Zakupy → „Do zwrotu (karta)” → „Zestawienie zwrotów”: ile zwrócić każdemu pracownikowi i za co,
 * dane do przelewu, paczka płatności (Elixir-O) i „Zwrócono”.
 */
export function RefundSummaryDialog({
  open,
  onOpenChange,
  companyId,
  people,
  onChanged,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  companyId: string
  people: RefundPerson[]
  onChanged?: () => void
}) {
  const [month, setMonth] = useState('all')
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [sel, setSel] = useState<Record<string, boolean>>({})
  const [forms, setForms] = useState<Record<string, RefundPayee>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [payDate, setPayDate] = useState(localToday())
  const [fromAcc, setFromAcc] = useState('')
  const months = useMemo(() => lastMonths(12), [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/ksef/refunds?companyId=${encodeURIComponent(companyId)}&month=${month}`, {
        cache: 'no-store',
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Nie udało się wczytać zestawienia')
      const d = j as Data
      setData(d)
      // Domyślnie zaznaczone: dokumenty bez płatności na wyciągu (te z „brak wyciągu” czekają na wyciąg)
      const s: Record<string, boolean> = {}
      for (const g of d.groups) for (const i of g.invoices) s[i.id] = i.refund_status === 'to_refund'
      setSel(s)
      const f: Record<string, RefundPayee> = {}
      for (const g of d.groups) {
        if (!g.key) continue
        const p = people.find(x => x.key === g.key)
        f[g.key] = g.payee ?? { name: g.name, bank_account: null, email: p?.email ?? null, phone: p?.phone ?? null }
      }
      setForms(f)
      const def = d.ownAccounts.find(a => a.isDefault) ?? d.ownAccounts[0]
      if (def) setFromAcc(a => a || def.number)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId, month, people])
  useEffect(() => {
    if (open) load()
  }, [open, load])

  const chosenOf = (g: RefundGroup) => g.invoices.filter(i => i.refund_status !== 'refunded' && sel[i.id])
  const sumOf = (g: RefundGroup) => round2(chosenOf(g).reduce((s, i) => s + i.gross_amount, 0))
  const setForm = (key: string, k: keyof RefundPayee, v: string) =>
    setForms(f => ({ ...f, [key]: { ...f[key], [k]: v } }))

  const savePayee = async (g: RefundGroup, quiet = false) => {
    if (!g.key) return null
    const f = forms[g.key]
    const res = await fetch('/api/ksef/refunds', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, key: g.key, ...f }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(j.error || 'Nie udało się zapisać danych')
      return null
    }
    setForms(fs => ({ ...fs, [g.key!]: j.payee }))
    if (!quiet) toast.success(`Zapisano dane do przelewu: ${j.payee.name}`)
    return j.payee as RefundPayee
  }

  const transferOf = (g: RefundGroup, payee: RefundPayee): ElixirTransfer => ({
    date: payDate,
    amount: sumOf(g),
    fromAccount: fromAcc,
    fromName: `${data?.company?.name ?? ''} ${data?.company?.address ?? ''}`.trim(),
    toAccount: payee.bank_account ?? '',
    toName: payee.name,
    title: refundTitle(chosenOf(g), month === 'all' ? null : month),
  })

  const packageFor = async (g: RefundGroup) => {
    if (!chosenOf(g).length) return toast.error('Zaznacz dokumenty do zwrotu')
    setBusy(`pkg:${g.key}`)
    try {
      const payee = await savePayee(g, true)
      if (!payee) return
      const t = transferOf(g, payee)
      const err = validateTransfer(t)
      if (err) return toast.error(err)
      download([t], `zwrot-${slug(payee.name) || 'pracownik'}-${payDate}.pli`)
      toast.success(
        `Paczka płatności: ${payee.name}, ${pln(t.amount)} грн. Wczytaj plik w bankowości firmowej, a po zapłacie kliknij „Zwrócono”.`,
      )
    } finally {
      setBusy(null)
    }
  }

  const packageAll = () => {
    const ready = (data?.groups ?? []).filter(g => g.key && chosenOf(g).length && forms[g.key]?.bank_account)
    if (!ready.length) return toast.error('Brak osób z zaznaczonymi dokumentami i zapisanym numerem konta')
    const transfers = ready.map(g => transferOf(g, forms[g.key!]))
    const batchErr = validateBatch(transfers)
    if (batchErr) return toast.error(batchErr)
    for (const t of transfers) {
      const err = validateTransfer(t)
      if (err) return toast.error(err)
    }
    download(transfers, `zwroty-pracownikom-${payDate}.pli`)
    const skipped = (data?.groups ?? []).filter(g => g.key && chosenOf(g).length && !forms[g.key]?.bank_account).length
    toast.success(
      `Paczka płatności: ${transfers.length} przelew(y)${skipped ? `, pominięto ${skipped} os. bez numeru konta` : ''}`,
    )
  }

  const copyFor = async (g: RefundGroup) => {
    const f = g.key ? forms[g.key] : null
    if (!f) return
    const text = [
      `Odbiorca: ${f.name}`,
      `Konto: ${f.bank_account ?? '—'}`,
      `Kwota: ${pln(sumOf(g))} грн`,
      `Tytuł: ${refundTitle(chosenOf(g), month === 'all' ? null : month)}`,
    ].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Skopiowano dane przelewu')
    } catch {
      toast.error('Nie udało się skopiować')
    }
  }

  const mark = async (ids: string[], status: 'refunded' | 'to_refund', key: string) => {
    if (!ids.length) return toast.error('Zaznacz dokumenty')
    setBusy(key)
    try {
      const res = await fetch('/api/ksef/refunds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, ids, refund_status: status }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Błąd zapisu')
      if (status === 'refunded')
        toast.success(`Oznaczono „Zwrócono”: ${j.updated} dok.`, {
          duration: 10000,
          action: { label: 'Cofnij', onClick: () => void mark(ids, 'to_refund', `undo:${key}`) },
        })
      else toast.success('Przywrócono: do zwrotu')
      await load()
      onChanged?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const groups = data?.groups ?? []
  const totalDue = round2(groups.reduce((s, g) => s + g.due, 0))
  const totalPending = round2(groups.reduce((s, g) => s + g.pending, 0))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] grid-cols-[minmax(0,1fr)] overflow-y-auto overflow-x-hidden p-4 sm:max-w-3xl sm:p-6">
        <DialogHeader>
          <DialogTitle>Zestawienie zwrotów dla pracowników</DialogTitle>
          <DialogDescription>
            Zakupy zapłacone prywatnie (kartą bez płatności na wyciągu firmy albo oznaczone ręcznie). Domyślnie zwrot
            należy się osobie, która przesłała dokument – zmienisz to na liście przy dokumencie („Komu zwrócić”). Paczka
            płatności to plik .pli (Elixir-O) do wczytania w bankowości firmowej; nic nie idzie do banku samo.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Okres</span>
            <select className={selectCls} value={month} onChange={e => setMonth(e.target.value)}>
              <option value="all">Wszystkie niezwrócone</option>
              {months.map(m => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Data przelewu</span>
            <Input type="date" className="h-9 w-40" value={payDate} onChange={e => setPayDate(e.target.value)} />
          </label>
          <label className="min-w-0 flex-1 basis-56 space-y-1">
            <span className="block text-xs text-muted-foreground">Z rachunku firmy</span>
            {data?.ownAccounts.length ? (
              <select className={`${selectCls} w-full`} value={fromAcc} onChange={e => setFromAcc(e.target.value)}>
                {data.ownAccounts.map(a => (
                  <option key={a.number} value={a.number}>
                    {a.name ? `${a.name} · ` : ''}
                    {a.number}
                  </option>
                ))}
              </select>
            ) : (
              <Input className="h-9" value={fromAcc} onChange={e => setFromAcc(e.target.value)} placeholder="26 cyfr" />
            )}
          </label>
        </div>

        {loading && !data ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : !groups.length ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Brak zakupów do zwrotu w tym okresie.</p>
        ) : (
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm">
              <span>
                Do zwrotu razem: <b>{pln(totalDue)} грн</b>
                {totalPending > 0 && (
                  <span className="text-muted-foreground"> · czeka na wyciąg: {pln(totalPending)} грн</span>
                )}
              </span>
              <Button size="sm" variant="outline" onClick={packageAll}>
                <Download className="mr-1.5 h-4 w-4" /> Paczka dla wszystkich
              </Button>
            </div>

            {groups.map(g => {
              const gk = g.key ?? '-'
              const chosen = chosenOf(g)
              const f = g.key ? forms[g.key] : null
              return (
                <div key={gk} className="min-w-0 rounded-lg border p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-semibold">{g.name}</h3>
                    <div className="text-sm">
                      {g.due > 0 && (
                        <span className="font-semibold text-rose-700 dark:text-rose-400">
                          do zwrotu {pln(g.due)} грн
                        </span>
                      )}
                      {g.pending > 0 && (
                        <span className="ml-2 text-muted-foreground">czeka na wyciąg {pln(g.pending)} грн</span>
                      )}
                      {g.refunded > 0 && (
                        <span className="ml-2 text-emerald-700 dark:text-emerald-400">
                          zwrócono {pln(g.refunded)} грн
                        </span>
                      )}
                    </div>
                  </div>

                  <ul className="mt-2 divide-y rounded-md border text-sm">
                    {g.invoices.map(i => (
                      <li
                        key={i.id}
                        className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 px-2 py-1.5 sm:flex-nowrap"
                      >
                        {i.refund_status === 'refunded' ? (
                          <Check className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <Checkbox
                            checked={!!sel[i.id]}
                            onCheckedChange={v => setSel(s => ({ ...s, [i.id]: !!v }))}
                            aria-label={`Zaznacz ${i.invoice_number}`}
                          />
                        )}
                        <span className="w-20 shrink-0 text-xs text-muted-foreground">{dpl(i.issue_date)}</span>
                        <a
                          href={`/ksef/${i.id}?from=invoices`}
                          className="min-w-0 flex-1 basis-40 truncate hover:underline"
                          title={`${i.invoice_number} · ${i.seller_name ?? ''}`}
                        >
                          {i.seller_name ?? 'Zakup'}{' '}
                          <span className="text-xs text-muted-foreground">{i.invoice_number}</span>
                        </a>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {i.refund_status === 'no_statement'
                            ? 'brak wyciągu'
                            : i.refund_status === 'refunded'
                              ? `zwrócono ${dpl(i.refunded_at)}`
                              : !i.chosen && g.key
                                ? 'przesłał(a)'
                                : ''}
                        </span>
                        <span className="ml-auto w-24 shrink-0 text-right tabular-nums">
                          {pln(i.gross_amount)} грн
                          {i.orig_amount != null && (
                            <span className="block text-[11px] text-muted-foreground">
                              {pln(i.orig_amount)} {i.currency}
                            </span>
                          )}
                        </span>
                        {i.refund_status === 'refunded' && (
                          <button
                            type="button"
                            className="shrink-0 text-muted-foreground hover:text-foreground"
                            title="Cofnij „Zwrócono”"
                            onClick={() => mark([i.id], 'to_refund', `undo:${i.id}`)}
                          >
                            <Undo2 className="h-4 w-4" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>

                  {g.key && f ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <Input
                        value={f.name ?? ''}
                        onChange={e => setForm(g.key!, 'name', e.target.value)}
                        placeholder="Imię i nazwisko odbiorcy"
                        aria-label="Imię i nazwisko odbiorcy"
                      />
                      <Input
                        value={f.bank_account ?? ''}
                        onChange={e => setForm(g.key!, 'bank_account', e.target.value)}
                        placeholder={
                          f.account_hidden ? 'Numer konta: widzi właściciel, bank i Kadry' : 'Numer konta (26 cyfr)'
                        }
                        disabled={f.account_hidden}
                        aria-label="Numer konta"
                        inputMode="numeric"
                      />
                      <Input
                        value={f.email ?? ''}
                        onChange={e => setForm(g.key!, 'email', e.target.value)}
                        placeholder="E-mail"
                        aria-label="E-mail"
                        type="email"
                      />
                      <Input
                        value={f.phone ?? ''}
                        onChange={e => setForm(g.key!, 'phone', e.target.value)}
                        placeholder="Telefon"
                        aria-label="Telefon"
                      />
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Przy tych dokumentach nie wiadomo, kto płacił. Na liście zakupów wybierz osobę w polu „Komu
                      zwrócić”.
                    </p>
                  )}

                  {g.key && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button size="sm" onClick={() => packageFor(g)} disabled={!!busy || !chosen.length}>
                        {busy === `pkg:${g.key}` ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="mr-1.5 h-4 w-4" />
                        )}
                        Przygotuj paczkę płatności · {pln(sumOf(g))} грн
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          mark(
                            chosen.map(i => i.id),
                            'refunded',
                            `done:${g.key}`,
                          )
                        }
                        disabled={!!busy || !chosen.length}
                      >
                        {busy === `done:${g.key}` ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Check className="mr-1.5 h-4 w-4" />
                        )}
                        Zwrócono
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => copyFor(g)} disabled={!chosen.length}>
                        <ClipboardCopy className="mr-1.5 h-4 w-4" /> Kopiuj dane przelewu
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => savePayee(g)} disabled={!!busy}>
                        <Save className="mr-1.5 h-4 w-4" /> Zapisz dane
                      </Button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
