'use client'

import Link from 'next/link'
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CircleHelp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { sharedGet } from '@/lib/client/shared-get'
import { NotMineDialog, postNotMine } from '@/components/ksef-inbox/not-mine-dialog'
import { Textarea } from '@/components/ui/textarea'

interface Question {
  id: string
  invoice_number: string | null
  seller_name: string | null
  seller_nip: string | null
  gross_amount: number
  currency: string | null
  issue_date: string | null
  client_question: string | null
  client_question_by: string | null
  /** Pytanie programu: faktura zapłacona, a płatności nie ma na koncie firmy */
  own_check?: boolean
}

const money = (v: number, c: string | null) =>
  `${Number(v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c || 'UAH'}`
const datePl = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('.') : '')

/**
 * Panel klienta → „Księgowa pyta o fakturę z KSeF” (czerwona karta): faktury zakupowe, których księgowa nie zna.
 * Klient odpowiada „To nasz zakup” (z opisem) albo „Odrzuć dokument” (nie nasz zakup). Pokazuje się tylko, gdy jest pytanie.
 */
export function ClientKsefQuestionsCard({ companyId }: { companyId: string }) {
  const [items, setItems] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [notMineFor, setNotMineFor] = useState<Question | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const read = useCallback(
    async (fresh: boolean) => {
      const url = `/api/ksef/client-questions?company_id=${encodeURIComponent(companyId)}`
      const r = await sharedGet(url, { fresh }).catch(() => null)
      return (r?.json?.items ?? []) as Question[]
    },
    [companyId],
  )
  // Po zapisie zawsze świeża lista
  const load = async () => setItems(await read(true))
  useEffect(() => {
    let off = false
    setItems([])
    void read(false).then(rows => !off && setItems(rows))
    return () => {
      off = true
    }
  }, [read])

  const send = async (q: Question, known: boolean) => {
    const answer = (answers[q.id] ?? '').trim()
    if (known && !answer) return toast.error('Napisz krótko, co to za zakup (np. „paliwo do auta firmowego”)')
    setBusy(q.id)
    try {
      const r = await fetch(`/api/ksef/inbox/${q.id}/client-answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ known, answer }),
      })
      if (!r.ok) return toast.error((await r.json().catch(() => ({}))).error ?? 'Nie udało się wysłać odpowiedzi')
      toast.success('Odpowiedź przekazana księgowej')
      await load()
    } finally {
      setBusy(null)
    }
  }

  const ours = async (q: Question) => {
    setBusy(q.id)
    try {
      await postNotMine(q.id, { action: 'ours' })
      toast.success('Zapisano: to zakup firmy')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!items.length) return null
  const asked = items.filter(q => !q.own_check)
  const own = items.filter(q => q.own_check)
  const askedCard = asked.length > 0 && (
    <Card className="border-rose-300/70 bg-rose-50/40 dark:border-rose-500/30 dark:bg-rose-500/5">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base text-rose-700 dark:text-rose-300">
          <CircleHelp className="h-4 w-4 text-rose-600" /> Księgowa pyta o fakturę z KSeF ({asked.length})
        </CardTitle>
        <CardDescription>
          W KSeF są faktury zakupowe na Twoją firmę, których księgowa nie zna. Napisz, co to jest i co z nimi zrobić.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <ul className="space-y-2">
          {asked.map(q => (
            <li key={q.id} className="space-y-2 rounded-lg border bg-background px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{q.seller_name || 'Nieznany sprzedawca'}</span>
                  <span className="text-muted-foreground">
                    {' '}
                    · {q.invoice_number || 'bez numeru'} · {datePl(q.issue_date)} · {money(q.gross_amount, q.currency)}
                  </span>
                </span>
                <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                  <Link href={`/ksef/${q.id}`}>Zobacz fakturę</Link>
                </Button>
              </div>
              {q.client_question && (
                <p className="rounded-md bg-rose-100/60 px-2 py-1 text-rose-900 dark:bg-rose-500/10 dark:text-rose-200">
                  {q.client_question_by ? `${q.client_question_by}: ` : ''}
                  {q.client_question}
                </p>
              )}
              <Textarea
                rows={2}
                placeholder="Co to za zakup i do czego służy? np. materiały na budowę u klienta, prywatny zakup"
                value={answers[q.id] ?? ''}
                onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))}
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy === q.id} onClick={() => send(q, true)}>
                  To nasz zakup
                </Button>
                <Button size="sm" variant="outline" disabled={busy === q.id} onClick={() => send(q, false)}>
                  Odrzuć dokument
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
  return (
    <>
      {askedCard}
      {own.length > 0 && (
        <Card className="border-rose-300/70 bg-rose-50/40 dark:border-rose-500/30 dark:bg-rose-500/5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base text-rose-700 dark:text-rose-300">
              <CircleHelp className="h-4 w-4 text-rose-600" /> Czy to zakup firmy? ({own.length})
            </CardTitle>
            <CardDescription>
              Te faktury z KSeF są już zapłacone, ale płatności nie ma na koncie firmy. Jeśli to prywatny zakup albo
              pomyłka, kliknij „To nie moja faktura”.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {own.map(q => (
                <li key={q.id} className="space-y-2 rounded-lg border bg-background px-3 py-2 text-sm">
                  <p>
                    <Link href={`/ksef/${q.id}`} className="font-medium hover:underline">
                      {q.seller_name || 'Nieznany sprzedawca'}
                    </Link>
                    <span className="text-muted-foreground">
                      {' '}
                      · {q.invoice_number || 'bez numeru'} · {datePl(q.issue_date)} ·{' '}
                      {money(q.gross_amount, q.currency)}
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={busy === q.id} onClick={() => ours(q)}>
                      Tak, to zakup firmy
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy === q.id} onClick={() => setNotMineFor(q)}>
                      To nie moja faktura
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <NotMineDialog
        invoice={notMineFor}
        initialReason="private"
        onOpenChange={o => !o && setNotMineFor(null)}
        onDone={() => void load()}
      />
    </>
  )
}
