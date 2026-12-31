import type { SupabaseClient } from '@supabase/supabase-js'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { AT as MISKA_AT } from '@/lib/si-msk/assistant-actions-texts'
import { agendaTools } from '@/lib/si-msk/assistant-agenda'
import { assistantAbsenceTools } from '@/lib/si-msk/assistant-absence-tools'
import { assistantTripTools } from '@/lib/si-msk/assistant-trip-tools'
import { assistantPostingTools } from '@/lib/si-msk/assistant-posting-tools'
import { briefTool } from '@/lib/si-msk/brief'
import { anomalyTool } from '@/lib/si-msk/anomalies'
import { dunningTool } from '@/lib/si-msk/dunning'
import { actionLogTool } from '@/lib/si-msk/action-log'
import { memoryTool } from '@/lib/si-msk/user-memory'
import { suggestionTool } from '@/lib/si-msk/suggestions'
import { unpaidResetTool } from '@/lib/si-msk/unpaid-reset-tool'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { moduleManagerTool } from '@/lib/si-msk/module-manager'

/**
 * Narzędzia MiSKi, wśród których są zapisy (lista zapisów: WRITE_GUARDS w pending-writes-core.ts), z tymi samymi
 * warunkami dostępu w rozmowie i przy wykonaniu potwierdzonego zapisu (/api/si-msk/potwierdz, TAK na WhatsAppie).
 * Jedno miejsce = zapis po kliknięciu nigdy nie ma szerszych uprawnień niż osoba ma w tej chwili.
 */

export interface WriteToolsAccess {
  userId: string
  role: string | null
  permissions: readonly string[]
  isSuperAdmin: boolean
  /** „Widok jako” – bez zapisów w imieniu oglądanej osoby */
  preview: boolean
}

/** Okienko MiSKi w aplikacji (tryb asystentki). */
export function appWriteTools(o: {
  supabase: SupabaseClient
  companyId: string
  access: WriteToolsAccess
  sections: readonly string[]
  actions: MiskaAssistantAction[]
}) {
  const { supabase, companyId, access, sections, actions } = o
  const userId = access.userId
  const hr = access.isSuperAdmin || access.permissions.includes('hr')
  return {
    ...agendaTools({ supabase, companyId, userId, sections, actions }),
    // planowane nieobecności firmy (nie w podglądzie „jako użytkownik”)
    ...(!access.preview ? assistantAbsenceTools({ supabase, companyId, userId }) : {}),
    // delegacje: rozliczenia, bilety i hotele (tylko z uprawnieniem Kadry i płace)
    ...(!access.preview && hr ? assistantTripTools({ supabase, companyId, userId }) : {}),
    // delegowanie za granicę (A1): pracownik o swój wyjazd, Kadry – rejestr, nowe delegowanie, numer A1 / zgłoszenia
    ...(!access.preview ? assistantPostingTools({ supabase, companyId, userId, hr }) : {}),
    ...(!access.isSuperAdmin
      ? {
          poranny_brief: briefTool({ supabase, companyId, userId, sections, actions, role: access.role }),
          zapisz_sugestie: suggestionTool({ supabase, companyId, userId, actions }),
        }
      : {}),
    // moduły programu: odczyt dla każdego, włączanie / wyłączanie tylko Właściciel firmy albo superadmin (po „Zapisz”)
    moduly: moduleManagerTool({
      supabase,
      companyId,
      userId,
      canEdit: !access.preview && (access.isSuperAdmin || access.role === 'company_owner'),
      canHide: !access.preview && !access.isSuperAdmin,
      isSuperAdmin: access.isSuperAdmin,
      isAccountant: isCompanyAccountantRole(access.role),
      actions,
    }),
    ...(sections.includes('costs') || sections.includes('taxes')
      ? { anomalie: anomalyTool({ supabase, companyId, userId, sections, actions, role: access.role }) }
      : {}),
    // zaległe zakupy „od nowa” – to samo uprawnienie co przycisk w Zakupach (Dokumenty)
    ...(!access.preview &&
    sections.includes('costs') &&
    (access.isSuperAdmin || access.permissions.includes('documents'))
      ? { wyzeruj_zalegle: unpaidResetTool({ supabase, companyId }) }
      : {}),
    ...(sections.includes('sales')
      ? {
          windykacja: dunningTool({
            supabase,
            companyId,
            canEdit: access.isSuperAdmin || access.permissions.includes('invoices'),
            actions,
          }),
        }
      : {}),
    ...(!access.isSuperAdmin && !access.preview
      ? {
          dziennik: actionLogTool({ supabase, userId, actions }),
          pamiec: memoryTool({
            supabase,
            userId,
            companyId,
            actions,
            labels: { saved: MISKA_AT.memorySaved, forgot: MISKA_AT.memoryForgot, askFirst: MISKA_AT.askFirstSet },
          }),
        }
      : {}),
  }
}

/** MiSKa na WhatsAppie (lib/si-msk/ask.ts): delegacje i delegowanie. */
export function whatsappWriteTools(o: {
  supabase: SupabaseClient
  companyId: string
  userId: string
  permissions: readonly string[]
  isSuperAdmin: boolean
}) {
  const hr = o.isSuperAdmin || o.permissions.includes('hr')
  return {
    ...(hr ? assistantTripTools({ supabase: o.supabase, companyId: o.companyId, userId: o.userId }) : {}),
    ...assistantPostingTools({ supabase: o.supabase, companyId: o.companyId, userId: o.userId, hr }),
  }
}
