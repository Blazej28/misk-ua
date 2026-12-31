'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CloudOff } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { listOfflineItems, onOfflineChange, rememberOfflineCompany } from '@/lib/offline/queue'
import { flushOfflineQueue } from '@/lib/offline/sync'
import { useOnline } from '@/components/offline/use-online'

/** Raz dziennie odświeżamy kopię strony „Tryb offline” w pamięci urządzenia (mało danych, tylko pliki programu). */
const REFRESH_KEY = 'misk:offline-refreshed'

/**
 * Tryb offline w panelu: pasek „Brak internetu” z linkiem do trybu offline, zapamiętanie bieżącej firmy
 * i automatyczna wysyłka nagrań i zdjęć zapisanych bez internetu, gdy połączenie wróci.
 */
export function OfflineSync() {
  const { activeCompany, currentUser } = useApp()
  const userId = currentUser?.id ?? null
  const online = useOnline()
  const [waiting, setWaiting] = useState(0)

  useEffect(() => {
    if (activeCompany?.id) rememberOfflineCompany(String(activeCompany.id), activeCompany.name ?? null, userId)
  }, [activeCompany?.id, activeCompany?.name, userId])

  useEffect(() => {
    const count = () => void listOfflineItems(userId).then(l => setWaiting(l.length))
    count()
    return onOfflineChange(count)
  }, [userId])

  useEffect(() => {
    if (!online || !userId) return
    void flushOfflineQueue(userId).then(({ sent, failed }) => {
      if (sent) toast.success(`Wysłano rzeczy zapisane bez internetu: ${sent}`)
      if (failed) toast.error(`Nie udało się wysłać: ${failed}. Zobacz Tryb offline.`)
    })
    try {
      const last = Number(localStorage.getItem(REFRESH_KEY) || 0)
      if (Date.now() - last > 24 * 3600_000 && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'misk-offline-refresh' })
        localStorage.setItem(REFRESH_KEY, String(Date.now()))
      }
    } catch {
      /* bez service workera */
    }
  }, [online, userId])

  if (online && waiting === 0) return null
  return (
    <div
      className={`mb-2 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm ${online ? 'border-sky-200 bg-sky-50 text-sky-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}
    >
      <CloudOff className="h-4 w-4 shrink-0" />
      <span className="flex-1">
        {online
          ? `W tym urządzeniu czeka ${waiting} ${waiting === 1 ? 'rzecz zapisana' : 'rzeczy zapisanych'} bez internetu.`
          : 'Brak internetu. Możesz dalej nagrywać, robić zdjęcia dokumentów i zapisywać polecenia – wyślą się, gdy wróci zasięg.'}
      </span>
      <Link href="/offline" className="font-medium underline">
        Tryb offline
      </Link>
    </div>
  )
}
