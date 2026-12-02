import { NextResponse } from 'next/server'
import { SESSION_COOKIE } from '@/lib/session'
import { PREVIEW_COOKIE } from '@/lib/auth/preview-as'

export async function POST() {
  const res = NextResponse.json({ success: true })
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  // Wylogowanie kończy też podgląd superadmina „jako użytkownik”
  res.cookies.set(PREVIEW_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  return res
}
