import { NextRequest, NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ownsRecord, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { companyIdFromDocumentPath, fileRouteUrl, isSafeBlobPath, messagePathInfo, personalOwnerFromPath } from '@/lib/storage/private-blob'
import { requireThreadMember } from '@/lib/messages/access'
import { hasAdvisorAccess } from '@/lib/personal/access'
import { canSeeOthersWhatsApp, ownWhatsAppPhones } from '@/lib/whatsapp/visibility'

export const dynamic = 'force-dynamic'

/**
 * GET /api/files/<ścieżka w prywatnym Blob>
 * Oddaje plik tylko osobie z dostępem do firmy, do której plik należy.
 * - documents/<companyId>/... → członek firmy companyId (odczyt jak w liście dokumentów),
 * - whatsapp/<plik> → firma wiadomości WhatsApp, która ma ten plik,
 * - messages/<companyId>/<threadId>/... → TYLKO uczestnik tej rozmowy (także superadmin musi nim być),
 *   a plik musi być zapisany w bazie jako załącznik albo podpisany plik tej rozmowy.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params
  const pathname = (path ?? []).map(decodeURIComponent).join('/')
  if (!isSafeBlobPath(pathname)) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })

  const u = await requireUser()
  if (u.error) return u.error

  // Dokumenty konta prywatnego (PIT-11, UPO): tylko właściciel i księgowa, której dał dostęp; superadmin ich nie widzi
  const personalOwner = personalOwnerFromPath(pathname)
  if (personalOwner) {
    if (personalOwner !== u.user.id && !(u.user.email && (await hasAdvisorAccess(personalOwner, u.user.email))))
      return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
    return streamFile(pathname)
  }

  const msgPath = messagePathInfo(pathname)
  if (msgPath) {
    const t = await requireThreadMember(msgPath.threadId)
    if (t.error) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
    if (t.thread.company_id !== msgPath.companyId) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
    const supabase = createServiceRoleClient()
    const [{ data: att }, { data: sig }] = await Promise.all([
      supabase.from('message_attachments').select('id').eq('thread_id', msgPath.threadId).eq('file_path', pathname).limit(1),
      supabase.from('message_signatures').select('id').eq('thread_id', msgPath.threadId).eq('signed_file_path', pathname).limit(1),
    ])
    if (!att?.length && !sig?.length) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
    return streamFile(pathname)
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
    if (!msg) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
    companyId = msg.company_id
    // Plik z cudzej rozmowy WhatsApp widzi tylko superadmin w trybie superadmina (firma spoza jego członkostwa)
    if (
      !(await ownWhatsAppPhones(u.user.id)).includes(msg.user_phone ?? '') &&
      !(await canSeeOthersWhatsApp(u.user.id, u.user.role === 'super_admin', msg.company_id))
    ) {
      return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
    }
  }

  if (u.user.role !== 'super_admin') {
    if (!companyId) return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
    // Plik z „Moje dokumenty” (wiersz w documents): wymaga podglądu dokumentów, a Pracownik
    // otworzy tylko plik, który sam dodał. Pozostałe pliki firmy (polisy, budowy, pojazdy) jak dotąd.
    const doc = pathname.startsWith('documents/') ? await documentForFile(pathname) : null
    if (doc) {
      // Dostęp liczy się z firmy dokumentu w bazie: dokument przeniesiony do innej firmy osoby (identyfikator nabywcy innej firmy)
      // ma plik w folderze starej firmy, a widzą go już tylko osoby z firmy, do której należy (ścieżki tworzy tylko serwer)
      if (!doc.company_id) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
      const g = await requireCompanyAccess(doc.company_id, { view: 'documents', ownOnly: true })
      if (g.error) return g.error
      if (!ownsRecord(g.access, doc.uploaded_by)) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
    } else {
      const g = await requireCompanyAccess(companyId)
      if (g.error) return g.error
    }
  }

  return streamFile(pathname)
}

/** Dokument z „Moje dokumenty”, do którego należy plik (po ścieżce w Blob albo adresie /api/files/…). */
async function documentForFile(pathname: string): Promise<{ company_id: string | null; uploaded_by: string | null } | null> {
  const { data } = await createServiceRoleClient()
    .from('documents')
    .select('company_id, uploaded_by')
    .or(`file_path.eq."${pathname}",file_url.eq."${fileRouteUrl(pathname)}"`)
    .limit(1)
  return (data?.[0] as { company_id: string | null; uploaded_by: string | null } | undefined) ?? null
}

async function streamFile(pathname: string) {
  try {
    const file = await get(pathname, { access: 'private' })
    if (!file || file.statusCode !== 200) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
    const contentType = file.blob.contentType || 'application/octet-stream'
    return new NextResponse(file.stream, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(file.blob.size),
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': contentType.startsWith('image/') || contentType === 'application/pdf' ? 'inline' : 'attachment',
      },
    })
  } catch (error) {
    console.error('[files] read error:', (error as Error).message)
    return NextResponse.json({ error: 'Błąd serwera' }, { status: 500 })
  }
}
