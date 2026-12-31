import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { canView, type ViewArea } from '@/lib/team'
import { getsProtocolNotice, SITE_PROTOCOL_NOTIFICATION } from '@/lib/invoicing/site-protocol-notify-core'
import { STATEMENT_NOTICE_KIND } from '@/lib/bank/statement-files-core'
import { getCompanyModules } from '@/lib/modules/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

// Obszar, którego dotyczy powiadomienie danego typu; nieznane typy traktujemy jak księgowe
const NOTIFICATION_AREA: Record<string, ViewArea> = {
  missing_documents: 'documents',
  retention_reminder: 'invoices',
  bank_uncovered: 'bank',
  tax_due: 'finance',
  tax_missing_info: 'finance',
  policy_reminder: 'fleet',
  payment_due: 'invoices',
  // WZ od dostawców bez faktury (14 dni) – dla osób od faktur zakupowych
  wz_without_invoice: 'invoices',
  contract_reminder: 'hr',
  medical_reminder: 'hr',
}
// Nowy mail na adres firmy (Moje dokumenty) – dla osób z dostępem do dokumentów
const areaOf = (type: string | null | undefined, kind?: unknown): ViewArea =>
  kind === 'email_received' ? 'documents' : (NOTIFICATION_AREA[type ?? ''] ?? 'accounting')
const kindOf = (metadata: unknown) =>
  metadata && typeof metadata === 'object' ? (metadata as { kind?: unknown }).kind : undefined
// Nowy protokół od protokolanta: wszyscy w firmie poza Kadrami i księgowymi
// (gdy firma wyłączyła moduł protokołów, tych powiadomień nie pokazujemy nikomu)
const visibleFor = (
  role: string | null,
  permissions: Parameters<typeof canView>[1],
  type: string | null | undefined,
  protocolsOn = true,
  kind?: unknown,
) =>
  type === SITE_PROTOCOL_NOTIFICATION
    ? protocolsOn && getsProtocolNotice(role)
    : kind === 'document_forwarded' ||
        kind === 'document_new' ||
        kind === 'ksef_new' ||
        kind === 'document_flow' ||
        kind === 'module_request' ||
        kind === STATEMENT_NOTICE_KIND
      ? true // „Przekaż do…”, nowe dokumenty dla księgowej, pytania o wyjaśnienie: powiadomienie ma assigned_to, więc widzi je tylko wybrana osoba
      : kind === 'email_received'
        ? // Nowy mail do obróbki: Właściciel, Administrator, fakturzystka i inni z dostępem do dokumentów albo faktur (bez roli Pracownik)
          role !== 'employee' && (canView(role, permissions, 'documents') || canView(role, permissions, 'invoices'))
        : canView(role as Parameters<typeof canView>[0], permissions, areaOf(type, kind))

// GET /api/notifications?company_id=xxx&user_id=xxx&status=unread
// Pobiera powiadomienia dla użytkownika/firmy (z filtrowaniem czy powiadomienie jest dla niego)
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'))
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const company_id = searchParams.get('company_id')
  // Zawsze bieżący zalogowany użytkownik, nie parametr z adresu
  const user_id = __g.access.user.id
  const myRole = __g.access.isSuperAdmin ? 'company_owner' : __g.access.role
  const status = searchParams.get('status') // 'unread' | 'read' | 'all'

  if (!company_id) {
    return NextResponse.json({ error: 'Missing company_id parameter' }, { status: 400 })
  }

  try {
    let query = supabase
      .from('client_notifications')
      .select('*')
      .eq('company_id', company_id)
      .order('created_at', { ascending: false })

    // Filtruj powiadomienia:
    // 1. Powiadomienia bez assigned_to (dla wszystkich)
    // 2. Powiadomienia przypisane do bieżącego użytkownika
    // 3. Powiadomienia przesłane do bieżącego użytkownika
    if (user_id) {
      query = query.or(`assigned_to.is.null,` + `assigned_to.eq.${user_id},` + `forwarded_to.eq.${user_id}`)
    }

    if (status && status !== 'all') {
      query = query.eq('status', status)
    }

    // Policz nieprzeczytane
    let unreadQuery = supabase
      .from('client_notifications')
      .select('id, type, metadata')
      .eq('company_id', company_id)
      .eq('status', 'unread')

    if (user_id) {
      unreadQuery = unreadQuery.or(`assigned_to.is.null,` + `assigned_to.eq.${user_id},` + `forwarded_to.eq.${user_id}`)
    }

    // Wydajność: lista, moduły firmy i licznik nieprzeczytanych naraz (wcześniej po kolei – 3 rundy do bazy)
    const [{ data: rows, error }, companyModules, { data: unreadRows }] = await Promise.all([
      query.limit(100),
      getCompanyModules(company_id),
      allRows(unreadQuery),
    ])

    if (error) {
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    }
    // Tylko powiadomienia z obszarów, do których osoba ma dostęp (np. rola Kadry nie dostaje księgowych)
    const protocolsOn = companyModules.site_protocols
    const visible = (rows ?? []).filter(n =>
      visibleFor(myRole, __g.access.permissions, n.type, protocolsOn, kindOf(n.metadata)),
    )
    const notifications = visible.slice(0, 50)

    const unreadCount = (unreadRows ?? []).filter(n =>
      visibleFor(myRole, __g.access.permissions, n.type, protocolsOn, kindOf(n.metadata)),
    ).length

    return NextResponse.json({
      notifications,
      unread_count: unreadCount || 0,
    })
  } catch (error) {
    console.error('Get notifications error:', error)
    return NextResponse.json({ error: 'Failed to get notifications' }, { status: 500 })
  }
}

// PATCH /api/notifications
// Oznacza powiadomienia jako przeczytane lub zmienia status
export async function PATCH(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  for (const __id of Array.isArray(__b?.notification_ids) ? __b.notification_ids : []) {
    const __g = await requireRowCompanyAccess('client_notifications', String(__id), { write: false })
    if (__g.error) return __g.error
  }
  const supabase = createServiceRoleClient()

  try {
    const { notification_ids, status = 'read' } = await request.json()

    if (!notification_ids || !Array.isArray(notification_ids)) {
      return NextResponse.json({ error: 'Missing notification_ids array' }, { status: 400 })
    }
    // Tylko znane statusy (przegląd 15.12, D-L8)
    if (!['read', 'unread', 'resolved'].includes(String(status))) return apiError(400, 'unknown_status')

    const { error } = await supabase
      .from('client_notifications')
      .update({
        status,
        read_at: status === 'read' ? new Date().toISOString() : null,
      })
      .in('id', notification_ids)

    if (error) {
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    }

    return NextResponse.json({ success: true, updated: notification_ids.length })
  } catch (error) {
    console.error('Update notifications error:', error)
    return NextResponse.json({ error: 'Failed to update notifications' }, { status: 500 })
  }
}
