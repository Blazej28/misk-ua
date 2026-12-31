'use client'

import { APP_LOCALE } from '@/lib/country'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { normalizeSearchText } from '@/lib/search-text'
import { looksLikeOfferRequest } from '@/lib/invoicing/offers'
import { isScanCaption } from '@/lib/hr/contracts/register'
import { RT } from '@/lib/hr/contracts/register-texts'
import type { FileAbout } from '@/lib/si-msk/file-question'

/**
 * Файл, доданий скріпкою в чаті MiSKA – як у WhatsApp:
 * z dopiskiem „przygotuj ofertę” / „wycena” (albo e-mail .eml/.msg) → szkic oferty z zapytania;
 * winmail.dat z Outlooka albo dopisek „projekt z maila / załóż projekt / dopisz do projektu” → „Projekt z maila”
 * (MiSKa opisuje paczkę i pyta, czy założyć projekt, dopisać do istniejącego, czy tylko zapisać pliki);
 * w pozostałych przypadkach → dokument firmy („Dodaj dokument” z rozpoznaniem rodzaju przez AI).
 */
export const CHAT_FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.xml,.docx,.doc,.xlsx,.xls,.csv,.txt,.eml,.msg,.dat,.html'

/** „projekt z tego maila”, „załóż projekt”, „dopisz do projektu …”, „nowa budowa z tych dokumentów” */
export function wantsProjectPack(normalized: string): boolean {
  return (
    /\b(projekt\w*|budow\w*)\b/.test(normalized) &&
    /\b(zaloz|utworz|nowy|nowa|dopisz|dodaj|zrob|przypnij|z tego|z maila|z tych)\w*/.test(normalized)
  )
}

export function chatFileTarget(text: string, offersOn: boolean, fileName = ''): 'offer' | 'document' | 'project' {
  const n = normalizeSearchText(text)
  if (offersOn && looksLikeOfferRequest(n)) return 'offer'
  if (/\.dat$/i.test(fileName) || wantsProjectPack(n)) return 'project'
  if (!offersOn) return 'document'
  // e-mail з Outlook / текст / сторінка – це запит клієнта, а не бухгалтерський документ
  if (/\.(eml|msg|txt|html?)$/i.test(fileName)) return 'offer'
  return 'document'
}

const KIND_LABEL: Record<string, string> = {
  invoice: 'рахунок',
  cost_invoice: 'вхідний рахунок',
  sales_invoice: 'вихідний рахунок',
  receipt: 'чек',
  policy: 'страховий поліс',
  contract: 'договір',
  protocol: 'акт приймання робіт',
  bank_statement: 'банківська виписка',
  zus: 'документ про ЄСВ',
  tax_office: 'лист з податкової',
  other: 'документ',
}

interface UploadResponse {
  success?: boolean
  error?: string
  duplicate?: boolean
  message?: string
  warning?: string | null
  policyMessage?: string | null
  bundle?: { count: number } | null
  /** NIP innej firmy osoby na dokumencie: dokument zapisany od razu w tamtej firmie (question = komunikat) */
  otherCompany?: { id: string; name: string; nip: string; question: string } | null
  document?: {
    id?: string
    document_type?: string
    file_name?: string
    amount?: number | null
    currency?: string | null
    counterparty?: string | null
    ai_invoice_number?: string | null
    doc_date?: string | null
  } | null
}

/** Зберігає файл у «Мої документи» (тип розпізнає AI) і повертає відповідь MiSKA для чату. */
export async function addDocumentFromChat(companyId: string, file: File, note: string): Promise<string> {
  return (await addDocumentFromChatDetailed(companyId, file, note)).reply
}

/** Jak addDocumentFromChat, plus opis dokumentu (rodzaj, kontrahent, kwota) – do pytania o ten dokument do MiSKi. */
export async function addDocumentFromChatDetailed(
  companyId: string,
  file: File,
  note: string,
): Promise<{ reply: string; about: FileAbout }> {
  // „podpisana umowa” → skan do dokumentów właściwej osoby w Kadrach (rejestr umów); nierozpoznany – zwykły dokument
  let scanNote = ''
  if (note.trim() && isScanCaption(normalizeSearchText(note))) {
    const sfd = new FormData()
    await appendUploadFile(sfd, companyId, file)
    sfd.append('companyId', companyId)
    sfd.append('note', note.trim().slice(0, 500))
    const r = await fetch('/api/hr/contracts/register/scan', { method: 'POST', body: sfd })
    const d = (await r.json().catch(() => ({}))) as { matched?: boolean; reply?: string }
    if (r.ok && d.matched && d.reply) return { reply: d.reply, about: { kind: 'umowa (skan)', fileName: file.name } }
    if (r.ok) scanNote = `\n${RT.chat.scanUnknown}`
  }
  const fd = new FormData()
  await appendUploadFile(fd, companyId, file)
  fd.append('companyId', companyId)
  fd.append('documentType', 'auto')
  fd.append('fromChat', '1')
  if (note.trim()) fd.append('description', note.trim().slice(0, 5000))
  const r = await fetch('/api/documents/upload', { method: 'POST', body: fd })
  const d = (await r.json().catch(() => ({}))) as UploadResponse
  if (!r.ok || d.success === false) throw new Error(d.error || 'Не вдалося додати документ')
  const doc = d.document
  const link = doc?.id ? `\n[Відкрити в «Мої документи»](/client/documents?doc=${doc.id})` : ''
  const kind = KIND_LABEL[doc?.document_type ?? ''] ?? 'dokument'
  const amount =
    typeof doc?.amount === 'number'
      ? `${doc.amount.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2 })} ${doc.currency ?? 'UAH'}`
      : ''
  const about: FileAbout = {
    kind,
    fileName: file.name,
    counterparty: doc?.counterparty ?? null,
    amount: amount || null,
    number: doc?.ai_invoice_number ?? null,
    date: doc?.doc_date ?? null,
  }
  if (d.duplicate || d.bundle) return { reply: `${d.message ?? 'Документ уже є в «Мої документи».'}${link}`, about }
  const who = doc?.counterparty ? ` – ${doc.counterparty}` : ''
  const extra = [d.otherCompany?.question, d.policyMessage, d.otherCompany ? null : d.warning]
    .filter(Boolean)
    .join('\n')
  const invoices =
    doc?.document_type === 'cost_invoice' || doc?.document_type === 'sales_invoice' || doc?.document_type === 'invoice'
  const reply =
    [
      `✅ Додала в «Мої документи»: ${kind}${who}${amount ? `, ${amount}` : ''} (${file.name}).`,
      invoices
        ? 'Рахунок також з’явиться в Рахунки-фактури → Покупки / Продажі; якщо він там уже є, лише пов’яжеться.'
        : '',
      extra,
    ]
      .filter(Boolean)
      .join('\n') +
    scanNote +
    link
  return { reply, about }
}
