import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { APP_URL, escapeData } from '@/lib/si-msk/scope'
import { A1_REMINDER_COLS, isA1Country, postingAlerts, sanitizePosting, type PostingRow } from '@/lib/hr/posting/core'
import { clearTiers } from '@/lib/hr/documents/tiers'
import { todayInPoland } from '@/lib/hr/posting/today'
import { countryCode, matchPeople } from '@/lib/hr/posting/self-core'
import { answerForWorker, postingsOfWorkers, workerForUser } from '@/lib/hr/posting/self'
import {
  A1_APPLIES,
  A1_LABELS,
  ALERT_TEXT,
  COUNTRY_NAMES,
  DECL_LABELS,
  HOME,
  SELF,
  TOOL,
  TOOL_DESC,
  declarationRequired,
  hostRule,
} from '@/lib/hr/posting/posting-texts'

/**
 * MiSKa: delegowanie za granicę (Kadry → Delegowanie za granicę (A1)). Plik identyczny w PL, SK i UA
 * (teksty odpowiedzi z lib/hr/posting/posting-texts.ts).
 *  - moje_delegowanie – każdy pracownik o SWÓJ wyjazd (dopasowanie konta do kartoteki po telefonie albo imieniu i nazwisku),
 *  - delegowania, deleguj_pracownika, zapisz_a1 – tylko osoba z uprawnieniem Kadry i płace.
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
type Row = PostingRow & {
  person_name: string
  worker_id: string | null
  sector: string | null
  a1_number: string | null
  declaration_ref: string | null
}
const fmt = (s: string | null | undefined) => (s ? s.split('-').reverse().join('.') : '')
const countryName = (c: string) => COUNTRY_NAMES[c] ?? hostRule(c).name

async function companyName(supabase: SupabaseClient, companyId: string) {
  const { data } = await supabase.from('companies').select('name').eq('id', companyId).maybeSingle()
  return (data?.name as string) || ''
}

async function findPostings(
  supabase: SupabaseClient,
  companyId: string,
  person?: string | null,
  country?: string | null,
) {
  const { data } = await supabase
    .from('hr_postings')
    .select(
      'id, worker_id, person_name, host_country, kind, sector, start_date, end_date, a1_status, a1_number, a1_valid_from, a1_valid_until, declaration_status, declaration_ref',
    )
    .eq('company_id', companyId)
    .order('start_date', { ascending: false })
    .limit(300)
  let list = (data ?? []) as Row[]
  if (person) {
    const hits = matchPeople(
      person,
      list.map(p => ({ id: p.id, name: p.person_name })),
    ).map(h => h.id)
    list = list.filter(p => hits.includes(p.id))
  }
  const code = country ? countryCode(country, COUNTRY_NAMES) : null
  if (code) list = list.filter(p => p.host_country === code)
  return list
}

const line = (p: Row, today: string) => {
  const rule = hostRule(p.host_country)
  const alerts = postingAlerts(p, today, {
    declarationRequired: declarationRequired(rule, p.sector),
    a1Applies: A1_APPLIES && isA1Country(p.host_country),
  })
  return (
    `- ${escapeData(p.person_name)} → ${countryName(p.host_country)}, ${fmt(p.start_date)} – ${fmt(p.end_date)}; ` +
    `A1: ${A1_LABELS[p.a1_status]}${p.a1_number ? ` nr ${escapeData(p.a1_number)}` : ''}${p.a1_valid_until ? ` do ${fmt(p.a1_valid_until)}` : ''}; ` +
    `${rule.declaration}: ${DECL_LABELS[p.declaration_status]}${p.declaration_ref ? ` (${escapeData(p.declaration_ref)})` : ''}` +
    (alerts.length ? `; UWAGA: ${alerts.map(a => ALERT_TEXT[a]).join(', ')}` : '') +
    `; link: ${APP_URL}${TOOL.link(p.id)}`
  )
}

export function assistantPostingTools(o: { supabase: SupabaseClient; companyId: string; userId: string; hr: boolean }) {
  const own = {
    moje_delegowanie: tool({
      description: TOOL_DESC.moje_delegowanie,
      inputSchema: z.object({}),
      execute: async () => {
        const w = await workerForUser(o.supabase, o.companyId, o.userId)
        if (!w) return SELF.notWorker
        const list = await postingsOfWorkers(o.supabase, [w.id])
        return answerForWorker(list as never, await companyName(o.supabase, o.companyId))
      },
    }),
  }
  if (!o.hr) return own
  return {
    ...own,
    delegowania: tool({
      description: TOOL_DESC.delegowania,
      inputSchema: z.object({
        osoba: z.string().max(120).optional().nullable().describe('Imię lub nazwisko pracownika'),
        kraj: z.string().max(40).optional().nullable().describe('Kraj docelowy: kod ISO (DE, AT…) albo nazwa'),
        tylko_uwagi: z.boolean().optional().nullable().describe('Tylko delegowania z ostrzeżeniami'),
      }),
      execute: async ({ osoba, kraj, tylko_uwagi }) => {
        const today = todayInPoland()
        let list = (await findPostings(o.supabase, o.companyId, osoba, kraj)).filter(p => p.end_date >= today || osoba)
        if (tylko_uwagi)
          list = list.filter(
            p =>
              postingAlerts(p, today, {
                declarationRequired: declarationRequired(hostRule(p.host_country), p.sector),
                a1Applies: A1_APPLIES && isA1Country(p.host_country),
              }).length,
          )
        if (!list.length) return TOOL.notFound
        return [`${APP_URL}${TOOL.link()}`, ...list.slice(0, 15).map(p => line(p, today))].join('\n')
      },
    }),
    deleguj_pracownika: tool({
      description: TOOL_DESC.deleguj_pracownika,
      inputSchema: z.object({
        osoba: z.string().min(2).max(120).describe('Imię i nazwisko pracownika'),
        kraj: z.string().min(2).max(40).describe('Kraj docelowy: kod ISO (DE, AT, BE, NL, FR, CZ…) albo nazwa'),
        od: day.describe('Początek pracy za granicą, RRRR-MM-DD'),
        do: day.describe('Koniec pracy za granicą, RRRR-MM-DD'),
        branza: z
          .enum(['construction', 'cleaning', 'transport', 'industry', 'agriculture', 'hospitality', 'care', 'other'])
          .optional()
          .nullable()
          .describe(
            'Branża: construction = budowlanka/montaż, cleaning, transport, industry, agriculture, hospitality, care, other',
          ),
        zleceniodawca: z.string().max(200).optional().nullable().describe('Firma za granicą, dla której pracuje'),
        adres_pracy: z.string().max(300).optional().nullable().describe('Adres budowy / miejsca pracy'),
        stanowisko: z.string().max(120).optional().nullable(),
        kilka_krajow: z.boolean().optional().nullable().describe('Praca w dwóch lub więcej krajach naraz'),
      }),
      execute: async a => {
        const code = countryCode(a.kraj, COUNTRY_NAMES)
        if (!code || !isA1Country(code)) return { ok: false, blad: TOOL.badCountry }
        if (code === HOME.country) return { ok: false, blad: TOOL.homeCountry }
        if (a.do < a.od) return { ok: false, blad: TOOL.badDates }
        const { data: ws } = await o.supabase
          .from('attendance_workers')
          .select('id, first_name, last_name, position')
          .eq('company_id', o.companyId)
          .is('archived_at', null)
          .limit(3000)
        const people = (ws ?? []).map(w => ({
          id: w.id as string,
          name: `${w.first_name} ${w.last_name}`,
          position: (w.position as string | null) ?? null,
        }))
        const hits = matchPeople(a.osoba, people)
        if (hits.length > 1) return { ok: false, blad: TOOL.pickPerson(hits.slice(0, 6).map(h => h.name)) }
        const w = hits[0] ?? null
        const name = w?.name ?? a.osoba.trim()
        const { data: dup } = await o.supabase
          .from('hr_postings')
          .select('id')
          .eq('company_id', o.companyId)
          .eq('host_country', code)
          .eq('start_date', a.od)
          .ilike('person_name', name)
          .limit(1)
        const view = { person: name, country: countryName(code), start: a.od, end: a.do }
        if (dup?.length)
          return { ok: true, uwaga: TOOL.duplicate(view), link: `${APP_URL}${TOOL.link(dup[0].id as string)}` }
        const clean = sanitizePosting({
          person_name: name,
          host_country: code,
          start_date: a.od,
          end_date: a.do,
          kind: a.kilka_krajow ? 'multi_state' : 'posting',
          sector: a.branza ?? null,
          client_name: a.zleceniodawca ?? '',
          work_address: a.adres_pracy ?? '',
          job_title: a.stanowisko ?? w?.position ?? '',
        })
        if (clean.error) return { ok: false, blad: TOOL.badDates }
        const { data, error } = await o.supabase
          .from('hr_postings')
          .insert({
            ...clean.row,
            worker_id: w?.id ?? null,
            company_id: o.companyId,
            created_by: o.userId,
            source: 'miska',
          })
          .select('id')
          .single()
        if (error) return { ok: false, blad: error.message }
        const rule = hostRule(code)
        const missing = [
          !w ? TOOL.missingLabels.worker : '',
          !a.zleceniodawca ? TOOL.missingLabels.client : '',
          !a.adres_pracy ? TOOL.missingLabels.workAddress : '',
          rule.fields.includes('contact') ? TOOL.missingLabels.contact : '',
          !a.branza ? TOOL.missingLabels.sector : '',
        ].filter(Boolean)
        return {
          ok: true,
          zapisano: TOOL.created(view),
          ...(w ? {} : { uwaga: TOOL.noPerson(a.osoba) }),
          dalej: TOOL.next({
            form: HOME.form(a.kilka_krajow ? 'multi_state' : 'posting'),
            declaration: declarationRequired(rule, a.branza ?? null) ? rule.declaration : null,
            missing,
          }),
          link: `${APP_URL}${TOOL.link(data.id as string)}`,
        }
      },
    }),
    zapisz_a1: tool({
      description: TOOL_DESC.zapisz_a1,
      inputSchema: z.object({
        osoba: z.string().min(2).max(120).describe('Imię i nazwisko pracownika'),
        kraj: z.string().max(40).optional().nullable().describe('Kraj, gdy osoba ma kilka delegowań'),
        status_a1: z.enum(['applied', 'issued', 'refused', 'not_needed']).optional().nullable(),
        numer_a1: z.string().max(60).optional().nullable(),
        a1_od: day.optional().nullable(),
        a1_do: day.optional().nullable(),
        wniosek_a1_dnia: day.optional().nullable(),
        zgloszenie_zlozone: z.boolean().optional().nullable(),
        numer_zgloszenia: z.string().max(60).optional().nullable(),
        zgloszenie_dnia: day.optional().nullable(),
      }),
      execute: async a => {
        const today = todayInPoland()
        const list = (await findPostings(o.supabase, o.companyId, a.osoba, a.kraj)).filter(
          p => p.end_date >= today || !!a.kraj,
        )
        if (!list.length) return { ok: false, blad: TOOL.notFound }
        if (list.length > 1)
          return { ok: false, blad: TOOL.manyPostings, delegowania: list.slice(0, 5).map(p => line(p, today)) }
        const p = list[0]
        const patch: Record<string, string | null> = {}
        if (a.numer_a1) patch.a1_number = a.numer_a1.trim()
        if (a.a1_od) patch.a1_valid_from = a.a1_od
        if (a.a1_do) patch.a1_valid_until = a.a1_do
        if (a.wniosek_a1_dnia) patch.a1_applied_at = a.wniosek_a1_dnia
        const status = a.status_a1 ?? (a.numer_a1 || a.a1_do ? 'issued' : a.wniosek_a1_dnia ? 'applied' : null)
        if (status) patch.a1_status = status
        if (a.status_a1 === 'applied' && !a.wniosek_a1_dnia) patch.a1_applied_at = today
        if (a.zgloszenie_zlozone || a.numer_zgloszenia || a.zgloszenie_dnia) {
          patch.declaration_status = 'submitted'
          if (a.numer_zgloszenia) patch.declaration_ref = a.numer_zgloszenia.trim()
          patch.declaration_submitted_at = a.zgloszenie_dnia ?? today
        }
        if (!Object.keys(patch).length) return { ok: false, blad: TOOL.nothing }
        const reset =
          patch.a1_valid_until && patch.a1_valid_until !== p.a1_valid_until ? clearTiers(A1_REMINDER_COLS) : {}
        const { error } = await o.supabase
          .from('hr_postings')
          .update({ ...patch, ...reset, updated_at: new Date().toISOString() })
          .eq('id', p.id)
          .eq('company_id', o.companyId)
        if (error) return { ok: false, blad: error.message }
        return {
          ok: true,
          zapisano: TOOL.updated(Object.keys(patch).map(k => TOOL.changed[k] ?? k)),
          delegowanie: `${p.person_name} → ${countryName(p.host_country)}`,
          link: `${APP_URL}${TOOL.link(p.id)}`,
        }
      },
    }),
  }
}
