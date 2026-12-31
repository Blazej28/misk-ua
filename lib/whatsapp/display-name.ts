import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import type { DocumentType } from '@/lib/types'

/**
 * Czytelna nazwa pliku przysłanego przez WhatsApp (zamiast „whatsapp-wamid…-0-179….jpg”).
 * Plik w magazynie zostaje pod starą nazwą; zmienia się tylko to, co widzi użytkownik i nazwa przy pobieraniu.
 *
 * Kolejność: nazwa nadana przez nadawcę (np. „Faktura 12-2026.pdf”) →
 * „<rodzaj dokumentu> z WhatsAppa 02.12.2026 14-05.jpg”.
 */
export function whatsappDisplayFileName(msg: {
  file_name?: string | null
  media_content_type?: string | null
  document_type?: string | null
  ai_document_class?: string | null
  created_at: string
  raw_payload?: unknown
}): string | null {
  const original = originalFileName(msg.raw_payload)
  if (original) return original

  const stored = msg.file_name || ''
  // Nazwy nadane już wcześniej ręcznie (nie techniczne) zostawiamy
  if (stored && !/^whatsapp-/i.test(stored)) return stored
  if (!stored && !msg.media_content_type) return null

  const ext = extension(stored, msg.media_content_type)
  const label = kindLabel(msg.document_type, msg.ai_document_class, msg.media_content_type)
  return `${label} з WhatsApp ${warsawStamp(msg.created_at)}${ext ? '.' + ext : ''}`
}

function originalFileName(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null
  const media = (raw as { media?: unknown }).media
  if (!Array.isArray(media)) return null
  for (const m of media) {
    const n = m && typeof m === 'object' ? (m as { fileName?: unknown }).fileName : null
    if (typeof n === 'string' && n.trim()) return n.trim().slice(0, 200)
  }
  return null
}

/** Назва файлу зберігається як текст, тож вона одразу українською (словник інтерфейсу її не перекладає). */
const FILE_LABELS: Partial<Record<DocumentType, string>> = {
  sales_invoice: 'Рахунок',
  cost_invoice: 'Рахунок від постачальника',
  receipt: 'Чек',
  cash_report: 'Касовий звіт',
  zus_transfer: 'Сплата ЄСВ',
  tax_transfer: 'Сплата податку',
  bank_statement: 'Банківська виписка',
  contract: 'Договір',
  protocol: 'Акт',
  payroll: 'Відомість зарплати',
}

function kindLabel(docType?: string | null, aiClass?: string | null, contentType?: string | null): string {
  for (const t of [docType, aiClass]) {
    const label = t ? FILE_LABELS[t as DocumentType] : undefined
    if (label) return label
  }
  const ct = contentType || ''
  if (ct.startsWith('image/')) return 'Фото'
  if (ct.startsWith('audio/')) return 'Голосовий запис'
  if (ct.startsWith('video/')) return 'Відео'
  return 'Документ'
}

function extension(stored: string, contentType?: string | null): string {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(stored)
  if (m && m[1].toLowerCase() !== 'bin') return m[1].toLowerCase()
  const ct = (contentType || '').split(';')[0].trim()
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'application/pdf': 'pdf',
    'audio/ogg': 'ogg',
    'audio/mpeg': 'mp3',
    'video/mp4': 'mp4',
  }
  return map[ct] || (m ? m[1].toLowerCase() : '')
}

function warsawStamp(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('day')}.${get('month')}.${get('year')} ${get('hour')}-${get('minute')}`
}
