import { NextResponse } from 'next/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isMissingTable } from '@/lib/db-missing'
import { UI } from './posting-texts'

/** Błąd bazy delegowań: brak tabeli (migracja 307 jeszcze nie uruchomiona) albo inny błąd. */
export function postingDbError(err: { code?: string; message?: string }) {
  if (isMissingTable(err) || /column .* does not exist/i.test(err.message ?? ''))
    return NextResponse.json({ error: UI.missingTable, missing: true }, { status: 503 })
  return NextResponse.json({ error: safeErrorText(err.message) }, { status: safeErrorStatus(err.message) })
}
