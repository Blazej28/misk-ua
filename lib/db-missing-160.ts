import { NextResponse } from 'next/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isMissingTable } from '@/lib/db-missing'

/** Tabele z migracji 160 (noty, delegacje, protokoły przekazania, wartościowanie stanowisk) – komunikat, gdy jej jeszcze nie uruchomiono. */
export function migration160Error(err: { code?: string; message?: string } | null | undefined): NextResponse | null {
  if (!err) return null
  if (isMissingTable(err) || /column .* does not exist/i.test(err.message ?? ''))
    return NextResponse.json(
      {
        error:
          'Ta funkcja czeka na uruchomienie skryptu bazy 160-noty-delegacje-protokoly-staz.sql (Supabase → SQL Editor).',
        missing: true,
      },
      { status: 503 },
    )
  return NextResponse.json({ error: safeErrorText(err.message) }, { status: safeErrorStatus(err.message) })
}
