'use client'

import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { T } from '@/lib/przechowalnia/texts'
import {
  CONDITIONS,
  RIMS,
  SEASONS,
  dotAgeYears,
  locationCode,
  type Condition,
  type Rims,
  type Season,
} from '@/lib/przechowalnia/core'
import { Field, selectCls, type LocationRow, type SetListRow } from './ui'

export interface SetFormValue {
  season: Season
  with_rims: boolean
  quantity: string
  brand: string
  model: string
  size: string
  dot: string
  tread_mm: string[]
  condition: Condition
  damages: string
  rims: Rims
  rims_info: string
  tpms: boolean
  tpms_info: string
  price_season: string
  notes: string
}

export const emptySet = (): SetFormValue => ({
  season: 'winter',
  with_rims: false,
  quantity: '4',
  brand: '',
  model: '',
  size: '',
  dot: '',
  tread_mm: ['', '', '', ''],
  condition: 'good',
  damages: '',
  rims: 'none',
  rims_info: '',
  tpms: false,
  tpms_info: '',
  price_season: '',
  notes: '',
})

export function setToForm(s: Record<string, unknown>): SetFormValue {
  const e = emptySet()
  const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))
  const tread = Array.isArray(s.tread_mm) ? (s.tread_mm as number[]).map(n => String(n).replace('.', ',')) : []
  const qty = Number(s.quantity ?? 4)
  return {
    ...e,
    season: (s.season as Season) ?? e.season,
    with_rims: !!s.with_rims,
    quantity: String(qty),
    brand: str(s.brand),
    model: str(s.model),
    size: str(s.size),
    dot: str(s.dot),
    tread_mm: Array.from({ length: qty }, (_, i) => tread[i] ?? ''),
    condition: (s.condition as Condition) ?? 'good',
    damages: str(s.damages),
    rims: (s.rims as Rims) ?? 'none',
    rims_info: str(s.rims_info),
    tpms: !!s.tpms,
    tpms_info: str(s.tpms_info),
    price_season: str(s.price_season),
    notes: str(s.notes),
  }
}

export function formToBody(v: SetFormValue) {
  return {
    ...v,
    tread_mm: v.tread_mm.filter(t => t.trim() !== ''),
    price_season: v.price_season === '' ? null : v.price_season,
  }
}

/** Pola opisu kompletu: sezon, opony, bieżnik każdej sztuki, stan, felgi, TPMS, cena. */
export function SetFields({
  v,
  onChange,
  threshold,
  withPrice = true,
}: {
  v: SetFormValue
  onChange: (v: SetFormValue) => void
  threshold?: number
  withPrice?: boolean
}) {
  const set = <K extends keyof SetFormValue>(k: K, val: SetFormValue[K]) => onChange({ ...v, [k]: val })
  const qty = Math.min(12, Math.max(1, Number(v.quantity) || 4))
  const tread = Array.from({ length: qty }, (_, i) => v.tread_mm[i] ?? '')
  const nums = tread.map(t => Number(t.replace(',', '.'))).filter(n => t(n))
  const min = nums.length ? Math.min(...nums) : null
  const age = dotAgeYears(v.dot)
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label={T.form.season}>
        <select className={selectCls} value={v.season} onChange={e => set('season', e.target.value as Season)}>
          {SEASONS.map(s => (
            <option key={s} value={s}>
              {T.season[s]}
            </option>
          ))}
        </select>
      </Field>
      <Field label={T.form.quantity}>
        <Input
          inputMode="numeric"
          value={v.quantity}
          onChange={e => {
            const n = Math.min(12, Math.max(1, Number(e.target.value) || 1))
            onChange({
              ...v,
              quantity: e.target.value,
              tread_mm: Array.from({ length: n }, (_, i) => v.tread_mm[i] ?? ''),
            })
          }}
        />
      </Field>
      <Field label={T.form.brand}>
        <Input value={v.brand} onChange={e => set('brand', e.target.value)} />
      </Field>
      <Field label={T.form.model}>
        <Input value={v.model} onChange={e => set('model', e.target.value)} />
      </Field>
      <Field label={T.form.size}>
        <Input placeholder={T.form.sizePh} value={v.size} onChange={e => set('size', e.target.value)} />
      </Field>
      <Field label={T.form.dot} hint={age !== null ? T.form.dotAge(age) : undefined}>
        <Input placeholder={T.form.dotPh} value={v.dot} onChange={e => set('dot', e.target.value)} />
      </Field>
      <div className="sm:col-span-2">
        <Field label={T.form.tread}>
          <div className="flex flex-wrap gap-2">
            {tread.map((t, i) => (
              <Input
                key={i}
                className="w-20"
                inputMode="decimal"
                placeholder={T.form.treadPh}
                value={t}
                onChange={e => {
                  const next = [...tread]
                  next[i] = e.target.value
                  set('tread_mm', next)
                }}
              />
            ))}
          </div>
        </Field>
        {threshold !== undefined && min !== null && min < threshold && (
          <p className="mt-1 text-xs text-red-600">{T.form.replaceWarn(threshold)}</p>
        )}
      </div>
      <Field label={T.form.condition}>
        <select className={selectCls} value={v.condition} onChange={e => set('condition', e.target.value as Condition)}>
          {CONDITIONS.map(c => (
            <option key={c} value={c}>
              {T.condition[c]}
            </option>
          ))}
        </select>
      </Field>
      <div className="sm:col-span-2 lg:col-span-3">
        <Field label={T.form.damages}>
          <Input value={v.damages} onChange={e => set('damages', e.target.value)} />
        </Field>
      </div>
      <Field label={T.form.rims}>
        <select
          className={selectCls}
          value={v.rims}
          onChange={e => onChange({ ...v, rims: e.target.value as Rims, with_rims: e.target.value !== 'none' })}
        >
          {RIMS.map(r => (
            <option key={r} value={r}>
              {T.rims[r]}
            </option>
          ))}
        </select>
      </Field>
      {v.rims !== 'none' && (
        <div className="sm:col-span-2">
          <Field label={T.form.rimsInfo}>
            <Input
              placeholder={T.form.rimsInfoPh}
              value={v.rims_info}
              onChange={e => set('rims_info', e.target.value)}
            />
          </Field>
        </div>
      )}
      <label className="flex items-center gap-2 self-end pb-2 text-sm">
        <input type="checkbox" checked={v.tpms} onChange={e => set('tpms', e.target.checked)} /> {T.form.tpms}
      </label>
      {v.tpms && (
        <div className="sm:col-span-2">
          <Field label={T.form.tpmsInfo}>
            <Input value={v.tpms_info} onChange={e => set('tpms_info', e.target.value)} />
          </Field>
        </div>
      )}
      {withPrice && (
        <Field label={T.form.price} hint={T.form.pricePh}>
          <Input inputMode="decimal" value={v.price_season} onChange={e => set('price_season', e.target.value)} />
        </Field>
      )}
      <div className="sm:col-span-2 lg:col-span-4">
        <Field label={T.form.notes}>
          <Textarea rows={2} value={v.notes} onChange={e => set('notes', e.target.value)} />
        </Field>
      </div>
    </div>
  )
}

function t(n: number) {
  return Number.isFinite(n) && n > 0
}

/** Wybór miejsca w magazynie: wolne miejsca na górze, zajęte wyłączone. */
export function LocationSelect({
  locations,
  sets,
  value,
  onChange,
  exceptSetId,
}: {
  locations: LocationRow[]
  sets: Pick<SetListRow, 'id' | 'location_id' | 'status'>[]
  value: string
  onChange: (id: string) => void
  exceptSetId?: string
}) {
  const used = new Map<string, number>()
  for (const s of sets)
    if (s.status === 'stored' && s.location_id && s.id !== exceptSetId)
      used.set(s.location_id, (used.get(s.location_id) ?? 0) + 1)
  const active = locations.filter(l => l.active)
  return (
    <select className={selectCls} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{T.form.pickPlace}</option>
      {active.map(l => {
        const full = (used.get(l.id) ?? 0) >= Math.max(1, l.capacity)
        return (
          <option key={l.id} value={l.id} disabled={full && l.id !== value}>
            {locationCode(l)}
            {l.capacity > 1 ? ` (${used.get(l.id) ?? 0}/${l.capacity})` : ''}
            {full ? ` – ${T.form.full}` : ''}
          </option>
        )
      })}
    </select>
  )
}
