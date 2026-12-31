import { stagedPathOwnedBy } from '@/lib/storage/upload-staging'
import { after, NextRequest, NextResponse } from 'next/server'
import { rememberSent } from '@/lib/mail/contacts'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { anyDemoEmail, isDemoRequest } from '@/lib/demo/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { STAGING_BUCKET } from '@/lib/storage/upload-limits'
import { mailErrorResponse, noStore, requireMailAccount } from '@/lib/mail/api'
import { buildMailBodies } from '@/lib/mail/compose'
import { companyMemberIds, loadEmailSignature } from '@/lib/email/signature-server'
import { isTeamAdminRole } from '@/lib/team'
import { parseRecipientList } from '@/lib/mail/parse'
import { withMailSession } from '@/lib/mail/session'
import { MT } from '@/lib/mail/texts'
import { MailError, type OutgoingAttachment } from '@/lib/mail/types'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Razem z załącznikami z oryginału przy przekazaniu serwery zwykle przyjmują do ~25 MB. */
const MAX_ATTACH_MB = 20

/**
 * POST /api/poczta/accounts/[id]/send — wysyłka z tej skrzynki (przez jej serwer, kopia w „Wysłanych”):
 * { to, cc?, bcc?, subject, text, quote?, source?: { folder, id, mode: 'reply'|'replyAll'|'forward' },
 *   companyId?, signature?: 'box'|'none'|userId, signatureCompanyId?, attachments?: [{ path, name, type }] } – pliki wysłane wcześniej do magazynu (/api/uploads/prepare).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id, { write: true })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const staged: { path: string; name: string; type: string }[] = []
  const ownerId: string | null = g.user.id
  try {
    const to = parseRecipientList(b.to)
    const cc = parseRecipientList(b.cc)
    const bcc = parseRecipientList(b.bcc)
    const bad = to.bad ?? cc.bad ?? bcc.bad
    if (bad) throw new MailError(MT.errBadRecipient(bad))
    if (!to.list.length && !cc.list.length && !bcc.list.length) throw new MailError(MT.errRecipients)
    const all = [...to.list, ...cc.list, ...bcc.list].map(a => a.address)
    if ((await isDemoRequest()) || (await anyDemoEmail(all))) throw new MailError(MT.errDemo, 403)

    const src = b.source as { folder?: unknown; id?: unknown; mode?: unknown } | null | undefined
    const source =
      src &&
      typeof src.folder === 'string' &&
      typeof src.id === 'string' &&
      ['reply', 'replyAll', 'forward'].includes(String(src.mode))
        ? {
            folder: src.folder.slice(0, 500),
            id: src.id.slice(0, 500),
            mode: src.mode as 'reply' | 'replyAll' | 'forward',
          }
        : null

    // Załączniki z magazynu: tylko ścieżki firmy, do której osoba ma dostęp
    const list = Array.isArray(b.attachments) ? (b.attachments as Record<string, unknown>[]).slice(0, 30) : []
    for (const a of list) {
      if (typeof a?.path === 'string')
        staged.push({ path: a.path, name: String(a.name ?? 'plik').slice(0, 200), type: String(a.type ?? '') })
    }
    const attachments: OutgoingAttachment[] = []
    if (staged.length) {
      const companyId = typeof b.companyId === 'string' ? b.companyId : null
      const ca = await requireCompanyAccess(companyId, { write: true })
      if (ca.error) return ca.error
      const db = createServiceRoleClient()
      let total = 0
      for (const f of staged) {
        if (
          !f.path.startsWith(`${companyId}/`) ||
          f.path.split('/').some(s => s === '..' || s === '.' || s === '') ||
          !stagedPathOwnedBy(f.path, ca.access.user.id)
        )
          throw new MailError(MT.errAttachment)
        const { data, error } = await db.storage.from(STAGING_BUCKET).download(f.path)
        if (error || !data) throw new MailError(MT.errAttachment)
        const content = Buffer.from(await data.arrayBuffer())
        total += content.length
        if (total > MAX_ATTACH_MB * 1024 * 1024) throw new MailError(MT.errTooBig(MAX_ATTACH_MB))
        attachments.push({ filename: f.name, contentType: f.type || data.type || 'application/octet-stream', content })
      }
    }

    // Stopka: 'box' = podpis tekstowy osoby w tej skrzynce, '<userId>' = stopka-wizytówka z firmy (jak w „Ostatnich mailach”),
    // brak / 'none' = bez stopki. Cudzą stopkę wybiera tylko Właściciel, Administrator albo superadmin tej firmy.
    let sig: { html: string; text: string } | null = null
    const sigChoice = typeof b.signature === 'string' ? b.signature.slice(0, 64) : ''
    if (sigChoice === 'box') {
      if (g.access.signature?.trim()) sig = { html: '', text: `-- \n${g.access.signature.trim()}` }
    } else if (sigChoice && sigChoice !== 'none') {
      const sigCompany = typeof b.signatureCompanyId === 'string' ? b.signatureCompanyId : null
      const ca = await requireCompanyAccess(sigCompany, { ownOnly: true, write: true })
      if (ca.error) return ca.error
      if (sigChoice !== ca.access.user.id && !ca.access.isSuperAdmin && !isTeamAdminRole(ca.access.role))
        throw new MailError(MT.errSignatureOther, 403)
      // Stopka tylko osoby z tej firmy
      if (!(await companyMemberIds(sigCompany!, [sigChoice])).has(sigChoice))
        throw new MailError(MT.errSignatureOther, 403)
      sig = await loadEmailSignature(sigCompany!, sigChoice)
    }

    const subject = typeof b.subject === 'string' ? b.subject.replace(/[\r\n]+/g, ' ').slice(0, 500) : ''
    const bodies = buildMailBodies(
      typeof b.text === 'string' ? b.text.slice(0, 200_000) : '',
      typeof b.quote === 'string' ? b.quote.slice(0, 500_000) : '',
      sig,
    )
    await withMailSession(g.account, s =>
      s.send(
        { to: to.list, cc: cc.list, bcc: bcc.list, subject, html: bodies.html, text: bodies.text, attachments, source },
        { name: g.access.senderName, address: g.account.email },
      ),
    )
    const userId = g.user.id
    const own = g.account.email
    after(() => rememberSent(userId, [...to.list, ...cc.list, ...bcc.list], [own]))
    return NextResponse.json({ ok: true }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  } finally {
    if (staged.length) {
      await createServiceRoleClient()
        .storage.from(STAGING_BUCKET)
        // Usuwamy tylko własne pliki osoby – cudza ścieżka z żądania nie skasuje cudzego pliku
        .remove(staged.filter(f => ownerId && stagedPathOwnedBy(f.path, ownerId)).map(f => f.path))
        .catch(() => null)
    }
  }
}
