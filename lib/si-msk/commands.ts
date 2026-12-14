import { createServiceRoleClient } from '@/lib/supabase/server'
import type { CompanyAccess } from '@/lib/auth/company-access'
import { addMessage } from '@/lib/messages/service'
import { normalizeText, type WaContext } from '@/lib/whatsapp/router'
import { accountantThreadFor, hasMessagePrefix, stripMessagePrefix } from '@/lib/whatsapp/actions/message'
import { projectCostAction } from '@/lib/whatsapp/actions/project-cost'
import { absenceAction } from '@/lib/whatsapp/actions/absence'
import { purchaseNoticeAction } from '@/lib/whatsapp/actions/purchase-notice'
import { inspectionCommand } from '@/lib/inspections/miska'
import { handleContractChat, mayBeContractChat } from '@/lib/hr/contracts/register-chat'
import { mailCommandFor, type MailCommandAction } from '@/lib/si-msk/commands-core'
import { isHelpCommand, panelHelpText } from '@/lib/si-msk/commands-core'
import { findScreen, openTarget, type MiskaAssistantAction, type MiskaScreen } from '@/lib/si-msk/assistant-actions-core'
import { AT, OPEN_VERBS, SCREEN_ALIASES, SCREEN_STOP_WORDS } from '@/lib/si-msk/assistant-actions-texts'

/**
 * Команди в чаті MiSKA в застосунку – ті самі, що через WhatsApp (без телефону і без відповіді ТАК/НІ):
 * витрата до проєкту, повідомлення бухгалтеру, список команд. Документ (файл скріпкою) додається у вікні чату
 * через /api/documents/upload, пропозиція із запиту і чернетка рахунку працюють як раніше. Повертає null, коли повідомлення не команда.
 */
export interface MiskaCommandResult {
  reply: string
  /** Назва команди для журналу розмов MiSKA */
  intent: string
  /** Sprawa przekazana księgowej (do statystyk skuteczności MiSKI) */
  forwarded?: boolean
  /** Akcja do wykonania na otwartym ekranie (Poczta: załączniki → okno „Co z tym zrobić?”) */
  clientAction?: { type: 'mail-attachments'; action: MailCommandAction; attIds: string[] }
  /** Akcje asystentki w oknie czatu (otwórz ekran) */
  actions?: MiskaAssistantAction[]
}

/** Co jest otwarte na ekranie osoby (wysyła okno czatu; MiSKA nie widzi treści maili w bazie). */
export interface MiskaPageContext {
  mail?: { subject: string; from: string; attachments: { id: string; name: string }[] }
}


/** Розмова з бухгалтером для повідомлень із чату MiSKA («MiSKA: <особа>»). */
export const MISKA_THREAD_PREFIX = 'MiSKA'

export async function runMiskaCommand(input: { companyId: string; access: CompanyAccess; question: string; page?: MiskaPageContext | null; screens?: readonly MiskaScreen[] }): Promise<MiskaCommandResult | null> {
  const { companyId, access } = input
  const text = input.question.trim()
  const normalized = normalizeText(text)
  if (!text) return null

  if (isHelpCommand(normalized)) return { intent: 'polecenie: pomoc', reply: panelHelpText() }

  // „Otwórz Zakupy”, „przejdź do Poczty”: tylko ekrany z menu tej osoby; niepewne dopasowanie idzie do modelu (narzędzie otworz_ekran)
  const target = input.screens?.length ? openTarget(normalized, OPEN_VERBS) : null
  if (target) {
    const { screen } = findScreen(target, input.screens!, { normalize: normalizeText, stop: SCREEN_STOP_WORDS, aliases: SCREEN_ALIASES })
    if (screen) return { intent: 'polecenie: otwórz ekran', reply: AT.opening(screen.title), actions: [{ type: 'navigate', href: screen.href, title: screen.title }] }
  }

  // Відкритий лист у Пошті: дії з вкладеннями виконує екран Пошти (ті самі вікна, що й кнопка «Що з цим зробити?»)
  const mailCmd = mailCommandFor(normalized)
  if (mailCmd) {
    const m = input.page?.mail
    if (!m) return { intent: 'polecenie: załączniki maila', reply: 'Відкрийте лист у **Пошті** (меню → Пошта) і напишіть це ще раз у цьому віконці – тоді я побачу його вкладення. Можна також натиснути ✨ «Що з цим зробити?» біля вкладення.' }
    if (!m.attachments.length) return { intent: 'polecenie: załączniki maila', reply: `Лист «${m.subject || 'без теми'}» не має вкладень. Виділіть мишкою частину тексту – з'явиться панель: Зробити PDF, Надіслати, Нотатка, Нагадування.` }
    const atts = mailCmd.which === 'all' ? m.attachments : mailCmd.which.map(n => m.attachments[n < 0 ? m.attachments.length - 1 : n - 1]).filter((a): a is { id: string; name: string } => !!a)
    if (!atts.length) return { intent: 'polecenie: załączniki maila', reply: `У цьому листі ${m.attachments.length} вкладень: ${m.attachments.map((a, i) => `${i + 1}. ${a.name}`).join(', ')}. Напишіть, якого стосується команда.` }
    const what: Record<MailCommandAction, string> = {
      analyze: 'перевіряю, що це, і показую, що з цим можна зробити',
      save: 'зберігаю в Моїх документах',
      purchase: 'додаю до Закупівель',
      invoice: 'готую чернетку рахунку',
      protocol: 'відкриваю протокол',
      policy: 'відкриваю прив’язку до поліса',
      worker: 'відкриваю додавання до картки працівника',
      contract: 'відкриваю вибір папки і договору',
      project: 'відкриваю прив’язку до проєкту',
      coworker: 'відкриваю надсилання колезі',
      mail: 'готую лист із цими файлами',
      sign: 'відкриваю підпис і печатку',
      tax: 'переношу до Податки та ЄСВ',
    }
    return {
      intent: `polecenie: załączniki maila (${mailCmd.action})`,
      reply: `📎 ${atts.map(a => a.name).join(', ')}: зберігаю в Моїх документах і ${what[mailCmd.action]} – вікно «Що з цим зробити?» відкриється поруч.`,
      clientAction: { type: 'mail-attachments', action: mailCmd.action, attIds: atts.map(a => a.id) },
    }
  }

  if (hasMessagePrefix(normalized)) {
    const body = stripMessagePrefix(text, normalized)
    if (!body) return { intent: 'polecenie: do księgowej', reply: 'Напишіть текст після «бухгалтеру:», напр. «бухгалтеру: чи можу я віднести ноутбук до витрат?»' }
    const threadId = await accountantThreadFor(companyId, { id: access.user.id, name: access.user.name || access.user.email }, MISKA_THREAD_PREFIX)
    if (!threadId) return { intent: 'polecenie: do księgowej', reply: 'У цій фірмі ще немає бухгалтера чи адміністратора, якому я можу передати повідомлення.' }
    const res = await addMessage({ companyId, threadId, senderId: access.user.id, body: body.slice(0, 10000), files: [], needsSignature: false, skipWhatsAppForward: true, authorKind: 'client', channel: 'app' })
    if ('error' in res) return { intent: 'polecenie: do księgowej', reply: 'Не вдалося передати повідомлення. Спробуйте ще раз за хвилину.' }
    return { intent: 'polecenie: do księgowej', forwarded: true, reply: '✉️ Передала повідомлення бухгалтеру. Відповідь побачите в Повідомленнях (також прийде сповіщення в дзвіночку).' }
  }

  // umowy pracownicze: projekt z kartoteki, dopytanie o brakujące dane, aneks (zatwierdzenie tylko w panelu)
  if (mayBeContractChat(normalized)) {
    const reply = await handleContractChat({ companyId, userId: access.user.id, canHr: access.isSuperAdmin || access.permissions.includes('hr'), source: 'miska' }, text)
    if (reply) return { intent: 'polecenie: umowa pracownicza', reply }
  }

  // «у мене перевірка ЄСВ, підготуй документи з 01.2025 до 06.2025» → Мої документи → «Перевірка від держоргану»
  const inspection = await inspectionCommand({ companyId, access, text })
  if (inspection) return inspection

  const ctx = await panelContext(companyId, access, text, normalized)
  // «мене не буде з 21.12 по 04.01» → запланована відсутність (панель календаря)
  if (!(access.previewBy ?? access.user.previewBy) && (await absenceAction.match(ctx))) {
    const r = await absenceAction.handle(ctx)
    if (r) return { intent: 'polecenie: planowana nieobecność', reply: r.reply }
  }
  if (await purchaseNoticeAction.match(ctx)) {
    const r = await purchaseNoticeAction.handle(ctx)
    if (r) return { intent: 'polecenie: zapowiedź zakupu', reply: r.reply }
  }
  if (await projectCostAction.match(ctx)) {
    const r = await projectCostAction.handle(ctx)
    if (r) return { intent: 'polecenie: koszt projektu', reply: r.reply }
  }
  return null
}

/** Контекст як для повідомлення з WhatsApp, але з чату в застосунку (фірма і права з сесії, а не з телефону). */
async function panelContext(companyId: string, access: CompanyAccess, text: string, normalized: string): Promise<WaContext> {
  const { data: company } = await createServiceRoleClient().from('companies').select('id, name, nip').eq('id', companyId).maybeSingle()
  return {
    text,
    normalized,
    media: [],
    phone: '',
    messageId: null,
    user: { id: access.user.id, name: access.user.name, email: access.user.email },
    company: company ? { id: company.id as string, name: (company.name as string) ?? '', nip: (company.nip as string | null) ?? null } : { id: companyId, name: '', nip: null },
    role: access.isSuperAdmin ? 'company_owner' : access.role,
    permissions: access.permissions,
    companies: [],
    channel: 'app',
  }
}
