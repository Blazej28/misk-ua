import { normalizePhone } from '@/lib/phone'
import { NextRequest, NextResponse, after } from 'next/server'
import { refreshCompanyPkd } from '@/lib/registry/pkd'
import { createServiceRoleClient } from '@/lib/supabase/server'
import bcrypt from 'bcryptjs'
import { parseTaxFields } from '@/lib/tax-forms'
import { acceptInvitation, type InvitationRow } from '@/lib/team-server'
import type { SessionUser } from '@/lib/session'
import { findCompanyByNip, handleSignupNipAttempt, reportNipAttempt, requestMeta, requestJoinCompany } from '@/lib/join-request'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { 
      name, email, phone, password, 
      companyName, nip, regon, krs, 
      address, city, postalCode,
      role, // 'administrator' lub 'owner'
      referralCode,
      inviteToken,
      existingNipAction, // 'request' = świadomie wysyła prośbę do właściciela firmy o tym NIP
      legalForm, taxForm, ryczaltRate, accountingRecords, pkdMain, ipBox,
    } = body

    console.log('[v0] Register API - received data:', { name, email, companyName, nip, role, referralCode })

    // Validation
    if (!name || !email || !password) {
      return NextResponse.json(
        { error: 'Imię, email i hasło są wymagane' },
        { status: 400 }
      )
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: 'Hasło musi mieć co najmniej 8 znaków' },
        { status: 400 }
      )
    }

    const supabase = createServiceRoleClient()

    // Rejestracja z linku zaproszenia: adres musi być dokładnie ten, na który wysłano zaproszenie,
    // inaczej konto nie połączy się z firmą (i nie da się „przejąć” zaproszenia innym adresem).
    if (inviteToken) {
      const { data: inv } = await supabase
        .from('company_invitations')
        .select('email, status, expires_at')
        .eq('token', String(inviteToken))
        .eq('kind', 'invite')
        .maybeSingle()
      if (!inv || inv.status !== 'pending' || (inv.expires_at && new Date(inv.expires_at) < new Date())) {
        return NextResponse.json({ error: 'Zaproszenie jest nieaktywne lub wygasło. Poproś o nowy link.' }, { status: 400 })
      }
      if (String(email).trim().toLowerCase() !== String(inv.email ?? '').trim().toLowerCase()) {
        return NextResponse.json(
          { error: 'Przy rejestracji z zaproszenia trzeba użyć adresu e-mail, na który przyszło zaproszenie.' },
          { status: 400 },
        )
      }
    }

    // Check if user already exists
    // ilike bez znaków specjalnych: w bazie e-mail bywa zapisany wielkimi literami (logowanie też porównuje bez wielkości liter)
    const emailPattern = String(email).trim().replace(/[\\%_]/g, (m: string) => '\\' + m)
    const { data: existingUsers } = await supabase.from('users').select('id').ilike('email', emailPattern).limit(1)

    if (existingUsers && existingUsers.length > 0) {
      return NextResponse.json(
        {
          error: 'Konto z tym adresem e-mail już istnieje. Zaloguj się na nie (zaproszenie przyjmiesz po zalogowaniu).',
          code: 'email_taken',
        },
        { status: 409 }
      )
    }

    // Firma o tym NIP już istnieje: nie zakładamy drugiej, nie robimy z nowej osoby jej właściciela
    // i NIE dajemy żadnego dostępu do jej danych. Konto powstaje jako osobne (bez firmy),
    // a do właściciela idzie prośba o dołączenie – dostęp nada dopiero on.
    const cleanNip = typeof nip === 'string' ? nip.replace(/[\s-]/g, '') : ''
    const existingCompany = cleanNip ? await findCompanyByNip(cleanNip) : null

    // NIP należy do firmy z systemu: konta nie zakładamy i nie dajemy dostępu do jej danych.
    // Automatycznie: zgłoszenie do właściciela (czy chce dodać tę osobę) i do superadmina.
    if (existingCompany && existingNipAction !== 'request') {
      const { notified } = await handleSignupNipAttempt(
        existingCompany,
        cleanNip,
        {
          name: typeof name === 'string' ? name : null,
          email: typeof email === 'string' ? email : null,
          phone: typeof phone === 'string' ? phone : null,
        },
        requestMeta(request),
      ).catch(e => {
        console.error('[register] nip attempt:', (e as Error).message)
        return { notified: false }
      })
      // nazwy firmy nie zdradzamy osobie bez konta – wystarczy NIP
      return NextResponse.json({ success: false, nipExists: true, nip: cleanNip, notified })
    }

    // Validate referral code if provided
    let referralCodeData = null
    let accountantId = null

    if (referralCode) {
      const { data: codeData } = await supabase
        .from('accountant_referral_codes')
        .select('id, accountant_user_id, is_active, expires_at')
        .eq('code', referralCode)
        .single()

      if (!codeData) {
        return NextResponse.json(
          { error: 'Nieprawidłowy kod referral' },
          { status: 400 }
        )
      }

      if (!codeData.is_active) {
        return NextResponse.json(
          { error: 'Ten kod referral jest nieaktywny' },
          { status: 400 }
        )
      }

      if (codeData.expires_at && new Date(codeData.expires_at) < new Date()) {
        return NextResponse.json(
          { error: 'Ten kod referral wygasł' },
          { status: 400 }
        )
      }

      referralCodeData = codeData
      accountantId = codeData.accountant_user_id
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 12)

    // Generate user ID - get next sequence number
    const { data: lastUser } = await supabase
      .from('users')
      .select('id')
      .order('created_at', { ascending: false })
      .limit(1)

    let nextNumber = 1
    if (lastUser && lastUser.length > 0) {
      const lastId = lastUser[0].id
      const match = lastId.match(/user-(\d+)$/)
      if (match) {
        nextNumber = parseInt(match[1]) + 1
      }
    }
    const userId = `user-${nextNumber}`

    // Create user
    // Rola konta: właściciel/administrator tylko wtedy, gdy zakłada firmę. Osoba dołączająca
    // z zaproszenia dostaje neutralne „client”; jej uprawnienia wynikają z roli w firmie (company_users).
    // Forma prawna i opodatkowania wybrane przy zakładaniu konta (błędne wartości pomijamy – ustawi księgowa)
    const taxParsed = parseTaxFields({
      legalForm: legalForm ?? null,
      taxForm: taxForm ?? 'not_set',
      ryczaltRate: ryczaltRate ?? null,
      accountingRecords: accountingRecords ?? null,
      pkdMain: pkdMain ?? null,
      ipBox: ipBox === true,
    })
    const companyTaxFields = taxParsed.error ? {} : taxParsed.fields

    const createsCompany = !existingCompany && !!(companyName || nip)
    const userRole = !createsCompany ? 'client' : role === 'owner' ? 'company_owner' : 'company_admin'
    const { data: newUser, error: userError } = await supabase
      .from('users')
      .insert({
        id: userId,
        email,
        name,
        phone: normalizePhone(phone) ?? (phone || null),
        role: userRole,
        password_hash: passwordHash,
        referred_by_code: referralCode || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (userError) {
      console.error('Error creating user:', userError)
      return NextResponse.json(
        { error: 'Nie udało się utworzyć konta' },
        { status: 500 }
      )
    }

    // If company info provided, create company
    let companyId = null
    console.log('[v0] Checking company creation:', { companyName, nip, condition: !!(companyName || nip) })
    if (createsCompany) {
      // Generate sequential company ID
      const { data: lastCompany } = await supabase
        .from('companies')
        .select('id')
        .order('created_at', { ascending: false })
        .limit(1)

      let companyNumber = 1
      if (lastCompany && lastCompany.length > 0) {
        const lastId = lastCompany[0].id
        const match = lastId.match(/company-(\d+)$/)
        if (match) {
          companyNumber = parseInt(match[1]) + 1
        }
      }
      const generatedCompanyId = `company-${companyNumber}`
      console.log('[v0] Creating company with name:', companyName || `Firma ${name}`, 'id:', generatedCompanyId)
      const { data: newCompany, error: companyError } = await supabase
        .from('companies')
        .insert({
          id: generatedCompanyId,
          name: companyName || `Firma ${name}`,
          nip: nip || null,
          regon: regon || null,
          krs: krs || null,
          address: address || null,
          city: city || null,
          postal_code: postalCode || null,
          ...companyTaxFields,
          status: 'active',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .select()
        .single()

      console.log('[v0] Company creation result:', { newCompany, companyError })
      if (companyError) {
        console.error('[v0] Company creation error:', companyError)
      }
      if (!companyError && newCompany) {
        companyId = newCompany.id
        const createdId = newCompany.id as string
        after(() => refreshCompanyPkd(createdId).then(() => undefined).catch(() => undefined))

        // Link user to company with selected role (owner/admin)
        const { data: lastCU } = await supabase
          .from('company_users')
          .select('id')
          .order('created_at', { ascending: false })
          .limit(1)

        let cuNumber = 1
        if (lastCU && lastCU.length > 0) {
          const lastId = lastCU[0].id
          const match = lastId.match(/cu-(\d+)$/)
          if (match) {
            cuNumber = parseInt(match[1]) + 1
          }
        }
        const cuId = `cu-${cuNumber}`
        const { error: cuError } = await supabase
          .from('company_users')
          .insert({
            id: cuId,
            company_id: companyId,
            user_id: userId,
            role: userRole,
          })
        
        if (cuError) {
          console.error('[v0] Error linking user to company:', cuError)
        } else {
          console.log('[v0] Linked user', userId, 'to company', companyId, 'with role', userRole)
        }

        // If referral code was used, also add accountant to this company
        if (accountantId) {
          const { data: lastCU } = await supabase
            .from('company_users')
            .select('id')
            .order('created_at', { ascending: false })
            .limit(1)

          let cuNumber = 1
          if (lastCU && lastCU.length > 0) {
            const lastId = lastCU[0].id
            const match = lastId.match(/cu-(\d+)$/)
            if (match) {
              cuNumber = parseInt(match[1]) + 1
            }
          }
          const accCuId = `cu-${cuNumber}`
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
          } else {
            console.log(`[v0] Added accountant ${accountantId} to company ${companyId}`)
          }
        }
      }
    }

    // If referral code was used, create user-accountant relationship
    if (accountantId && referralCodeData) {
      // Create user-accountant relationship (primary and locked)
      await supabase
        .from('user_accountants')
        .insert({
          user_id: userId,
          accountant_user_id: accountantId,
          is_primary: true,
          is_locked: true, // Cannot be removed - came from referral link
          referral_code_id: referralCodeData.id,
          created_at: new Date().toISOString(),
        })

      // Increment uses count on referral code
      await supabase.rpc('increment_referral_uses', { code_id: referralCodeData.id })

      console.log(`[v0] New user ${email} registered with referral code ${referralCode}, assigned to accountant ${accountantId}`)
    }

    // Rejestracja z linku zaproszenia (adres sprawdzony wyżej): od razu dołączamy do firmy z nadanymi
    // uprawnieniami – właściciel już zatwierdził tę osobę, więc po zalogowaniu nie trzeba nic klikać.
    if (inviteToken) {
      const { data: inv } = await supabase
        .from('company_invitations')
        .select('id, company_id, kind, email, role, permissions, status, expires_at')
        .eq('token', String(inviteToken))
        .eq('kind', 'invite')
        .maybeSingle()
      if (inv) {
        const res = await acceptInvitation(inv as InvitationRow, {
          id: newUser.id,
          email: newUser.email,
          name: newUser.name,
          role: newUser.role,
        } as unknown as SessionUser).catch(e => ({ success: false as const, error: (e as Error).message, status: 500 }))
        if (!res.success) console.error('[register] przyjęcie zaproszenia:', res.error)
      }
    }

    // Podany NIP należy do firmy z systemu: tylko prośba do właściciela, bez dostępu do danych
    let joinRequest: { company: string; status: string } | null = null
    if (existingCompany) {
      const jr = await requestJoinCompany(existingCompany, { id: newUser.id, name: newUser.name ?? name, email: newUser.email ?? email })
      joinRequest = { company: existingCompany.name, status: jr.status }
      await reportNipAttempt({ meta: requestMeta(request), phone: typeof phone === "string" ? phone : null,
        company: existingCompany,
        nip: cleanNip,
        name: newUser.name ?? name,
        email: newUser.email ?? email,
        userId: newUser.id,
        source: 'register',
        joinRequested: true,
      }).catch(e => console.error('[register] nip attempt:', (e as Error).message))
    }

    return NextResponse.json({
      success: true,
      joinRequestSent: !!joinRequest,
      joinRequestNip: joinRequest ? cleanNip : null,
      user: {
        id: newUser.id,
        email: newUser.email,
        name: newUser.name,
      },
      companyId,
    })

  } catch (error) {
    console.error('Registration error:', error)
    return NextResponse.json(
      { error: 'Wystąpił błąd podczas rejestracji' },
      { status: 500 }
    )
  }
}
