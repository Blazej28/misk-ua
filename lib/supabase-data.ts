// Tylko serwer (wywoływane z tras API po sprawdzeniu superadministratora).
// Bez 'use server': ta dyrektywa robiła z każdej funkcji publiczną akcję serwera bez logowania.

import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhone } from '@/lib/phone'
import type { User, Company, CompanyUser, CompanyUserRole, UserRole } from '@/lib/types'

// ==================== USERS ====================

export interface UserWithCompanies extends User {
  companies: Array<{
    id: string
    name: string
    role: CompanyUserRole
  }>
}

export async function getAllUsers(): Promise<{ success: boolean; users: User[]; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('users')
    // Role w firmach (company_users), żeby superadmin widział np. „Kadry” zamiast roli konta
    .select('*, company_users(role)')
    .order('created_at', { ascending: false })
  
  if (error) {
    console.error('[supabase-data] Error fetching users:', error)
    return { success: false, users: [], error: error.message }
  }
  
  // Hash hasła nigdy nie wychodzi do przeglądarki (także w panelu administratora)
  const users = (data || []).map(({ password_hash: _ph, ...u }: Record<string, unknown>) => u) as unknown as User[]
  return { success: true, users }
}

export async function getUserById(userId: string): Promise<{ success: boolean; user: User | null; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('id', userId)
    .single()
  
  if (error) {
    console.error('[supabase-data] Error fetching user:', error)
    return { success: false, user: null, error: error.message }
  }
  
  return { success: true, user: data }
}

export async function getUserByEmail(email: string): Promise<{ success: boolean; user: User | null; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('email', email)
    .single()
  
  if (error && error.code !== 'PGRST116') { // PGRST116 = no rows returned
    console.error('[supabase-data] Error fetching user by email:', error)
    return { success: false, user: null, error: error.message }
  }
  
  return { success: true, user: data || null }
}

export async function createUser(user: Partial<User> & { password_hash?: string }): Promise<{ success: boolean; user: User | null; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const id = user.id || `user-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
  
  const { data, error } = await supabase
    .from('users')
    .insert({
      id,
      email: user.email,
      name: user.name,
      role: user.role || 'client',
      phone: normalizePhone(user.phone) ?? (user.phone || null),
      avatar_url: user.avatar_url || null,
      password_hash: user.password_hash || null,
      referral_code: user.referral_code || null,
      referred_by_code: user.referred_by_code || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .select()
    .single()
  
  if (error) {
    console.error('[supabase-data] Error creating user:', error)
    return { success: false, user: null, error: error.message }
  }
  
  return { success: true, user: data }
}

export async function updateUser(userId: string, updates: Partial<User>): Promise<{ success: boolean; user: User | null; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('users')
    .update({
      ...updates,
      ...('phone' in updates ? { phone: normalizePhone(updates.phone) ?? (updates.phone || null) } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId)
    .select()
    .single()
  
  if (error) {
    console.error('[supabase-data] Error updating user:', error)
    return { success: false, user: null, error: error.message }
  }
  
  return { success: true, user: data }
}

export async function deleteUser(userId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = createServiceRoleClient()
  
  // First delete related records
  await supabase.from('company_users').delete().eq('user_id', userId)
  await supabase.from('user_accountants').delete().eq('user_id', userId)
  await supabase.from('user_accountants').delete().eq('accountant_id', userId)
  
  const { error } = await supabase
    .from('users')
    .delete()
    .eq('id', userId)
  
  if (error) {
    console.error('[supabase-data] Error deleting user:', error)
    return { success: false, error: error.message }
  }
  
  return { success: true }
}

export async function getAccountants(): Promise<{ success: boolean; accountants: User[]; error?: string }> {
  const supabase = createServiceRoleClient()
  
  // Księgowa to nie tylko osoba z globalną rolą „accountant”. Ktoś, kto przyjął
  // zaproszenie do firmy jako księgowa, ma rolę accountant w company_users,
  // a w users zostaje np. client albo company_owner – też musi być na liście.
  const { data: assigned, error: assignedError } = await supabase
    .from('company_users')
    .select('user_id, companies!inner(deleted_at)')
    .eq('role', 'accountant')
    .is('companies.deleted_at', null)
  
  if (assignedError) {
    console.error('[supabase-data] Error fetching company accountants:', assignedError)
  }
  
  const assignedIds = Array.from(new Set((assigned || []).map((r: { user_id: string }) => r.user_id)))
  
  let query = supabase.from('users').select('*')
  query = assignedIds.length > 0
    ? query.or(`role.in.(accountant,accountant_admin,super_admin),id.in.(${assignedIds.join(',')})`)
    : query.in('role', ['accountant', 'accountant_admin', 'super_admin'])
  const { data, error } = await query.order('name')
  
  if (error) {
    console.error('[supabase-data] Error fetching accountants:', error)
    return { success: false, accountants: [], error: error.message }
  }
  
  return { success: true, accountants: data || [] }
}

// ==================== COMPANIES ====================

export interface CompanyWithUsers extends Company {
  users: Array<{
    id: string
    user_id: string
    user_name: string
    user_email: string
    role: CompanyUserRole
  }>
  accountants: Array<{
    id: string
    name: string
    email: string
  }>
  owners: Array<{
    id: string
    name: string
    email: string
  }>
}

export async function getAllCompanies(): Promise<{ success: boolean; companies: Company[]; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('companies')
    .select('*')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
  
  if (error) {
    console.error('[supabase-data] Error fetching companies:', error)
    return { success: false, companies: [], error: error.message }
  }
  
  return { success: true, companies: data || [] }
}

export async function getCompanyById(companyId: string): Promise<{ success: boolean; company: Company | null; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('companies')
    .select('*')
    .eq('id', companyId)
    .single()
  
  if (error) {
    console.error('[supabase-data] Error fetching company:', error)
    return { success: false, company: null, error: error.message }
  }
  
  return { success: true, company: data }
}

export async function getCompaniesWithUsers(): Promise<{ success: boolean; companies: CompanyWithUsers[]; error?: string }> {
  const supabase = createServiceRoleClient()
  
  // Get all companies
  const { data: companies, error: companiesError } = await supabase
    .from('companies')
    .select('*')
    .is('deleted_at', null)
    .order('name')
  
  if (companiesError) {
    console.error('[supabase-data] Error fetching companies:', companiesError)
    return { success: false, companies: [], error: companiesError.message }
  }
  
  // Get all company_users with user details
  const { data: companyUsers, error: cuError } = await supabase
    .from('company_users')
    .select(`
      id,
      company_id,
      user_id,
      role,
      users:user_id (
        id,
        name,
        email
      )
    `)
  
  if (cuError) {
    console.error('[supabase-data] Error fetching company_users:', cuError)
    return { success: false, companies: [], error: cuError.message }
  }
  
  // Map company users to companies
  const companiesWithUsers: CompanyWithUsers[] = (companies || []).map(company => {
    const users = (companyUsers || [])
      .filter(cu => cu.company_id === company.id)
      .map(cu => ({
        id: cu.id,
        user_id: cu.user_id,
        user_name: (cu.users as any)?.name || 'Unknown',
        user_email: (cu.users as any)?.email || '',
        role: cu.role as CompanyUserRole,
      }))
    
    const accountants = users
      .filter(u => u.role === 'accountant')
      .map(u => ({
        id: u.user_id,
        name: u.user_name,
        email: u.user_email,
      }))
    
    const owners = users
      .filter(u => u.role === 'company_owner' || u.role === 'company_admin')
      .map(u => ({
        id: u.user_id,
        name: u.user_name,
        email: u.user_email,
      }))
    
    return {
      ...company,
      users,
      accountants,
      owners,
    }
  })
  
  return { success: true, companies: companiesWithUsers }
}

export async function createCompany(company: Partial<Company>): Promise<{ success: boolean; company: Company | null; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const id = company.id || `company-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
  
  const { data, error } = await supabase
    .from('companies')
    .insert({
      id,
      name: company.name,
      nip: company.nip || null,
      regon: company.regon || null,
      krs: company.krs || null,
      address: company.address || null,
      city: company.city || null,
      postal_code: company.postal_code || null,
      status: company.status || 'active',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .select()
    .single()
  
  if (error) {
    console.error('[supabase-data] Error creating company:', error)
    return { success: false, company: null, error: error.message }
  }
  
  // Check if auto-assign default accountant is enabled
  try {
    const { data: autoAssignSetting } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'auto_assign_default_accountant')
      .maybeSingle()
    
    if (autoAssignSetting?.value === 'true') {
      const { data: defaultAccountantSetting } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', 'default_accountant_user_id')
        .maybeSingle()
      
      if (defaultAccountantSetting?.value) {
        // Assign default accountant to the new company
        const { error: assignError } = await supabase
          .from('company_users')
          .insert({
            company_id: id,
            user_id: defaultAccountantSetting.value,
            role: 'accountant',
          })
        
        if (assignError) {
          console.error('[supabase-data] Error auto-assigning default accountant:', assignError)
        } else {
          console.log('[supabase-data] Auto-assigned default accountant to new company:', defaultAccountantSetting.value)
        }
      }
    }
  } catch (e) {
    // Silently fail if system_settings table doesn't exist
    console.log('[supabase-data] Could not check auto-assign settings (table may not exist yet)')
  }
  
  return { success: true, company: data }
}

export async function updateCompany(companyId: string, updates: Partial<Company>): Promise<{ success: boolean; company: Company | null; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('companies')
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq('id', companyId)
    .select()
    .single()
  
  if (error) {
    console.error('[supabase-data] Error updating company:', error)
    return { success: false, company: null, error: error.message }
  }
  
  return { success: true, company: data }
}

export async function deleteCompany(companyId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = createServiceRoleClient()
  
  // First delete related records
  await supabase.from('company_users').delete().eq('company_id', companyId)
  
  const { error } = await supabase
    .from('companies')
    .delete()
    .eq('id', companyId)
  
  if (error) {
    console.error('[supabase-data] Error deleting company:', error)
    return { success: false, error: error.message }
  }
  
  return { success: true }
}

// ==================== COMPANY USERS ====================

export async function getCompanyUsers(companyId: string): Promise<{ success: boolean; users: Array<CompanyUser & { user: User }>; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('company_users')
    .select(`
      *,
      users:user_id (*)
    `)
    .eq('company_id', companyId)
  
  if (error) {
    console.error('[supabase-data] Error fetching company users:', error)
    return { success: false, users: [], error: error.message }
  }
  
  const users = (data || []).map(cu => ({
    ...cu,
    user: cu.users as User,
  }))
  
  return { success: true, users }
}

export async function addCompanyUser(
  companyId: string, 
  userId: string, 
  role: CompanyUserRole
): Promise<{ success: boolean; companyUser: CompanyUser | null; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const id = `cu-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
  
  const { data, error } = await supabase
    .from('company_users')
    .insert({
      id,
      company_id: companyId,
      user_id: userId,
      role,
      created_at: new Date().toISOString(),
    })
    .select()
    .single()
  
  if (error) {
    console.error('[supabase-data] Error adding company user:', error)
    return { success: false, companyUser: null, error: error.message }
  }
  
  return { success: true, companyUser: data }
}

export async function removeCompanyUser(companyUserId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { error } = await supabase
    .from('company_users')
    .delete()
    .eq('id', companyUserId)
  
  if (error) {
    console.error('[supabase-data] Error removing company user:', error)
    return { success: false, error: error.message }
  }
  
  return { success: true }
}

// Remove accountant from company by userId (deletes only the accountant role, not other roles)
export async function removeAccountantFromCompany(
  companyId: string, 
  userId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { error } = await supabase
    .from('company_users')
    .delete()
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .eq('role', 'accountant')
  
  if (error) {
    console.error('[supabase-data] Error removing accountant from company:', error)
    return { success: false, error: error.message }
  }
  
  return { success: true }
}

// Check if user already has a specific role in company
export async function checkCompanyUserRole(
  companyId: string, 
  userId: string, 
  role: CompanyUserRole
): Promise<{ success: boolean; exists: boolean; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('company_users')
    .select('id')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .eq('role', role)
    .maybeSingle()
  
  if (error) {
    console.error('[supabase-data] Error checking company user role:', error)
    return { success: false, exists: false, error: error.message }
  }
  
  return { success: true, exists: !!data }
}

export async function updateCompanyUserRole(
  companyUserId: string, 
  newRole: CompanyUserRole
): Promise<{ success: boolean; error?: string }> {
  const supabase = createServiceRoleClient()
  
  const { error } = await supabase
    .from('company_users')
    .update({ role: newRole })
    .eq('id', companyUserId)
  
  if (error) {
    console.error('[supabase-data] Error updating company user role:', error)
    return { success: false, error: error.message }
  }
  
  return { success: true }
}

// ==================== USER COMPANIES ====================

export async function getUserCompanies(userId: string): Promise<{ 
  success: boolean
  companies: Array<Company & { user_role: CompanyUserRole }>
  error?: string 
}> {
  const supabase = createServiceRoleClient()
  
  const { data, error } = await supabase
    .from('company_users')
    .select(`
      role,
      companies:company_id (*)
    `)
    .eq('user_id', userId)
  
  if (error) {
    console.error('[supabase-data] Error fetching user companies:', error)
    return { success: false, companies: [], error: error.message }
  }
  
  const companies = (data || []).map(cu => ({
    ...(cu.companies as unknown as Company),
    user_role: cu.role as CompanyUserRole,
  }))
  
  return { success: true, companies }
}

// ==================== STATISTICS ====================

export async function getSystemStats(): Promise<{
  success: boolean
  stats: {
    totalUsers: number
    totalCompanies: number
    totalAccountants: number
    totalClients: number
    companiesWithoutAccountant: number
    companiesWithoutOwner: number
  }
  error?: string
}> {
  const supabase = createServiceRoleClient()
  
  // Get user counts by role
  const { data: users } = await supabase.from('users').select('id, role')
  const totalUsers = users?.length || 0
  const totalClients = users?.filter(u => 
    u.role === 'client' || u.role === 'company_owner' || u.role === 'company_admin'
  ).length || 0
  
  // Get company counts
  const { data: companies } = await supabase.from('companies').select('id').is('deleted_at', null)
  const totalCompanies = companies?.length || 0
  
  // Get company_users to check for accountants and owners
  const { data: companyUsers } = await supabase
    .from('company_users')
    .select('company_id, user_id, role')
  
  const companiesWithAccountant = new Set(
    companyUsers?.filter(cu => cu.role === 'accountant').map(cu => cu.company_id) || []
  )
  // Księgowe = globalna rola księgowej ALBO rola accountant w aktywnej firmie
  // (osoby, które przyjęły zaproszenie jako księgowa) – tak samo jak lista w zakładce „Księgowe”.
  const activeIds = new Set((companies || []).map(c => c.id))
  const accountantIds = new Set(
    users?.filter(u => u.role === 'accountant' || u.role === 'accountant_admin').map(u => u.id) || []
  )
  companyUsers?.forEach(cu => {
    if (cu.role === 'accountant' && activeIds.has(cu.company_id)) accountantIds.add(cu.user_id)
  })
  const totalAccountants = accountantIds.size
  const companiesWithOwner = new Set(
    companyUsers?.filter(cu => 
      cu.role === 'company_owner' || cu.role === 'company_admin'
    ).map(cu => cu.company_id) || []
  )
  
  // Liczymy tylko aktywne (nieusunięte) firmy. company_users zawiera też
  // przypisania do usuniętych firm, więc samo odejmowanie rozmiarów zbiorów
  // dawało wynik ujemny (np. -2 przy usuniętych firmach z księgową).
  const activeCompanyIds = (companies || []).map(c => c.id)
  const companiesWithoutAccountant = activeCompanyIds.filter(id => !companiesWithAccountant.has(id)).length
  const companiesWithoutOwner = activeCompanyIds.filter(id => !companiesWithOwner.has(id)).length
  
  return {
    success: true,
    stats: {
      totalUsers,
      totalCompanies,
      totalAccountants,
      totalClients,
      companiesWithoutAccountant,
      companiesWithoutOwner,
    }
  }
}
