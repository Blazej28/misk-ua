import { createServiceRoleClient } from '@/lib/supabase/server'
import { TaxType, TaxObligation, TaxObligationStatus, TAX_TYPE_LABELS } from '@/lib/types'

interface CompanyTaxSummary {
  company_id: string
  company_name: string
  obligations: TaxObligation[]
  total_amount: number
  total_paid: number
  total_pending: number
}

interface UnpaidTaxObligationsResult {
  success: boolean
  error?: string
  companies: CompanyTaxSummary[]
  total_amount: number
  total_paid: number
  total_pending: number
  formatted_response: string
}

/**
 * Pobiera nieopłacone zobowiązania podatkowe dla użytkownika.
 * Główna funkcja do obsługi pytań o podatki przez WhatsApp.
 * 
 * @param userId - ID użytkownika
 * @param taxType - Typ podatku (opcjonalny, jeśli null pobiera wszystkie)
 * @param companyId - ID firmy (opcjonalny, jeśli null pobiera dla wszystkich firm użytkownika)
 * @param month - Miesiąc w formacie YYYY-MM (opcjonalny, domyślnie bieżący)
 */
export async function getUnpaidTaxObligations(
  userId: string,
  taxType?: TaxType | null,
  companyId?: string | null,
  month?: string | null
): Promise<UnpaidTaxObligationsResult> {
  const supabase = createServiceRoleClient()
  
  try {
    // 1. Pobierz firmy użytkownika
    const { data: companyUsers, error: cuError } = await supabase
      .from('company_users')
      .select('company_id')
      .eq('user_id', userId)
    
    if (cuError) {
      console.error('[v0] Error fetching user companies:', cuError)
      return {
        success: false,
        error: 'Nie udało się pobrać firm użytkownika',
        companies: [],
        total_amount: 0,
        total_paid: 0,
        total_pending: 0,
        formatted_response: 'Przepraszam, wystąpił błąd. Spróbuj ponownie.'
      }
    }
    
    if (!companyUsers || companyUsers.length === 0) {
      return {
        success: true,
        error: undefined,
        companies: [],
        total_amount: 0,
        total_paid: 0,
        total_pending: 0,
        formatted_response: 'Nie znaleziono firm przypisanych do Twojego konta.'
      }
    }
    
    // Filtruj po konkretnej firmie jeśli podano
    let companyIds = companyUsers.map(cu => cu.company_id)
    if (companyId) {
      companyIds = companyIds.filter(id => id === companyId)
      if (companyIds.length === 0) {
        return {
          success: false,
          error: 'Nie masz dostępu do tej firmy',
          companies: [],
          total_amount: 0,
          total_paid: 0,
          total_pending: 0,
          formatted_response: 'Nie masz dostępu do tej firmy.'
        }
      }
    }
    
    // 2. Pobierz nazwy firm
    const { data: companies, error: cError } = await supabase
      .from('companies')
      .select('id, name')
      .in('id', companyIds)
    
    if (cError) {
      console.error('[v0] Error fetching companies:', cError)
    }
    
    const companyNames = new Map(companies?.map(c => [c.id, c.name]) || [])
    
    // 3. Przygotuj zapytanie o zobowiązania
    // Dla ZUS pobieramy zarówno ZUS jak i ZUS_SPOLKA
    let taxTypes: TaxType[] | null = null
    if (taxType) {
      if (taxType === 'ZUS') {
        taxTypes = ['ZUS', 'ZUS_SPOLKA']
      } else {
        taxTypes = [taxType]
      }
    }
    
    // Określ miesiąc
    const targetMonth = month || getCurrentMonth()
    
    // 4. Pobierz zobowiązania z bazy
    let query = supabase
      .from('tax_obligations')
      .select('*')
      .in('company_id', companyIds)
      .not('sent_at', 'is', null)
      .in('status', ['pending', 'overdue', 'partially_paid'] as TaxObligationStatus[])
    
    // Bez podanego miesiąca: wszystko nieopłacone do bieżącego miesiąca włącznie,
    // bo zaległość z poprzedniego miesiąca (np. VAT za październik płatny 25.11) też jest do zapłaty.
    query = month ? query.eq('month', targetMonth) : query.lte('month', targetMonth)
    if (taxTypes) {
      query = query.in('tax_type', taxTypes)
    }
    
    const { data: obligations, error: obError } = await query.order('due_date', { ascending: true })
    
    if (obError) {
      console.error('[v0] Error fetching tax obligations:', obError)
      return {
        success: false,
        error: 'Nie udało się pobrać zobowiązań podatkowych',
        companies: [],
        total_amount: 0,
        total_paid: 0,
        total_pending: 0,
        formatted_response: 'Przepraszam, wystąpił błąd podczas pobierania danych. Spróbuj ponownie.'
      }
    }
    
    // 5. Grupuj po firmach
    const companySummaries: CompanyTaxSummary[] = []
    let totalAmount = 0
    let totalPaid = 0
    let totalPending = 0
    
    for (const cId of companyIds) {
      const companyObligations = (obligations || []).filter(o => o.company_id === cId)
      const companyTotal = companyObligations.reduce((sum, o) => sum + (o.amount || 0), 0)
      const companyPaid = companyObligations.reduce((sum, o) => sum + (o.paid_amount || 0), 0)
      const companyPending = companyTotal - companyPaid
      
      if (companyObligations.length > 0 || !companyId) {
        companySummaries.push({
          company_id: cId,
          company_name: companyNames.get(cId) || 'Nieznana firma',
          obligations: companyObligations as TaxObligation[],
          total_amount: companyTotal,
          total_paid: companyPaid,
          total_pending: companyPending
        })
      }
      
      totalAmount += companyTotal
      totalPaid += companyPaid
      totalPending += companyPending
    }
    
    // 6. Sformatuj odpowiedź dla WhatsApp
    const formattedResponse = formatTaxResponse(
      companySummaries, 
      taxType, 
      totalPending,
      targetMonth,
      !month
    )
    
    return {
      success: true,
      companies: companySummaries,
      total_amount: totalAmount,
      total_paid: totalPaid,
      total_pending: totalPending,
      formatted_response: formattedResponse
    }
    
  } catch (error) {
    console.error('[v0] Exception in getUnpaidTaxObligations:', error)
    return {
      success: false,
      error: 'Wewnętrzny błąd serwera',
      companies: [],
      total_amount: 0,
      total_paid: 0,
      total_pending: 0,
      formatted_response: 'Przepraszam, wystąpił błąd. Spróbuj ponownie później.'
    }
  }
}

/**
 * Zwraca bieżący miesiąc w formacie YYYY-MM
 */
function getCurrentMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Formatuje odpowiedź o podatkach dla WhatsApp
 */
function formatTaxResponse(
  companies: CompanyTaxSummary[],
  taxType: TaxType | null | undefined,
  totalPending: number,
  month: string,
  allUpToMonth = false
): string {
  // Brak zobowiązań
  if (companies.length === 0 || companies.every(c => c.obligations.length === 0)) {
    const taxName = taxType ? TAX_TYPE_LABELS[taxType] : 'podatkow'
    return allUpToMonth
      ? `Nie masz nieopłaconych ${taxName} (stan na ${new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })}, wg rozliczeń przekazanych przez księgową).`
      : `Nie masz zaległych ${taxName} do zapłaty za ${formatMonthName(month)}.`
  }
  
  let response = ''
  
  // Jedna firma
  if (companies.length === 1) {
    const company = companies[0]
    response = `${company.company_name}:\n`
    
    for (const ob of company.obligations) {
      const dueDate = ob.due_date ? formatDate(ob.due_date) : '-'
      const pending = ob.amount - (ob.paid_amount || 0)
      const statusSuffix = ob.status === 'overdue' ? ' (PO TERMINIE!)' : ''
      response += `- ${TAX_TYPE_LABELS[ob.tax_type]}${periodLabel(ob.month)}: ${formatAmount(pending)} zl (termin: ${dueDate})${statusSuffix}\n`
    }
    
    if (company.obligations.length > 1) {
      response += `\nRAZEM: ${formatAmount(company.total_pending)} zl`
    }
  } 
  // Wiele firm
  else {
    for (const company of companies) {
      if (company.obligations.length === 0) continue
      
      response += `${company.company_name}:\n`
      
      for (const ob of company.obligations) {
        const dueDate = ob.due_date ? formatDate(ob.due_date) : '-'
        const pending = ob.amount - (ob.paid_amount || 0)
        const statusSuffix = ob.status === 'overdue' ? ' (!)' : ''
        response += `- ${TAX_TYPE_LABELS[ob.tax_type]}${periodLabel(ob.month)}: ${formatAmount(pending)} zl (${dueDate})${statusSuffix}\n`
      }
      
      response += '\n'
    }
    
    response += `SUMA: ${formatAmount(totalPending)} zl`
  }
  
  return response.trim()
}

/** „ za 10.2026” przy pozycji (od kiedy lista obejmuje też wcześniejsze miesiące) */
function periodLabel(month: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})/.exec(month ?? '')
  return m ? ` za ${m[2]}.${m[1]}` : ''
}

/**
 * Formatuje kwotę do polskiego formatu
 */
function formatAmount(amount: number): string {
  return amount.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/**
 * Formatuje datę do polskiego formatu
 */
function formatDate(dateStr: string): string {
  try {
    const date = new Date(dateStr)
    return date.toLocaleDateString('pl-PL')
  } catch {
    return dateStr
  }
}

/**
 * Formatuje nazwę miesiąca
 */
function formatMonthName(month: string): string {
  const [year, monthNum] = month.split('-')
  const monthNames = [
    'styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec',
    'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'
  ]
  const monthIndex = parseInt(monthNum) - 1
  return `${monthNames[monthIndex] || monthNum} ${year}`
}

/**
 * Pobiera użytkownika po numerze telefonu
 */
export async function getUserByPhone(phone: string): Promise<{
  id: string
  name: string
  email: string
  companies: { id: string; name: string }[]
} | null> {
  const supabase = createServiceRoleClient()
  
  // Normalizuj numer telefonu
  const normalizedPhone = phone.startsWith('+') ? phone : `+${phone}`
  const phoneWithoutPlus = phone.replace('+', '')
  
  // Znajdź użytkownika
  const { data: user, error: userError } = await supabase
    .from('users')
    .select('id, name, email, phone')
    .or(`phone.eq.${normalizedPhone},phone.eq.${phoneWithoutPlus}`)
    .single()
  
  if (userError || !user) {
    return null
  }
  
  // Pobierz firmy użytkownika
  const { data: companyUsers } = await supabase
    .from('company_users')
    .select('company_id')
    .eq('user_id', user.id)
  
  if (!companyUsers || companyUsers.length === 0) {
    return { ...user, companies: [] }
  }
  
  // Pobierz nazwy firm
  const companyIds = companyUsers.map(cu => cu.company_id)
  const { data: companies } = await supabase
    .from('companies')
    .select('id, name')
    .in('id', companyIds)
  
  return {
    ...user,
    companies: companies || []
  }
}
