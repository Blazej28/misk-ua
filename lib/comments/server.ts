import type { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { sendPushToUser } from '@/lib/push/send'
import { canSeeInternal, COMMENT_TABLE, type CommentTarget, type CommentVisibility } from './core'

/** Obszar do podglądu: dokumenty – 'documents', faktury – cała księgowość. */
const VIEW = { ksef: 'accounting', sale: 'accounting', document: 'documents' } as const

type Denied = { error: NextResponse; access?: undefined; companyId?: undefined; internal?: undefined }

export async function commentAccessForRow(
  target: CommentTarget,
  id: string,
): Promise<Denied | { error: undefined; access: CompanyAccess; companyId: string; internal: boolean }> {
  const g = await requireRowCompanyAccess(COMMENT_TABLE[target], id, { view: VIEW[target] })
  if (g.error) return { error: g.error }
  return { error: undefined, access: g.access, companyId: g.companyId!, internal: internalAllowed(g.access) }
}

export async function commentAccessForCompany(
  target: CommentTarget,
  companyId: string | null,
): Promise<Denied | { error: undefined; access: CompanyAccess; internal: boolean }> {
  const g = await requireCompanyAccess(companyId, { view: VIEW[target] })
  if (g.error) return { error: g.error }
  return { error: undefined, access: g.access, internal: internalAllowed(g.access) }
}

function internalAllowed(a: CompanyAccess) {
  return canSeeInternal(a.user.role, a.role, a.isSuperAdmin)
}

/**
 * Powiadomienie push o nowym komentarzu: dotychczasowi uczestnicy wątku (tej samej zakładki), a przy pierwszym
 * komentarzu „Z klientem” druga strona – księgowe firmy (gdy pisze klient) albo Właściciel i Administrator (gdy pisze księgowa).
 */
export async function notifyComment(opts: {
  companyId: string
  target: CommentTarget
  targetId: string
  visibility: CommentVisibility
  authorId: string
  authorName: string
  authorInternal: boolean
  body: string
  url: string
}) {
  const sb = createServiceRoleClient()
  const { data: prev } = await sb
    .from('record_comments')
    .select('author_id')
    .eq('target_type', opts.target)
    .eq('target_id', opts.targetId)
    .eq('visibility', opts.visibility)
    .is('deleted_at', null)
  const ids = new Set((prev ?? []).map(r => String(r.author_id ?? '')).filter(Boolean))
  if (opts.visibility === 'client') {
    const roles = opts.authorInternal ? ['company_owner', 'company_admin'] : ['accountant']
    const { data: members } = await sb.from('company_users').select('user_id').eq('company_id', opts.companyId).in('role', roles)
    for (const m of members ?? []) ids.add(String(m.user_id))
  } else {
    const { data: members } = await sb.from('company_users').select('user_id').eq('company_id', opts.companyId).eq('role', 'accountant')
    for (const m of members ?? []) ids.add(String(m.user_id))
  }
  ids.delete(opts.authorId)
  const text = opts.body.replace(/\s+/g, ' ').trim()
  await Promise.all(
    [...ids].slice(0, 20).map(uid =>
      sendPushToUser(uid, {
        title: `Komentarz${opts.visibility === 'internal' ? ' wewnętrzny' : ''}: ${opts.authorName}`,
        body: text.length > 140 ? text.slice(0, 139) + '…' : text,
        url: opts.url,
        companyId: opts.companyId,
        tag: `comment-${opts.targetId}`,
      }).catch(() => 0),
    ),
  )
}

export function commentUrl(target: CommentTarget, id: string): string {
  if (target === 'sale') return `/invoices/sales/${id}`
  if (target === 'ksef') return `/ksef/${id}`
  return `/client/documents?doc=${id}`
}
