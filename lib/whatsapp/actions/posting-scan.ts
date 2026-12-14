import { createServiceRoleClient } from '@/lib/supabase/server'
import { appBaseUrl } from '@/lib/email/signature'
import { withCompany } from '@/lib/company-link'
import { getCompanyModules } from '@/lib/modules/server'
import { addPostingFile, readAndPropose } from '@/lib/hr/posting/files'
import { POSTING_FILE_TYPES, matchPeople } from '@/lib/hr/posting/self-core'
import { todayInPoland } from '@/lib/hr/posting/today'
import { daysBetween } from '@/lib/hr/posting/core'
import {
  COUNTRY_NAMES,
  DECLARATION_CAPTION,
  FILE_KIND_LABELS,
  POSTING_SCAN_CAPTION,
  TOOL,
  WA,
} from '@/lib/hr/posting/posting-texts'
import type { WhatsAppAction } from '../router'

/**
 * Skan zaświadczenia A1 albo potwierdzenia zgłoszenia delegowania (Meldeportal, ZKO3, Limosa…) przez WhatsApp:
 * zdjęcie / PDF z podpisem „A1 Jan Kowalski” → plik trafia do delegowania tej osoby, MiSKa odczytuje numer i daty,
 * a osoba z Kadr zatwierdza je na ekranie („Wpisz dane”). Przed hr_document (41), żeby A1 nie trafiło do kartoteki BHP.
 * Plik identyczny w PL, SK i UA.
 */
export const postingScanAction: WhatsAppAction = {
  key: 'posting_scan',
  priority: 41.9,
  match: async ctx => {
    if (!ctx.user || !ctx.company) return false
    if (!ctx.media.some(m => m.bytes)) return false
    if (!POSTING_SCAN_CAPTION.test(ctx.normalized || '')) return false
    if (!(await getCompanyModules(ctx.company.id)).hr) return false
    // „A1” bywa też formatem rysunku – bierzemy plik tylko, gdy firma ma bieżące delegowanie
    const since = new Date(Date.parse(todayInPoland()) - 30 * 86_400_000).toISOString().slice(0, 10)
    const { count } = await createServiceRoleClient()
      .from('hr_postings')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', ctx.company.id)
      .gte('end_date', since)
    return !!count
  },
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const company = ctx.company
    const user = ctx.user
    if (!ctx.permissions.includes('hr')) return { intent: 'posting_scan', reply: WA.noPermission(company.name) }
    const files = ctx.media.filter(m => m.bytes && POSTING_FILE_TYPES.includes(m.contentType))
    if (!files.length) return { intent: 'posting_scan', reply: WA.unsupported }
    const supabase = createServiceRoleClient()
    const today = todayInPoland()
    const { data } = await supabase
      .from('hr_postings')
      .select('id, person_name, host_country, start_date, end_date')
      .eq('company_id', company.id)
      .order('start_date', { ascending: false })
      .limit(300)
    const open = (data ?? []).filter(p => daysBetween(String(p.end_date), today) <= 30)
    const hits = matchPeople(
      ctx.text,
      open.map(p => ({ id: p.id as string, name: p.person_name as string })),
    )
    const pool = hits.length ? open.filter(p => hits.some(h => h.id === p.id)) : open.length === 1 ? open : []
    if (!pool.length) return { intent: 'posting_scan', reply: WA.noPosting }
    if (pool.length > 1)
      return {
        intent: 'posting_scan',
        reply: WA.pick(
          pool.slice(0, 5).map(p => `${p.person_name} → ${COUNTRY_NAMES[p.host_country as string] ?? p.host_country}`),
        ),
      }
    const p = pool[0]
    const kind = DECLARATION_CAPTION.test(ctx.normalized || '') ? 'declaration' : 'a1'
    const country = COUNTRY_NAMES[p.host_country as string] ?? String(p.host_country)
    return {
      intent: 'posting_scan',
      reply: WA.saving(FILE_KIND_LABELS[kind], String(p.person_name), country),
      background: async () => {
        const link = withCompany(`${appBaseUrl()}${TOOL.link(p.id as string)}`, company.id)
        const lines: string[] = []
        for (const m of files) {
          const r = await addPostingFile(supabase, {
            companyId: company.id,
            postingId: p.id as string,
            kind,
            bytes: m.bytes!,
            mime: m.contentType,
            name: m.originalName || m.fileName,
            userId: user.id,
            read: false,
          })
          if (!r.ok) {
            lines.push(r.error)
            continue
          }
          const proposal = await readAndPropose(supabase, company.id, p.id as string, r.file, m.bytes!).catch(
            () => null,
          )
          lines.push(
            proposal
              ? WA.read({
                  kind: FILE_KIND_LABELS[proposal.doc === 'declaration' ? 'declaration' : 'a1'],
                  number: proposal.number,
                  from: proposal.valid_from,
                  until: proposal.valid_until,
                  link,
                })
              : WA.notRead(link),
          )
        }
        return lines.join('\n\n')
      },
    }
  },
}
