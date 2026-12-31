import { TAX_ID_T, cleanUaTaxId, isValidUaCompanyCode } from '@/lib/country/ua/ids'
import { normalizePhone } from '@/lib/phone'
import {
  attachPhoneFromWhatsAppLink,
  phoneVerificationRequired,
  startPhoneVerification,
} from '@/lib/whatsapp/phone-verify'
import { getSessionSecret } from '@/lib/auth/session-token'
import { GUEST_T, openGuestToken } from '@/lib/whatsapp/guest-core'
import { sendWhatsAppText } from '@/lib/whatsapp/send'
import { removeDemoAccount } from '@/lib/demo/server'
import { NextRequest, NextResponse, after } from 'next/server'
import { AUTH_T, PHONE_T } from '@/lib/auth/auth-texts'
import { LANG_COOKIE, cleanUiLanguage } from '@/lib/i18n/core'
import { emailCodesAvailable, markEmailCodeUsed, requestEmailCode, verifyEmailCode } from '@/lib/auth/email-code'
import { loginClientIp } from '@/lib/auth/login-throttle'
import { isBreachedPassword, isWeakPassword } from '@/lib/auth/weak-password'
import { refreshCompanyPkd } from '@/lib/registry/pkd'
import { markOnboardingRequired } from '@/lib/onboarding/server'
import { ensureIndustryCategories } from '@/lib/invoicing/categories'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ensureOfficePromotion } from '@/lib/office-commission/server'
import { REF_COOKIE, registerReferral } from '@/lib/referral-program/server'
import { attachClientToReferrer, referrerInfo } from '@/lib/referral-program/welcome'
import bcrypt from 'bcryptjs'
import { normalizeTaxForm, parseTaxFields } from '@/lib/tax-forms'
import { recordTaxFormChange } from '@/lib/tax-form-years/server'
import { acceptInvitation, type InvitationRow } from '@/lib/team-server'
import type { SessionUser } from '@/lib/session'
import {
  findCompanyByNip,
  handleSignupNipAttempt,
  reportNipAttempt,
  requestMeta,
  requestJoinCompany,
} from '@/lib/join-request'
import { safeErrorText } from '@/lib/security/safe-error'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { parseSignupSource } from '@/lib/signup-source/core'
import { saveSignupSource } from '@/lib/signup-source/server'
import { recordSignupDone } from '@/lib/site-traffic/server'

const uniqueId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const {
      name,
      email,
      phone,
      password,
      companyName,
      nip,
      regon,
      krs,
      address,
      city,
      postalCode,
      referralCode,
      inviteToken,
      existingNipAction, // 'request' = świadomie wysyła prośbę do właściciela firmy o tym NIP
      requesterPosition, // funkcja w firmie podana przy prośbie o dostęp (np. „Członek zarządu”)
      requestMessage, // wiadomość do właściciela przy prośbie o dostęp
      legalForm,
      taxForm,
      ryczaltRate,
      accountingRecords,
      pkdMain,
      ipBox,
      accountType, // 'office' = biuro rachunkowe / księgowa (panel biura), domyślnie konto firmy
    } = body

    // Konto biura: tylko zwykła rejestracja (bez linku polecającego i zaproszenia do cudzej firmy)
    const isOffice = accountType === 'office' && !referralCode && !inviteToken

    // Validation
    if (!name || !email || !password) {
      return NextResponse.json({ error: 'Imię, email i hasło są wymagane' }, { status: 400 })
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim())) {
      return NextResponse.json({ error: 'Перевірте адресу e-mail' }, { status: 400 })
    }

    // Błędny kod firmy odrzucamy od razu: konto z takim kodem nie wystawiłoby żadnej faktury
    if (String(nip ?? '').trim() && !isValidUaCompanyCode(String(nip))) {
      return NextResponse.json({ error: TAX_ID_T.invalid, code: 'invalid_nip' }, { status: 400 })
    }

    if (password.length < 8) {
      return NextResponse.json({ error: 'Hasło musi mieć co najmniej 8 znaków' }, { status: 400 })
    }

    if (isWeakPassword(String(password))) {
      return NextResponse.json({ error: AUTH_T.weakNew }, { status: 400 })
    }
    if (await isBreachedPassword(String(password))) {
      return NextResponse.json({ error: AUTH_T.breachedNew }, { status: 400 })
    }

    if (isOffice && (!String(companyName ?? '').trim() || !String(nip ?? '').replace(/\D/g, ''))) {
      return NextResponse.json(
        { error: 'Введіть код ЄДРПОУ або РНОКПП і назву бухгалтерської компанії' },
        { status: 400 },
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
        return NextResponse.json(
          { error: 'Zaproszenie jest nieaktywne lub wygasło. Poproś o nowy link.' },
          { status: 400 },
        )
      }
      if (
        String(email).trim().toLowerCase() !==
        String(inv.email ?? '')
          .trim()
          .toLowerCase()
      ) {
        return NextResponse.json(
          { error: 'Przy rejestracji z zaproszenia trzeba użyć adresu e-mail, na który przyszło zaproszenie.' },
          { status: 400 },
        )
      }
    }

    // Check if user already exists
    // ilike bez znaków specjalnych: w bazie e-mail bywa zapisany wielkimi literami (logowanie też porównuje bez wielkości liter)
    const emailPattern = String(email)
      .trim()
      .replace(/[\\%_*]/g, (m: string) => '\\' + m)
    let { data: existingUsers } = await supabase
      .from('users')
      .select('id, is_demo')
      .ilike('email', emailPattern)
      .limit(1)

    // Potwierdzenie adresu e-mail kodem – także z zaproszenia: link widzi i kopiuje osoba zapraszająca, więc sam token nie
    // dowodzi, że adres należy do rejestrującej się osoby (audyt 29.12.2026, SEC-01). Po adresie przypisujemy m.in. dostęp
    // doradcy do prywatnych PIT-ów i udziały inwestora.
    // Dopiero po kodzie usuwamy ewentualne konto demo z tym adresem i zakładamy konto,
    // więc nikt nie założy konta na cudzy adres ani nie skasuje cudzego demo.
    // Kod idzie także na adres istniejącego konta: odpowiedź „konto już istnieje” dopiero po kodzie,
    // więc formularza rejestracji nie da się użyć do sprawdzania, czy ktoś ma konto (przegląd 15.12, D-L3)
    // bez działającej wysyłki e-maili nie zakładamy kont bez potwierdzonego adresu
    if (!emailCodesAvailable()) return NextResponse.json({ error: AUTH_T.registerEmailUnavailable }, { status: 503 })
    const code = typeof body.emailCode === 'string' ? body.emailCode : ''
    if (!code) {
      const sent = await requestEmailCode('register', String(email), loginClientIp(request.headers), true, {
        lang: cleanUiLanguage(request.cookies.get(LANG_COOKIE)?.value),
      })
      if (!sent.ok) return NextResponse.json({ error: sent.error, needsEmailCode: true }, { status: sent.status })
      return NextResponse.json({ success: false, needsEmailCode: true, message: AUTH_T.codeSent }, { status: 202 })
    }
    // Limit sprawdzeń kodu z jednego IP (oprócz 5 prób na kod) – przeciw zgadywaniu wielu kodów naraz
    if (await ipRateLimited('email-code-verify', request.headers, 20, 15 * 60 * 1000))
      return NextResponse.json({ error: AUTH_T.codeTooMany, needsEmailCode: true }, { status: 429 })
    const v = await verifyEmailCode('register', String(email), code, false)
    if (!v.ok) return NextResponse.json({ error: v.error, needsEmailCode: true }, { status: 400 })
    const emailCodeId = v.id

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
        { status: 409 },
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
        return NextResponse.json({ error: 'Nieprawidłowy kod referral' }, { status: 400 })
      }

      if (!codeData.is_active) {
        return NextResponse.json({ error: 'Ten kod referral jest nieaktywny' }, { status: 400 })
      }

      if (codeData.expires_at && new Date(codeData.expires_at) < new Date()) {
        return NextResponse.json({ error: 'Ten kod referral wygasł' }, { status: 400 })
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
        phone: phoneVerificationRequired() ? null : (normalizePhone(phone) ?? (phone || null)),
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
          {
            error: 'Цей номер телефону не можна використати. Вкажіть інший або залиште поле порожнім.',
            code: 'phone_taken',
          },
          { status: 409 },
        )
      }
      return NextResponse.json({ error: 'Nie udało się utworzyć konta' }, { status: 500 })
    }
    // Kod z e-maila wykorzystany: konto z tym adresem już powstało
    await markEmailCodeUsed(emailCodeId).catch(() => undefined)
    // Link rejestracji z WhatsAppa MiSKi: numer, na który MiSKa wysłała link, od razu w koncie (lib/whatsapp/guest-core.ts)
    const waLink = body.waToken ? openGuestToken(body.waToken, getSessionSecret()) : null
    const waAttached = waLink
      ? await attachPhoneFromWhatsAppLink(userId, waLink.phone, { token: body.waToken, exp: waLink.exp }).catch(e => {
          console.error('[register] numer z WhatsAppa:', (e as Error).message)
          return false
        })
      : false
    if (!waLink && phoneVerificationRequired() && typeof phone === 'string' && normalizePhone(phone)) {
      await startPhoneVerification(userId, phone, userId, 'register').catch(() => undefined)
    }
    if (waLink && waAttached) {
      const first = String(newUser.name ?? name ?? '').split(' ')[0] || String(name ?? '')
      after(() =>
        sendWhatsAppText({ to: waLink.phone, body: GUEST_T.registered(first), userName: newUser.name ?? null })
          .then(() => undefined)
          .catch(e => console.error('[register] powitanie WhatsApp:', (e as Error).message)),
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
        if (!taken)
          return NextResponse.json({ error: 'Не вдалося створити компанію. Спробуйте ще раз.' }, { status: 500 })
        const { notified } = await handleSignupNipAttempt(
          taken,
          cleanNip,
          { name, email, phone: typeof phone === 'string' ? phone : null, position: null, message: null },
          requestMeta(request),
        ).catch(() => ({ notified: false }))
        return NextResponse.json({ success: false, nipExists: true, nip: cleanNip, notified })
      }
      // Właściciel od razu po założeniu firmy: firma bez właściciela byłaby dla niego niewidoczna.
      // Gdy zapis się nie uda, firmę usuwamy i niżej cofamy też konto.
      let ownerLinked = false
      if (!companyError && newCompany) {
        const { error: cuError } = await supabase.from('company_users').insert({
          id: uniqueId('cu'),
          company_id: newCompany.id,
          user_id: userId,
          role: membershipRole,
        })
        ownerLinked = !cuError
        if (cuError) {
          console.error('Error linking user to company:', cuError)
          await supabase.from('companies').delete().eq('id', newCompany.id)
        }
      }
      if (ownerLinked && newCompany) {
        companyId = newCompany.id
        const createdId = newCompany.id as string
        // Forma opodatkowania od roku założenia – początek historii „od roku”
        after(() =>
          recordTaxFormChange({
            companyId: newCompany.id as string,
            before: null,
            after: {
              tax_form: normalizeTaxForm(newCompany.tax_form),
              accounting_records: newCompany.accounting_records ?? null,
              ryczalt_rate: newCompany.ryczalt_rate != null ? Number(newCompany.ryczalt_rate) : null,
            },
            userId: userId,
          }),
        )
        // PKD z rejestru, potem kategorie kosztów dopasowane do branży
        after(() =>
          refreshCompanyPkd(createdId)
            .catch(() => undefined)
            .then(() => ensureIndustryCategories(createdId))
            .catch(() => undefined),
        )
        // Nowa firma klienta (nie biuro): obowiązkowy onboarding przed korzystaniem z panelu (MISK-005)
        if (!isOffice) await markOnboardingRequired(createdId)
        // Biuro: zapis promocji (stawka w promocji, koniec promocji, stawka docelowa) – jeśli trwa nabór
        if (isOffice) {
          // Od razu na liście „Opłata biur” do zatwierdzenia, także zanim biuro doda pierwszego klienta
          const { error: listErr } = await supabase
            .from('office_commission_offices')
            .upsert(
              { company_id: createdId, enabled: true, status: 'pending', note: 'Rejestracja jako biuro rachunkowe' },
              { onConflict: 'company_id', ignoreDuplicates: true },
            )
          if (listErr) console.error('[register] lista biur:', listErr.message)
          const registeredAt = Date.now()
          after(() =>
            ensureOfficePromotion(supabase, createdId, registeredAt)
              .then(() => undefined)
              .catch(e => console.error('[register] promocja biura:', (e as Error).message)),
          )
        }

        // If referral code was used, also add accountant to this company
        if (accountantId) {
          const accCuId = uniqueId('cu')
          const { error: accError } = await supabase.from('company_users').insert({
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

    // Firma nie powstała: konto bez niej trafiłoby na „Dołącz do firmy”, a rejestracja wyglądałaby na udaną.
    // Cofamy konto i zgłaszamy błąd (biuro tak samo: bez własnej firmy nie ma panelu)
    if (createsCompany && !companyId) {
      await supabase.from('users').delete().eq('id', userId)
      return NextResponse.json(
        {
          error: isOffice
            ? 'Nie udało się utworzyć konta biura. Spróbuj ponownie.'
            : 'Nie udało się założyć firmy, więc konto nie powstało. Spróbuj ponownie.',
        },
        { status: 500 },
      )
    }

    // If referral code was used, create user-accountant relationship
    if (accountantId && referralCodeData) {
      // Create user-accountant relationship (primary and locked)
      await supabase.from('user_accountants').insert({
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
        const res = await acceptInvitation(
          inv as InvitationRow,
          {
            id: newUser.id,
            email: newUser.email,
            name: newUser.name,
            role: newUser.role,
          } as unknown as SessionUser,
          { viaToken: true },
        ).catch(e => ({ success: false as const, error: safeErrorText(e), status: 500 }))
        if (!res.success) console.error('[register] przyjęcie zaproszenia:', res.error)
        else companyId = res.companyId
      }
    }

    // Program polecający: konto z linku /p/KOD (kod z formularza albo z ciasteczka) – polecenie na stałe
    const programCode =
      (typeof body.programCode === 'string' && body.programCode) ||
      request.cookies.get(REF_COOKIE)?.value ||
      waLink?.code
    if (programCode && !inviteToken) {
      const r = await registerReferral({
        code: programCode,
        referredUserId: newUser.id,
        referredCompanyId: createsCompany ? companyId : null,
        referredNip: createsCompany ? cleanNip || null : null,
        isOffice: isOffice && createsCompany,
      }).catch(e => ({ error: safeErrorText(e) }))
      if (r.error && r.error !== 'unknown_code' && r.error !== 'bad_code')
        console.error('[register] program polecający:', r.error)
    }

    // „Chcę być klientem tego biura” (link polecający księgowej/biura): firma od razu z polecającą jako główną księgową
    if (programCode && !inviteToken && body.attachToReferrer === true && !isOffice && createsCompany && companyId) {
      const referrer = await referrerInfo(programCode).catch(() => null)
      if (referrer?.isOffice) {
        const r = await attachClientToReferrer({
          referrer,
          companyId: String(companyId),
          companyName: String(companyName || `Firma ${name}`),
          clientUserId: newUser.id,
          clientName: String(newUser.name ?? name),
        }).catch(e => ({ attached: false, error: safeErrorText(e) }))
        if (!r.attached) console.error('[register] przypięcie do biura z polecenia:', r.error)
      }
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
      await reportNipAttempt({
        meta: requestMeta(request),
        phone: typeof phone === 'string' ? phone : null,
        company: existingCompany,
        nip: cleanNip,
        name: newUser.name ?? name,
        email: newUser.email ?? email,
        userId: newUser.id,
        source: 'register',
        joinRequested: true,
      }).catch(e => console.error('[register] nip attempt:', (e as Error).message))
    }

    // „Skąd się o nas dowiedziałeś?” – zapis i wiadomość do superadmina po odpowiedzi (nie spowalnia rejestracji)
    const signupSource = parseSignupSource(body.signupSource, body.signupSourceDetails)
    const signupProgramCode = programCode && !inviteToken ? String(programCode) : null
    if (signupSource || signupProgramCode)
      after(() =>
        saveSignupSource(signupSource, {
          userId: newUser.id,
          name: String(newUser.name ?? name),
          email: String(newUser.email ?? email),
          accountType: isOffice ? 'office' : accountType === 'new' ? 'new' : 'company',
          companyName: createsCompany ? String(companyName || '') || null : null,
          programCode: signupProgramCode,
        }).catch(e => console.error('[register] skąd klient:', (e as Error).message)),
      )

    // Raport „Wejścia i rejestracje” (superadmin): dokończona rejestracja ze strony, bez zaproszeń do firmy
    if (!inviteToken) {
      const trafficHeaders = new Headers(request.headers)
      try {
        after(() =>
          recordSignupDone(trafficHeaders).catch(e => console.error('[register] ruch:', (e as Error).message)),
        )
      } catch {
        // poza obsługą żądania (testy) – statystyka nie może zatrzymać rejestracji
      }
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
    return NextResponse.json({ error: 'Wystąpił błąd podczas rejestracji' }, { status: 500 })
  }
}
