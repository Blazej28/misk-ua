'use client'

import { use, useCallback, useEffect, useState } from 'react'
import { CheckCircle2, CircleDot, Loader2 } from 'lucide-react'
import { T } from '@/lib/przechowalnia/texts'
import { fmtDate, fmtDateTime } from '@/lib/przechowalnia/country'
import type { Season } from '@/lib/przechowalnia/core'

interface View {
  company: { name: string; phone: string | null; email: string | null; address: string } | null
  customer: { name: string }
  sets: {
    number: string
    season: Season
    size: string | null
    brand: string | null
    quantity: number
    storage_until: string | null
    needs_replacement: boolean
  }[]
  appointments: { id: string; starts_at: string; status: 'requested' | 'confirmed' }[]
  booking_enabled: boolean
  days: string[]
  slots: string[]
  plates: string[]
}

/** Strona dla klienta przechowalni (link z wiadomości, bez logowania): komplety, wizyty, rezerwacja terminu. */
export default function ClientTiresPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [v, setV] = useState<View | null | false>(null)
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const [plate, setPlate] = useState('')
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    (d?: string) => {
      fetch(`/api/public/przechowalnia/${token}${d ? `?date=${d}` : ''}`)
        .then(r => (r.ok ? r.json() : false))
        .then((x: View | false) => {
          setV(x)
          if (x && !plate && x.plates[0]) setPlate(x.plates[0])
        })
        .catch(() => setV(false))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [token],
  )
  useEffect(() => load(), [load])

  const book = async () => {
    setBusy(true)
    setErr('')
    const r = await fetch(`/api/public/przechowalnia/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: day, time, plate, notes }),
    })
    const j = (await r.json().catch(() => ({}))) as { error?: string }
    setBusy(false)
    if (!r.ok) {
      setErr(j.error ?? 'Error')
      load(day)
      return
    }
    setSent(true)
    load()
  }

  if (v === null) return <Loader2 className="mx-auto mt-16 h-6 w-6 animate-spin text-slate-400" />
  if (v === false) return <p className="mx-auto mt-16 max-w-md p-6 text-center text-slate-600">{T.public.notFound}</p>

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-xl space-y-5">
        <div className="flex items-center gap-2">
          <CircleDot className="h-6 w-6 text-teal-700" />
          <div>
            <p className="text-lg font-semibold">{v.company?.name ?? T.public.title}</p>
            <p className="text-xs text-slate-500">{T.public.title}</p>
          </div>
        </div>
        <p>{T.public.hello(v.customer.name)}</p>

        <section className="rounded-lg border bg-white p-4">
          <h2 className="mb-2 font-semibold">{T.public.yourSets}</h2>
          {v.sets.length === 0 && <p className="text-sm text-slate-500">{T.public.noSets}</p>}
          {v.sets.map(s => (
            <div key={s.number} className="border-t py-2 text-sm first:border-0">
              <p className="font-mono font-semibold">{s.number}</p>
              <p>
                {[`${s.quantity} ${T.print.pieces}`, T.season[s.season], s.brand, s.size].filter(Boolean).join(' · ')}
              </p>
              {s.storage_until && (
                <p className="text-xs text-slate-500">
                  {T.form.storageUntil}: {fmtDate(s.storage_until)}
                </p>
              )}
              {s.needs_replacement && <p className="text-xs text-red-600">{T.sets.replace}</p>}
            </div>
          ))}
        </section>

        {v.appointments.length > 0 && (
          <section className="rounded-lg border bg-white p-4">
            <h2 className="mb-2 font-semibold">{T.public.yourVisits}</h2>
            {v.appointments.map(a => (
              <p key={a.id} className="text-sm">
                {fmtDateTime(a.starts_at)} – {T.apptStatus[a.status]}
              </p>
            ))}
          </section>
        )}

        <section className="space-y-3 rounded-lg border bg-white p-4">
          <h2 className="font-semibold">{T.public.book}</h2>
          {sent ? (
            <p className="flex items-center gap-2 text-sm text-teal-800">
              <CheckCircle2 className="h-5 w-5" /> {T.public.sent}
            </p>
          ) : !v.booking_enabled ? (
            <p className="text-sm text-slate-600">{T.public.bookingOff}</p>
          ) : (
            <>
              <p className="text-sm font-medium">{T.public.pickDay}</p>
              <div className="flex flex-wrap gap-1.5">
                {v.days.map(d => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => (setDay(d), setTime(''), load(d))}
                    className={`rounded-md border px-2 py-1 text-sm ${day === d ? 'border-teal-700 bg-teal-700 text-white' : 'bg-white'}`}
                  >
                    {T.weekdays[new Date(`${d}T12:00:00Z`).getUTCDay()]} {fmtDate(d)}
                  </button>
                ))}
              </div>
              {day && (
                <>
                  <p className="text-sm font-medium">{T.public.pickTime}</p>
                  {v.slots.length === 0 ? (
                    <p className="text-sm text-slate-500">{T.public.noSlots}</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {v.slots.map(t => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setTime(t)}
                          className={`rounded-md border px-2 py-1 text-sm ${time === t ? 'border-teal-700 bg-teal-700 text-white' : 'bg-white'}`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {time && (
                <div className="space-y-2">
                  <label className="block text-sm">
                    {T.public.plate}
                    <input
                      className="mt-1 h-9 w-full rounded-md border px-2"
                      value={plate}
                      onChange={e => setPlate(e.target.value.toUpperCase())}
                    />
                  </label>
                  <label className="block text-sm">
                    {T.public.notes}
                    <input
                      className="mt-1 h-9 w-full rounded-md border px-2"
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={book}
                    className="h-10 w-full rounded-md bg-teal-700 font-medium text-white disabled:opacity-50"
                  >
                    {T.public.submit}
                  </button>
                </div>
              )}
              {err && <p className="text-sm text-red-600">{err}</p>}
            </>
          )}
        </section>

        {v.company && (
          <section className="text-sm text-slate-600">
            <p className="font-medium">{T.public.contact}</p>
            <p>{[v.company.phone, v.company.email, v.company.address].filter(Boolean).join(' · ')}</p>
          </section>
        )}
      </div>
    </div>
  )
}
