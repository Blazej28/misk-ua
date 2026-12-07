'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Calculator, ChevronLeft, ChevronRight, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api } from '@/components/invoicing/api'
import { formatMinutes } from '@/lib/office/time-core'
import { shiftMonth } from '@/lib/months'
import { periodLabel } from '@/lib/office/office-service-draft-core'

interface Draft {
  month: string
  price_list: { id: string; active: boolean } | null
  monthly_fee: number | null
  documents: number
  extra_hours: number
  meeting_hours: number
  auto_minutes: number
  net: number
  items: { unit_price: string }[]
}

const zl = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const h = (n: number) => `${n.toLocaleString('uk-UA')} год`

/**
 * Nad fakturą biura dla klienta (Fakturowanie biura → „Wystaw fakturę”): za jaki miesiąc, z czego policzone
 * pozycje (cennik klienta: dokumenty × stawka, godziny), czas pracy przy kliencie i zmiana miesiąca.
 */
export function OfficeServiceSummary({ officeId, clientId, month }: { officeId: string; clientId: string; month?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const [d, setD] = useState<Draft | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let off = false
    const q = new URLSearchParams({ office: officeId, client: clientId })
    if (month) q.set('month', month)
    setD(null)
    api<Draft>(`/api/office/invoicing/draft?${q}`)
      .then(r => !off && setD(r))
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
  }, [officeId, clientId, month])

  const go = (delta: number) => {
    if (!d) return
    const q = new URLSearchParams(sp?.toString() ?? '')
    q.set('okres', shiftMonth(d.month, delta))
    router.replace(`${pathname}?${q}`)
  }

  if (error) return <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">{error}</div>
  const missing = d ? d.items.filter(i => i.unit_price === '').length : 0
  return (
    <div className="space-y-2 rounded-lg border border-sky-500/40 bg-sky-500/5 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Calculator className="h-4 w-4 shrink-0" />
        <b>Бухгалтерські послуги за</b>
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Попередній місяць" onClick={() => go(-1)} disabled={!d}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <b className="min-w-[8rem] text-center">{d ? periodLabel(d.month) : '…'}</b>
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Наступний місяць" onClick={() => go(1)} disabled={!d}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Link href={`/biuro/faktury?cennik=${encodeURIComponent(clientId)}`} className="ml-auto inline-flex items-center gap-1 font-medium text-primary hover:underline">
          <Settings2 className="h-3.5 w-3.5" /> {d?.price_list ? 'Змінити прайс клієнта' : 'Налаштувати прайс клієнта'}
        </Link>
      </div>
      {d && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            <span>
              Документи за місяць: <b className="text-foreground">{d.documents}</b>
            </span>
            <span>
              Додатковий час: <b className="text-foreground">{h(d.extra_hours)}</b>
            </span>
            <span>
              Зустрічі: <b className="text-foreground">{h(d.meeting_hours)}</b>
            </span>
            <span title="Час, що рахується сам під час роботи в компанії клієнта (лічильник угорі екрана); сам до рахунку не додається">
              Час у програмі: <b className="text-foreground">{formatMinutes(d.auto_minutes)}</b>
            </span>
            {d.net > 0 && (
              <span>
                Разом без ПДВ: <b className="text-foreground">{zl(d.net)}</b>
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {d.price_list
              ? 'Позиції з прайсу клієнта (вікно «Прайс і регулярний рахунок»). Клієнт бачить лише рахунок, не прайс.'
              : d.monthly_fee
                ? 'Сума з місячної оплати клієнта (Робочий час і рентабельність). Сталі позиції налаштуєте в «Налаштувати прайс клієнта».'
                : 'Клієнт ще не має прайсу: кількість – це кількість документів, впишіть ціну за документ або налаштуйте прайс клієнта.'}
            {missing > 0 && ` Доповніть ціну в позиціях без ціни (${missing}).`} Інші послуги додасте кнопкою «Додати позицію».
          </p>
        </>
      )}
    </div>
  )
}
