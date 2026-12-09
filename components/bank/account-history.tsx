'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, FileText, Layers, Link2, Loader2, Paperclip, Receipt, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/components/invoicing/api'
import { DOCUMENT_TYPE_LABELS } from '@/lib/types'
import { money } from '@/components/bank/accounts-shared'
import { groupHistory, isTransfer, needsDocument as open, payHref, type Cand, type Doc, type HistoryTx } from '@/lib/bank/history-groups'
import { CATEGORY_ORDER, txCategory, type TxCategory } from '@/lib/bank/tx-category'
import { CATEGORY_UI, CategoryIcon } from '@/components/bank/tx-category-ui'
import { TxNoteChip, TxNotesDialog } from '@/components/bank/tx-notes'
import { useCommentCounts } from '@/components/comments/comment-count'

/**
 * „Historia rachunku” w szczegółach rachunku: operacje z dokumentami, które je rozliczają.
 *  - numer faktury i podpięty dokument (paragon, zdjęcie, polisa) to link – otwiera podgląd w nowej karcie,
 *  - „Dopnij” przy operacji bez dokumentu: pasujące faktury albo dokumenty z Moich dokumentów,
 *  - płatności zbiorcze: kilka operacji rozliczonych jedną fakturą jest zgrupowanych pod tą fakturą,
 *    a seria płatności kartą u jednego sprzedawcy bez dokumentów (np. reklamy Facebook) – pod sprzedawcą,
 *    z „Dopnij jedną fakturę do wszystkich”,
 *  - kategoria z ikonką i kolorem (wynagrodzenia, dostawcy, zwroty…) i filtr po kategorii,
 *  - „Opisz dla księgowej”: typ (Zwrot, Prywatne…) i komentarze z historią; ?tx=<id> otwiera opis operacji.
 */

type TxFilter = 'all' | 'in' | 'out'
const docType = (t: string | null) => (t && (DOCUMENT_TYPE_LABELS as Record<string, string>)[t]) || 'Dokument'

export function AccountHistory({ companyId, accountId, onChanged, openTx }: { companyId: string; accountId: string; onChanged?: () => void; openTx?: string | null }) {
  const [txs, setTxs] = useState<HistoryTx[] | null>(null)
  const [filter, setFilter] = useState<TxFilter>('all')
  const [cat, setCat] = useState<TxCategory | null>(null)
  const [notesFor, setNotesFor] = useState<HistoryTx | null>(null)
  const { counts: notes, reload: reloadNotes } = useCommentCounts(companyId, 'bank_tx')
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())
  const [attach, setAttach] = useState<{ txs: HistoryTx[]; title: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ transactions: HistoryTx[] }>(`/api/invoicing/bank/transactions?company_id=${companyId}&status=all&bank_account_id=${encodeURIComponent(accountId)}`)
      setTxs(r.transactions.map(t => ({ ...t, amount: Number(t.amount), matched_amount: Number(t.matched_amount) })))
    } catch {
      setTxs([])
    }
  }, [companyId, accountId])

  useEffect(() => {
    setTxs(null)
    load()
  }, [load])

  const refresh = async () => {
    await load()
    onChanged?.()
  }

  // Link z powiadomienia o komentarzu: otwórz opis tej operacji
  useEffect(() => {
    if (!openTx || !txs) return
    const t = txs.find(x => x.id === openTx)
    if (t) setNotesFor(t)
  }, [openTx, txs])

  const catOf = useCallback((t: HistoryTx) => txCategory(t, notes[t.id]?.last?.tag), [notes])
  const byDir = useMemo(() => (txs ?? []).filter(t => filter === 'all' || (filter === 'in' ? t.amount > 0 : t.amount < 0)), [txs, filter])
  const cats = useMemo(() => {
    const m = new Map<TxCategory, { n: number; sum: number }>()
    for (const t of byDir) {
      const c = catOf(t)
      const v = m.get(c) ?? { n: 0, sum: 0 }
      m.set(c, { n: v.n + 1, sum: v.sum + t.amount })
    }
    return CATEGORY_ORDER.filter(c => m.has(c)).map(c => ({ c, ...m.get(c)! }))
  }, [byDir, catOf])
  const shown = useMemo(() => (cat ? byDir.filter(t => catOf(t) === cat) : byDir), [byDir, cat, catOf])
  const items = useMemo(() => groupHistory(shown), [shown])
  const cur = txs?.[0]?.currency ?? 'PLN'

  const unlinkDoc = async (d: Doc) => {
    try {
      await api(`/api/documents/${d.id}`, { method: 'PATCH', body: JSON.stringify({ bank_transaction_id: null }) })
      toast.success('Odpięto dokument od operacji')
      await refresh()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const row = (t: HistoryTx, nested = false) => (
    <div key={t.id} className={`flex items-start justify-between gap-3 py-2 text-sm ${nested ? 'pl-4' : ''}`}>
      <CategoryIcon category={catOf(t)} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums text-muted-foreground">{t.booking_date}</span>
          <span className="truncate font-medium">{t.counterparty_name || (t.title ?? '').split(/\s+/).slice(0, 3).join(' ') || '—'}</span>
          {isTransfer(t) && <Badge variant="secondary">przelew własny</Badge>}
          {t.status === 'ignored' && <Badge variant="outline">pominięta</Badge>}
        </div>
        {t.title && <div className="truncate text-xs text-muted-foreground">{t.title}</div>}
        {
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {(t.payments ?? []).map((p, i) => {
              const href = payHref(p)
              const label = `${p.number || 'faktura'}${(t.payments?.length ?? 0) > 1 ? ` · ${money(p.amount, t.currency)}` : ''}`
              return href ? (
                <Link key={i} href={href} target="_blank" className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300" title="Otwórz fakturę w nowej karcie">
                  <FileText className="h-3 w-3" /> {label}
                </Link>
              ) : (
                <span key={i} className="text-xs text-emerald-700">{label}</span>
              )
            })}
            {(t.docs ?? []).map(d => (
              <span key={d.id} className="inline-flex items-center gap-1 rounded-full border border-sky-600/30 bg-sky-50 px-2 py-0.5 text-xs text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
                <Link href={`/client/documents?doc=${d.id}`} target="_blank" className="inline-flex items-center gap-1 hover:underline" title="Otwórz dokument w nowej karcie">
                  <Receipt className="h-3 w-3" /> {docType(d.document_type)}
                  {d.counterparty ? ` · ${d.counterparty}` : ''}
                </Link>
                <button type="button" onClick={() => unlinkDoc(d)} className="ml-0.5 rounded-full hover:text-destructive" aria-label="Odepnij dokument" title="Odepnij dokument">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {(open(t) || (t.docs?.length ?? 0) > 0) && !isTransfer(t) && (
              <button type="button" onClick={() => setAttach({ txs: [t], title: t.counterparty_name || t.title || t.booking_date })} className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground">
                <Paperclip className="h-3 w-3" /> {open(t) ? 'Dopnij fakturę lub paragon' : 'Dopnij kolejny'}
              </button>
            )}
            <TxNoteChip counts={notes[t.id]} onOpen={() => setNotesFor(t)} />
          </div>
        }
      </div>
      <div className={`shrink-0 font-semibold tabular-nums ${t.amount > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>{money(t.amount, t.currency)}</div>
    </div>
  )

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-3 space-y-0">
        <CardTitle className="text-base">Historia rachunku</CardTitle>
        <div className="flex gap-1.5" role="group" aria-label="Rodzaj operacji">
          {(
            [
              ['all', 'Wszystkie'],
              ['in', 'Wpływy'],
              ['out', 'Wydatki'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              aria-pressed={filter === k}
              className={`h-7 rounded-full border px-2.5 text-xs ${filter === k ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground hover:text-foreground'}`}
            >
              {l}
            </button>
          ))}
        </div>
        {cats.length > 1 && (
          <div className="flex w-full flex-wrap gap-1.5" role="group" aria-label="Kategoria">
            {cats.map(({ c, n, sum }) => {
              const ui = CATEGORY_UI[c]
              const Icon = ui.icon
              const on = cat === c
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCat(on ? null : c)}
                  aria-pressed={on}
                  title={`${ui.label}: ${n} · ${money(sum, cur)}`}
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs ${on ? 'border-primary ring-1 ring-primary' : 'border-transparent'} ${ui.cls}`}
                >
                  <Icon className="h-3.5 w-3.5" /> {ui.label} <span className="opacity-70">{n}</span>
                </button>
              )
            })}
            {cat && (
              <button type="button" onClick={() => setCat(null)} className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" /> Wszystkie kategorie
              </button>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-1">
        {txs === null ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Brak operacji.</p>
        ) : (
          <div className="divide-y">
            {items.map(it => {
              if (it.kind === 'tx') return row(it.tx)
              const expanded = openGroups.has(it.key)
              const sum = it.sum
              const cur = it.txs[0].currency
              const gTitle = it.pay ? `${it.pay.purchase ? 'Faktura' : 'Faktura sprzedaży'} ${it.pay.number ?? ''}`.trim() : it.merchant ?? ''
              const gSub = it.pay
                ? `${it.pay.party ? `${it.pay.party} · ` : ''}${it.txs.length} płatności za jedną fakturę`
                : `${it.txs.length} płatności bez faktury`
              const gHref = it.pay ? payHref(it.pay) : null
              return (
                <Fragment key={it.key}>
                  <div className="py-2 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        className="min-w-0 text-left"
                        onClick={() => setOpenGroups(s => (s.has(it.key) ? new Set([...s].filter(x => x !== it.key)) : new Set([...s, it.key])))}
                        aria-expanded={expanded}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Layers className="h-4 w-4 text-muted-foreground" />
                          <span className="font-medium">{gTitle}</span>
                          <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${expanded ? 'rotate-180' : ''}`} />
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {it.txs[it.txs.length - 1].booking_date} – {it.txs[0].booking_date} · {gSub}
                        </div>
                      </button>
                      <div className="shrink-0 font-semibold tabular-nums">{money(sum, cur)}</div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {gHref && (
                        <Link href={gHref} target="_blank" className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300">
                          <FileText className="h-3 w-3" /> Otwórz fakturę
                        </Link>
                      )}
                      {it.bare && (
                        <button type="button" onClick={() => setAttach({ txs: it.txs, title: gTitle })} className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground">
                          <Paperclip className="h-3 w-3" /> Dopnij jedną fakturę do wszystkich
                        </button>
                      )}
                    </div>
                  </div>
                  {expanded && <div className="divide-y border-l-2 border-muted">{it.txs.map(t => row(t, true))}</div>}
                </Fragment>
              )
            })}
          </div>
        )}
        {txs && txs.length >= 300 && (
          <p className="pt-2 text-xs text-muted-foreground">
            Pokazano 300 najnowszych.{' '}
            <Link href={`/invoices/bank?account=${accountId}&filter=all`} className="underline">
              Cała historia w Wyciągach bankowych
            </Link>
          </p>
        )}
      </CardContent>
      {attach && <AttachDialog txs={attach.txs} title={attach.title} onClose={() => setAttach(null)} onDone={refresh} />}
      {notesFor && (
        <TxNotesDialog
          txId={notesFor.id}
          title={`${notesFor.booking_date} · ${notesFor.counterparty_name || notesFor.title || ''} · ${money(notesFor.amount, notesFor.currency)}`}
          onClose={() => setNotesFor(null)}
          onChange={reloadNotes}
        />
      )}
    </Card>
  )
}

interface DocCand {
  id: string
  document_type: string | null
  name: string | null
  counterparty: string | null
  amount: number | null
  doc_date: string | null
  linked: boolean
  suggested: boolean
}

/** Okno „Dopnij fakturę lub paragon”: pasujące faktury (rozlicza operację) i dokumenty z Moich dokumentów (podpina plik). */
function AttachDialog({ txs, title, onClose, onDone }: { txs: HistoryTx[]; title: string; onClose: () => void; onDone: () => Promise<void> }) {
  const single = txs.length === 1 ? txs[0] : null
  const total = txs.reduce((s, t) => s + Math.abs(t.amount) - t.matched_amount, 0)
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [docs, setDocs] = useState<DocCand[] | null>(null)

  // Faktury: propozycje z wyciągu (przy kilku operacjach – wszystkie faktury, które pasują do którejkolwiek)
  const invoices = useMemo(() => {
    const m = new Map<string, Cand>()
    for (const t of txs) for (const c of t.candidates ?? []) if (!m.has(`${c.source}:${c.id}`) || m.get(`${c.source}:${c.id}`)!.score < c.score) m.set(`${c.source}:${c.id}`, c)
    return [...m.values()].sort((a, b) => b.score - a.score).slice(0, 8)
  }, [txs])

  useEffect(() => {
    if (!single) return
    const ctl = setTimeout(() => {
      api<{ documents: DocCand[] }>(`/api/invoicing/bank/transactions/${single.id}/documents${q ? `?q=${encodeURIComponent(q)}` : ''}`)
        .then(r => setDocs(r.documents))
        .catch(() => setDocs([]))
    }, q ? 300 : 0)
    return () => clearTimeout(ctl)
  }, [single, q])

  const matchInvoice = async (c: Cand) => {
    setBusy(c.id)
    let left = c.remaining
    let done = 0
    try {
      for (const t of txs) {
        const free = Math.round((Math.abs(t.amount) - t.matched_amount) * 100) / 100
        const amount = Math.round(Math.min(free, txs.length === 1 ? c.amount : left) * 100) / 100
        if (amount <= 0.005) break
        await api(`/api/invoicing/bank/transactions/${t.id}`, { method: 'POST', body: JSON.stringify({ action: 'match', parts: [{ source: c.source, id: c.id, amount }] }) })
        left -= amount
        done++
      }
      toast.success(txs.length > 1 ? `Rozliczono fakturą ${c.number ?? ''}: ${done} z ${txs.length} płatności` : `Rozliczono fakturą ${c.number ?? ''}`)
      await onDone()
      onClose()
    } catch (e) {
      toast.error((e as Error).message, { description: done ? `Rozliczono ${done} z ${txs.length} płatności.` : undefined })
      if (done) await onDone()
    } finally {
      setBusy(null)
    }
  }

  const linkDoc = async (d: DocCand) => {
    if (!single) return
    setBusy(d.id)
    try {
      await api(`/api/documents/${d.id}`, { method: 'PATCH', body: JSON.stringify({ bank_transaction_id: single.id }) })
      toast.success(`Podpięto: ${docType(d.document_type)}`)
      await onDone()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{txs.length > 1 ? 'Dopnij jedną fakturę do wszystkich' : 'Dopnij fakturę lub paragon'}</DialogTitle>
          <DialogDescription>
            {title} · {txs.length > 1 ? `${txs.length} płatności, ` : ''}
            {money(total, txs[0].currency)} do rozliczenia
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="text-sm font-medium">Faktury, które pasują</div>
          {invoices.length === 0 ? (
            <p className="text-xs text-muted-foreground">Brak pasującej faktury zakupowej ani sprzedaży. Gdy faktura przyjdzie (KSeF, e-mail, zdjęcie), pojawi się tutaj.</p>
          ) : (
            invoices.map(c => (
              <div key={`${c.source}:${c.id}`} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {c.number ?? 'bez numeru'} · {c.seller_name ?? c.buyer_name ?? ''}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {c.issue_date ?? ''} · brutto {money(c.gross, c.currency)} · zostało {money(c.remaining, c.currency)}
                  </div>
                </div>
                <Button size="sm" onClick={() => matchInvoice(c)} disabled={!!busy}>
                  {busy === c.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Link2 className="mr-1 h-4 w-4" />} Dopnij
                </Button>
              </div>
            ))
          )}
        </div>

        {single && (
          <div className="space-y-2 pt-2">
            <div className="text-sm font-medium">Paragony i inne dokumenty z Moich dokumentów</div>
            <Input placeholder="Szukaj: kontrahent, nazwa pliku albo kwota" value={q} onChange={e => setQ(e.target.value)} />
            {docs === null ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : docs.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nie znaleziono dokumentu. Dodaj zdjęcie paragonu w{' '}
                <Link href="/client/documents?upload=1" target="_blank" className="underline">
                  Moich dokumentach
                </Link>{' '}
                i wróć tutaj.
              </p>
            ) : (
              docs.map(d => (
                <div key={d.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate font-medium">
                      {docType(d.document_type)}
                      {d.counterparty ? ` · ${d.counterparty}` : ''}
                      {d.suggested && <Badge variant="secondary">ta sama kwota</Badge>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[d.doc_date, d.amount !== null ? money(d.amount, single.currency) : null, d.name].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" asChild>
                      <Link href={`/client/documents?doc=${d.id}`} target="_blank">
                        Podgląd
                      </Link>
                    </Button>
                    <Button size="sm" onClick={() => linkDoc(d)} disabled={!!busy || d.linked}>
                      {busy === d.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1 h-4 w-4" />} {d.linked ? 'Podpięty' : 'Dopnij'}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
