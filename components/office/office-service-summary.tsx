'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Calculator, ChevronLeft, ChevronRight, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/http/client'
import { TimeApprovalDialog } from './time-approval-dialog'
import { formatMinutes } from '@/lib/office/time-core'
import { monthLabel, shiftMonth } from '@/lib/months'

interface Draft {
  month: string
  price_list: { id: string; active: boolean } | null
  price_mode: 'net' | 'gross'
  monthly_fee: number | null
  documents: number
  extra_hours: number
  meeting_hours: number
  auto_minutes: number
  approved_minutes: number
  approval_pending: boolean
  can_approve: boolean
  unassigned_minutes: number
  net: number
  items: { unit_price: string }[]
}

const zl = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const h = (n: number) => `${n.toLocaleString('uk-UA')} год`

/**
 * Nad fakturą biura dla klienta (Fakturowanie biura → „Wystaw fakturę”): za jaki miesiąc, z czego policzone
 * pozycje (cennik klienta: dokumenty × stawka, godziny), czas pracy przy kliencie i zmiana miesiąca.
 */
export function OfficeServiceSummary({
  officeId,
  clientId,
  month,
  onApproved,
}: {
  officeId: string
  clientId: string
  month?: string
  /** Zatwierdzono czas z licznika: pozycje faktury trzeba policzyć od nowa */
  onApproved?: () => void
}) {
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const [d, setD] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [approving, setApproving] = useState(false)
  const [version, setVersion] = useState(0)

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
  }, [officeId, clientId, month, version])

  const go = (delta: number) => {
    if (!d) return
    const q = new URLSearchParams(sp?.toString() ?? '')
    q.set('okres', shiftMonth(d.month, delta))
    router.replace(`${pathname}?${q}`)
  }

  if (error)
    return (
      <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
        {error}
      </div>
    )
  const missing = d ? d.items.filter(i => i.unit_price === '').length : 0
  return (
    <div className="space-y-2 rounded-lg border border-sky-500/40 bg-sky-500/5 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Calculator className="h-4 w-4 shrink-0" />
        <b>Бухгалтерські послуги за</b>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          title="Попередній місяць"
          onClick={() => go(-1)}
          disabled={!d}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <b className="min-w-[8rem] text-center">{d ? monthLabel(d.month) : '…'}</b>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          title="Наступний місяць"
          onClick={() => go(1)}
          disabled={!d}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Link
          href={`/biuro/faktury?cennik=${encodeURIComponent(clientId)}`}
          className="ml-auto inline-flex items-center gap-1 font-medium text-primary hover:underline"
        >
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
            <span title="Czas liczony sam przy pracy w firmie klienta (licznik u góry ekranu); na fakturę trafia dopiero po zatwierdzeniu">
              Czas w programie: <b className="text-foreground">{formatMinutes(d.auto_minutes)}</b>
              {d.approved_minutes > 0 && (
                <>
                  , do faktury <b className="text-foreground">{formatMinutes(d.approved_minutes)}</b>
                </>
              )}
              {d.can_approve && d.auto_minutes > 0 && (
                <button
                  type="button"
                  className="ml-1.5 font-medium text-primary hover:underline"
                  onClick={() => setApproving(true)}
                >
                  {d.approval_pending ? 'Zatwierdź do faktury' : 'Zmień'}
                </button>
              )}
            </span>
            {d.net > 0 && (
              <span>
                {d.price_mode === 'gross' ? 'Разом з ПДВ' : 'Разом без ПДВ'}:{' '}
                <b className="text-foreground">{zl(d.net)}</b>
              </span>
            )}
          </div>
          {d.unassigned_minutes > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Poza fakturą zostało {formatMinutes(d.unassigned_minutes)}: tego klienta obsługuje więcej niż jedno biuro
              i nie wiadomo, dla którego była ta praca. Jeśli dla Twojego, dopisz ją w pozycjach.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {d.price_list
              ? 'Позиції з прайсу клієнта (вікно «Прайс і регулярний рахунок»). Клієнт бачить лише рахунок, не прайс.'
              : d.monthly_fee
                ? 'Сума з місячної оплати клієнта (Робочий час і рентабельність). Сталі позиції налаштуєте в «Налаштувати прайс клієнта».'
                : 'Клієнт ще не має прайсу: кількість – це кількість документів, впишіть ціну за документ або налаштуйте прайс клієнта.'}
            {missing > 0 && ` Доповніть ціну в позиціях без ціни (${missing}).`} Інші послуги додасте кнопкою «Додати
            позицію».
          </p>
          {approving && (
            <TimeApprovalDialog
              officeId={officeId}
              client={{ id: clientId }}
              month={d.month}
              onClose={() => setApproving(false)}
              onSaved={() => {
                setVersion(v => v + 1)
                onApproved?.()
              }}
            />
          )}
        </>
      )}
    </div>
  )
}
