'use client'

import { use, useCallback, useEffect, useState } from 'react'
import { CalendarClock, CheckCircle2, Loader2 } from 'lucide-react'
import { T, fmtDayLong, fmtSlot } from '@/lib/bookings/texts'
import { localTime } from '@/lib/bookings/core'

interface View {
  company: { name: string; phone: string | null; email: string | null; address: string } | null
  customer: string | null
  service: string | null
  appointment: { starts_at: string; status: 'confirmed' | 'done' | 'cancelled' | 'no_show' } | null
  offer: { status: string; slots: { start: string }[]; expired: boolean } | null
  can_change: boolean
  cancel_until_hours: number
  days: string[]
  day_slots: { start: string }[]
}

const btn = 'rounded-md border px-3 py-2 text-sm hover:bg-slate-100 disabled:opacity-50'
const primary =
  'rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50'

/** Strona klienta (link z SMS/WhatsAppa/e-maila, bez logowania): wybór terminu, zmiana, odwołanie wizyty. */
export default function ClientVisitPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [v, setV] = useState<View | null | false>(null)
  const [day, setDay] = useState('')
  const [changing, setChanging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')

  const load = useCallback(
    (d?: string) => {
      fetch(`/api/public/wizyty/${token}${d ? `?date=${d}` : ''}`)
        .then(r => (r.ok ? r.json() : false))
        .then(setV)
        .catch(() => setV(false))
    },
    [token],
  )
  useEffect(() => load(), [load])

  const act = async (body: Record<string, unknown>, okText: string) => {
    setBusy(true)
    setErr('')
    const r = await fetch(`/api/public/wizyty/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const j = (await r.json().catch(() => ({}))) as { error?: string; starts_at?: string }
    setBusy(false)
    if (!r.ok) {
      setErr(j.error ?? 'Error')
      load(day || undefined)
      return
    }
    setDone(j.starts_at ? `${okText}: ${fmtSlot(j.starts_at)}` : okText)
    setChanging(false)
    setDay('')
    load()
  }

  if (v === null)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )
  if (v === false) return <p className="p-8 text-center text-slate-600">{T.public.notFound}</p>

  const book = (start: string) =>
    act(v.appointment ? { action: 'move', start } : { action: 'book', start }, T.public.booked)
  const showPicker = (!v.appointment && v.offer?.status === 'open' && !v.offer.expired) || changing

  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-8 text-slate-900">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <CalendarClock className="h-5 w-5" /> {v.appointment ? T.public.title : T.public.offerTitle}
        </h1>
        {v.company && <p className="text-sm text-slate-600">{v.company.name}</p>}
        {v.service && <p className="text-sm">{v.service}</p>}
      </header>

      {done && (
        <p className="flex items-center gap-2 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4" /> {done}
        </p>
      )}
      {err && <p className="rounded-md bg-red-50 p-3 text-sm text-red-800">{err}</p>}

      {v.appointment && (
        <section className="space-y-3 rounded-lg border p-4">
          <p className="text-sm text-slate-600">{T.public.yourVisit}</p>
          <p className="text-lg font-semibold">{fmtSlot(v.appointment.starts_at)}</p>
          <p className="text-sm">
            {T.public.statusLabel}: {T.status[v.appointment.status]}
          </p>
          {v.appointment.status === 'confirmed' &&
            (v.can_change ? (
              <div className="flex flex-wrap gap-2">
                <button className={btn} disabled={busy} onClick={() => setChanging(c => !c)}>
                  {T.public.change}
                </button>
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() =>
                    window.confirm(T.public.cancelConfirm) && act({ action: 'cancel' }, T.public.cancelled)
                  }
                >
                  {T.public.cancelVisit}
                </button>
              </div>
            ) : (
              <p className="text-sm text-slate-600">{T.public.tooLate(v.cancel_until_hours)}</p>
            ))}
        </section>
      )}

      {!v.appointment && v.offer && (v.offer.status !== 'open' || v.offer.expired) && (
        <p className="text-sm text-slate-600">{T.public.closed}</p>
      )}

      {showPicker && (
        <section className="space-y-4">
          {!v.appointment && v.offer && v.offer.slots.length > 0 && (
            <div className="space-y-2">
              {v.offer.slots.map(s => (
                <button
                  key={s.start}
                  className={`${btn} block w-full text-left`}
                  disabled={busy}
                  onClick={() => book(s.start)}
                >
                  <span className="font-medium">{fmtSlot(s.start)}</span> — {T.public.choose}
                </button>
              ))}
            </div>
          )}
          <div className="space-y-2">
            <p className="text-sm font-medium">{v.appointment ? T.public.pickDay : T.public.otherDay}</p>
            <div className="flex flex-wrap gap-1.5">
              {v.days.map(d => (
                <button
                  key={d}
                  className={`rounded-md border px-2 py-1 text-xs capitalize ${day === d ? 'bg-slate-900 text-white' : 'hover:bg-slate-100'}`}
                  onClick={() => {
                    setDay(d)
                    load(d)
                  }}
                >
                  {fmtDayLong(d)}
                </button>
              ))}
            </div>
            {day && (
              <div className="flex flex-wrap gap-1.5">
                {v.day_slots.length ? (
                  v.day_slots.map(s => (
                    <button key={s.start} className={primary} disabled={busy} onClick={() => book(s.start)}>
                      {localTime(s.start)}
                    </button>
                  ))
                ) : (
                  <p className="text-sm text-slate-600">{T.public.noSlots}</p>
                )}
              </div>
            )}
          </div>
          {!v.appointment && (
            <button
              className="text-sm text-slate-600 underline"
              disabled={busy}
              onClick={() => act({ action: 'decline' }, T.public.declined)}
            >
              {T.public.decline}
            </button>
          )}
        </section>
      )}

      {v.company && (v.company.phone || v.company.email || v.company.address) && (
        <footer className="space-y-0.5 border-t pt-4 text-sm text-slate-600">
          <p className="font-medium">{T.public.contact}</p>
          {v.company.phone && (
            <p>
              <a href={`tel:${v.company.phone}`}>{v.company.phone}</a>
            </p>
          )}
          {v.company.email && <p>{v.company.email}</p>}
          {v.company.address && <p>{v.company.address}</p>}
        </footer>
      )}
    </main>
  )
}
