/**
 * Готові налаштування поштових серверів (IMAP/SMTP) найпоширеніших провайдерів в Україні.
 * mx: частини MX-записів домену, за якими розпізнаємо провайдера корпоративної адреси;
 * domains: публічні скриньки (напр. @ukr.net), розпізнані за доменом.
 * Версії PL/SK мають тут своїх провайдерів – решта модуля «Пошта» спільна.
 */
export interface MailPreset {
  id: string
  name: string
  imap: { host: string; port: number; secure: boolean }
  smtp: { host: string; port: number; secure: boolean }
  mx?: string[]
  domains?: string[]
  /** Додаткова підказка під час підключення (напр. пароль застосунку). */
  hint?: string
}

export const MAIL_PRESETS: MailPreset[] = [
  {
    id: 'gmail',
    name: 'Gmail / Google Workspace',
    imap: { host: 'imap.gmail.com', port: 993, secure: true },
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
    mx: ['google.com', 'googlemail.com'],
    domains: ['gmail.com', 'googlemail.com'],
    hint: 'gmail',
  },
  {
    id: 'ukrnet',
    name: 'UKR.NET',
    imap: { host: 'imap.ukr.net', port: 993, secure: true },
    smtp: { host: 'smtp.ukr.net', port: 465, secure: true },
    domains: ['ukr.net'],
    hint: 'ukrnet',
  },
  {
    id: 'iua',
    name: 'I.UA',
    imap: { host: 'imap.i.ua', port: 993, secure: true },
    smtp: { host: 'smtp.i.ua', port: 465, secure: true },
    domains: ['i.ua', 'email.ua', 'ua.fm'],
  },
  {
    id: 'metaua',
    name: 'META.UA',
    imap: { host: 'imap.meta.ua', port: 993, secure: true },
    smtp: { host: 'smtp.meta.ua', port: 465, secure: true },
    domains: ['meta.ua'],
  },
  {
    id: 'ukraine',
    name: 'Хостинг Україна (ukraine.com.ua)',
    imap: { host: 'mail.adm.tools', port: 993, secure: true },
    smtp: { host: 'mail.adm.tools', port: 465, secure: true },
    mx: ['adm.tools', 'ukraine.com.ua'],
  },
  {
    id: 'godaddy',
    name: 'GoDaddy (Workspace Email)',
    imap: { host: 'imap.secureserver.net', port: 993, secure: true },
    smtp: { host: 'smtpout.secureserver.net', port: 465, secure: true },
    mx: ['secureserver.net'],
  },
  {
    id: 'zoho',
    name: 'Zoho Mail',
    imap: { host: 'imap.zoho.eu', port: 993, secure: true },
    smtp: { host: 'smtp.zoho.eu', port: 465, secure: true },
    mx: ['zoho.eu', 'zoho.com'],
  },
]
