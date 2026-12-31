'use client'

import { APP_LOCALE } from '@/lib/country'
import { ModuleOnly } from '@/components/modules/module-only'
import { useEffect, useState } from 'react'
import { Link2, Loader2, Search, Unlink } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { formatDate } from '@/lib/utils'

/** Dokument z tabeli documents z polami „Moje dokumenty” (projekt, kwota, płatność). */
export interface DocRecord {
  id: string
  type: string
  name: string
  projectId: string | null
  amount: number | null
  currency: string | null
  docDate: string | null
  counterparty: string | null
  payment: PaymentInfo | null
  policyId: string | null
  /** Czy dokument dotyczy firmy: 'to_verify' = do sprawdzenia (czerwony). */
  verification?: 'ok' | 'to_verify' | null
  verificationNote?: string | null
  /** Dokument ZUS / urzędu — jest w „Podatki i ZUS”. */
  taxAuthority?: 'zus' | 'us' | null
  /** Informacja podatkowa od księgowej odczytana do zobowiązań (np. „Do zapłaty: VAT 09/2026”) */
  taxInfo?: string | null
  /** Lista płac / rachunków od księgowej zapisana w Kadrach */
  payrollInfo?: string | null
  /** Zapłacono na miejscu wg dokumentu: cash | card | mobile */
  paymentMethod?: string | null
  /** Karta bez pokrycia na wyciągu: to_refund | no_statement | refunded */
  refundStatus?: string | null
  /** Faktura ze zdjęcia a Faktury (dubel, KSeF, szkic) – etykieta i link */
  invoiceLink?: { label: string; href: string | null; muted: boolean } | null
}

export interface PaymentInfo {
  id: string
  booking_date?: string
  amount?: number
  currency?: string
  counterparty_name?: string | null
  title?: string | null
}

interface Candidate extends Required<Pick<PaymentInfo, 'id' | 'booking_date' | 'amount' | 'currency'>> {
  counterparty_name: string | null
  title: string | null
  matched_amount: number
  days: number
  suggested: boolean
  linked: boolean
}

export const money = (n: number, cur = 'UAH') =>
  `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`

async function patchDocument(id: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/documents/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się zapisać zmian')
  return j.document as Record<string, unknown>
}

/**
 * Okno „Projekt i płatność”: przypisanie dokumentu do projektu (z „+ Dodaj projekt…”),
 * kwota/data/kontrahent oraz podpięcie operacji z wyciągu (podpowiedzi po kwocie i dacie).
 */
export function DocumentLinksDialog({
  doc,
  projects,
  canFinance,
  onCreateProject,
  onClose,
  onChanged,
}: {
  doc: DocRecord
  projects: ProjectChoice[]
  canFinance: boolean
  onCreateProject: (name: string) => Promise<ProjectChoice>
  onClose: () => void
  onChanged: () => void
}) {
  const [projectId, setProjectId] = useState(doc.projectId)
  const [amount, setAmount] = useState(doc.amount === null ? '' : String(doc.amount).replace('.', ','))
  const [docDate, setDocDate] = useState(doc.docDate ?? '')
  const [counterparty, setCounterparty] = useState(doc.counterparty ?? '')
  const [payment, setPayment] = useState<PaymentInfo | null>(doc.payment)
  const [candidates, setCandidates] = useState<Candidate[] | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [loadingTx, setLoadingTx] = useState(false)

  const loadCandidates = async (query = q) => {
    if (!canFinance) return
    setLoadingTx(true)
    try {
      const res = await fetch(`/api/documents/${doc.id}/payments${query ? `?q=${encodeURIComponent(query)}` : ''}`)
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się pobrać operacji')
      setCandidates(j.transactions as Candidate[])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się pobrać operacji')
      setCandidates([])
    } finally {
      setLoadingTx(false)
    }
  }

  useEffect(() => {
    loadCandidates('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id])

  const changeProject = async (id: string | null) => {
    setBusy('project')
    try {
      await patchDocument(doc.id, { project_id: id })
      setProjectId(id)
      onChanged()
      toast.success(id ? 'Dokument przypisany do projektu' : 'Usunięto przypisanie do projektu')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setBusy(null)
    }
  }

  const saveDetails = async () => {
    setBusy('details')
    try {
      await patchDocument(doc.id, { amount, doc_date: docDate || null, counterparty })
      onChanged()
      toast.success('Zapisano dane dokumentu')
      await loadCandidates('')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setBusy(null)
    }
  }

  const link = async (tx: Candidate | null) => {
    setBusy(tx?.id ?? 'unlink')
    try {
      await patchDocument(doc.id, { bank_transaction_id: tx?.id ?? null })
      setPayment(tx)
      setCandidates(c => c?.map(t => ({ ...t, linked: t.id === tx?.id })) ?? null)
      onChanged()
      toast.success(tx ? 'Płatność podpięta do dokumentu' : 'Płatność odpięta')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setBusy(null)
    }
  }

  const detailsChanged =
    amount !== (doc.amount === null ? '' : String(doc.amount).replace('.', ',')) ||
    docDate !== (doc.docDate ?? '') ||
    counterparty !== (doc.counterparty ?? '')

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Projekt i płatność</DialogTitle>
          <DialogDescription className="truncate">{doc.name}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <ModuleOnly module="projects">
            <section className="space-y-2">
              <p className="text-sm font-medium">Projekt</p>
              <ProjectSelect
                projects={projects}
                value={projectId}
                disabled={busy === 'project'}
                onChange={changeProject}
                onCreate={async name => {
                  const p = await onCreateProject(name)
                  await changeProject(p.id)
                }}
              />
            </section>
          </ModuleOnly>

          <section className="space-y-2">
            <p className="text-sm font-medium">Dane do dopasowania płatności</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                inputMode="decimal"
                placeholder="Kwota, np. 123,45"
                value={amount}
                onChange={e => setAmount(e.target.value)}
              />
              <Input type="date" value={docDate} onChange={e => setDocDate(e.target.value)} />
              <Input
                placeholder="Kontrahent"
                value={counterparty}
                maxLength={300}
                onChange={e => setCounterparty(e.target.value)}
              />
            </div>
            {detailsChanged && (
              <Button size="sm" variant="outline" onClick={saveDetails} disabled={busy === 'details'}>
                {busy === 'details' && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Zapisz dane
              </Button>
            )}
          </section>

          <section className="space-y-2">
            <p className="text-sm font-medium">Płatność z wyciągu</p>
            {!canFinance ? (
              <p className="text-sm text-muted-foreground">
                Podpinanie płatności wymaga dostępu do wyciągów bankowych. Poproś właściciela firmy o uprawnienie
                „Finanse”.
              </p>
            ) : (
              <>
                {payment ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm dark:border-green-900 dark:bg-green-950/40">
                    <span className="min-w-0">
                      <span className="font-medium">Podpięta: </span>
                      {payment.booking_date ? formatDate(payment.booking_date) : ''}
                      {payment.amount !== undefined && ` · ${money(payment.amount, payment.currency)}`}
                      {payment.counterparty_name && ` · ${payment.counterparty_name}`}
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => link(null)} disabled={!!busy}>
                      {busy === 'unlink' ? (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Unlink className="mr-1 h-3.5 w-3.5" />
                      )}
                      Odepnij
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {doc.amount !== null
                      ? 'Na górze operacje z tą samą kwotą i datą najbliższą dacie dokumentu.'
                      : 'Wpisz kwotę dokumentu, żeby dostać podpowiedzi, albo wyszukaj operację.'}
                  </p>
                )}

                <form
                  className="flex gap-2"
                  onSubmit={e => {
                    e.preventDefault()
                    loadCandidates()
                  }}
                >
                  <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-8"
                      placeholder="Szukaj: kwota, kontrahent albo tytuł"
                      value={q}
                      onChange={e => setQ(e.target.value)}
                    />
                  </div>
                  <Button type="submit" variant="outline" disabled={loadingTx}>
                    Szukaj
                  </Button>
                </form>

                <div className="max-h-72 space-y-1.5 overflow-y-auto">
                  {loadingTx || candidates === null ? (
                    <div className="flex justify-center py-6">
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                    </div>
                  ) : candidates.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted-foreground">
                      Brak pasujących operacji w wyciągach.
                    </p>
                  ) : (
                    candidates.map(t => (
                      <div key={t.id} className="flex items-center gap-3 rounded-md border p-2.5 text-sm">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={`font-medium ${t.amount < 0 ? 'text-red-600' : 'text-green-700'}`}>
                              {money(t.amount, t.currency)}
                            </span>
                            <span className="text-muted-foreground">{formatDate(t.booking_date)}</span>
                            {t.suggested && (
                              <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100">Pasuje</Badge>
                            )}
                            {t.matched_amount > 0.005 && !t.linked && <Badge variant="outline">Już dopasowana</Badge>}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {[t.counterparty_name, t.title].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        {t.linked ? (
                          <Badge className="bg-green-100 text-green-700 hover:bg-green-100">Podpięta</Badge>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => link(t)} disabled={!!busy}>
                            {busy === t.id ? (
                              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Link2 className="mr-1 h-3.5 w-3.5" />
                            )}
                            Podepnij
                          </Button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
