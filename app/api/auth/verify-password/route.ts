import { NextResponse } from 'next/server'

/**
 * Wyłączone (audyt bezpieczeństwa): publiczna „wyrocznia” bcrypt (hasło + hash → true/false),
 * nieużywana przez aplikację. Logowanie sprawdza hasło po stronie serwera w /api/auth/login.
 */
export async function POST() {
  return NextResponse.json({ error: 'Endpoint wyłączony' }, { status: 410 })
}
