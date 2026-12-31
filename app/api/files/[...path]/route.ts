import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { apiError } from '@/lib/http/api-errors'
import type { ViewArea } from '@/lib/team'
import { NextRequest, NextResponse, after } from 'next/server'
import { get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ownsRecord, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { companyIdFromDocumentPath, fileRouteUrl, isSafeBlobPath, messagePathInfo } from '@/lib/storage/private-blob'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { requireThreadMember } from '@/lib/messages/access'
import { canSeeOthersWhatsApp, ownWhatsAppPhones } from '@/lib/whatsapp/visibility'
import { blobMeta, getOrCreatePreview, isPreviewPath, needsPreview } from '@/lib/storage/image-preview'
import { recordFileTransfer, type TransferKind } from '@/lib/storage/file-transfer'
import { PREVIEW_TEXTS } from '@/lib/storage/preview-texts'
import { isSafeInlineType } from '@/lib/storage/safe-inline'

export const dynamic = 'force-dynamic'

/**
 * GET /api/files/<ścieżka w prywatnym Blob>
 * Oddaje plik tylko osobie z dostępem do firmy, do której plik należy.
 * - documents/<companyId>/... → członek firmy companyId (odczyt jak w liście dokumentów),
 * - whatsapp/<plik> → firma wiadomości WhatsApp, która ma ten plik,
 * - messages/<companyId>/<threadId>/... → TYLKO uczestnik tej rozmowy (także superadmin musi nim być),
 *   a plik musi być zapisany w bazie jako załącznik albo podpisany plik tej rozmowy.
 * Duże zdjęcia oddajemy jako lekki podgląd (lib/storage/image-preview.ts), pełny plik tylko z `?oryginal=1`.
 * Każde oddanie pliku dopisuje bajty do licznika transferu firmy (lib/storage/file-transfer.ts).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params
  const pathname = (path ?? []).map(decodeURIComponent).join('/')
  // Podgląd (<plik>.podglad.webp) tylko przez ścieżkę oryginału – wtedy sprawdzamy uprawnienia do oryginału
  if (!isSafeBlobPath(pathname) || isPreviewPath(pathname)) return apiError(404, 'not_found')

  const u = await requireUser()
  if (u.error) return u.error

  // Firma, której liczymy transfer (superadmina nie liczymy)
  const billTo = (id: string | null) => (u.user.role === 'super_admin' ? null : id)

  const msgPath = messagePathInfo(pathname)
  if (msgPath) {
    const t = await requireThreadMember(msgPath.threadId)
    if (t.error) return apiError(404, 'not_found')
    if (t.thread.company_id !== msgPath.companyId) return apiError(404, 'not_found')
    const supabase = createServiceRoleClient()
    const [{ data: att }, { data: sig }] = await Promise.all([
      supabase
        .from('message_attachments')
        .select('id')
        .eq('thread_id', msgPath.threadId)
        .eq('file_path', pathname)
        .limit(1),
      supabase
        .from('message_signatures')
        .select('id')
        .eq('thread_id', msgPath.threadId)
        .eq('signed_file_path', pathname)
        .limit(1),
    ])
    if (!att?.length && !sig?.length) return apiError(404, 'not_found')
    return serve(request, pathname, billTo(msgPath.companyId))
  }

  let companyId = companyIdFromDocumentPath(pathname)
  if (!companyId) {
    const supabase = createServiceRoleClient()
    const url = fileRouteUrl(pathname)
    const { data: rows } = await supabase
      .from('whatsapp_messages')
      .select('company_id, user_phone')
      .or(`stored_file_url.eq."${url}",media_url.eq."${url}"`)
      .limit(1)
    const msg = rows?.[0]
    if (!msg) return apiError(404, 'not_found')
    companyId = msg.company_id
    // Plik z cudzej rozmowy WhatsApp widzi tylko superadmin w trybie superadmina (firma spoza jego członkostwa)
    if (
      !(await ownWhatsAppPhones(u.user.id)).includes(msg.user_phone ?? '') &&
      !(await canSeeOthersWhatsApp(u.user.id, u.user.role === 'super_admin', msg.company_id))
    ) {
      return apiError(403, 'forbidden')
    }
  }

  let billCompany: string | null = companyId
  if (u.user.role !== 'super_admin') {
    if (!companyId) return apiError(403, 'forbidden')
    // Plik z „Moje dokumenty” (wiersz w documents): wymaga podglądu dokumentów, a Pracownik
    // otworzy tylko plik, który sam dodał. Pozostałe pliki firmy (polisy, budowy, pojazdy) jak dotąd.
    const doc = pathname.startsWith('documents/') ? await documentForFile(pathname) : null
    if (doc) {
      // Dostęp liczy się z firmy dokumentu w bazie: dokument przeniesiony do innej firmy osoby (NIP nabywcy innej firmy)
      // ma plik w folderze starej firmy, a widzą go już tylko osoby z firmy, do której należy (ścieżki tworzy tylko serwer)
      if (!doc.company_id) return apiError(404, 'not_found')
      const g = await requireCompanyAccess(doc.company_id, { view: 'documents', ownOnly: true })
      if (g.error) return g.error
      if (!ownsRecord(g.access, doc.uploaded_by)) return apiError(404, 'not_found')
      // Listy płac i akta tylko z Kadrami, tak samo jak na liście dokumentów
      if ((await hiddenHrDocumentIds(g.access, doc.company_id)).has(doc.id)) return apiError(404, 'not_found')
      billCompany = doc.company_id
    } else {
      // Pliki firmy bez wiersza w documents: dostęp wg obszaru z folderu (przegląd 15.12, C-6),
      // np. dokumenty delegowania tylko z podglądem Kadr, polisy i pojazdy z podglądem Floty
      const g = await requireCompanyAccess(companyId, { view: fileArea(pathname) })
      if (g.error) return g.error
    }
  }

  await noteSuperAdminReads(u.user, [companyId], 'file')
  return serve(request, pathname, billTo(billCompany))
}

/** Obszar programu, z którego pochodzi plik firmy (folder po identyfikatorze firmy). */
const FILE_AREAS: Record<string, ViewArea> = {
  delegowanie: 'hr',
  polisy: 'fleet',
  vehicles: 'fleet',
  leases: 'fleet',
  budowy: 'site_workers',
  wz: 'invoices',
  protokoly: 'invoices',
  kontrole: 'documents',
}
function fileArea(pathname: string): ViewArea {
  const folder = pathname.split('/')[2] ?? ''
  return FILE_AREAS[folder] ?? 'documents'
}

/** Dokument z „Moje dokumenty”, do którego należy plik (po ścieżce w Blob albo adresie /api/files/…). */
async function documentForFile(
  pathname: string,
): Promise<{ id: string; company_id: string | null; uploaded_by: string | null } | null> {
  const { data } = await createServiceRoleClient()
    .from('documents')
    .select('id, company_id, uploaded_by')
    .or(`file_path.eq."${pathname}",file_url.eq."${fileRouteUrl(pathname)}"`)
    .limit(1)
  return (data?.[0] as { id: string; company_id: string | null; uploaded_by: string | null } | undefined) ?? null
}

function logTransfer(companyId: string | null, kind: TransferKind, bytes: number) {
  if (!companyId) return
  after(() => recordFileTransfer(companyId, kind, bytes))
}

/**
 * Oddaje plik po sprawdzeniu dostępu:
 * - duże zdjęcie otwarte w nowej karcie → mała strona z podglądem i przyciskiem „Pobierz oryginał”,
 * - duże zdjęcie w <img> / fetch → podgląd WebP,
 * - `?oryginal=1` albo każdy inny plik → pełny plik.
 */
async function serve(request: NextRequest, pathname: string, companyId: string | null, sensitive = false) {
  const sp = request.nextUrl.searchParams
  const wantOriginal = sp.has('oryginal')
  if (!wantOriginal) {
    const meta = await blobMeta(pathname)
    if (meta && needsPreview(meta.contentType, meta.size)) {
      if (request.headers.get('sec-fetch-dest') === 'document' && !sp.has('podglad'))
        return viewerPage(pathname, meta.size, sensitive)
      const bytes = await getOrCreatePreview(pathname)
      if (bytes) {
        logTransfer(companyId, 'preview', bytes.length)
        return new NextResponse(bytes as unknown as BodyInit, {
          status: 200,
          headers: {
            'Content-Type': 'image/webp',
            'Content-Length': String(bytes.length),
            'Cache-Control': cacheControl(sensitive, 86400),
            'X-Content-Type-Options': 'nosniff',
            'Content-Disposition': 'inline',
          },
        })
      }
    }
  }
  return streamFile(pathname, companyId, wantOriginal, sensitive)
}

/** Nagłówek pamięci podręcznej; plików konta prywatnego przeglądarka nie zapisuje na dysku. */
const cacheControl = (sensitive: boolean, maxAge: number) =>
  sensitive ? 'private, no-store' : `private, max-age=${maxAge}`

const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

/** Strona podglądu dużego zdjęcia (otwarcie w nowej karcie): podgląd + „Pobierz oryginał (12,3 MB)”. */
function viewerPage(pathname: string, size: number, sensitive: boolean) {
  const t = PREVIEW_TEXTS
  const base = '/api/files/' + pathname.split('/').map(encodeURIComponent).join('/')
  const name = escapeHtml(pathname.split('/').pop() ?? '')
  const mb = (size / 1024 / 1024).toLocaleString(t.locale, { maximumFractionDigits: 1 })
  const html = `<!DOCTYPE html><html lang="${t.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>
<style>body{margin:0;background:#18181b;color:#e4e4e7;font:14px system-ui,sans-serif}header{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:10px 16px;background:#09090b;position:sticky;top:0}
a.btn{background:#2563eb;color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-weight:600;white-space:nowrap}span.n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:60vw}small{color:#a1a1aa;display:block}
main{display:flex;justify-content:center;padding:16px}img{max-width:100%;height:auto;background:#fff}</style></head>
<body><header><span class="n">${name}<small>${escapeHtml(t.note)}</small></span><a class="btn" href="${base}?oryginal=1">${escapeHtml(t.download)} (${mb} MB)</a></header>
<main><img src="${base}?podglad=1" alt="${name}"></main></body></html>`
  return new NextResponse(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': cacheControl(sensitive, 300),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    },
  })
}

async function streamFile(pathname: string, companyId: string | null, download: boolean, sensitive: boolean) {
  try {
    const file = await get(pathname, { access: 'private' })
    if (!file || file.statusCode !== 200) return apiError(404, 'not_found')
    const contentType = file.blob.contentType || 'application/octet-stream'
    logTransfer(companyId, 'original', Number(file.blob.size ?? 0))
    const fileName = (pathname.split('/').pop() ?? 'plik').replace(/[^A-Za-z0-9._-]/g, '_')
    const inline = !download && isSafeInlineType(contentType)
    return new NextResponse(file.stream, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(file.blob.size),
        'Cache-Control': cacheControl(sensitive, 300),
        'X-Content-Type-Options': 'nosniff',
        // Typ spoza listy bezpiecznych (np. SVG, HTML z maila lub WhatsAppa) zawsze jako plik do pobrania,
        // żeby przeglądarka nie uruchomiła w nim skryptu pod adresem aplikacji
        'Content-Disposition': inline ? 'inline' : `attachment; filename="${fileName}"`,
        // Plik użytkownika nigdy nie wykonuje skryptów (PDF bez tego nagłówka – inaczej Chrome go nie pokaże)
        ...(contentType.toLowerCase() === 'application/pdf'
          ? {}
          : {
              'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
            }),
      },
    })
  } catch (error) {
    console.error('[files] read error:', (error as Error).message)
    return apiError(500, 'server')
  }
}
