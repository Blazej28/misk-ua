/**
 * Gotowe ustawienia serwerów poczty (IMAP/SMTP) najczęstszych dostawców w kraju wersji.
 * mx: fragmenty rekordów MX domeny, po których rozpoznajemy dostawcę firmowego adresu;
 * domains: adresy publicznych skrzynek (np. @wp.pl) rozpoznawane po samej domenie.
 * Wersje SK/UA mają tu swoich dostawców – reszta modułu Poczta jest wspólna.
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
    id: 'godaddy',
    name: 'GoDaddy (Workspace Email)',
    imap: { host: 'imap.secureserver.net', port: 993, secure: true },
    smtp: { host: 'smtpout.secureserver.net', port: 465, secure: true },
    mx: ['secureserver.net'],
  },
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
  {
    id: 'wp',
    name: 'WP Poczta',
    imap: { host: 'imap.wp.pl', port: 993, secure: true },
    smtp: { host: 'smtp.wp.pl', port: 465, secure: true },
    hint: 'wp',
    domains: ['wp.pl'],
  },
  {
    id: 'onet',
    name: 'Onet Poczta',
    imap: { host: 'imap.poczta.onet.pl', port: 993, secure: true },
    smtp: { host: 'smtp.poczta.onet.pl', port: 465, secure: true },
    hint: 'onet',
    domains: ['onet.pl', 'op.pl', 'onet.eu', 'vp.pl', 'poczta.onet.pl'],
  },
  {
    id: 'interia',
    name: 'Interia Poczta',
    imap: { host: 'poczta.interia.pl', port: 993, secure: true },
    smtp: { host: 'poczta.interia.pl', port: 465, secure: true },
    hint: 'interia',
    domains: ['interia.pl', 'interia.eu', 'poczta.fm', 'interiowy.pl', 'intmail.pl', 'interia.com'],
  },
  {
    id: 'o2',
    name: 'o2 / Tlen',
    imap: { host: 'poczta.o2.pl', port: 993, secure: true },
    smtp: { host: 'poczta.o2.pl', port: 465, secure: true },
    hint: 'o2',
    domains: ['o2.pl', 'tlen.pl', 'go2.pl'],
  },
]
