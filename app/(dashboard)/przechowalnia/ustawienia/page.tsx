'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { COUNTRY } from '@/lib/przechowalnia/country'
import type { TireSettings } from '@/lib/przechowalnia/core'
import { Field, Page, TiresHeader, selectCls } from '@/components/przechowalnia/ui'

/** Ustawienia przechowalni: cena, VAT, okres, przypomnienia, progi bieżnika, rezerwacje, kanały, numeracja. */
export default function TireSettingsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [s, setS] = useState<TireSettings | null>(null)
  const [sms, setSms] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!companyId) return
    api<{ settings: TireSettings; sms_configured: boolean }>(`/api/przechowalnia/settings?company_id=${companyId}`)
      .then(r => (setS(r.settings), setSms(r.sms_configured)))
      .catch(e => toast.error((e as Error).message))
  }, [companyId])

  const save = async () => {
    setBusy(true)
    try {
      const r = await api<{ settings: TireSettings }>('/api/przechowalnia/settings', {
        method: 'PUT',
        body: JSON.stringify({ ...s, company_id: companyId }),
      })
      setS(r.settings)
      toast.success(T.saved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  const set = <K extends keyof TireSettings>(k: K, v: TireSettings[K]) => setS(p => (p ? { ...p, [k]: v } : p))
  return (
    <Page>
      <TiresHeader title={T.settings.title} />
      {!s ? (
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <Card>
          <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
            <Field label={T.settings.price}>
              <Input
                inputMode="decimal"
                value={String(s.price_season)}
                onChange={e => set('price_season', e.target.value as unknown as number)}
              />
            </Field>
            <Field label={T.settings.vat}>
              <select className={selectCls} value={s.vat_rate} onChange={e => set('vat_rate', e.target.value)}>
                {COUNTRY.vatRates.map(v => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={T.settings.months}>
              <Input
                inputMode="numeric"
                value={String(s.storage_months)}
                onChange={e => set('storage_months', e.target.value as unknown as number)}
              />
            </Field>
            <Field label={T.settings.endDays}>
              <Input
                inputMode="numeric"
                value={String(s.storage_end_days)}
                onChange={e => set('storage_end_days', e.target.value as unknown as number)}
              />
            </Field>
            <Field label={T.settings.spring}>
              <Input value={s.spring_reminder} onChange={e => set('spring_reminder', e.target.value)} />
            </Field>
            <Field label={T.settings.autumn}>
              <Input value={s.autumn_reminder} onChange={e => set('autumn_reminder', e.target.value)} />
            </Field>
            <Field label={T.settings.minSummer} hint={T.settings.legalNote(COUNTRY.legalMinTread)}>
              <Input
                inputMode="decimal"
                value={String(s.min_tread_summer)}
                onChange={e => set('min_tread_summer', e.target.value as unknown as number)}
              />
            </Field>
            <Field label={T.settings.minWinter}>
              <Input
                inputMode="decimal"
                value={String(s.min_tread_winter)}
                onChange={e => set('min_tread_winter', e.target.value as unknown as number)}
              />
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={s.booking_enabled}
                onChange={e => set('booking_enabled', e.target.checked)}
              />{' '}
              {T.settings.booking}
            </label>
            {s.booking_enabled && (
              <div className="grid gap-3 sm:col-span-2 sm:grid-cols-4">
                <Field label={T.settings.hoursFrom}>
                  <Input
                    type="time"
                    value={s.booking_hours.from}
                    onChange={e => set('booking_hours', { ...s.booking_hours, from: e.target.value })}
                  />
                </Field>
                <Field label={T.settings.hoursTo}>
                  <Input
                    type="time"
                    value={s.booking_hours.to}
                    onChange={e => set('booking_hours', { ...s.booking_hours, to: e.target.value })}
                  />
                </Field>
                <Field label={T.settings.slot}>
                  <select
                    className={selectCls}
                    value={s.booking_hours.slot}
                    onChange={e => set('booking_hours', { ...s.booking_hours, slot: Number(e.target.value) })}
                  >
                    {[15, 20, 30, 45, 60, 90, 120].map(m => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={T.settings.days}>
                  <div className="flex flex-wrap gap-1">
                    {[1, 2, 3, 4, 5, 6, 0].map(d => (
                      <label key={d} className="flex items-center gap-0.5 text-xs">
                        <input
                          type="checkbox"
                          checked={s.booking_hours.days.includes(d)}
                          onChange={e =>
                            set('booking_hours', {
                              ...s.booking_hours,
                              days: e.target.checked
                                ? [...s.booking_hours.days, d]
                                : s.booking_hours.days.filter(x => x !== d),
                            })
                          }
                        />
                        {T.weekdays[d]}
                      </label>
                    ))}
                  </div>
                </Field>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={s.auto_email} onChange={e => set('auto_email', e.target.checked)} />{' '}
              {T.settings.autoEmail}
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={s.auto_sms} onChange={e => set('auto_sms', e.target.checked)} />{' '}
              {T.settings.autoSms}
            </label>
            {!sms && <p className="text-xs text-amber-700 sm:col-span-2">{T.settings.smsMissing}</p>}
            <p className="text-xs text-muted-foreground sm:col-span-2">{T.settings.whatsappNote}</p>
            <Field label={T.settings.prefix}>
              <Input value={s.number_prefix} onChange={e => set('number_prefix', e.target.value.toUpperCase())} />
            </Field>
            <div className="sm:col-span-2">
              <Button onClick={save} disabled={busy}>
                {T.save}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </Page>
  )
}
