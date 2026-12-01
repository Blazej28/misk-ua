import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { KsefImportedInvoice } from '@/lib/types'

/**
 * GET /api/ksef/invoices/[id]
 * 
 * Get full details of a stored KSeF invoice
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = createServiceRoleClient()
    
    // Get user session
    const user = await getRequestUser(supabase)
    if (!user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const { id } = await params

    // Get user's companies
    const { data: companyUsers } = await supabase
      .from('company_users')
      .select('company_id')
      .eq('user_id', user.id)

    if (!companyUsers || companyUsers.length === 0) {
      return NextResponse.json(
        { error: 'No company found for user' },
        { status: 403 }
      )
    }

    const companyIds = companyUsers.map(cu => cu.company_id)

    // Fetch invoice
    const { data: invoice, error } = await supabase
      .from('ksef_imported_invoices')
      .select('*')
      .eq('id', id)
      .in('company_id', companyIds)
      .single()

    if (error || !invoice) {
      return NextResponse.json(
        { error: 'Invoice not found' },
        { status: 404 }
      )
    }

    return NextResponse.json(invoice as KsefImportedInvoice)
  } catch (error) {
    console.error('[v0] Get invoice error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch invoice details' },
      { status: 500 }
    )
  }
}

/**
 * PUT /api/ksef/invoices/[id]
 * 
 * Update invoice notes, tags, or status
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = createServiceRoleClient()
    
    // Get user session
    const user = await getRequestUser(supabase)
    if (!user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const { id } = await params
    const updates = await request.json()

    // Get user's companies
    const { data: companyUsers } = await supabase
      .from('company_users')
      .select('company_id')
      .eq('user_id', user.id)

    if (!companyUsers || companyUsers.length === 0) {
      return NextResponse.json(
        { error: 'No company found for user' },
        { status: 403 }
      )
    }

    const companyIds = companyUsers.map(cu => cu.company_id)

    // Verify invoice belongs to user's company
    const { data: invoice, error: fetchError } = await supabase
      .from('ksef_imported_invoices')
      .select('id')
      .eq('id', id)
      .in('company_id', companyIds)
      .single()

    if (fetchError || !invoice) {
      return NextResponse.json(
        { error: 'Invoice not found' },
        { status: 404 }
      )
    }

    // Update the invoice
    const { data: updatedInvoice, error: updateError } = await supabase
      .from('ksef_imported_invoices')
      .update({
        ...updates,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single()

    if (updateError) {
      return NextResponse.json(
        { error: updateError.message },
        { status: 400 }
      )
    }

    return NextResponse.json(updatedInvoice as KsefImportedInvoice)
  } catch (error) {
    console.error('[v0] Update invoice error:', error)
    return NextResponse.json(
      { error: 'Failed to update invoice' },
      { status: 500 }
    )
  }
}

/**
 * DELETE /api/ksef/invoices/[id]
 * 
 * Delete an imported invoice
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = createServiceRoleClient()
    
    // Get user session
    const user = await getRequestUser(supabase)
    if (!user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const { id } = await params

    // Get user's companies
    const { data: companyUsers } = await supabase
      .from('company_users')
      .select('company_id')
      .eq('user_id', user.id)

    if (!companyUsers || companyUsers.length === 0) {
      return NextResponse.json(
        { error: 'No company found for user' },
        { status: 403 }
      )
    }

    const companyIds = companyUsers.map(cu => cu.company_id)

    // Faktura / paragon ze zdjęcia: usunięcie z Zakupów = to nie jest koszt firmy. Zdjęcie zostaje
    // w „Moje dokumenty” jako „inny dokument” (nie liczy się w kosztach i nie odczyta się ponownie).
    const { data: photo } = await supabase
      .from('ksef_imported_invoices')
      .select('document_id, origin')
      .eq('id', id)
      .in('company_id', companyIds)
      .maybeSingle()
    if (photo?.origin === 'photo' && photo.document_id) {
      await supabase.from('documents').update({ document_type: 'other', purchase_ai_error: 'Usunięto z Zakupów' }).eq('id', photo.document_id)
    }

    // Verify and delete invoice
    const { error } = await supabase
      .from('ksef_imported_invoices')
      .delete()
      .eq('id', id)
      .in('company_id', companyIds)

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 400 }
      )
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[v0] Delete invoice error:', error)
    return NextResponse.json(
      { error: 'Failed to delete invoice' },
      { status: 500 }
    )
  }
}
