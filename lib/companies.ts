import { createServiceRoleClient } from '@/lib/supabase/server'
import { createClient } from '@/lib/supabase/client'
import type { Company, CompanyUserRole, UserRole } from './types'

export interface CompanyWithRole extends Company {
  user_role: CompanyUserRole
}

export interface GetCompaniesResult {
  success: boolean
  companies: CompanyWithRole[]
  error?: string
}

/**
 * Pobiera firmy dla użytkownika z bazy danych.
 * 
 * Logika:
 * - accountant/accountant_admin/super_admin → widzi wszystkie przypisane firmy (gdzie ma rolę accountant)
 * - company_owner/company_admin/company_employee → widzi tylko swoje firmy
 * 
 * @param userId - ID użytkownika
 * @param userRole - Globalna rola użytkownika (z tabeli users)
 * @returns Lista firm z rolą użytkownika w każdej firmie
 */
export async function getCompaniesForUser(
  userId: string,
  userRole: UserRole
): Promise<GetCompaniesResult> {
  try {
    const supabase = createServiceRoleClient()
    
    console.log('[v0] getCompaniesForUser:', userId, 'globalRole:', userRole)
    
    // Pobierz firmy przez company_users
    const { data: companyUsers, error: cuError } = await supabase
      .from('company_users')
      .select(`
        company_id,
        role,
        companies (
          id,
          name,
          nip,
          regon,
          krs,
          address,
          city,
          postal_code,
          status,
          created_at,
          updated_at
        )
      `)
      .eq('user_id', userId)
    
    if (cuError) {
      console.error('[v0] Error fetching company_users:', cuError)
      return { success: false, companies: [], error: cuError.message }
    }
    
    if (!companyUsers || companyUsers.length === 0) {
      console.log('[v0] No companies found for user:', userId)
      return { success: true, companies: [] }
    }
    
    // Mapuj wyniki na CompanyWithRole
    const companies: CompanyWithRole[] = companyUsers
      .filter(cu => cu.companies) // Filtruj te bez firmy
      .map(cu => {
        const company = cu.companies as any
        return {
          id: company.id,
          name: company.name,
          nip: company.nip || '',
          regon: company.regon,
          krs: company.krs,
          address: company.address,
          city: company.city,
          postal_code: company.postal_code,
          status: company.status || 'active',
          created_at: company.created_at,
          updated_at: company.updated_at,
          user_role: cu.role as CompanyUserRole,
        }
      })
    
    console.log('[v0] Found', companies.length, 'companies for user:', userId)
    
    return { success: true, companies }
  } catch (error) {
    console.error('[v0] Error in getCompaniesForUser:', error)
    return { 
      success: false, 
      companies: [], 
      error: error instanceof Error ? error.message : 'Unknown error' 
    }
  }
}

/**
 * Pobiera firmy dla użytkownika - wersja kliencka (używa createClient)
 */
export async function getCompaniesForUserClient(userId: string): Promise<GetCompaniesResult> {
  try {
    const supabase = createClient()
    
    const { data: companyUsers, error: cuError } = await supabase
      .from('company_users')
      .select(`
        company_id,
        role,
        companies (
          id,
          name,
          nip,
          regon,
          krs,
          address,
          city,
          postal_code,
          status,
          created_at,
          updated_at
        )
      `)
      .eq('user_id', userId)
    
    if (cuError) {
      console.error('[v0] Error fetching company_users (client):', cuError)
      return { success: false, companies: [], error: cuError.message }
    }
    
    if (!companyUsers || companyUsers.length === 0) {
      return { success: true, companies: [] }
    }
    
    const companies: CompanyWithRole[] = companyUsers
      .filter(cu => cu.companies)
      .map(cu => {
        const company = cu.companies as any
        return {
          id: company.id,
          name: company.name,
          nip: company.nip || '',
          regon: company.regon,
          krs: company.krs,
          address: company.address,
          city: company.city,
          postal_code: company.postal_code,
          status: company.status || 'active',
          created_at: company.created_at,
          updated_at: company.updated_at,
          user_role: cu.role as CompanyUserRole,
        }
      })
    
    return { success: true, companies }
  } catch (error) {
    console.error('[v0] Error in getCompaniesForUserClient:', error)
    return { 
      success: false, 
      companies: [], 
      error: error instanceof Error ? error.message : 'Unknown error' 
    }
  }
}

/**
 * Dodaje nową firmę do bazy danych
 */
export async function createCompany(
  companyData: {
    name: string
    nip: string
    regon?: string
    krs?: string
    address?: string
    city?: string
    postalCode?: string
  },
  ownerId: string,
  accountantId?: string
): Promise<{ success: boolean; company?: Company; error?: string }> {
  try {
    const supabase = createServiceRoleClient()
    
    const companyId = `company-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
    
    // Utwórz firmę
    const { data: newCompany, error: companyError } = await supabase
      .from('companies')
      .insert({
        id: companyId,
        name: companyData.name,
        nip: companyData.nip,
        regon: companyData.regon || null,
        krs: companyData.krs || null,
        address: companyData.address || null,
        city: companyData.city || null,
        postal_code: companyData.postalCode || null,
        status: 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single()
    
    if (companyError) {
      console.error('[v0] Error creating company:', companyError)
      return { success: false, error: companyError.message }
    }
    
    // Dodaj właściciela do company_users
    const ownerCuId = `cu-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
    const { error: ownerError } = await supabase
      .from('company_users')
      .insert({
        id: ownerCuId,
        company_id: companyId,
        user_id: ownerId,
        role: 'owner',
      })
    
    if (ownerError) {
      console.error('[v0] Error adding owner to company:', ownerError)
    }
    
    // Dodaj księgową jeśli podano
    if (accountantId) {
      const accCuId = `cu-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
      const { error: accError } = await supabase
        .from('company_users')
        .insert({
          id: accCuId,
          company_id: companyId,
          user_id: accountantId,
          role: 'accountant',
        })
      
      if (accError) {
        console.error('[v0] Error adding accountant to company:', accError)
      }
    }
    
    console.log('[v0] Company created:', companyId, newCompany.name)
    
    return { 
      success: true, 
      company: {
        id: newCompany.id,
        name: newCompany.name,
        nip: newCompany.nip || '',
        regon: newCompany.regon,
        krs: newCompany.krs,
        address: newCompany.address,
        city: newCompany.city,
        postal_code: newCompany.postal_code,
        status: newCompany.status,
        created_at: newCompany.created_at,
        updated_at: newCompany.updated_at,
      }
    }
  } catch (error) {
    console.error('[v0] Error in createCompany:', error)
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Unknown error' 
    }
  }
}
