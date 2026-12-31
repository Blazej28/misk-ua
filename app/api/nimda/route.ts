import { apiError } from '@/lib/http/api-errors'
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
  addCompanyUser,
  removeCompanyUser,
  removeAccountantFromCompany,
  checkCompanyUserRole,
  updateCompanyUserRole,
} from '@/lib/supabase-data'
import bcrypt from 'bcryptjs'
import { isWeakPassword, randomTemporaryPassword } from '@/lib/auth/weak-password'
import { isTeamRole, TEAM_ROLES } from '@/lib/team'
import { logAccessEvent, personOf } from '@/lib/access-history'
import { requireSuperAdmin, softDeleteCompany } from '@/lib/company-lifecycle'
import { isLegalForm, legalFormFromGus } from '@/lib/tax-forms'
import { safeErrorText } from '@/lib/security/safe-error'
import { noteSuperAdminAccountChange } from '@/lib/auth/superadmin-audit'
import type { AccountChange } from '@/lib/support-access'
import { normalizePhone } from '@/lib/phone'
import { allRows } from '@/lib/supabase/fetch-all'

function onlyOneSuperAdmin() {
  return NextResponse.json(
    {
      success: false,
      error: 'Superadmin jest tylko jeden (administrator aplikacji). Tej roli nie można nadać ani odebrać.',
    },
    { status: 400 },
  )
}

// GET - fetch data for nimda panel
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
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
        const query = (searchParams.get('query') ?? '')
          .replace(/[%_,()"\\*]/g, ' ')
          .trim()
          .slice(0, 80)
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
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }
        return NextResponse.json({ success: true, users: users || [] })
      }

      case 'settings': {
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()

        // Fetch all settings from system_settings table
        const { data: settingsRows, error } = await supabase.from('system_settings').select('key, value')

        if (error) {
          console.error('[nimda-api] settings fetch error:', error)
          // Return empty settings if table doesn't exist yet
          return NextResponse.json({
            success: true,
            settings: {
              auto_assign_default_accountant: 'false',
              auto_assign_default_accountant_enabled_at: null,
              default_accountant_user_id: '',
            },
          })
        }

        // Convert array to object
        const settings: Record<string, string | null> = {
          auto_assign_default_accountant: 'false',
          auto_assign_default_accountant_enabled_at: null,
          default_accountant_user_id: '',
        }

        settingsRows?.forEach(row => {
          settings[row.key] = row.value
        })

        return NextResponse.json({ success: true, settings })
      }

      default:
        return NextResponse.json({ success: false, error: 'Invalid type parameter' }, { status: 400 })
    }
  } catch (error) {
    console.error('[nimda-api] GET error:', error)
    return apiError(500, 'server')
  }
}

// POST - create or modify data
export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const admin = guard.user
  // Historia dostępów firmy: zmiany zespołu robione przez obsługę MiSK też zostawiają wpis
  const logNimda = async (
    action: 'granted' | 'changed' | 'removed',
    companyId: string | null | undefined,
    userId: string | null | undefined,
    role: string | null,
    details: Record<string, unknown> = {},
  ) => {
    if (!companyId) return
    await logAccessEvent({
      companyId,
      action,
      actor: { id: admin.id, name: admin.name },
      target: await personOf(userId),
      role,
      details: { source: 'superadmin', ...details },
    })
  }
  const memberRow = async (companyUserId: string) => {
    const { data } = await (
      await import('@/lib/supabase/server')
    )
      .createServiceRoleClient()
      .from('company_users')
      .select('company_id, user_id, role')
      .eq('id', companyUserId)
      .maybeSingle()
    return data as { company_id: string; user_id: string; role: string } | null
  }
  try {
    const body = await request.json()
    const { action } = body

    switch (action) {
      case 'create-user': {
        const { email, name, role, phone, password } = body
        if (role === 'super_admin') return onlyOneSuperAdmin()
        // Bez podanego hasła: losowe (osoba ustawi własne przez „Nie pamiętasz hasła?” na stronie logowania)
        if (password && isWeakPassword(String(password)))
          return NextResponse.json({
            success: false,
            error: 'To hasło jest zbyt proste. Podaj inne albo zostaw puste (losowe).',
          })
        const temporaryPassword = password ? null : randomTemporaryPassword()
        const password_hash = await bcrypt.hash(String(password || temporaryPassword), 12)
        const result = await createUser({ email, name, role, phone, password_hash })
        return NextResponse.json(temporaryPassword && result.success ? { ...result, temporaryPassword } : result)
      }

      case 'update-user': {
        const { userId, updates } = body
        // Superadmin jest jeden (administrator aplikacji): roli nie można nadać ani odebrać z panelu
        if (updates && 'role' in updates) {
          const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
          const { data: target } = await supabase.from('users').select('role').eq('id', userId).maybeSingle()
          if (updates.role === 'super_admin' || (target?.role === 'super_admin' && updates.role !== 'super_admin')) {
            return onlyOneSuperAdmin()
          }
        }
        // Zmiana e-maila / telefonu cudzego konta: ślad w „Dostępach firmy” i e-mail na dotychczasowy adres
        const touchesContact = !!updates && ('email' in updates || 'phone' in updates) && userId !== admin.id
        type Contact = { id: string; name?: string | null; email?: string | null; phone?: string | null }
        let before: Contact | null = null
        if (touchesContact) {
          const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
          const { data } = await supabase.from('users').select('id, name, email, phone').eq('id', userId).maybeSingle()
          if (data) before = { ...(data as Contact) } // kopia stanu sprzed zmiany
        }
        const result = await updateUser(userId, updates)
        if (result.success && before) {
          const b = before
          const changes: AccountChange[] = []
          const mail = (v: unknown) =>
            String(v ?? '')
              .trim()
              .toLowerCase()
          const tel = (v: unknown) => normalizePhone(String(v ?? '')) ?? (String(v ?? '').trim() || null)
          if ('email' in updates && mail(updates.email) !== mail(b.email)) changes.push('email')
          if ('phone' in updates && tel(updates.phone) !== tel(b.phone)) changes.push('phone')
          await noteSuperAdminAccountChange({ actor: admin, target: b, changes })
        }
        return NextResponse.json(result)
      }

      case 'disable-2fa': {
        // Osoba zgubiła telefon i kody zapasowe: superadmin wyłącza jej 2FA (i wylogowuje jej sesje), osoba włącza je ponownie
        const { userId } = body
        if (typeof userId !== 'string' || !userId)
          return NextResponse.json({ success: false, error: 'Brak użytkownika' })
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        const { data: target } = await supabase.from('users').select('*').eq('id', userId).maybeSingle()
        if (!target) return NextResponse.json({ success: false, error: 'Nie ma takiego użytkownika' })
        // Też klucze dostępu (odcisk palca): zgubiony / wymieniony laptop albo telefon
        const tgt = target as { totp_enabled_at?: string | null; passkey_enabled_at?: string | null }
        if (!tgt.totp_enabled_at && !tgt.passkey_enabled_at)
          return NextResponse.json({ success: false, error: 'Ta osoba nie ma włączonej weryfikacji dwuetapowej' })
        if (tgt.passkey_enabled_at) {
          const { error: keysError } = await supabase.from('user_passkeys').delete().eq('user_id', userId)
          if (keysError) return NextResponse.json({ success: false, error: 'Nie udało się usunąć kluczy dostępu' })
        }
        const { error } = await supabase
          .from('users')
          .update({
            totp_secret_enc: null,
            totp_pending_enc: null,
            totp_enabled_at: null,
            totp_last_step: null,
            totp_recovery_hashes: null,
            ...(tgt.passkey_enabled_at ? { passkey_enabled_at: null, passkey_challenge: null } : {}),
            sessions_valid_after: new Date().toISOString(),
          })
          .eq('id', userId)
        if (!error) {
          const t = target as { id: string; name?: string | null; email?: string | null }
          await noteSuperAdminAccountChange({ actor: admin, target: t, changes: ['2fa_disabled'] })
        }
        return NextResponse.json(error ? { success: false, error: 'Nie udało się wyłączyć 2FA' } : { success: true })
      }

      case 'delete-user': {
        const { userId } = body
        if (userId === admin.id) {
          return NextResponse.json({ success: false, error: 'Nie można usunąć konta superadmina' }, { status: 400 })
        }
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
        // Usunięcie z panelu też jest miękkie; trwałe kasowanie jest w zakładce „Usunięte podmioty”
        const { companyId, reason } = body
        const result = await softDeleteCompany(companyId, { id: admin.id, name: admin.name }, reason, 'super_admin')
        return NextResponse.json(result, { status: result.success ? 200 : (result.status ?? 500) })
      }

      case 'add-company-user': {
        const { companyId, userId, role } = body
        if (!isTeamRole(role)) return badRole()

        // Check if user already has this specific role in this company (true duplicate)
        const existsCheck = await checkCompanyUserRole(companyId, userId, role)
        if (existsCheck.exists) {
          return NextResponse.json({
            success: false,
            error:
              role === 'accountant'
                ? 'Ta księgowa jest już przypisana do tej firmy'
                : 'Ten użytkownik ma już tę rolę w tej firmie',
          })
        }

        const result = await addCompanyUser(companyId, userId, role)
        if (result.success) await logNimda('granted', companyId, userId, role)
        return NextResponse.json(result)
      }

      case 'remove-company-user': {
        const { companyUserId } = body
        const before = companyUserId ? await memberRow(companyUserId) : null
        const result = await removeCompanyUser(companyUserId)
        if (result.success && before) await logNimda('removed', before.company_id, before.user_id, before.role)
        return NextResponse.json(result)
      }

      case 'remove-accountant': {
        const { companyId, userId } = body
        const result = await removeAccountantFromCompany(companyId, userId)
        if (result.success) await logNimda('removed', companyId, userId, 'accountant')
        return NextResponse.json(result)
      }

      case 'update-company-user-role': {
        const { companyUserId, newRole } = body
        if (!isTeamRole(newRole)) return badRole()
        const before = companyUserId ? await memberRow(companyUserId) : null
        const result = await updateCompanyUserRole(companyUserId, newRole)
        if (result.success && before)
          await logNimda('changed', before.company_id, before.user_id, newRole, { role_before: before.role })
        return NextResponse.json(result)
      }

      case 'remove-user-role': {
        // Remove specific role from user in company
        const { companyId, userId, role } = body

        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()
        const { error } = await supabase
          .from('company_users')
          .delete()
          .eq('company_id', companyId)
          .eq('user_id', userId)
          .eq('role', role)

        if (error) {
          console.error('[nimda-api] remove-user-role error', error)
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }

        await logNimda('removed', companyId, userId, role ?? null)
        return NextResponse.json({ success: true })
      }

      case 'bulk-update-user-roles': {
        // Add/remove multiple roles for a user in a company
        const { companyId, userId, rolesToAdd, rolesToRemove } = body
        if ((rolesToAdd || []).some((r: unknown) => !isTeamRole(r))) return badRole()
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
            ;(results.removed as string[]).push(role)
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
            ;(results.added as string[]).push(role)
          } else {
            results.errors.push(`Failed to add role ${role}: ${addResult.error}`)
          }
        }

        for (const r of results.removed as string[]) await logNimda('removed', companyId, userId, r)
        for (const r of results.added as string[]) await logNimda('granted', companyId, userId, r)
        return NextResponse.json({
          success: results.errors.length === 0,
          ...results,
        })
      }

      case 'get-or-create-user': {
        // Get user by email or create new one
        const { email, name, role: globalRole } = body
        if (globalRole === 'super_admin') return onlyOneSuperAdmin()
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()

        // Check if user exists
        // Bez hasła i sekretów 2FA w odpowiedzi (D2-04)
        const { data: existingUser } = await supabase
          .from('users')
          .select('id, email, name, role, created_at')
          .eq('email', email)
          .maybeSingle()

        if (existingUser) {
          return NextResponse.json({ success: true, user: existingUser, created: false })
        }

        // Create new user
        const password_hash = await bcrypt.hash(randomTemporaryPassword(), 12)
        const result = await createUser({ email, name, role: globalRole, password_hash })

        if (result.success) {
          const u = result.user as { id?: string; email?: string; name?: string; role?: string } | undefined
          return NextResponse.json({
            success: true,
            user: u ? { id: u.id, email: u.email, name: u.name, role: u.role } : null,
            created: true,
          })
        }
        return NextResponse.json({ success: false, error: result.error })
      }

      case 'search-users': {
        const query = String(body.query ?? '')
          .replace(/[%_,()"\\*]/g, ' ')
          .trim()
          .slice(0, 80)
        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()

        const { data: users, error } = await supabase
          .from('users')
          .select('id, email, name, role')
          .or(`name.ilike.%${query}%,email.ilike.%${query}%`)
          .limit(10)

        if (error) {
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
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
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }
        return NextResponse.json({
          success: true,
          roles: (roles || []).map(r => r.role),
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
              error: 'Firma z tym NIP już istnieje w systemie',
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
            legal_form: isLegalForm(company.legal_form) ? company.legal_form : legalFormFromGus(company.legal_form),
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
            error: 'Błąd podczas tworzenia firmy: ' + safeErrorText(companyError.message),
          })
        }

        const companyId = newCompany.id

        // 3. Create accounting profile if provided
        if (accountingProfile) {
          const { error: profileError } = await supabase.from('accounting_profiles').insert({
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
            const password_hash = await bcrypt.hash(randomTemporaryPassword(), 12)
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
          const { error: ownerAssignError } = await supabase.from('company_users').insert({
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
            const { error: accError } = await supabase.from('company_users').insert({
              company_id: companyId,
              user_id: accountantId,
              role: 'accountant',
            })

            if (accError) {
              console.error('[nimda-api] Error assigning accountant:', accError)
            }
          }
        } else {
          // No accountants provided - check if auto-assign is enabled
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
              // Check that default accountant is not already the owner
              const defaultAccountantId = defaultAccountantSetting.value

              // Assign default accountant (even if they are the owner - dual role is allowed)
              const { error: autoAssignError } = await supabase.from('company_users').insert({
                company_id: companyId,
                user_id: defaultAccountantId,
                role: 'accountant',
              })

              if (autoAssignError) {
                console.error('[nimda-api] Error auto-assigning default accountant:', autoAssignError)
              }
            }
          }
        }

        return NextResponse.json({
          success: true,
          company: newCompany,
          companyId: companyId,
        })
      }

      case 'update-setting': {
        const { key, value } = body

        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()

        // Special handling for auto_assign_default_accountant - also update enabled_at
        if (key === 'auto_assign_default_accountant' && value === 'true') {
          // Upsert both the setting and the enabled_at timestamp
          const { error: error1 } = await supabase
            .from('system_settings')
            .upsert({ key: 'auto_assign_default_accountant', value: 'true' }, { onConflict: 'key' })

          const { error: error2 } = await supabase
            .from('system_settings')
            .upsert(
              { key: 'auto_assign_default_accountant_enabled_at', value: new Date().toISOString() },
              { onConflict: 'key' },
            )

          if (error1 || error2) {
            console.error('[nimda-api] update-setting error:', error1 || error2)
            return NextResponse.json({ success: false, error: (error1 || error2)?.message })
          }

          return NextResponse.json({ success: true })
        }

        // Standard upsert for other settings
        const { error } = await supabase.from('system_settings').upsert({ key, value }, { onConflict: 'key' })

        if (error) {
          console.error('[nimda-api] update-setting error:', error)
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }

        return NextResponse.json({ success: true })
      }

      case 'assign-accountant-to-companies-without-one': {
        const { accountantId } = body

        if (!accountantId) {
          return NextResponse.json({ success: false, error: 'Nie wybrano księgowej' })
        }

        const supabase = (await import('@/lib/supabase/server')).createServiceRoleClient()

        // Find all companies without an accountant
        // First get all company IDs that have an accountant
        const { data: companiesWithAccountant } = await allRows(
          supabase.from('company_users').select('company_id').eq('role', 'accountant'),
        )

        const companyIdsWithAccountant = companiesWithAccountant?.map(c => c.company_id) || []

        // Get all companies
        const { data: allCompanies } = await allRows(
          supabase.from('companies').select('id').is('deleted_at', null).not('status', 'eq', 'suspended'),
        )

        // Filter to get companies without accountant
        const companiesWithoutAccountant = allCompanies?.filter(c => !companyIdsWithAccountant.includes(c.id)) || []

        if (companiesWithoutAccountant.length === 0) {
          return NextResponse.json({
            success: true,
            updatedCount: 0,
            message: 'Wszystkie firmy mają już przypisaną księgową',
          })
        }

        // Add accountant to each company without one
        const inserts = companiesWithoutAccountant.map(company => ({
          company_id: company.id,
          user_id: accountantId,
          role: 'accountant',
        }))

        const { error } = await supabase.from('company_users').insert(inserts)

        if (error) {
          console.error('[nimda-api] assign-accountant-to-companies-without-one error:', error)
          return NextResponse.json({ success: false, error: safeErrorText(error?.message) })
        }
        for (const c of companiesWithoutAccountant) await logNimda('granted', c.id, accountantId, 'accountant')

        return NextResponse.json({
          success: true,
          updatedCount: companiesWithoutAccountant.length,
        })
      }

      default:
        return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 })
    }
  } catch (error) {
    console.error('[nimda-api] POST error:', error)
    return apiError(500, 'server')
  }
}

/** Te same role co w Dostępach firmy (lib/team). */
function badRole() {
  return NextResponse.json(
    { success: false, error: `Nieznana rola. Dozwolone: ${TEAM_ROLES.join(', ')}` },
    { status: 400 },
  )
}
