'use client'

import { readActiveCompanyId, writeActiveCompanyId } from '@/lib/active-company'
import { TEST_PANELS } from '@/lib/demo/test-panels'
import { supportAccessConfirmed } from '@/lib/support-access-session'
import { writeViewMode } from '@/lib/view-mode'

/**
 * „Testowa firma” superadmina: jego własna firma demo z włączonymi wszystkimi modułami (POST /api/demo/enter).
 * To osobne konto demo, więc nie ma okna z powodem ani wpisu w dzienniku dostępu żadnej firmy.
 */
type Result = { opened: true } | { opened: false; own?: boolean; error?: string }

async function enter(payload: Record<string, unknown>): Promise<Result> {
  try {
    const r = await fetch('/api/demo/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: TEST_PANELS.firma.kind, ...payload }),
    })
    const j = await r.json().catch(() => ({}))
    if (r.ok && j.own) return { opened: false, own: true }
    if (!r.ok || !j.companyId || !j.demoUserId)
      return { opened: false, error: j.error ?? 'Nie udało się otworzyć testowego panelu. Spróbuj ponownie.' }
    writeActiveCompanyId(j.demoUserId, j.companyId)
    writeViewMode('client', j.demoUserId)
    try {
      // Superadmin zna program: bez okna „Pokażę Ci program krok po kroku?” (components/tour/tour-center.tsx)
      localStorage.setItem(`misk-tour-welcome:${j.demoUserId}`, 'test')
    } catch {
      /* prywatne okno: okno samouczka pokaże się raz */
    }
    window.location.href = '/client'
    return { opened: true }
  } catch {
    return { opened: false, error: 'Brak połączenia. Spróbuj ponownie.' }
  }
}

/** Pozycja „Testowa firma”: zawsze ją otwiera. */
export const openTestAccount = () => enter({})

/**
 * Z Panelu superadmina do „Trybu użytkownika”: gdy ostatnio wybrana jest własna firma albo firma z potwierdzonym
 * wejściem (12 h), otwiera się ona ({ own: true }); w innym razie testowa firma zamiast przypadkowej cudzej firmy.
 */
export async function openTestAccountUnlessOwn(userId: string): Promise<Result> {
  const companyId = readActiveCompanyId(userId)
  if (companyId && supportAccessConfirmed(companyId)) return { opened: false, own: true }
  return enter({ unlessMemberOf: companyId ?? '' })
}
