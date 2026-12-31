'use client'

import { TAX_TYPE_LABELS, type TaxType } from '@/lib/types'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Building2, Calculator, ExternalLink, FileText, Landmark, Loader2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { showPayrollImport } from '@/components/tax/payroll-toast'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate } from '@/lib/utils'
import { TAX_AUTHORITY_LABEL, type TaxAuthority } from '@/lib/taxes/classify'
import { InfoTip } from '@/components/personal/info-tip'

interface TaxDoc {
  id: string
  file_name: string
  file_url: string | null
  description: string | null
  amount: number | null
  currency: string | null
  doc_date: string | null
  counterparty: string | null
  tax_authority: TaxAuthority
  verification_status: 'ok' | 'to_verify' | null
  verification_note: string | null
  created_at: string
}

interface TaxTx {
  id: string
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  title: string | null
  authority: TaxAuthority
}

const money = (n: number, cur = 'UAH') =>
  `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`
const AUTH_CLASS: Record<TaxAuthority, string> = {
  zus: 'bg-blue-100 text-blue-700 hover:bg-blue-100',
  us: 'bg-orange-100 text-orange-700 hover:bg-orange-100',
}

/** „Podatki i ZUS”: dokumenty i płatności dotyczące ZUS oraz urzędów, przeniesione z dokumentów i wyciągów. */
export default function ClientTaxesPage() {
  const { activeCompany } = useApp()
  const [loading, setLoading] = useState(true)
  const [docs, setDocs] = useState<TaxDoc[]>([])
  const [txs, setTxs] = useState<TaxTx[]>([])
  const [canFinance, setCanFinance] = useState(false)
  const [filter, setFilter] = useState<'' | TaxAuthority>('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = async () => {
    if (!activeCompany?.id) return
    setLoading(true)
    try {
      const res = await fetch(`/api/client/taxes?company_id=${encodeURIComponent(activeCompany.id)}`, {
        cache: 'no-store',
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się pobrać danych')
      setDocs(j.documents ?? [])
      setTxs(j.transactions ?? [])
      setCanFinance(!!j.canFinance)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się pobrać danych')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompany?.id])

  const patch = async (id: string, body: Record<string, unknown>, ok: string) => {
    setBusy(id)
    try {
      const res = await fetch(`/api/documents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setBusy(null)
    }
  }

  // Informacja podatkowa od księgowej: odczyt kwot do zapłaty i dopasowanie przelewów
  const readTaxInfo = async (d: TaxDoc, force = false): Promise<void> => {
    setBusy(d.id)
    try {
      const res = await fetch('/api/tax-obligations/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany?.id, document_id: d.id, force }),
      })
      const j = await res.json().catch(() => ({}))
      if (res.status === 409 && j.mismatch) {
        toast.error(j.error, {
          duration: 15000,
          action: { label: 'Zapisz mimo to', onClick: () => void readTaxInfo(d, true) },
        })
        return
      }
      if (!res.ok) throw new Error(j.error || 'Nie udało się odczytać dokumentu')
      if (showPayrollImport(j)) {
        await load()
        return
      }
      const items = (j.items ?? []) as { period: string; tax_type: string; amount: number }[]
      toast.success(
        `Do zapłaty: ${items.map(i => `${TAX_TYPE_LABELS[i.tax_type as TaxType] ?? i.tax_type} ${i.period.slice(5)}/${i.period.slice(0, 4)} ${money(i.amount, 'UAH')}`).join(', ')}.${j.matched ? ` Przypisano przelewy: ${j.matched}.` : ''}`,
        { duration: 10000 },
      )
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się odczytać dokumentu')
    } finally {
      setBusy(null)
    }
  }

  const shownDocs = useMemo(() => docs.filter(d => !filter || d.tax_authority === filter), [docs, filter])
  const shownTxs = useMemo(() => txs.filter(t => !filter || t.authority === filter), [txs, filter])
  const paid = (a: TaxAuthority) =>
    txs
      .filter(
        t =>
          t.authority === a &&
          t.amount < 0 &&
          t.booking_date >= new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10),
      )
      .reduce((s, t) => s - t.amount, 0)

  if (!activeCompany) {
    return (
      <div className="flex h-[60vh] items-center justify-center text-center">
        <div>
          <Building2 className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
          <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Податки та ЄСВ{' '}
          <InfoTip icon="help" label="Co tu widać?">
            Документи й платежі компанії щодо ЄСВ і податків. Trafiają tu automatycznie z „Moje dokumenty” i wyciągów
            bankowych.
          </InfoTip>
        </h1>
      </div>

      {canFinance && (
        <div className="grid gap-4 sm:grid-cols-2">
          {(['zus', 'us'] as TaxAuthority[]).map(a => (
            <Card key={a}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Сплачено: {TAX_AUTHORITY_LABEL[a]} (12 міс.)</CardTitle>
                <Calculator className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{money(paid(a))}</div>
                <p className="text-xs text-muted-foreground">
                  {txs.filter(t => t.authority === a).length} operacji z wyciągów
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['', 'Wszystko'],
            ['zus', 'ЄСВ'],
            ['us', 'Податки'],
          ] as const
        ).map(([v, l]) => (
          <Button key={v} size="sm" variant={filter === v ? 'default' : 'outline'} onClick={() => setFilter(v)}>
            {l}
          </Button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="h-4 w-4" /> Dokumenty
              </CardTitle>
            </CardHeader>
            <CardContent>
              {shownDocs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Документів щодо податків і ЄСВ ще немає. Додайте їх у розділі{' '}
                  <Link className="underline" href="/client/documents?upload=1">
                    Moje dokumenty
                  </Link>
                  , і вони з’являться тут самі.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Dokument</TableHead>
                        <TableHead>Urząd</TableHead>
                        <TableHead>Data</TableHead>
                        <TableHead className="text-right">Kwota</TableHead>
                        <TableHead className="text-right">Akcje</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shownDocs.map(d => (
                        <TableRow
                          key={d.id}
                          className={d.verification_status === 'to_verify' ? 'bg-red-50 dark:bg-red-950/30' : ''}
                        >
                          <TableCell className="max-w-[320px]">
                            <div className="truncate font-medium">{d.file_name}</div>
                            {d.verification_status === 'to_verify' && (
                              <div className="mt-1 flex items-start gap-1 text-xs text-red-700 dark:text-red-400">
                                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                                <span>Do weryfikacji: {d.verification_note || 'nie widać, czy dotyczy firmy'}</span>
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge className={AUTH_CLASS[d.tax_authority]}>
                              {d.tax_authority === 'zus' ? 'ЄСВ' : 'Податкова'}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{formatDate(d.doc_date ?? d.created_at)}</TableCell>
                          <TableCell className="whitespace-nowrap text-right">
                            {d.amount !== null ? money(d.amount, d.currency ?? 'UAH') : '—'}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              {d.verification_status === 'to_verify' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busy === d.id}
                                  onClick={() =>
                                    patch(
                                      d.id,
                                      { verification_status: 'ok' },
                                      'Potwierdzono, że dokument dotyczy firmy',
                                    )
                                  }
                                >
                                  Dotyczy firmy
                                </Button>
                              )}
                              {canFinance && /\.pdf$/i.test(d.file_name) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busy === d.id}
                                  title="Informacja podatkowa od księgowej: odczytaj kwoty do zapłaty i dopasuj przelewy"
                                  onClick={() => readTaxInfo(d)}
                                >
                                  {busy === d.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                                  Odczytaj kwoty do zapłaty
                                </Button>
                              )}
                              {d.file_url && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  title="Otwórz plik"
                                  onClick={() => window.open(d.file_url!, '_blank')}
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </Button>
                              )}
                              <Button
                                size="icon"
                                variant="ghost"
                                title="Przenieś z powrotem do Moje dokumenty"
                                disabled={busy === d.id}
                                onClick={() =>
                                  patch(d.id, { tax_authority: null }, 'Dokument wrócił do „Moje dokumenty”')
                                }
                              >
                                <Undo2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Landmark className="h-4 w-4" /> Płatności z wyciągów
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!canFinance ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Płatności z wyciągów widzi osoba z dostępem do finansów.
                </p>
              ) : shownTxs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  У виписках за останні 24 місяці немає платежів ЄСВ і податків. Виписки додаються в розділі{' '}
                  <Link className="underline" href="/invoices/bank">
                    Wyciągach bankowych
                  </Link>
                  .
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Data</TableHead>
                        <TableHead>Urząd</TableHead>
                        <TableHead>Odbiorca / tytuł</TableHead>
                        <TableHead className="text-right">Kwota</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shownTxs.map(t => (
                        <TableRow key={t.id}>
                          <TableCell className="whitespace-nowrap">{formatDate(t.booking_date)}</TableCell>
                          <TableCell>
                            <Badge className={AUTH_CLASS[t.authority]}>
                              {t.authority === 'zus' ? 'ЄСВ' : 'Податкова'}
                            </Badge>
                          </TableCell>
                          <TableCell className="max-w-[420px]">
                            <div className="truncate">{t.counterparty_name || '—'}</div>
                            <div className="truncate text-xs text-muted-foreground">{t.title}</div>
                          </TableCell>
                          <TableCell
                            className={`whitespace-nowrap text-right font-medium ${t.amount < 0 ? 'text-red-600' : 'text-green-700'}`}
                          >
                            {money(t.amount, t.currency)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
