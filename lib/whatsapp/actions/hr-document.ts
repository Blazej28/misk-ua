import { appBaseUrl } from '@/lib/email/signature'
import { withCompany } from '@/lib/company-link'
import { getCompanyModules } from '@/lib/modules/server'
import { DT } from '@/lib/hr/documents/docs-texts'
import { INTAKE_TYPES, intakeWorkerDocument } from '@/lib/hr/documents/intake'
import type { WhatsAppAction } from '../router'

/**
 * Dokumentacja pracownika przez WhatsApp: zdjęcie albo PDF z podpisem o badaniach, BHP, uprawnieniach
 * czy certyfikacie („badania Jan Kowalski”, „BHP Nowak”, „uprawnienia SEP Kowalski”) → MiSKA odczytuje
 * rodzaj, numer i daty ważności, dopasowuje osobę z kartoteki i zapisuje dokument „do zatwierdzenia”.
 * Tylko firmy z modułem Kadry i osoby z uprawnieniem „Kadry i płace”. Plik bez takiego podpisu idzie dalej jak zwykły dokument.
 */
export const hrDocumentAction: WhatsAppAction = {
  key: 'hr_document',
  priority: 41,
  match: async ctx => {
    if (!ctx.user || !ctx.company) return false
    if (!ctx.media.some(m => m.bytes)) return false
    const norm = ctx.normalized || ''
    if (!DT.wa.hint.test(norm) || DT.wa.notHr.test(norm)) return false
    return (await getCompanyModules(ctx.company.id)).hr
  },
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const company = ctx.company
    const user = ctx.user
    if (!ctx.permissions.includes('hr')) return { intent: 'hr_document', reply: DT.wa.noPermission(company.name) }
    const files = ctx.media.filter(m => m.bytes && INTAKE_TYPES.includes(m.contentType))
    if (!files.length) return { intent: 'hr_document', reply: DT.wa.unsupported }
    return {
      intent: 'hr_document',
      reply: DT.wa.reading,
      background: async () => {
        const lines: string[] = []
        for (const m of files) {
          const r = await intakeWorkerDocument({
            companyId: company.id,
            companyName: company.name,
            userId: user.id,
            bytes: m.bytes!,
            mime: m.contentType,
            fileName: m.originalName || m.fileName,
            caption: ctx.text,
            source: 'whatsapp',
          }).catch(e => {
            console.error('[whatsapp/hr-document]', (e as Error).message)
            return { ok: false as const, reason: 'failed' as const }
          })
          if (r.ok) {
            const link = withCompany(`${appBaseUrl()}/hr/dokumentacja?tab=review`, company.id)
            lines.push(DT.wa.saved({ kind: DT.kind(r.kind), person: r.workerName, until: r.validUntil, link }))
          } else if (r.reason === 'no_worker') lines.push(DT.wa.noWorker('name' in r ? (r.name ?? null) : null))
          else if (r.reason === 'unsupported') lines.push(DT.wa.unsupported)
          else lines.push(DT.wa.failed)
        }
        return lines.join('\n\n')
      },
    }
  },
}
