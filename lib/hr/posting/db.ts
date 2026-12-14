import { NextResponse } from 'next/server'
import { isMissingTable } from '@/lib/db-missing'
import { UI } from './posting-texts'

/** Błąd bazy delegowań: brak tabeli (migracja 307 jeszcze nie uruchomiona) albo inny błąd. */
export function postingDbError(err: { code?: string; message?: string }) {
  if (isMissingTable(err) || /column .* does not exist/i.test(err.message ?? ''))
    return NextResponse.json({ error: UI.missingTable, missing: true }, { status: 503 })
  return NextResponse.json({ error: err.message }, { status: 500 })
}
