import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireStaff, requireSuperAdminUser } from '@/lib/auth/company-access'

export type IntentType = 
  | 'ask_zus_due'
  | 'ask_vat_due' 
  | 'ask_pit_due'
  | 'ask_cit_due'
  | 'ask_ppe_due'
  | 'ask_all_taxes_due'
  | 'greeting'
  | 'help'
  | 'upload_document'

export interface IntentPattern {
  id: string
  intent_type: IntentType
  pattern: string
  pattern_type: 'exact' | 'contains' | 'starts_with' | 'ends_with' | 'regex'
  priority: number
  is_active: boolean
  description?: string
  created_at: string
  updated_at: string
  created_by?: string
}

// GET /api/intent-patterns - pobierz wszystkie wzorce
export async function GET(request: NextRequest) {
  const __u = await requireStaff()
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const intentType = searchParams.get('intentType')
    const activeOnly = searchParams.get('activeOnly') !== 'false'

    let query = supabase
      .from('intent_patterns')
      .select('*')
      .order('priority', { ascending: false })
      .order('created_at', { ascending: false })

    if (intentType) {
      query = query.eq('intent_type', intentType)
    }

    if (activeOnly) {
      query = query.eq('is_active', true)
    }

    const { data, error } = await query

    if (error) {
      console.error('[v0] Error fetching intent patterns:', error)
      return NextResponse.json(
        { success: false, error: 'Błąd pobierania wzorców' },
        { status: 500 }
      )
    }

    // Grupuj po intent_type
    const grouped = (data || []).reduce((acc: Record<string, IntentPattern[]>, pattern: IntentPattern) => {
      if (!acc[pattern.intent_type]) {
        acc[pattern.intent_type] = []
      }
      acc[pattern.intent_type].push(pattern)
      return acc
    }, {} as Record<string, IntentPattern[]>)

    return NextResponse.json({
      success: true,
      patterns: data,
      grouped,
      count: data?.length || 0
    })

  } catch (error) {
    console.error('[v0] Error in GET /api/intent-patterns:', error)
    return NextResponse.json(
      { success: false, error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}

// POST /api/intent-patterns - dodaj nowy wzorzec
export async function POST(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()
    const body = await request.json()
    const { intent_type, pattern, pattern_type, priority, description, created_by } = body

    if (!intent_type || !pattern) {
      return NextResponse.json(
        { success: false, error: 'Wymagane pola: intent_type, pattern' },
        { status: 400 }
      )
    }

    // Normalizuj wzorzec (lowercase, trim)
    const normalizedPattern = pattern.toLowerCase().trim()

    // Sprawdź czy wzorzec już istnieje
    const { data: existing } = await supabase
      .from('intent_patterns')
      .select('id')
      .eq('pattern', normalizedPattern)
      .eq('intent_type', intent_type)
      .single()

    if (existing) {
      return NextResponse.json(
        { success: false, error: 'Ten wzorzec już istnieje dla tej intencji' },
        { status: 409 }
      )
    }

    const { data, error } = await supabase
      .from('intent_patterns')
      .insert({
        intent_type,
        pattern: normalizedPattern,
        pattern_type: pattern_type || 'contains',
        priority: priority || 50,
        description,
        created_by,
        is_active: true
      })
      .select()
      .single()

    if (error) {
      console.error('[v0] Error creating intent pattern:', error)
      return NextResponse.json(
        { success: false, error: 'Błąd tworzenia wzorca' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      pattern: data,
      message: 'Wzorzec dodany pomyślnie'
    })

  } catch (error) {
    console.error('[v0] Error in POST /api/intent-patterns:', error)
    return NextResponse.json(
      { success: false, error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}

// PUT /api/intent-patterns - aktualizuj wzorzec
export async function PUT(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()
    const body = await request.json()
    const { id, ...updates } = body

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Wymagane pole: id' },
        { status: 400 }
      )
    }

    // Normalizuj wzorzec jeśli jest aktualizowany
    if (updates.pattern) {
      updates.pattern = updates.pattern.toLowerCase().trim()
    }

    updates.updated_at = new Date().toISOString()

    const { data, error } = await supabase
      .from('intent_patterns')
      .update(updates)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      console.error('[v0] Error updating intent pattern:', error)
      return NextResponse.json(
        { success: false, error: 'Błąd aktualizacji wzorca' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      pattern: data,
      message: 'Wzorzec zaktualizowany'
    })

  } catch (error) {
    console.error('[v0] Error in PUT /api/intent-patterns:', error)
    return NextResponse.json(
      { success: false, error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}

// DELETE /api/intent-patterns?id=xxx - usuń wzorzec
export async function DELETE(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Wymagane pole: id' },
        { status: 400 }
      )
    }

    const { error } = await supabase
      .from('intent_patterns')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('[v0] Error deleting intent pattern:', error)
      return NextResponse.json(
        { success: false, error: 'Błąd usuwania wzorca' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Wzorzec usunięty'
    })

  } catch (error) {
    console.error('[v0] Error in DELETE /api/intent-patterns:', error)
    return NextResponse.json(
      { success: false, error: 'Błąd serwera' },
      { status: 500 }
    )
  }
}
