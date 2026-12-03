import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { KSEF_GRANT_PESEL_FOR_UI } from '@/lib/ksef/grant-target-server'

export const dynamic = 'force-dynamic'

/**
 * GET → { pesel } – PESEL osoby, której firma nadaje ręcznie uprawnienia w KSeF (instrukcje w kreatorze KSeF).
 * Tylko dla zalogowanych, żeby PESEL nie leżał w publicznym kodzie strony.
 */
export async function GET() {
  const auth = await requireUser()
  if (auth.error) return auth.error
  return NextResponse.json({ pesel: KSEF_GRANT_PESEL_FOR_UI }, { headers: { 'Cache-Control': 'private, no-store' } })
}
