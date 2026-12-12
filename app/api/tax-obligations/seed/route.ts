import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

// POST /api/tax-obligations/seed - dodaj przykładowe zobowiązania podatkowe
export async function POST() {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()
    // Pobierz firmy
    const { data: companies } = await supabase
      .from('companies')
      .select('id, name')
      .limit(5)

    if (!companies || companies.length === 0) {
      return NextResponse.json({ error: 'Brak firm w bazie' }, { status: 400 })
    }

    const currentMonth = new Date().toISOString().slice(0, 7) // YYYY-MM
    const prevMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 7)

    const obligations = []

    for (const company of companies) {
      // Bieżący miesiąc - pending
      obligations.push(
        {
          company_id: company.id,
          month: currentMonth,
          tax_type: 'ZUS',
          amount: 1850.50 + Math.random() * 500,
          due_date: `${currentMonth}-20`,
          status: 'pending',
          paid_amount: 0,
        },
        {
          company_id: company.id,
          month: currentMonth,
          tax_type: 'VAT',
          amount: 2500.00 + Math.random() * 2000,
          due_date: `${currentMonth}-25`,
          status: 'pending',
          paid_amount: 0,
        },
        {
          company_id: company.id,
          month: currentMonth,
          tax_type: 'PIT',
          amount: 500.00 + Math.random() * 500,
          due_date: `${currentMonth}-20`,
          status: 'pending',
          paid_amount: 0,
        }
      )

      // Poprzedni miesiąc - overdue
      obligations.push({
        company_id: company.id,
        month: prevMonth,
        tax_type: 'ZUS',
        amount: 1850.50,
        due_date: `${prevMonth}-20`,
        status: 'overdue',
        paid_amount: 0,
      })
    }

    // Usuń istniejące i dodaj nowe
    await supabase.from('tax_obligations').delete().neq('id', '00000000-0000-0000-0000-000000000000')
    
    const { data, error } = await supabase
      .from('tax_obligations')
      .insert(obligations)
      .select()

    if (error) {
      console.error('[v0] Error seeding tax obligations:', error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
    }

    return NextResponse.json({ 
      success: true, 
      message: `Dodano ${obligations.length} zobowiązań dla ${companies.length} firm`,
      count: data?.length || obligations.length
    })
  } catch (error) {
    console.error('[v0] Seed error:', error)
    return NextResponse.json({ error: 'Błąd seedowania' }, { status: 500 })
  }
}
