import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSelf } from '@/lib/auth/company-access'
import { sanitizeShortcuts } from '@/lib/nav-shortcuts-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

// Skróty do ulubionych kart w górnym pasku (4 miejsca „+”), zapisane przy użytkowniku
export async function GET(request: NextRequest) {
  const userId = new URL(request.url).searchParams.get('userId')
  const s = await requireSelf(userId)
  if (s.error) return s.error
  const { data, error } = await createServiceRoleClient()
    .from('users')
    .select('nav_shortcuts')
    .eq('id', userId!)
    .single()
  if (error) return NextResponse.json({ shortcuts: null })
  return NextResponse.json({ shortcuts: data?.nav_shortcuts ? sanitizeShortcuts(data.nav_shortcuts) : null })
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const s = await requireSelf(body?.userId)
  if (s.error) return s.error
  const shortcuts = sanitizeShortcuts(body?.shortcuts)
  const { error } = await createServiceRoleClient()
    .from('users')
    .update({ nav_shortcuts: shortcuts })
    .eq('id', body.userId)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ shortcuts })
}
