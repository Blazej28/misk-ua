import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { metaWabaSubscription } from '@/lib/whatsapp/meta'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

// Diagnostyka i naprawa subskrypcji webhooków Meta dla konta WhatsApp Business (tylko superadmin).
// GET – lista aplikacji subskrybujących WABA, POST – subskrybuje tę aplikację.
async function handle(request: NextRequest, method: 'GET' | 'POST') {
  const auth = await requireSuperAdminUser()
  if (auth.error) return auth.error
  const waba = request.nextUrl.searchParams.get('waba') || undefined
  try {
    const r = await metaWabaSubscription(method, waba)
    return NextResponse.json(r, { status: r.ok ? 200 : 502 })
  } catch (e) {
    return NextResponse.json({ ok: false, error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export function GET(request: NextRequest) {
  return handle(request, 'GET')
}

export function POST(request: NextRequest) {
  return handle(request, 'POST')
}
