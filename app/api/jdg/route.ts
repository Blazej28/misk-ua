import { apiError } from '@/lib/http/api-errors'
import { getSessionUser } from '@/lib/session'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { AccountingProfile, MonthlyChecklist, ChecklistItem, FAQPattern, ChecklistCategory } from '@/lib/types'
import {
  requireCompanyAccess,
  requireRowCompanyAccess,
  requireStaff,
  requireSuperAdminUser,
  requireUser,
  companyIdsForUser,
} from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isAccountantFor } from '@/lib/tax/access'
import { todayInCountry } from '@/lib/today'

// Kontrola dostępu dla akcji JDG (audyt bezpieczeństwa)
async function jdgGuard(action: string | null, p: Record<string, unknown>): Promise<NextResponse | null> {
  const supabase = createServiceRoleClient()
  switch (action) {
    case 'get-faq-patterns': {
      const u = await requireUser()
      return u.error ?? null
    }
    case 'get-all-faq-patterns':
    case 'get-accountant-checklists': {
      const u = await requireStaff()
      return u.error ?? null
    }
    case 'save-faq-pattern':
    case 'delete-faq-pattern': {
      const u = await requireSuperAdminUser()
      return u.error ?? null
    }
    case 'update-checklist-item':
    case 'delete-checklist-item': {
      const { data: item } = await supabase
        .from('checklist_items')
        .select('checklist_id')
        .eq('id', String(p.itemId ?? ''))
        .maybeSingle()
      if (!item) return apiError(404, 'not_found')
      const g = await requireRowCompanyAccess('monthly_checklists', item.checklist_id, {
        permission: 'documents',
        write: true,
      })
      return g.error ?? null
    }
    // Status miesiąca i notatka księgowej: tylko księgowa firmy (audyt C2-01; ekran ma ten przełącznik tylko w widoku księgowej)
    case 'update-month-status': {
      const g = await requireRowCompanyAccess('monthly_checklists', String(p.checklistId ?? ''), {
        permission: 'documents',
        write: true,
      })
      if (g.error) return g.error
      return isAccountantFor(g.access) ? null : apiError(403, 'books_by_accountant')
    }
    case 'add-checklist-item': {
      const g = await requireRowCompanyAccess('monthly_checklists', String(p.checklistId ?? ''), {
        permission: 'documents',
        write: true,
      })
      return g.error ?? null
    }
    case 'regenerate-checklist': {
      const g = await requireRowCompanyAccess('monthly_checklists', String(p.checklistId ?? ''), {
        permission: 'documents',
        write: true,
      })
      if (g.error) return g.error
      if (g.companyId !== p.companyId) return apiError(403, 'forbidden')
      return null
    }
    // Zapis profilu księgowego i potwierdzenie kompletu: bez „Tylko podgląd” (D-M1, przegląd 15.12).
    // Profil (forma opodatkowania, VAT, notatki księgowej) – uprawnienie „Finanse”, komplet dokumentów –
    // „Dokumenty”; Fakturzysta tego nie zmienia
    case 'save-accounting-profile': {
      const g = await requireCompanyAccess(String(p.companyId ?? ''), { permission: 'finance', write: true })
      return g.error ?? null
    }
    case 'confirm-documents-complete': {
      const g = await requireCompanyAccess(String(p.companyId ?? ''), { permission: 'documents', write: true })
      return g.error ?? null
    }
    default: {
      const g = await requireCompanyAccess(String(p.companyId ?? ''), { view: 'accounting' })
      return g.error ?? null
    }
  }
}

// GET - Pobieranie danych JDG
export async function GET(request: Request) {
  {
    const __sp = new URL(request.url).searchParams
    const __e = await jdgGuard(__sp.get('action'), Object.fromEntries(__sp))
    if (__e) return __e
  }
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const action = searchParams.get('action')
    const companyId = searchParams.get('companyId')
    const month = searchParams.get('month')

    switch (action) {
      // Pobierz profil księgowy firmy
      case 'get-accounting-profile': {
        if (!companyId) {
          return apiError(400, 'company_missing')
        }

        const { data, error } = await supabase
          .from('accounting_profiles')
          .select('*')
          .eq('company_id', companyId)
          .maybeSingle()

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, profile: data })
      }

      // Pobierz checklistę miesiąca
      case 'get-monthly-checklist': {
        if (!companyId || !month) {
          return NextResponse.json({ success: false, error: 'Brak companyId lub month' }, { status: 400 })
        }

        // Pobierz lub utwórz checklistę
        let { data: checklist, error } = await supabase
          .from('monthly_checklists')
          .select('*')
          .eq('company_id', companyId)
          .eq('month', month)
          .maybeSingle()

        if (error && error.code !== 'PGRST116') {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        // Jeśli nie ma checklisty, utwórz nową
        if (!checklist) {
          const { data: newChecklist, error: createError } = await supabase
            .from('monthly_checklists')
            .insert({
              company_id: companyId,
              month: month,
              month_status: 'dokumenty_niekompletne',
            })
            .select()
            .single()

          if (createError) {
            return NextResponse.json(
              { success: false, error: safeErrorText(createError?.message) },
              { status: safeErrorStatus(createError?.message) },
            )
          }

          checklist = newChecklist

          // Wygeneruj pozycje checklisty na podstawie profilu
          await generateChecklistItems(supabase, checklist.id, companyId)
        }

        // Pobierz pozycje checklisty
        const { data: items, error: itemsError } = await supabase
          .from('checklist_items')
          .select('*')
          .eq('checklist_id', checklist.id)
          .order('category', { ascending: true })
          .order('name', { ascending: true })

        if (itemsError) {
          return NextResponse.json(
            { success: false, error: safeErrorText(itemsError?.message) },
            { status: safeErrorStatus(itemsError?.message) },
          )
        }

        return NextResponse.json({
          success: true,
          checklist: checklist,
          items: items || [],
        })
      }

      // Pobierz wszystkie wzorce FAQ
      case 'get-faq-patterns': {
        const { data, error } = await supabase
          .from('faq_patterns')
          .select('*')
          .eq('is_active', true)
          .order('category', { ascending: true })
          .order('display_name', { ascending: true })

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, patterns: data || [] })
      }

      // Pobierz wszystkie wzorce FAQ (dla admina)
      case 'get-all-faq-patterns': {
        const { data, error } = await supabase
          .from('faq_patterns')
          .select('*')
          .order('category', { ascending: true })
          .order('display_name', { ascending: true })

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, patterns: data || [] })
      }

      // Pobierz checklisty dla wszystkich firm (widok księgowej)
      case 'get-accountant-checklists': {
        const __me = await requireUser()
        if (__me.error) return __me.error
        // Bez firm, w których osoba ma tylko „Tylko podgląd” (przegląd 15.12, D-L8)
        const __ids = await companyIdsForUser(__me.user, { withoutViewer: true })
        let __q = supabase
          .from('monthly_checklists')
          .select(
            `
            *,
            companies:company_id (id, name, nip)
          `,
          )
          .eq('month', month || todayInCountry().slice(0, 7))
          .order('month_status', { ascending: true })
        if (__ids) __q = __q.in('company_id', __ids)
        const { data, error } = await __q

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, checklists: data || [] })
      }

      default:
        return apiError(400, 'unknown_action')
    }
  } catch (error) {
    console.error('JDG API GET error:', error)
    return apiError(500, 'server')
  }
}

// POST - Tworzenie/aktualizacja danych JDG
export async function POST(request: Request) {
  {
    const __b = await request
      .clone()
      .json()
      .catch(() => ({}))
    const __e = await jdgGuard(__b?.action ?? null, __b ?? {})
    if (__e) return __e
  }
  try {
    const supabase = createServiceRoleClient()
    const body = await request.json()
    const { action } = body

    switch (action) {
      // Zapisz/aktualizuj profil księgowy
      case 'save-accounting-profile': {
        const { companyId, profile } = body

        if (!companyId) {
          return apiError(400, 'company_missing')
        }

        // Upsert - wstaw lub zaktualizuj
        const { data, error } = await supabase
          .from('accounting_profiles')
          .upsert(
            {
              company_id: companyId,
              taxation_form: profile.taxation_form || 'not_set',
              vat_status: profile.vat_status || 'no_vat',
              business_type: profile.business_type || 'services',
              has_leasing: profile.has_leasing || false,
              has_car: profile.has_car || false,
              has_company_phone: profile.has_company_phone || false,
              has_foreign_subscriptions: profile.has_foreign_subscriptions || false,
              has_insurance_policies: profile.has_insurance_policies || false,
              accountant_notes: profile.accountant_notes || null,
              updated_at: new Date().toISOString(),
            },
            {
              onConflict: 'company_id',
            },
          )
          .select()
          .single()

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, profile: data })
      }

      // Aktualizuj status miesiąca
      case 'update-month-status': {
        const { checklistId, status, notes } = body

        if (!checklistId) {
          return NextResponse.json({ success: false, error: 'Brak checklistId' }, { status: 400 })
        }

        const updateData: Record<string, unknown> = {
          month_status: status,
          updated_at: new Date().toISOString(),
        }

        if (notes !== undefined) {
          updateData.accountant_notes = notes
        }

        const { data, error } = await supabase
          .from('monthly_checklists')
          .update(updateData)
          .eq('id', checklistId)
          .select()
          .single()

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, checklist: data })
      }

      // Klient potwierdza "To już wszystkie dokumenty"
      case 'confirm-documents-complete': {
        const { companyId, month } = body
        // Kto potwierdził – zawsze z sesji, nie z treści zapytania (D-M1)
        const userId = (await getSessionUser())?.id ?? null

        if (!companyId || !month) {
          return NextResponse.json({ success: false, error: 'Brak companyId lub month' }, { status: 400 })
        }

        const { data, error } = await supabase
          .from('monthly_checklists')
          .update({
            client_confirmed_complete: true,
            client_confirmed_at: new Date().toISOString(),
            client_confirmed_by: userId,
            month_status: 'dokumenty_przyjete',
            updated_at: new Date().toISOString(),
          })
          .eq('company_id', companyId)
          .eq('month', month)
          .select()
          .single()

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, checklist: data })
      }

      // Aktualizuj status pozycji checklisty
      case 'update-checklist-item': {
        const { itemId, status, notes, documentId } = body

        if (!itemId) {
          return NextResponse.json({ success: false, error: 'Brak itemId' }, { status: 400 })
        }

        const updateData: Record<string, unknown> = {
          updated_at: new Date().toISOString(),
        }

        if (status !== undefined) updateData.status = status
        if (notes !== undefined) updateData.notes = notes
        if (documentId !== undefined) {
          // Dokument musi być z firmy tej listy kontrolnej (przegląd 15.12, D-L8)
          if (documentId) {
            const { data: it } = await supabase
              .from('checklist_items')
              .select('checklist_id')
              .eq('id', itemId)
              .maybeSingle()
            const { data: cl } = it?.checklist_id
              ? await supabase.from('monthly_checklists').select('company_id').eq('id', it.checklist_id).maybeSingle()
              : { data: null }
            const cid = (cl?.company_id as string | undefined) ?? null
            const { data: doc } = cid
              ? await supabase
                  .from('documents')
                  .select('id')
                  .eq('id', String(documentId))
                  .eq('company_id', cid)
                  .maybeSingle()
              : { data: null }
            if (!doc) return apiError(400, 'document_not_found')
          }
          updateData.document_id = documentId || null
        }

        const { data, error } = await supabase
          .from('checklist_items')
          .update(updateData)
          .eq('id', itemId)
          .select()
          .single()

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, item: data })
      }

      // Dodaj pozycję do checklisty
      case 'add-checklist-item': {
        const { checklistId, category, name, notes } = body

        if (!checklistId || !category || !name) {
          return NextResponse.json({ success: false, error: 'Brak wymaganych pól' }, { status: 400 })
        }

        const { data, error } = await supabase
          .from('checklist_items')
          .insert({
            checklist_id: checklistId,
            category,
            name,
            notes,
            status: 'expected',
            auto_generated: false,
          })
          .select()
          .single()

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, item: data })
      }

      // Usuń pozycję checklisty
      case 'delete-checklist-item': {
        const { itemId } = body

        if (!itemId) {
          return NextResponse.json({ success: false, error: 'Brak itemId' }, { status: 400 })
        }

        const { error } = await supabase.from('checklist_items').delete().eq('id', itemId)

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true })
      }

      // Faq patterns

      // Utwórz/aktualizuj wzorzec FAQ
      case 'save-faq-pattern': {
        const { pattern } = body

        if (!pattern.intent_key || !pattern.display_name) {
          return NextResponse.json({ success: false, error: 'Brak wymaganych pól' }, { status: 400 })
        }

        const { data, error } = await supabase
          .from('faq_patterns')
          .upsert(
            {
              intent_key: pattern.intent_key,
              display_name: pattern.display_name,
              sample_questions: pattern.sample_questions || [],
              answer_template: pattern.answer_template || null,
              requires_accountant_approval: pattern.requires_accountant_approval ?? true,
              category: pattern.category || 'general',
              is_active: pattern.is_active ?? true,
              updated_at: new Date().toISOString(),
            },
            {
              onConflict: 'intent_key',
            },
          )
          .select()
          .single()

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, pattern: data })
      }

      // Usuń wzorzec FAQ
      case 'delete-faq-pattern': {
        const { patternId } = body

        if (!patternId) {
          return NextResponse.json({ success: false, error: 'Brak patternId' }, { status: 400 })
        }

        const { error } = await supabase.from('faq_patterns').delete().eq('id', patternId)

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true })
      }

      // Regeneruj checklistę na podstawie profilu
      case 'regenerate-checklist': {
        const { checklistId, companyId } = body

        if (!checklistId || !companyId) {
          return NextResponse.json({ success: false, error: 'Brak checklistId lub companyId' }, { status: 400 })
        }

        // Usuń tylko auto-generowane pozycje
        await supabase.from('checklist_items').delete().eq('checklist_id', checklistId).eq('auto_generated', true)

        // Wygeneruj nowe
        await generateChecklistItems(supabase, checklistId, companyId)

        // Pobierz zaktualizowaną listę
        const { data: items, error } = await supabase
          .from('checklist_items')
          .select('*')
          .eq('checklist_id', checklistId)
          .order('category', { ascending: true })
          .order('name', { ascending: true })

        if (error) {
          return NextResponse.json(
            { success: false, error: safeErrorText(error?.message) },
            { status: safeErrorStatus(error?.message) },
          )
        }

        return NextResponse.json({ success: true, items: items || [] })
      }

      default:
        return apiError(400, 'unknown_action')
    }
  } catch (error) {
    console.error('JDG API POST error:', error)
    return apiError(500, 'server')
  }
}

// HELPER: Generuj pozycje checklisty na podstawie profilu
async function generateChecklistItems(
  supabase: ReturnType<typeof createServiceRoleClient>,
  checklistId: string,
  companyId: string,
) {
  // Pobierz profil księgowy
  const { data: profile } = await supabase
    .from('accounting_profiles')
    .select('*')
    .eq('company_id', companyId)
    .maybeSingle()

  const items: Array<{
    checklist_id: string
    category: ChecklistCategory
    name: string
    status: string
    auto_generated: boolean
  }> = []

  // Zawsze wymagane dokumenty
  items.push(
    {
      checklist_id: checklistId,
      category: 'sales_invoices',
      name: 'Faktury sprzedaży',
      status: 'expected',
      auto_generated: true,
    },
    {
      checklist_id: checklistId,
      category: 'cost_invoices',
      name: 'Faktury kosztowe',
      status: 'expected',
      auto_generated: true,
    },
    {
      checklist_id: checklistId,
      category: 'bank_documents',
      name: 'Wyciąg bankowy',
      status: 'expected',
      auto_generated: true,
    },
  )

  // Na podstawie profilu
  if (profile) {
    // ZUS
    items.push(
      {
        checklist_id: checklistId,
        category: 'zus',
        name: 'Deklaracja ZUS DRA',
        status: 'expected',
        auto_generated: true,
      },
      {
        checklist_id: checklistId,
        category: 'zus',
        name: 'Potwierdzenie przelewu ZUS',
        status: 'expected',
        auto_generated: true,
      },
    )

    // VAT (jeśli VAT-owiec)
    if (profile.vat_status === 'vat_active') {
      items.push({
        checklist_id: checklistId,
        category: 'taxes',
        name: 'JPK_V7',
        status: 'expected',
        auto_generated: true,
      })
    }

    // Leasing
    if (profile.has_leasing) {
      items.push({
        checklist_id: checklistId,
        category: 'leasing',
        name: 'Faktura za leasing',
        status: 'expected',
        auto_generated: true,
      })
    }

    // Samochód firmowy
    if (profile.has_car) {
      items.push(
        {
          checklist_id: checklistId,
          category: 'car',
          name: 'Faktury za paliwo',
          status: 'expected',
          auto_generated: true,
        },
        {
          checklist_id: checklistId,
          category: 'car',
          name: 'Ewidencja przebiegu (jeśli dotyczy)',
          status: 'expected',
          auto_generated: true,
        },
      )
    }

    // Telefon firmowy
    if (profile.has_company_phone) {
      items.push({
        checklist_id: checklistId,
        category: 'phone',
        name: 'Faktura za telefon',
        status: 'expected',
        auto_generated: true,
      })
    }

    // Subskrypcje zagraniczne
    if (profile.has_foreign_subscriptions) {
      items.push({
        checklist_id: checklistId,
        category: 'subscriptions',
        name: 'Faktury za subskrypcje (np. Microsoft, Adobe)',
        status: 'expected',
        auto_generated: true,
      })
    }

    // Polisy ubezpieczeniowe
    if (profile.has_insurance_policies) {
      items.push({
        checklist_id: checklistId,
        category: 'insurance',
        name: 'Dokumenty ubezpieczeniowe',
        status: 'expected',
        auto_generated: true,
      })
    }
  } else {
    // Domyślny ZUS bez profilu
    items.push({
      checklist_id: checklistId,
      category: 'zus',
      name: 'Deklaracja ZUS DRA',
      status: 'expected',
      auto_generated: true,
    })
  }

  // Wstaw pozycje
  if (items.length > 0) {
    await supabase.from('checklist_items').insert(items)
  }
}
