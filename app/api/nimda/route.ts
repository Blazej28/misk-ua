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
        const result = await removeAccountantFromCompany(companyId, userId) // This function works for any role
        return NextResponse.json(result)
      }
      
      case 'bulk-update-user-roles': {
        // Add/remove multiple roles for a user in a company
        const { companyId, userId, rolesToAdd, rolesToRemove } = body
        const results = { added: [], removed: [], errors: [] as string[] }
        
        // Remove roles first
        for (const role of rolesToRemove || []) {
          const supabase = (await import('@/lib/supabase')).createServiceRoleClient()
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
        
        return NextResponse.json({ 
          success: results.errors.length === 0, 
          ...results 
        })
      }
      
      case 'get-or-create-user': {
        // Get user by email or create new one
        const { email, name, role: globalRole } = body
        const supabase = (await import('@/lib/supabase')).createServiceRoleClient()
        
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
        const supabase = (await import('@/lib/supabase')).createServiceRoleClient()
        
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
        const supabase = (await import('@/lib/supabase')).createServiceRoleClient()
        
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
