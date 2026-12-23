import { TAX_ID_T, cleanUaTaxId, isValidUaCompanyCode } from '@/lib/country/ua/ids'
import { normalizePhone } from '@/lib/phone'
import { phoneVerificationRequired, startPhoneVerification } from '@/lib/whatsapp/phone-verify'
import { AUTH_T } from '@/lib/auth/auth-texts'
import { emailCodesAvailable, markEmailCodeUsed, requestEmailCode, verifyEmailCode } from '@/lib/auth/email-code'
import { loginClientIp } from '@/lib/auth/login-throttle'
import { isBreachedPassword, isWeakPassword } from '@/lib/auth/weak-password'
import { REF_COOKIE, registerReferral } from '@/lib/referral-program/server'
import { removeDemoAccount } from '@/lib/demo/server'
import { NextRequest, NextResponse, after } from 'next/server'
import { markOnboardingRequired } from '@/lib/onboarding/server'
import { refreshCompanyPkd } from '@/lib/registry/pkd'
import { ensureIndustryCategories } from '@/lib/invoicing/categories'
import { createServiceRoleClient } from '@/lib/supabase/server'
import bcrypt from 'bcryptjs'
import { parseTaxFields } from '@/lib/tax-forms'
import { acceptInvitation, type InvitationRow } from '@/lib/team-server'
import type { SessionUser } from '@/lib/session'
import { findCompanyByNip, handleSignupNipAttempt, reportNipAttempt, requestMeta, requestJoinCompany } from '@/lib/join-request'

const uniqueId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { 
      name, email, phone, password, 
      companyName, nip, regon, krs, 
      address, city, postalCode,
      referralCode,
      inviteToken,
      existingNipAction, // 'request' = świadomie wysyła prośbę do właściciela firmy o tym NIP
      requesterPosition, // funkcja w firmie podana przy prośbie o dostęp (np. „Członek zarządu”)
      requestMessage, // wiadomość do właściciela przy prośbie o dostęp
      legalForm, taxForm, ryczaltRate, accountingRecords, pkdMain, ipBox,
      accountType, // 'office' = biuro rachunkowe / księgowa (panel biura), domyślnie konto firmy
    } = body

    // Konto biura: tylko zwykła rejestracja (bez linku polecającego i zaproszenia do cudzej firmy)
    const isOffice = accountType === 'office' && !referralCode && !inviteToken

    console.log('[register] received:', { companyName: !!companyName, nip: !!nip, referral: !!referralCode })

    // Validation
    if (!name || !email || !password) {
      return NextResponse.json(
        { error: 'Imię, email i hasło są wymagane' },
        { status: 400 }
      )
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim())) {
      return NextResponse.json({ error: 'Перевірте адресу e-mail' }, { status: 400 })
    }

    // Błędny kod firmy odrzucamy od razu: konto z takim kodem nie wystawiłoby żadnej faktury
    if (String(nip ?? '').trim() && !isValidUaCompanyCode(String(nip))) {
      return NextResponse.json({ error: TAX_ID_T.invalid, code: 'invalid_nip' }, { status: 400 })
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: 'Hasło musi mieć co najmniej 8 znaków' },
        { status: 400 }
      )
    }

    if (isWeakPassword(String(password))) {
      return NextResponse.json({ error: AUTH_T.weakNew }, { status: 400 })
    }
    if (await isBreachedPassword(String(password))) {
      return NextResponse.json({ error: AUTH_T.breachedNew }, { status: 400 })
    }

    if (isOffice && (!String(companyName ?? '').trim() || !String(nip ?? '').replace(/\D/g, ''))) {
      return NextResponse.json({ error: 'Введіть код ЄДРПОУ або РНОКПП і назву бухгалтерської компанії' }, { status: 400 })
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
    let { data: existingUsers } = await supabase.from('users').select('id, is_demo').ilike('email', emailPattern).limit(1)

    // Potwierdzenie adresu e-mail kodem (bez zaproszenia – link z zaproszenia już potwierdza adres).
    // Dopiero po kodzie usuwamy ewentualne konto demo z tym adresem i zakładamy konto,
    // więc nikt nie założy konta na cudzy adres ani nie skasuje cudzego demo.
    const existingReal = !!existingUsers?.[0] && (existingUsers[0] as { is_demo?: boolean }).is_demo !== true
    let emailCodeId: string | null = null
    if (!inviteToken && !existingReal && emailCodesAvailable()) {
      const code = typeof body.emailCode === 'string' ? body.emailCode : ''
      if (!code) {
        const sent = await requestEmailCode('register', String(email), loginClientIp(request.headers))
        if (!sent.ok) return NextResponse.json({ error: sent.error, needsEmailCode: true }, { status: sent.status })
        return NextResponse.json({ success: false, needsEmailCode: true, message: AUTH_T.codeSent }, { status: 202 })
      }
      const v = await verifyEmailCode('register', String(email), code, false)
      if (!v.ok) return NextResponse.json({ error: v.error, needsEmailCode: true }, { status: 400 })
      emailCodeId = v.id
    }

    // Konto demo z tym adresem: osoba zakłada prawdziwe konto, więc demo (konto i firmy demo) usuwamy.
    // Lead z demo zostaje (demo_leads.user_id → null).
    if (existingUsers?.[0] && (existingUsers[0] as { is_demo?: boolean }).is_demo === true) {
      const removed = await removeDemoAccount(existingUsers[0].id).catch(e => {
        console.error('[register] usunięcie konta demo:', (e as Error).message)
        return false
      })
      if (removed) existingUsers = []
    }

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
    const cleanNip = cleanUaTaxId(typeof nip === 'string' ? nip : '')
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
          position: typeof requesterPosition === 'string' ? requesterPosition : null,
          message: typeof requestMessage === 'string' ? requestMessage : null,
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

    // Unikalne id (wcześniej kolejny numer z ostatniego konta: id kont demo i firm z innych tras
    // nie pasowały do wzorca user-N/company-N i numeracja wracała do 1, co dawało duplikaty)
    const userId = uniqueId('user')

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
    // Biuro: konto „Administrator biura” (panel biura), a we własnej firmie biura – Właściciel.
    // Bez własnej firmy (np. NIP biura już w systemie) konto biura nie powstaje jako biuro – zwykłe „client”.
    // Kto zakłada firmę, jest jej Właścicielem z pełnym dostępem (dawny wybór „Administrator” dawał niepełne uprawnienia)
    const userRole = !createsCompany ? 'client' : isOffice ? 'accountant_admin' : 'company_owner'
    const membershipRole = isOffice ? 'company_owner' : userRole
    const { data: newUser, error: userError } = await supabase
      .from('users')
      .insert({
        id: userId,
        email: String(email).trim(),
        name,
        // Numer WhatsApp trafia do konta dopiero po potwierdzeniu kodem z tego telefonu (lib/whatsapp/phone-verify.ts)
        phone: phoneVerificationRequired() ? null : normalizePhone(phone) ?? (phone || null),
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
      // Numer telefonu innego konta (blokada misk_users_phone_guard): nie mówimy, czyje to konto
      if (/phone_taken/.test(userError.message)) {
        return NextResponse.json(
          { error: 'Цей номер телефону не можна використати. Вкажіть інший або залиште поле порожнім.', code: 'phone_taken' },
          { status: 409 },
        )
      }
      return NextResponse.json(
        { error: 'Nie udało się utworzyć konta' },
        { status: 500 }
      )
    }

    // If company info provided, create company
    let companyId = null
    if (createsCompany) {
      const generatedCompanyId = uniqueId('company')
      const { data: newCompany, error: companyError } = await supabase
        .from('companies')
        .insert({
          id: generatedCompanyId,
          name: companyName || `Firma ${name}`,
          nip: cleanNip || null,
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

      if (companyError) {
        console.error('Company creation error:', companyError)
        // Konto bez firmy byłoby bezużyteczne: cofamy je. Gdy ktoś w tej samej chwili zajął ten kod,
        // idziemy tą samą drogą co przy firmie, która już była w systemie (prośba do właściciela).
        await supabase.from('users').delete().eq('id', userId)
        const taken = companyError.code === '23505' && cleanNip ? await findCompanyByNip(cleanNip) : null
        if (!taken) return NextResponse.json({ error: 'Не вдалося створити компанію. Спробуйте ще раз.' }, { status: 500 })
        const { notified } = await handleSignupNipAttempt(
          taken,
          cleanNip,
          { name, email, phone: typeof phone === 'string' ? phone : null, position: null, message: null },
          requestMeta(request),
        ).catch(() => ({ notified: false }))
        return NextResponse.json({ success: false, nipExists: true, nip: cleanNip, notified })
      }
      if (!companyError && newCompany) {
        companyId = newCompany.id
        const createdId = newCompany.id as string
        // Nowa firma klienta (nie biuro): obowiązkowy onboarding przed korzystaniem z panelu (MISK-005)
        if (!isOffice) await markOnboardingRequired(createdId)
        // PKD z rejestru, potem kategorie kosztów dopasowane do branży
        after(() => refreshCompanyPkd(createdId).catch(() => undefined).then(() => ensureIndustryCategories(createdId)).catch(() => undefined))

        // Link user to company as Właściciel
        const cuId = uniqueId('cu')
        const { error: cuError } = await supabase
          .from('company_users')
          .insert({
            id: cuId,
            company_id: companyId,
            user_id: userId,
            role: membershipRole,
          })
        
        if (cuError) {
          console.error('Error linking user to company:', cuError)
        }

        // If referral code was used, also add accountant to this company
        if (accountantId) {
          const accCuId = uniqueId('cu')
          const { error: accError } = await supabase
            .from('company_users')
            .insert({
              id: accCuId,
              company_id: companyId,
              user_id: accountantId,
              role: 'accountant',
            })
          
          if (accError) {
            console.error('Error adding accountant to company:', accError)
          }
        }
      }
    }

    // Kod z e-maila wykorzystany: konto z tym adresem już powstało
    if (emailCodeId) await markEmailCodeUsed(emailCodeId).catch(() => undefined)
    if (phoneVerificationRequired() && typeof phone === 'string' && normalizePhone(phone)) {
      await startPhoneVerification(userId, phone, userId, 'register').catch(() => undefined)
    }

    // Biuro bez własnej firmy nie ma panelu (trafiłoby na „Dołącz do firmy”): cofamy konto i zgłaszamy błąd
    if (isOffice && createsCompany && !companyId) {
      await supabase.from('users').delete().eq('id', userId)
      return NextResponse.json({ error: 'Nie udało się utworzyć konta biura. Spróbuj ponownie.' }, { status: 500 })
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
        } as unknown as SessionUser, { viaToken: true }).catch(e => ({ success: false as const, error: (e as Error).message, status: 500 }))
        if (!res.success) console.error('[register] przyjęcie zaproszenia:', res.error)
        else companyId = res.companyId
      }
    }

    // Program polecający: konto z linku /p/KOD (kod z formularza albo z ciasteczka) – polecenie na stałe
    const programCode = (typeof body.programCode === 'string' && body.programCode) || request.cookies.get(REF_COOKIE)?.value
    if (programCode && !inviteToken) {
      const r = await registerReferral({
        code: programCode,
        referredUserId: newUser.id,
        referredCompanyId: createsCompany ? companyId : null,
        referredNip: createsCompany ? cleanNip || null : null,
        isOffice: isOffice && createsCompany,
      }).catch(e => ({ error: (e as Error).message }))
      if (r.error && r.error !== 'unknown_code' && r.error !== 'bad_code') console.error('[register] program polecający:', r.error)
    }

    // Podany NIP należy do firmy z systemu: tylko prośba do właściciela, bez dostępu do danych
    let joinRequest: { company: string; status: string } | null = null
    if (existingCompany) {
      const jr = await requestJoinCompany(
        existingCompany,
        { id: newUser.id, name: newUser.name ?? name, email: newUser.email ?? email },
        typeof requestMessage === 'string' ? requestMessage : null,
        typeof requesterPosition === 'string' ? requesterPosition : null,
      )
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
      office: isOffice && createsCompany,
    })

  } catch (error) {
    console.error('Registration error:', error)
    return NextResponse.json(
      { error: 'Wystąpił błąd podczas rejestracji' },
      { status: 500 }
    )
  }
}
