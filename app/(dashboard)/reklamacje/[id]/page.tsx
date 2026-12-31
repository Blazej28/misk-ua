'use client'

import { use, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, FileMinus, Loader2, Pencil, Printer, Send, Trash2, Wrench } from 'lucide-react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { useFollowCompany } from '@/lib/use-follow-company'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { fmtDate, Page } from '@/components/historia-pojazdow/ui'
import { selectCls } from '@/components/zlecenia/ui'
import {
  ComplaintBadge,
  ComplaintFields,
  DeadlineText,
  EMPTY_COMPLAINT,
  RemedySelect,
  type ComplaintForm,
} from '@/components/reklamacje/ui'
import {
  BASIS_LABEL,
  liabilityEnd,
  REMEDY_LABEL,
  replyParagraphs,
  responseDeadline,
  STATUS_LABEL,
  STATUSES,
} from '@/lib/complaints/core'
import type { ComplaintRow } from '@/lib/complaints/server'
import type { CompanyContact } from '@/lib/modules/contact'
import { todayLocal } from '@/lib/vehicle-history/core'

interface Details {
  complaint: ComplaintRow
  company: CompanyContact
  service_orders: boolean
  service_order_number: string | null
}

const EMPTY_WORK = {
  resolution: '',
  amount: '',
  decision_note: '',
  supplier: '',
  supplier_ref: '',
  notes: '',
  respond_by: '',
  answered_on: '',
}
type Work = typeof EMPTY_WORK

/** Karta reklamacji: zgłoszenie, termin, decyzja, wydruk zgłoszenia i odpowiedzi. */
export default function ComplaintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [d, setD] = useState<Details | null>(null)
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<ComplaintForm | null>(null)
  const [work, setWork] = useState<Work>(EMPTY_WORK)
  const [paper, setPaper] = useState<'intake' | 'reply'>('intake')
  const { mismatch } = useFollowCompany(d?.complaint.company_id, '/reklamacje')

  const load = useCallback(
    async (current: () => boolean = () => true) => {
      try {
        const r = await api<Details>(`/api/reklamacje/${id}`)
        if (!current()) return
        setD(r)
        const c = r.complaint
        setWork({
          resolution: c.resolution ?? '',
          amount: c.amount == null ? '' : String(c.amount).replace('.', ','),
          decision_note: c.decision_note ?? '',
          supplier: c.supplier ?? '',
          supplier_ref: c.supplier_ref ?? '',
          notes: c.notes ?? '',
          respond_by: c.respond_by ?? '',
          answered_on: c.answered_on ?? '',
        })
      } catch (e) {
        setFailed((e as Error).message)
      }
    },
    [id],
  )
  useEffect(() => {
    // Odpowiedź przerwanego wczytania nie może nadpisać tego, co ktoś już wpisał
    let active = true
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])

  async function act(fn: () => Promise<unknown>) {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const patch = (body: object, ok = 'Zapisano.') =>
    act(async () => {
      await api(`/api/reklamacje/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
      await load()
      toast.success(ok)
    })

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (failed) return <p className="p-6 text-muted-foreground">{failed}</p>
  if (!d) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />

  const c = d.complaint
  const today = todayLocal()
  const deadline = responseDeadline(c, today)
  const reply = replyParagraphs(c)
  const liability = c.basis === 'consumer' ? liabilityEnd(c.purchased_on) : null
  const print = (what: 'intake' | 'reply') => {
    flushSync(() => setPaper(what))
    window.print()
  }
  const remove = () => {
    if (!window.confirm(`Usunąć reklamację ${c.number}?`)) return
    void act(async () => {
      await api(`/api/reklamacje/${id}`, { method: 'DELETE' })
      router.push('/reklamacje')
    })
  }
  const repair = () =>
    act(async () => {
      const o = await api<{ id: string }>(`/api/reklamacje/${id}`, { method: 'POST' })
      router.push(`/zlecenia/${o.id}`)
    })
  const edit = () =>
    setForm({
      ...EMPTY_COMPLAINT,
      ...Object.fromEntries(Object.keys(EMPTY_COMPLAINT).map(k => [k, c[k as keyof ComplaintForm] ?? ''])),
    } as ComplaintForm)
  const info = (label: string, value: React.ReactNode) =>
    value ? (
      <p>
        <span className="text-muted-foreground">{label}:</span> {value}
      </p>
    ) : null
  const input = (k: keyof Work, label: string, type?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`rk-w-${k}`}>{label}</Label>
      <Input
        id={`rk-w-${k}`}
        type={type}
        value={work[k]}
        onChange={e => setWork(w => ({ ...w, [k]: e.target.value }))}
      />
    </div>
  )
  const area = (k: keyof Work, label: string) => (
    <div className="space-y-1 sm:col-span-3">
      <Label htmlFor={`rk-w-${k}`}>{label}</Label>
      <Textarea
        id={`rk-w-${k}`}
        rows={2}
        value={work[k]}
        onChange={e => setWork(w => ({ ...w, [k]: e.target.value }))}
      />
    </div>
  )

  return (
    <>
      <div className="print:hidden">
        <Page>
          <Link
            href="/reklamacje"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Gwarancje i reklamacje
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
              {c.number} <span className="font-normal">{c.product}</span> <ComplaintBadge status={c.status} />
            </h1>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => print('intake')}>
                <Printer className="mr-1.5 h-4 w-4" /> Drukuj zgłoszenie
              </Button>
              <Button
                variant="outline"
                disabled={!reply}
                title={reply ? undefined : 'Najpierw ustaw status „Uznana” albo „Odrzucona”'}
                onClick={() => print('reply')}
              >
                <Printer className="mr-1.5 h-4 w-4" /> Drukuj odpowiedź
              </Button>
            </div>
          </div>

          <Card>
            <CardContent className="grid gap-4 p-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="rk-status">Status</Label>
                <select
                  id="rk-status"
                  className={selectCls}
                  value={c.status}
                  disabled={busy}
                  onChange={e =>
                    patch(
                      { ...work, status: e.target.value },
                      `Status: ${STATUS_LABEL[e.target.value as typeof c.status]}.`,
                    )
                  }
                >
                  {STATUSES.map(s => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 text-sm">
                <p className="font-medium">Odpowiedź klientowi</p>
                {c.answered_on ? (
                  <p>
                    Wysłana {fmtDate(c.answered_on)}. <DeadlineText d={deadline} basis={c.basis} />
                  </p>
                ) : (
                  <>
                    <p>
                      Termin: {fmtDate(c.respond_by) || 'nie ustawiono'}. <DeadlineText d={deadline} basis={c.basis} />
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => patch({ ...work, answered_on: today }, 'Zapisano datę odpowiedzi.')}
                    >
                      <Send className="mr-1.5 h-4 w-4" /> Odpowiedź wysłana dziś
                    </Button>
                  </>
                )}
                {c.basis === 'consumer' && !c.answered_on && (
                  <p className="text-muted-foreground">
                    Споживачеві усувають недолік протягом 14 днів, а гроші повертають не пізніше ніж за 7 днів (ст. 8
                    Закону «Про захист прав споживачів»).
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Zgłoszenie i klient</CardTitle>
              {!form && (
                <Button size="sm" variant="ghost" onClick={edit}>
                  <Pencil className="mr-1.5 h-4 w-4" /> Zmień
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {form ? (
                <div className="space-y-4">
                  <ComplaintFields companyId={c.company_id} value={form} onChange={setForm} />
                  <div className="flex gap-2">
                    <Button
                      disabled={busy || !form.product.trim()}
                      onClick={async () => {
                        await patch({ ...form })
                        setForm(null)
                      }}
                    >
                      Zapisz zgłoszenie
                    </Button>
                    <Button variant="ghost" onClick={() => setForm(null)}>
                      Anuluj
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  <div className="space-y-1">
                    {info('Podstawa', BASIS_LABEL[c.basis])}
                    {info('Numer seryjny', c.serial)}
                    {info(
                      'Dowód zakupu',
                      c.invoice_id ? (
                        <Link className="underline" href={`/invoices/sales/${c.invoice_id}`}>
                          {c.purchase_doc}
                        </Link>
                      ) : (
                        c.purchase_doc
                      ),
                    )}
                    {info('Data zakupu', fmtDate(c.purchased_on))}
                    {liability &&
                      info(
                        'Odpowiadasz za towar do',
                        <span className={liability < c.received_on ? 'text-amber-700' : ''}>
                          {fmtDate(liability)}
                          {liability < c.received_on && ' (2 lata minęły przed zgłoszeniem)'}
                        </span>,
                      )}
                    {c.guarantee_until &&
                      info(
                        'Gwarancja do',
                        <span className={c.guarantee_until < c.received_on ? 'text-amber-700' : ''}>
                          {fmtDate(c.guarantee_until)}
                          {c.guarantee_until < c.received_on && ' (minęła przed zgłoszeniem)'}
                        </span>,
                      )}
                    {info('Otrzymano', fmtDate(c.received_on))}
                  </div>
                  <div className="space-y-1">
                    {info('Klient', c.customer_name)}
                    {info('Telefon', c.customer_phone)}
                    {info('E-mail', c.customer_email)}
                    {info('Adres', c.customer_address)}
                    {info('NIP', c.customer_nip)}
                    {info('Żądanie', c.demand && REMEDY_LABEL[c.demand])}
                  </div>
                  <div className="whitespace-pre-line sm:col-span-2">{info('Opis wady', c.description)}</div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Decyzja i rozliczenie</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-3">
              <RemedySelect
                id="rk-w-resolution"
                label="Sposób załatwienia"
                empty="jeszcze nie wybrano"
                value={work.resolution}
                onChange={resolution => setWork(w => ({ ...w, resolution }))}
              />
              {input('amount', 'Kwota zwrotu albo obniżki brutto')}
              {input('respond_by', 'Termin odpowiedzi', 'date')}
              {input('supplier', 'Dostawca albo producent')}
              {input('supplier_ref', 'Numer zgłoszenia u dostawcy')}
              {input('answered_on', 'Data odpowiedzi klientowi', 'date')}
              {area('decision_note', 'Uzasadnienie (trafi do pisma z odpowiedzią)')}
              {area('notes', 'Notatki wewnętrzne')}
              <div className="flex flex-wrap gap-2 sm:col-span-3">
                <Button disabled={busy} onClick={() => patch(work)}>
                  Zapisz decyzję
                </Button>
                {c.invoice_id && (work.resolution === 'refund' || work.resolution === 'price_cut') && (
                  <Button asChild variant="outline">
                    <Link href={`/invoices/new?korekta=${c.invoice_id}`}>
                      <FileMinus className="mr-1.5 h-4 w-4" /> Wystaw korektę faktury
                    </Link>
                  </Button>
                )}
                {c.service_order_id ? (
                  <Button asChild variant="outline">
                    <Link href={`/zlecenia/${c.service_order_id}`}>
                      <Wrench className="mr-1.5 h-4 w-4" /> Naprawa {d.service_order_number}
                    </Link>
                  </Button>
                ) : (
                  d.service_orders && (
                    <Button variant="outline" disabled={busy} onClick={repair}>
                      <Wrench className="mr-1.5 h-4 w-4" /> Załóż zlecenie serwisowe
                    </Button>
                  )
                )}
              </div>
            </CardContent>
          </Card>
          <Button variant="ghost" className="text-destructive" disabled={busy} onClick={remove}>
            <Trash2 className="mr-1.5 h-4 w-4" /> Usuń reklamację
          </Button>
        </Page>
      </div>

      <div className="hidden space-y-5 p-2 text-sm text-black print:block">
        <div className="flex justify-between">
          <div>
            <p className="font-semibold">{d.company.name}</p>
            <p>{d.company.address}</p>
            <p>{d.company.phone}</p>
          </div>
          <p>{fmtDate(paper === 'intake' ? c.received_on : (c.answered_on ?? today))}</p>
        </div>
        {paper === 'intake' ? (
          <>
            <p className="text-lg font-semibold">Заява про рекламацію {c.number}</p>
            <div className="space-y-1">
              {info('Підстава', BASIS_LABEL[c.basis])}
              {info('Товар', [c.product, c.serial].filter(Boolean).join(', '))}
              {info('Документ про покупку', [c.purchase_doc, fmtDate(c.purchased_on)].filter(Boolean).join(' від '))}
              {info('Клієнт', [c.customer_name, c.customer_address].filter(Boolean).join(', '))}
              {info('Контакт', [c.customer_phone, c.customer_email].filter(Boolean).join(', '))}
              {info('Опис недоліку', c.description)}
              {info('Вимога клієнта', c.demand && REMEDY_LABEL[c.demand])}
              {info('Відповідь до', fmtDate(c.respond_by))}
            </div>
            <div className="flex justify-between pt-16">
              <p className="border-t px-6 pt-1">Підпис клієнта</p>
              <p className="border-t px-6 pt-1">Підпис продавця</p>
            </div>
          </>
        ) : (
          <>
            <div className="ml-auto w-1/2">
              <p>{c.customer_name}</p>
              <p>{c.customer_address}</p>
            </div>
            <p className="pt-4 text-center text-lg font-semibold">Відповідь на рекламацію</p>
            {reply?.map(p => (
              <p key={p} className="whitespace-pre-line">
                {p}
              </p>
            ))}
            <p className="ml-auto mt-16 w-fit border-t px-6 pt-1">Підпис продавця</p>
          </>
        )}
      </div>
    </>
  )
}
