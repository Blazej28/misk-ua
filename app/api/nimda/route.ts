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
