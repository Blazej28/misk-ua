import { insertDocuments } from '@/lib/documents/store'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { summarizeSpreadsheet } from '@/lib/documents/spreadsheet-summary'
import { deleteBlobQuietly, fileSha256, findSameFile, plDateTime } from '@/lib/documents/file-hash'
import { todayInCountry } from '@/lib/today'

export const AI_SUMMARY_PREFIX = '\n\nOpis AI: '
export const SPREADSHEET_MIME = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain',
]

/**
 * Plik bez odczytu AI (Excel, Word, CSV…) zapisany w „Moich dokumentach” jako dokument „inne”.
 * Używają go e-mail na adres firmy i WhatsApp. Ten sam plik drugi raz nie jest zapisywany.
 */
export async function saveOtherFile(o: {
  companyId: string
  userId: string
  bytes: Uint8Array
  contentType: string
  fileName: string
  note: string
  source: 'email' | 'whatsapp'
}): Promise<{ line: string; documentId: string | null; duplicate: boolean }> {
  const now = new Date()
  const sha = fileSha256(o.bytes)
  const same = await findSameFile(o.companyId, sha)
  if (same) {
    return {
      line: `♻️ ${o.fileName}: цей файл вже є в «Мої документи» (додано ${plDateTime(same.created_at)}) – вдруге я його не зберегла.`,
      documentId: same.id,
      duplicate: true,
    }
  }
  const safe =
    o.fileName
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[łŁ]/g, 'l')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^[._]+/, '')
      .slice(-120) || 'plik'
  // Excel / CSV: AI opisuje, co jest w arkuszu (sam plik nie trafia do Zakupów ani księgowania)
  const summary = SPREADSHEET_MIME.includes(o.contentType)
    ? await summarizeSpreadsheet({ bytes: o.bytes, mime: o.contentType, fileName: o.fileName, companyId: o.companyId })
    : null
  const path = `documents/${o.companyId}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${o.source}-${Date.now()}-${safe}`
  try {
    const blob = await putPrivateFile(path, Buffer.from(o.bytes), o.contentType)
    const { data, error } = await insertDocuments(createServiceRoleClient(), {
      company_id: o.companyId,
      file_name: o.fileName.slice(0, 200),
      original_file_name: o.fileName.slice(0, 200),
      document_type: 'other',
      description: (o.note + (summary ? AI_SUMMARY_PREFIX + summary : '')).slice(0, 5000) || null,
      file_path: path,
      file_url: blob.url,
      mime_type: o.contentType,
      file_size: o.bytes.length,
      status: 'received',
      source: o.source,
      uploaded_by: o.userId,
      month: todayInCountry(now).slice(0, 7),
      // Odcisk przy wstawieniu: równoczesny dubel (WhatsApp + e-mail) zatrzymuje unikalny indeks
      file_sha256: sha,
      is_test_data: false,
    })
      .select('id')
      .single()
    if (error?.code === '23505' && /file_sha256/.test(`${error.message} ${error.details ?? ''}`)) {
      await deleteBlobQuietly(blob.pathname)
      const twin = await findSameFile(o.companyId, sha)
      if (twin)
        return {
          line: `♻️ ${o.fileName}: цей файл уже є в «Мої документи» (додано ${plDateTime(twin.created_at)}) – не зберігаю його вдруге.`,
          documentId: twin.id,
          duplicate: true,
        }
    }
    if (error || !data) throw new Error(error?.message ?? 'brak dokumentu')
    // Księgowa firmy: powiadomienie o nowym dokumencie (BUG-004)
    const { notifyAccountantsNewDocuments } = await import('@/lib/documents/flow-server')
    await notifyAccountantsNewDocuments({
      companyId: o.companyId,
      actorId: o.userId,
      source: o.source,
      name: o.fileName,
    })
    const line = summary
      ? `✅ Додано файл: ${o.fileName}. Опис AI: ${summary}`
      : `✅ Додано файл: ${o.fileName}${SPREADSHEET_MIME.includes(o.contentType) || /excel/.test(o.contentType) ? ' (AI не прочитав таблицю – напр. старий Excel .xls)' : ' (без читання AI)'}.`
    return { line, documentId: String(data.id), duplicate: false }
  } catch (e) {
    console.error(`[${o.source}] zapis pliku:`, (e as Error).message)
    return { line: `❌ ${o.fileName}: не вдалося зберегти файл.`, documentId: null, duplicate: false }
  }
}
