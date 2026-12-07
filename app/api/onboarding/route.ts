import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import type { PkdCode } from '@/lib/registry/pkd'
import { onboardingStep, MAX_QUESTIONS, type ChatTurn } from '@/lib/onboarding/ai'
import { applyChoice, onboardingModuleKeys, type Proposal } from '@/lib/onboarding/rules'
import { loadOnboarding, saveOnboarding, type OnboardingRow } from '@/lib/onboarding/server'
import { MIN_DESCRIPTION_CHARS, canSkip, descriptionLength, mergeCoverage, missingTopics } from '@/lib/onboarding/interview'
import { isUpcomingKey } from '@/lib/onboarding/upcoming'
import { sanitizeShortcuts } from '@/lib/nav-shortcuts-core'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const COMPANY_FIELDS =
  'id, name, nip, regon, krs, address, postal_code, city, vat_payer, legal_form, tax_form, pkd_main, pkd_codes, pkd_source, disabled_modules'

/** Kto przechodzi onboarding w imieniu firmy: Właściciel, Administrator (i superadmin pomagający klientowi). */
function canComplete(a: CompanyAccess) {
  return a.isSuperAdmin || a.role === 'company_owner' || a.role === 'company_admin'
}

/** Czy tej osobie blokujemy panel: firma z nowej rejestracji, onboarding niezakończony, nie księgowa, nie superadmin. */
function blocks(row: OnboardingRow | null, a: CompanyAccess) {
  return !!row && row.required && row.status !== 'completed' && !a.isSuperAdmin && !isAccountantFor(a)
}

async function loadCompany(companyId: string) {
  const { data } = await createServiceRoleClient().from('companies').select(COMPANY_FIELDS).eq('id', companyId).maybeSingle()
  return data as Record<string, unknown> | null
}

/**
 * GET /api/onboarding?companyId=… — stan onboardingu firmy, dane firmy i PKD, wynik analizy.
 * Widzą: osoby z dostępem do firmy (profil), księgowa firmy i superadmin.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  try {
    const { ready, row } = await loadOnboarding(companyId!)
    if (!ready) return NextResponse.json({ ready: false, blocked: false })
    const accountant = isAccountantFor(g.access)
    const blocked = blocks(row, g.access)
    const company = blocked || request.nextUrl.searchParams.get('full') === '1' ? await loadCompany(companyId!) : null
    // Istniejąca firma (bez wiersza albo dobrowolny, niezakończony): podpowiedź „Poznajmy Twoją firmę”
    const suggest =
      !accountant && !g.access.isSuperAdmin && canComplete(g.access) && (!row || (!row.required && row.status !== 'completed' && !row.suggestion_dismissed_at))
    return NextResponse.json(
      {
        ready: true,
        blocked,
        suggest,
        canComplete: canComplete(g.access),
        isAccountant: accountant,
        maxQuestions: MAX_QUESTIONS,
        minDescription: MIN_DESCRIPTION_CHARS,
        moduleKeys: onboardingModuleKeys(),
        row,
        company,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    // Błąd odczytu nie może zablokować panelu
    return NextResponse.json({ ready: false, blocked: false, error: (e as Error).message })
  }
}

/**
 * POST /api/onboarding { companyId, action, … }
 * - start: dobrowolny onboarding istniejącej firmy, dismiss: ukryj podpowiedź,
 * - company: zatwierdzenie danych firmy do faktur, refresh-pkd: PKD z CEIDG/KRS,
 * - answer { text, force }: opis/odpowiedź → kolejne pytanie AI albo propozycja,
 * - restart: opis od nowa, finish { modules, applyShortcuts }: zapis modułów i zakończenie.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  if (!canComplete(g.access)) return jsonError(403, 'Початкове налаштування фірми заповнює власник або адміністратор фірми')
  const id = companyId!
  const userId = g.access.user.id
  const now = new Date().toISOString()
  const supabase = createServiceRoleClient()

  try {
    const { ready, row } = await loadOnboarding(id)
    if (!ready) return jsonError(500, 'У базі немає таблиці онбордингу. Запустіть скрипт scripts/182-onboarding-wywiad.sql.')
    const action = body.action as string

    if (action === 'start') {
      const saved = row ?? (await saveOnboarding(id, { required: false, status: 'in_progress' }))
      return NextResponse.json({ success: true, row: saved })
    }
    if (action === 'dismiss') {
      return NextResponse.json({ success: true, row: await saveOnboarding(id, { suggestion_dismissed_at: now }) })
    }

    if (action === 'company') {
      const s = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
      const name = s(body.name)
      if (!name) return jsonError(400, 'Вкажіть назву фірми')
      const address = s(body.address)
      const postal = s(body.postalCode, 10)
      const city = s(body.city, 100)
      if (!address || !postal || !city) return jsonError(400, 'Вкажіть повну адресу фірми (вулиця, індекс, населений пункт) – вона потрібна в рахунках')
      if (!/^\d{5}$/.test(postal)) return jsonError(400, 'Індекс вкажіть у форматі 00000')
      const update: Record<string, unknown> = { name, address, postal_code: postal, city, updated_at: now }
      if (typeof body.vatPayer === 'boolean') update.vat_payer = body.vatPayer
      const regon = s(body.regon, 14)
      if (regon) update.regon = regon
      const { error } = await supabase.from('companies').update(update).eq('id', id)
      if (error) return jsonError(500, 'Не вдалося зберегти дані фірми')
      // Основний КВЕД – необов'язковий, UA nie pobiera kodów z rejestru automatycznie
      const code = s(body.activityCode, 12)
      const saved = await saveOnboarding(id, {
        company_confirmed_at: now,
        status: row?.status === 'completed' ? 'completed' : 'in_progress',
        activity_code: code && /^\d{2}(\.?\d{1,2}(\.?\d{1,2})?)?$/.test(code) ? code : null,
      })
      return NextResponse.json({ success: true, row: saved, company: await loadCompany(id) })
    }

    if (action === 'restart') {
      const saved = await saveOnboarding(id, {
        conversation: [],
        description: null,
        analysis: null,
        suggested_modules: null,
        interview: null,
        status: row?.status === 'completed' ? 'completed' : 'in_progress',
      })
      return NextResponse.json({ success: true, row: saved })
    }

    if (action === 'answer') {
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 6000) : ''
      const conversation: ChatTurn[] = Array.isArray(row?.conversation) ? [...row!.conversation] : []
      if (!text && !body.force) return jsonError(400, 'Напишіть або розкажіть про фірму кілька речень')
      if (!text && !conversation.some(t => t.role === 'user')) return jsonError(400, 'Спочатку опишіть фірму')
      if (text && !conversation.some(t => t.role === 'user') && descriptionLength(text) < MIN_DESCRIPTION_CHARS) {
        return jsonError(400, `Опишіть фірму детальніше: щонайменше ${MIN_DESCRIPTION_CHARS} символів (уся діяльність, клієнти, проблеми).`)
      }
      // „Pomiń pytania” dopiero po opisaniu tematów wymaganych (czynności, problemy) albo po kilku pytaniach
      const asked = conversation.filter(t => t.role === 'ai').length
      const known = mergeCoverage(row?.interview?.coverage)
      const skipOk = canSkip(known, asked)
      if (body.force && !skipOk && !text) {
        const need = missingTopics(known, true).map(t => t.label.toLowerCase())
        return jsonError(400, `Щоб MiSKA підготувала пропозицію, опишіть ще: ${need.join(', ')}.`)
      }
      if (text) conversation.push({ role: 'user', text, at: now })
      const c = await loadCompany(id)
      const step = await onboardingStep(
        {
          name: String(c?.name ?? ''),
          nip: (c?.nip as string) ?? null,
          legalForm: (c?.legal_form as string) ?? null,
          taxForm: (c?.tax_form as string) ?? null,
          pkdMain: row?.activity_code ?? (c?.pkd_main as string) ?? null,
          pkdCodes: ((c?.pkd_codes as PkdCode[] | null) ?? []).map(k => ({ code: k.code, name: k.name, main: k.main })),
        },
        conversation,
        { force: !!body.force && skipOk, companyId: id, userId, coverage: row?.interview?.coverage ?? null },
      )
      if (step.question) conversation.push({ role: 'ai', text: step.question, at: new Date().toISOString() })
      const description = conversation.find(t => t.role === 'user')?.text ?? null
      const saved = await saveOnboarding(id, {
        conversation,
        description,
        status: row?.status === 'completed' ? 'completed' : 'in_progress',
        interview: { coverage: step.coverage, topic: step.topic },
        ...(step.proposal ? { analysis: step.proposal.analysis, suggested_modules: step.proposal } : {}),
      })
      return NextResponse.json({ success: true, row: saved, question: step.question, proposal: step.proposal, coverage: step.coverage })
    }

    if (action === 'finish') {
      const proposal = row?.suggested_modules as Proposal | null
      if (!proposal) return jsonError(400, 'Спочатку опишіть фірму, щоб MiSKA підготувала пропозицію')
      if (!row?.company_confirmed_at) return jsonError(400, 'Спочатку підтвердьте дані фірми')
      const chosen: Record<string, boolean> = {}
      const input = (body.modules && typeof body.modules === 'object' ? body.modules : {}) as Record<string, unknown>
      for (const m of proposal.modules) chosen[m.key] = typeof input[m.key] === 'boolean' ? (input[m.key] as boolean) : m.on
      const c = await loadCompany(id)
      const disabled = applyChoice((c?.disabled_modules as string[] | null) ?? [], chosen)
      const { error } = await supabase.from('companies').update({ disabled_modules: disabled, updated_at: now }).eq('id', id)
      if (error) return jsonError(500, 'Не вдалося зберегти модулі')

      // Układ panelu: skróty w górnym pasku tylko, gdy osoba nie ustawiła jeszcze własnych
      let shortcutsApplied = false
      if (body.applyShortcuts !== false && Array.isArray(proposal.shortcuts)) {
        const { data: u } = await supabase.from('users').select('nav_shortcuts').eq('id', userId).maybeSingle()
        const current = sanitizeShortcuts((u as { nav_shortcuts?: unknown } | null)?.nav_shortcuts)
        if (current.every(x => !x)) {
          const { error: se } = await supabase
            .from('users')
            .update({ nav_shortcuts: sanitizeShortcuts(proposal.shortcuts) })
            .eq('id', userId)
          shortcutsApplied = !se
        }
      }
      // Profil księgowy (lista dokumentów w miesiącu): tylko gdy księgowa go jeszcze nie założyła
      const a = proposal.analysis
      await supabase
        .from('accounting_profiles')
        .upsert(
          { company_id: id, has_car: a.hasCar, has_leasing: a.hasLeasing, has_foreign_subscriptions: a.foreignSubscriptions, business_type: a.businessType },
          { onConflict: 'company_id', ignoreDuplicates: true },
        )
        .then(
          () => undefined,
          () => undefined,
        )

      // Moduły „wkrótce” zaznaczone przez klienta i potrzeby własnymi słowami → raport superadmina
      const wishKeys = Array.isArray(body.upcoming) ? [...new Set((body.upcoming as unknown[]).filter(isUpcomingKey))] : []
      const other = typeof body.otherNeeds === 'string' && body.otherNeeds.trim() ? body.otherNeeds.trim().slice(0, 2000) : null

      const saved = await saveOnboarding(id, {
        status: 'completed',
        chosen_modules: chosen,
        module_wishes: { keys: wishKeys, other, at: now },
        shortcuts: shortcutsApplied ? proposal.shortcuts : null,
        completed_at: now,
        completed_by: userId,
      })
      return NextResponse.json({ success: true, row: saved, shortcutsApplied })
    }

    return jsonError(400, 'Невідома дія')
  } catch (e) {
    console.error('[onboarding]', e)
    return jsonError(500, 'Не вдалося зберегти онбординг')
  }
}
