'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/http/client'
import {
  TRIP_ITEM_KINDS,
  type PaidBy,
  type TripCandidate,
  type TripItem,
  type TripItemKind,
} from '@/lib/hr/trips/docs-core'

/** Teksty sekcji dokumentów delegacji (PL). */
export const TRIP_DOC_T = {
  title: 'Квитки, готелі та інші документи',
  intro:
    'Прикріпіть вхідні рахунки із Закупівель і файли з «Моїх документів» (фото чеків, підтвердження бронювання з пошти). Оплачене працівником увійде до відшкодування у звіті, оплачене фірмою – лише до повної вартості відрядження.',
  empty: 'Ще немає прикріплених документів.',
  suggestions: 'Пропозиції з періоду відрядження',
  noSuggestions:
    'За цей період пропозицій немає. Знайдіть документ за назвою продавця чи номером або додайте його в «Мої документи».',
  needDates: 'Вкажіть дати вибуття і прибуття, щоб побачити пропозиції.',
  search: 'Пошук у Закупівлях і «Моїх документах» (напр. Укрзалізниця, готель, номер рахунку)',
  add: 'Прикріпити',
  remove: 'Відкріпити',
  open: 'Відкрити документ',
  nights: 'Ночей',
  purchase: 'Закупівлі',
  document: 'Мої документи',
  inRefunds: 'також у переліку відшкодувань – відшкодування піде у звіті про відрядження',
  convertLater: 'перерахується за курсом НБУ після збереження',
  reasons: { kind: 'квиток/готель', person: 'цієї особи', date: 'у строк' } as Record<string, string>,
  kinds: {
    ticket: 'Квиток (літак, потяг, автобус)',
    hotel: 'Готель, проживання',
    transport: 'Таксі, проїзд, паркування',
    other: 'Інші витрати',
  } as Record<TripItemKind, string>,
  paidBy: {
    employee: 'Оплатив працівник – відшкодувати',
    company: 'Оплатила фірма',
  } as Record<PaidBy, string>,
}
const T = TRIP_DOC_T

const fmt = (v: number) =>
  (Number(v) || 0).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const hrefOf = (i: Pick<TripItem, 'source' | 'ref_id'>) =>
  i.source === 'purchase' ? `/ksef/${i.ref_id}?from=invoices` : `/client/documents?doc=${i.ref_id}`

export function TripDocuments(props: {
  companyId: string
  tripId: string | null
  start: string
  end: string
  personKey: string | null
  items: TripItem[]
  onChange: (items: TripItem[]) => void
}) {
  const { companyId, tripId, start, end, personKey, items, onChange } = props
  const [candidates, setCandidates] = useState<TripCandidate[] | null>(null)
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)
  const reqId = useRef(0)

  useEffect(() => {
    if (!q && (!start || !end)) {
      setCandidates(null)
      return
    }
    const id = ++reqId.current
    const t = setTimeout(
      () => {
        setLoading(true)
        const p = new URLSearchParams({ companyId, start, end })
        if (personKey) p.set('person', personKey)
        if (tripId) p.set('tripId', tripId)
        if (q.trim()) p.set('q', q.trim())
        api<{ candidates: TripCandidate[] }>(`/api/hr/trips/candidates?${p}`)
          .then(r => id === reqId.current && setCandidates(r.candidates))
          .catch(() => id === reqId.current && setCandidates([]))
          .finally(() => id === reqId.current && setLoading(false))
      },
      q ? 350 : 0,
    )
    return () => clearTimeout(t)
  }, [companyId, tripId, start, end, personKey, q])

  const linked = new Set(items.map(i => i.ref_id))
  const patch = (k: number, p: Partial<TripItem>) => onChange(items.map((x, i) => (i === k ? { ...x, ...p } : x)))
  const list = (candidates ?? []).filter(c => !linked.has(c.ref_id))

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div>
        <Label className="text-sm font-semibold">{T.title}</Label>
        <p className="text-xs text-muted-foreground">{T.intro}</p>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{T.empty}</p>
      ) : (
        <div className="space-y-2">
          {items.map((it, k) => (
            <div key={it.ref_id} className="flex flex-wrap items-center gap-2 rounded-md bg-muted/40 p-2 text-sm">
              <div className="min-w-[12rem] flex-1">
                <div className="font-medium">{it.label}</div>
                <div className="text-xs text-muted-foreground">
                  {it.source === 'purchase' ? T.purchase : T.document}
                  {it.date ? ` · ${it.date}` : ''} · {fmt(it.amount)} {it.currency}
                  {it.in_refunds && it.paid_by === 'employee' ? ` · ${T.inRefunds}` : ''}
                </div>
              </div>
              <Select value={it.kind} onValueChange={v => patch(k, { kind: v as TripItemKind })}>
                <SelectTrigger className="h-8 w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIP_ITEM_KINDS.map(x => (
                    <SelectItem key={x} value={x}>
                      {T.kinds[x]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={it.paid_by} onValueChange={v => patch(k, { paid_by: v as PaidBy })}>
                <SelectTrigger className="h-8 w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="employee">{T.paidBy.employee}</SelectItem>
                  <SelectItem value="company">{T.paidBy.company}</SelectItem>
                </SelectContent>
              </Select>
              {it.kind === 'hotel' && (
                <Input
                  className="h-8 w-20"
                  inputMode="numeric"
                  placeholder={T.nights}
                  title={T.nights}
                  value={it.nights ?? ''}
                  onChange={e => patch(k, { nights: Math.max(0, Math.floor(Number(e.target.value) || 0)) || null })}
                />
              )}
              <Button asChild size="icon" variant="ghost" title={T.open}>
                <Link href={hrefOf(it)} target="_blank">
                  <ExternalLink className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title={T.remove}
                onClick={() => onChange(items.filter((_, i) => i !== k))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input className="pl-8" placeholder={T.search} value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {!q && (!start || !end) ? (
        <p className="text-xs text-muted-foreground">{T.needDates}</p>
      ) : loading && candidates === null ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <div className="space-y-1">
          {!q && <div className="text-xs font-medium text-muted-foreground">{T.suggestions}</div>}
          {list.length === 0 ? (
            <p className="text-xs text-muted-foreground">{T.noSuggestions}</p>
          ) : (
            list.map(c => (
              <div key={c.ref_id} className="flex flex-wrap items-center gap-2 text-sm">
                <div className="min-w-[12rem] flex-1">
                  <span className="font-medium">{c.label}</span>{' '}
                  <span className="text-xs text-muted-foreground">
                    {c.source === 'purchase' ? T.purchase : T.document}
                    {c.date ? ` · ${c.date}` : ''} · {fmt(c.amount)} {c.currency}
                  </span>{' '}
                  <Badge variant="outline" className="text-[10px]">
                    {T.kinds[c.kind]}
                  </Badge>
                  {c.reasons
                    .filter(r => r !== 'kind')
                    .map(r => (
                      <Badge key={r} variant="secondary" className="ml-1 text-[10px]">
                        {T.reasons[r]}
                      </Badge>
                    ))}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    // eslint-disable-next-line @typescript-eslint/no-unused-vars
                    const { score, reasons, ...item } = c
                    onChange([...items, item])
                  }}
                >
                  <Plus className="mr-1 h-4 w-4" /> {T.add}
                </Button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

/** Kwota dokumentu w walucie rozliczenia do podglądu (dokładne przeliczenie kursem robi serwer przy zapisie). */
export function previewBase(i: TripItem, base: string, tripCurrency: string, tripRate: number): number {
  if (i.amount_base) return i.amount_base
  if (i.currency === base) return i.amount
  if (i.currency === tripCurrency && tripRate) return Math.round(i.amount * tripRate * 100) / 100
  return 0
}
