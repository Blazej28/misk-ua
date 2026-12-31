/**
 * Teksty spraw w Wiadomościach (statusy, przyciski, wiadomości systemowe i WhatsApp).
 * Jedyny plik różniący się między PL / SK / UA – reszta kodu spraw jest wspólna.
 */
import { APP_LOCALE } from '@/lib/country'
import type { AuthorKind, CaseChannel, CaseStatus } from './case-core'

export const CASE_LOCALE = 'uk-UA'

/** Jednostki licznika oczekiwania */
export const CASE_TIME_UNITS = { min: 'хв', h: 'год', d: 'д' }

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  new: 'Нове',
  waiting_accountant: 'Очікує на бухгалтера',
  in_progress: 'У роботі',
  answered: 'Є відповідь',
  closed: 'Закрите',
}

export const AUTHOR_LABELS: Record<AuthorKind, string> = {
  client: 'Клієнт',
  ai: 'MiSKA (ШІ)',
  accountant: 'Бухгалтер',
  system: 'Система',
}

export const CHANNEL_LABELS: Record<CaseChannel, string> = {
  whatsapp: 'WhatsApp',
  app: 'Панель MiSK',
}

export const CASE_UI = {
  filterAll: 'Усі',
  filterOpen: 'До опрацювання',
  waiting: (t: string) => `чекає ${t}`,
  overdue: 'Не опрацьоване',
  takeOver: 'Перейняти розмову',
  takeOverHint: 'MiSKA перестане відповідати цьому клієнту, доки ви не повернете розмову або не закриєте звернення.',
  release: 'Повернути MiSKA',
  close: 'Закрити звернення',
  reopen: 'Відкрити знову',
  status: 'Статус звернення',
  move: 'Перенести до фірми',
  takenOverBy: (name: string) => `Розмову веде: ${name}`,
  takenOverByOther: (name: string) => `Розмову веде ${name}. Перейміть її, щоб відповісти.`,
  internal: 'Внутрішня нотатка – клієнт її не бачить',
  you: 'Ви',
  channel: 'Канал',
  waWindowClosed:
    'Клієнт не писав у WhatsApp понад 24 год. За правилами WhatsApp спершу піде затверджений шаблон «У вас нове повідомлення», а текст відповіді надійде, коли клієнт відпише.',
  waWindowOpen: 'Відповідь піде клієнту у WhatsApp і залишиться в історії.',
  appReply: 'Відповідь клієнт побачить у панелі MiSK (Повідомлення) і в сповіщенні.',
  conflictTitle: 'У розмові з’явилося нове повідомлення',
  conflictBody:
    'Відколи ви відкрили розмову, написав клієнт, MiSKA або інший бухгалтер. Прочитайте його, перш ніж надсилати відповідь.',
  sendAnyway: 'Усе одно надіслати',
  delivery: {
    sent: 'WhatsApp: надіслано',
    queued: 'WhatsApp: чекає на відповідь клієнта (надіслано шаблон)',
    failed: 'WhatsApp: не надіслано – клієнт бачить відповідь у панелі',
    app: 'Панель MiSK',
  } as Record<string, string>,
  clientCaseInfo: (status: string) => `Статус вашого звернення: ${status}`,
}

/** Wiadomości systemowe zapisywane w historii sprawy. */
export const CASE_SYSTEM = {
  forwardedByAi: 'MiSKA не мала певної відповіді й передала звернення бухгалтеру.',
  proposal: (p: string) => `Пропозиція відповіді MiSKA (перевірте перед надсиланням):\n${p}`,
  takenOver: (name: string) =>
    `${name} перейняв(ла) розмову. MiSKA не відповідає клієнту, доки розмову не повернуть або не закриють звернення.`,
  released: (name: string) => `${name} повернув(ла) розмову MiSKA.`,
  status: (name: string, status: string) => `${name} змінив(ла) статус звернення на «${status}».`,
  closed: (name: string) => `${name} закрив(ла) звернення.`,
  moved: (name: string, company: string) => `${name} переніс(ла) розмову до фірми ${company}.`,
  answeredInAiCenter: 'Відповідь надіслано з Центру ШІ → Питання клієнтів.',
}

/** WhatsApp do klienta, gdy księgowa prowadzi rozmowę (MiSKa nie odpowiada sama). */
export const CASE_WA = {
  heldByAccountant: (company: string) =>
    `✉️ Вашим зверненням (${company}) зараз займається бухгалтер. Я передала йому повідомлення – відповідь надійде сюди у WhatsApp.`,
  /** Nagłówek odpowiedzi księgowej wysłanej na WhatsApp */
  replyHeader: (sender: string, company: string | null) => `💬 ${sender}${company ? ` (${company})` : ''}:`,
  attachments: (n: number) => `📎 Вкладення: ${n} – дивіться в застосунку, вкладка «Повідомлення».`,
  senderFallback: 'Бухгалтер',
  templateSender: 'вашого бухгалтера',
}

/** Powiadomienia dla księgowej. */
export const CASE_NOTIFY = {
  newTitle: 'Нове звернення клієнта чекає на відповідь',
  newBody: (client: string, company: string, preview: string) => `${client} (${company}): «${preview}»`,
  overdueTitle: 'Не опрацьоване звернення клієнта',
  overdueBody: (client: string, company: string, waited: string) =>
    `${client} (${company}) чекає на відповідь ${waited}.`,
}
