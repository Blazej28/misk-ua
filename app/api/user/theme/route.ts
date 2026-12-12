import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSelf } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

// GET - pobierz preferencję motywu użytkownika
export async function GET(request: NextRequest) {
  const __s = await requireSelf(new URL(request.url).searchParams.get('userId'))
  if (__s.error) return __s.error
  const { searchParams } = new URL(request.url)
  const userId = searchParams.get('userId')
  
  if (!userId) {
    return NextResponse.json({ error: 'Missing userId' }, { status: 400 })
  }
  
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('users')
    .select('theme_preference')
    .eq('id', userId)
    .single()
  
  if (error) {
    return NextResponse.json({ theme: 'light' })
  }
  
  return NextResponse.json({ theme: data?.theme_preference || 'light' })
}

// POST - zapisz preferencję motywu użytkownika
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __s = await requireSelf(__b?.userId)
  if (__s.error) return __s.error
  try {
    const { userId, theme } = await request.json()
    
    if (!userId || !theme) {
      return NextResponse.json({ error: 'Missing userId or theme' }, { status: 400 })
    }
    
    if (!['light', 'dark', 'system'].includes(theme)) {
      return NextResponse.json({ error: 'Invalid theme value' }, { status: 400 })
    }
    
    const supabase = createServiceRoleClient()
    
    const { error } = await supabase
      .from('users')
      .update({ theme_preference: theme })
      .eq('id', userId)
    
    if (error) {
      console.error('Error saving theme preference:', error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
    }
    
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error in POST /api/user/theme:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
