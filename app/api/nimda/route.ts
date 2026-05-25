import { NextRequest, NextResponse } from 'next/server'
import { 
  getAllUsers, 
  getAccountants,
  getAllCompanies, 
  getCompaniesWithUsers,
  getSystemStats,
  createUser,
  updateUser,
  deleteUser,
  createCompany,
  updateCompany,
  deleteCompany,
  addCompanyUser,
  removeCompanyUser,
  removeAccountantFromCompany,
  checkCompanyUserRole,
  updateCompanyUserRole,
} from '@/lib/supabase-data'
import bcrypt from 'bcryptjs'

// GET - fetch data for nimda panel
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const type = searchParams.get('type')
  
  try {
    switch (type) {
      case 'users': {
        const result = await getAllUsers()
        return NextResponse.json(result)
      }
      
      case 'accountants': {
        const result = await getAccountants()
        return NextResponse.json(result)
      }
      
      case 'companies': {
        const result = await getAllCompanies()
        return NextResponse.json(result)
      }
      
      case 'companies-with-users': {
        const result = await getCompaniesWithUsers()
        return NextResponse.json(result)
      }
      
      case 'stats': {
        const result = await getSystemStats()
        return NextResponse.json(result)
      }
      
      case 'check-nip': {
        const nip = searchParams.get('nip')
        if (!nip) {
          return NextResponse.json({ exists: false })
        }
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        const { data: company } = await supabase
          .from('companies')
          .select('id, name')
          .eq('nip', nip.replace(/[\s-]/g, ''))
          .maybeSingle()
        
        return NextResponse.json({ 
          exists: !!company,
          companyId: company?.id,
          companyName: company?.name,
        })
      }
      
      case 'search-users': {
        const query = searchParams.get('query')
        if (!query || query.length < 2) {
          return NextResponse.json({ success: true, users: [] })
        }
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        const { data: users, error } = await supabase
          .from('users')
          .select('id, email, name, role')
          .or(`name.ilike.%${query}%,email.ilike.%${query}%`)
          .limit(10)
        
        if (error) {
          return NextResponse.json({ success: false, error: error.message })
        }
        return NextResponse.json({ success: true, users: users || [] })
      }
      
      default:
        return NextResponse.json(
          { success: false, error: 'Invalid type parameter' },
          { status: 400 }
        )
    }
  } catch (error) {
    console.error('[nimda-api] GET error:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

// POST - create or modify data
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { action } = body
    
    switch (action) {
      case 'create-user': {
        const { email, name, role, phone, password } = body
        const password_hash = password ? await bcrypt.hash(password, 10) : await bcrypt.hash('demo123', 10)
        const result = await createUser({ email, name, role, phone, password_hash })
        return NextResponse.json(result)
      }
      
      case 'update-user': {
        const { userId, updates } = body
        const result = await updateUser(userId, updates)
        return NextResponse.json(result)
      }
      
      case 'delete-user': {
        const { userId } = body
        const result = await deleteUser(userId)
        return NextResponse.json(result)
      }
      
      case 'create-company': {
        const { name, nip, city, status } = body
        const result = await createCompany({ name, nip, city, status })
        return NextResponse.json(result)
      }
      
      case 'update-company': {
        const { companyId, updates } = body
        const result = await updateCompany(companyId, updates)
        return NextResponse.json(result)
      }
      
      case 'delete-company': {
        const { companyId } = body
        const result = await deleteCompany(companyId)
        return NextResponse.json(result)
      }
      
      case 'add-company-user': {
        const { companyId, userId, role } = body
        
        // Check if user already has this specific role in this company (true duplicate)
        const existsCheck = await checkCompanyUserRole(companyId, userId, role)
        if (existsCheck.exists) {
          return NextResponse.json({ 
            success: false, 
            error: role === 'accountant' 
              ? 'Ta księgowa jest już przypisana do tej firmy' 
              : 'Ten użytkownik ma już tę rolę w tej firmie'
          })
        }
        
        const result = await addCompanyUser(companyId, userId, role)
        return NextResponse.json(result)
      }
      
      case 'remove-company-user': {
        const { companyUserId } = body
        const result = await removeCompanyUser(companyUserId)
        return NextResponse.json(result)
      }
      
      case 'remove-accountant': {
        const { companyId, userId } = body
        const result = await removeAccountantFromCompany(companyId, userId)
        return NextResponse.json(result)
      }
      
      case 'update-company-user-role': {
        const { companyUserId, newRole } = body
        const result = await updateCompanyUserRole(companyUserId, newRole)
        return NextResponse.json(result)
      }
      
      case 'remove-user-role': {
        // Remove specific role from user in company
        const { companyId, userId, role } = body
        console.log('[nimda-api] remove-user-role request', { companyId, userId, role })
        
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        const { error } = await supabase
          .from('company_users')
          .delete()
          .eq('company_id', companyId)
          .eq('user_id', userId)
          .eq('role', role)
        
        if (error) {
          console.error('[nimda-api] remove-user-role error', error)
          return NextResponse.json({ success: false, error: error.message })
        }
        
        console.log('[nimda-api] remove-user-role success')
        return NextResponse.json({ success: true })
      }
      
      case 'bulk-update-user-roles': {
        // Add/remove multiple roles for a user in a company
        const { companyId, userId, rolesToAdd, rolesToRemove } = body
        console.log('[nimda-api] bulk-update-user-roles request', { companyId, userId, rolesToAdd, rolesToRemove })
        const results = { added: [], removed: [], errors: [] as string[] }
        
        // Remove roles first
        for (const role of rolesToRemove || []) {
          const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
          const { error } = await supabase
            .from('company_users')
            .delete()
            .eq('company_id', companyId)
            .eq('user_id', userId)
            .eq('role', role)
          
          if (error) {
            results.errors.push(`Failed to remove role ${role}: ${error.message}`)
          } else {
            (results.removed as string[]).push(role)
          }
        }
        
        // Add new roles
        for (const role of rolesToAdd || []) {
          // Check if role already exists
          const existsCheck = await checkCompanyUserRole(companyId, userId, role)
          if (existsCheck.exists) {
            continue // Skip duplicates silently
          }
          
          const addResult = await addCompanyUser(companyId, userId, role)
          if (addResult.success) {
            (results.added as string[]).push(role)
          } else {
            results.errors.push(`Failed to add role ${role}: ${addResult.error}`)
          }
        }
        
        console.log('[nimda-api] bulk-update-user-roles result', results)
        return NextResponse.json({ 
          success: results.errors.length === 0, 
          ...results 
        })
      }
      
      case 'get-or-create-user': {
        // Get user by email or create new one
        const { email, name, role: globalRole } = body
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        
        // Check if user exists
        const { data: existingUser } = await supabase
          .from('users')
          .select('*')
          .eq('email', email)
          .maybeSingle()
        
        if (existingUser) {
          return NextResponse.json({ success: true, user: existingUser, created: false })
        }
        
        // Create new user
        const password_hash = await bcrypt.hash('demo123', 10)
        const result = await createUser({ email, name, role: globalRole, password_hash })
        
        if (result.success) {
          return NextResponse.json({ success: true, user: result.user, created: true })
        }
        return NextResponse.json({ success: false, error: result.error })
      }
      
      case 'search-users': {
        const { query } = body
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        
        const { data: users, error } = await supabase
          .from('users')
          .select('id, email, name, role')
          .or(`name.ilike.%${query}%,email.ilike.%${query}%`)
          .limit(10)
        
        if (error) {
          return NextResponse.json({ success: false, error: error.message })
        }
        return NextResponse.json({ success: true, users: users || [] })
      }
      
      case 'get-user-roles-in-company': {
        const { companyId, userId } = body
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        
        const { data: roles, error } = await supabase
          .from('company_users')
          .select('role')
          .eq('company_id', companyId)
          .eq('user_id', userId)
        
        if (error) {
          return NextResponse.json({ success: false, error: error.message })
        }
        return NextResponse.json({ 
          success: true, 
          roles: (roles || []).map(r => r.role) 
        })
      }
      
      case 'create-company-full': {
        // Create company with all related data (owner, accountants, accounting profile)
        const { company, accountingProfile, owner, accountantIds } = body
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        
        // 1. Check if company with this NIP already exists
        if (company.nip) {
          const { data: existingCompany } = await supabase
            .from('companies')
            .select('id')
            .eq('nip', company.nip)
            .maybeSingle()
          
          if (existingCompany) {
            return NextResponse.json({ 
              success: false, 
              error: 'Firma z tym NIP już istnieje w systemie' 
            })
          }
        }
        
        // 2. Create the company
        const { data: newCompany, error: companyError } = await supabase
          .from('companies')
          .insert({
            name: company.name,
            nip: company.nip,
            regon: company.regon || null,
            krs: company.krs || null,
            address: company.address || null,
            postal_code: company.postal_code || null,
            city: company.city || null,
            voivodeship: company.voivodeship || null,
            country: company.country || 'Polska',
            legal_form: company.legal_form || null,
            status: company.status || 'active',
            email: company.email || null,
            phone: company.phone || null,
          })
          .select()
          .single()
        
        if (companyError) {
          console.error('[nimda-api] Error creating company:', companyError)
          return NextResponse.json({ 
            success: false, 
            error: 'Błąd podczas tworzenia firmy: ' + companyError.message 
          })
        }
        
        const companyId = newCompany.id
        
        // 3. Create accounting profile if provided
        if (accountingProfile) {
          const { error: profileError } = await supabase
            .from('accounting_profiles')
            .insert({
              company_id: companyId,
              taxation_form: accountingProfile.taxation_form || 'not_set',
              vat_status: accountingProfile.vat_status || 'no_vat',
              business_type: accountingProfile.business_type || 'services',
              has_leasing: accountingProfile.has_leasing || false,
              has_car: accountingProfile.has_car || false,
              has_company_phone: accountingProfile.has_company_phone || false,
              has_foreign_subscriptions: accountingProfile.has_foreign_subscriptions || false,
              has_insurance_policies: accountingProfile.has_insurance_policies || false,
              accountant_notes: accountingProfile.accountant_notes || null,
            })
          
          if (profileError) {
            console.error('[nimda-api] Error creating accounting profile:', profileError)
            // Don't fail the whole operation, just log the error
          }
        }
        
        // 4. Handle owner/admin
        let ownerId: string | null = null
        
        if (owner.mode === 'existing' && owner.existingUserId) {
          ownerId = owner.existingUserId
        } else if (owner.mode === 'new' && owner.email) {
          // Check if user with this email already exists
          const { data: existingUser } = await supabase
            .from('users')
            .select('id')
            .eq('email', owner.email)
            .maybeSingle()
          
          if (existingUser) {
            ownerId = existingUser.id
          } else {
            // Create new user
            const password_hash = await bcrypt.hash('demo123', 10)
            const { data: newUser, error: userError } = await supabase
              .from('users')
              .insert({
                email: owner.email,
                name: owner.name,
                role: owner.globalRole || 'company_owner',
                phone: owner.phone || null,
                password_hash,
              })
              .select()
              .single()
            
            if (userError) {
              console.error('[nimda-api] Error creating owner:', userError)
            } else {
              ownerId = newUser.id
            }
          }
        }
        
        // 5. Assign owner to company
        if (ownerId) {
          const companyRole = owner.companyRole || 'company_owner'
          const { error: ownerAssignError } = await supabase
            .from('company_users')
            .insert({
              company_id: companyId,
              user_id: ownerId,
              role: companyRole,
            })
          
          if (ownerAssignError) {
            console.error('[nimda-api] Error assigning owner:', ownerAssignError)
          }
        }
        
        // 6. Assign accountants
        if (accountantIds && accountantIds.length > 0) {
          for (const accountantId of accountantIds) {
            const { error: accError } = await supabase
              .from('company_users')
              .insert({
                company_id: companyId,
                user_id: accountantId,
                role: 'accountant',
              })
            
            if (accError) {
              console.error('[nimda-api] Error assigning accountant:', accError)
            }
          }
        }
        
        return NextResponse.json({ 
          success: true, 
          company: newCompany,
          companyId: companyId,
        })
      }
      
      default:
        return NextResponse.json(
          { success: false, error: 'Invalid action' },
          { status: 400 }
        )
    }
  } catch (error) {
    console.error('[nimda-api] POST error:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}
