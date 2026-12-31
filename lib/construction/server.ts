import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { loadBudget, type LoadedBudget } from '@/lib/invoicing/project-budget'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import type { Project } from '@/lib/invoicing/projects'
import { findBudgetLine, newAlerts, type DiaryEntry, type DiaryFile, type DiaryKind } from './core'
import { isMissingConstruction, loadAlertStates, saveAlertState } from './budget-store'
import { ALERT_T, CONSTR_WA, fmtMoney } from './texts'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

/** Pakiet dla deweloperów i budowlanki – część z bazą. Plik identyczny w PL, SK i UA. */

const DIARY_COLUMNS = 'id, project_id, entry_date, kind, text, files, budget_line_id, source, author_name, created_at'
const MAX_FILE_BYTES = 25 * 1024 * 1024
const ALLOWED = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/

export async function loadProject(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await createServiceRoleClient().from('projects').select('*').eq('id', id).maybeSingle()
  return data as (Project & { budget_revenue?: number | null }) | null
}

// ─── Dziennik budowy ──────────────────────────────────────────────────────────

export async function listDiary(projectId: string, opts: { limit?: number; before?: string | null } = {}) {
  let q = createServiceRoleClient()
    .from('project_diary_entries')
    .select(DIARY_COLUMNS)
    .eq('project_id', projectId)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(Math.min(opts.limit ?? 40, 200))
  if (opts.before) q = q.lt('entry_date', opts.before)
  const { data, error } = await q
  if (error) {
    if (isMissingConstruction(error.message) || /does not exist/i.test(error.message))
      return { needsMigration: true as const, entries: [] as DiaryEntry[] }
    throw new Error(error.message)
  }
  return { needsMigration: false as const, entries: (data ?? []) as DiaryEntry[] }
}

/** Zapis plików wpisu w prywatnym magazynie firmy (documents/<firma>/budowy/RRRR/MM/…). */
export async function storeDiaryFiles(
  companyId: string,
  files: { bytes: Uint8Array | ArrayBuffer; mime: string; name?: string | null }[],
  date: string,
) {
  const out: DiaryFile[] = []
  const ym = date.slice(0, 7).replace('-', '/')
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    const mime = (f.mime || '').toLowerCase()
    const size = f.bytes instanceof ArrayBuffer ? f.bytes.byteLength : f.bytes.length
    if (!ALLOWED.test(mime) || size > MAX_FILE_BYTES || size === 0) continue
    const ext = mime === 'application/pdf' ? 'pdf' : mime.split('/')[1].replace('jpeg', 'jpg')
    const name = `dziennik-${date}-${Date.now()}-${i}.${ext}`
    const blob = await putPrivateFile(
      `documents/${companyId}/budowy/${ym}/${name}`,
      Buffer.from(f.bytes as ArrayBuffer),
      mime,
    )
    out.push({ path: blob.pathname, url: blob.url, mime, name: (f.name || name).slice(0, 120) })
  }
  return out
}

export async function insertDiary(row: {
  company_id: string
  project_id: string
  entry_date: string
  kind: DiaryKind
  text: string | null
  files: DiaryFile[]
  budget_line_id?: string | null
  source: 'panel' | 'whatsapp' | 'app'
  author_id?: string | null
  author_name?: string | null
  whatsapp_message_id?: string | null
}) {
  // Etap budżetu tylko z tego projektu i tej firmy (obcy → puste pole)
  if (row.budget_line_id) {
    const { data: line } = await createServiceRoleClient()
      .from('project_budget_lines')
      .select('id')
      .eq('id', row.budget_line_id)
      .eq('project_id', row.project_id)
      .eq('company_id', row.company_id)
      .maybeSingle()
    if (!line) row = { ...row, budget_line_id: null }
  }
  const { data, error } = await createServiceRoleClient()
    .from('project_diary_entries')
    .insert(row)
    .select(DIARY_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return data as DiaryEntry
}

// ─── Pytanie o budżet (WhatsApp i czat MiSKi) ────────────────────────────────

/**
 * Odpowiedź na „ile zostało na pozycję X (w projekcie Y)”: projekt z nazwy (albo jedyny aktywny z budżetem),
 * pozycja z nazwy; bez pozycji – cały projekt i pozycje, na które zostało najwięcej.
 */
export async function budgetAnswer(
  companyId: string,
  text: string,
  opts: { projectHint?: string | null; lineHint?: string | null; withJournal?: boolean } = {},
) {
  const db = createServiceRoleClient()
  const { data: withLines } = await allRows(
    db.from('project_budget_lines').select('project_id').eq('company_id', companyId),
  )
  const ids = [...new Set(((withLines ?? []) as { project_id: string }[]).map(r => r.project_id))]
  if (!ids.length) return CONSTR_WA.budgetNoProjects
  const { data: ps } = await db.from('projects').select('*').in('id', ids)
  const projects = ((ps ?? []) as (Project & { budget_revenue?: number | null })[]).sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at)),
  )
  const active = projects.filter(p => p.status === 'active')
  const project =
    matchCompanyInText(opts.projectHint || text, projects) ??
    (active.length === 1 ? active[0] : projects.length === 1 ? projects[0] : null)
  if (!project)
    return CONSTR_WA.budgetWhichProject(
      (active.length ? active : projects)
        .slice(0, 4)
        .map(p => `„${p.name}”`)
        .join(', '),
    )
  const b = (await loadBudget(project, { withJournal: opts.withJournal ?? true, light: true })) as LoadedBudget
  if (b.needsMigration) return CONSTR_WA.budgetNoProjects
  const lineQuery = opts.lineHint || text
  const line = findBudgetLine(lineQuery, b.rows, [project.name])
  const link = CONSTR_WA.link(`/invoices/projects/${project.id}`)
  if (line) {
    const pct = line.pct == null ? '' : ` (${line.pct}%)`
    return [
      CONSTR_WA.budgetLine(
        project.name,
        line.name,
        fmtMoney(line.planned_amount),
        fmtMoney(line.actual),
        fmtMoney(Math.abs(line.remaining)),
        pct,
        fmtMoney(line.forecast),
        line.remaining < 0,
      ),
      link,
    ].join('\n')
  }
  const out: string[] = []
  if (opts.lineHint) out.push(CONSTR_WA.budgetLineNotFound(opts.lineHint))
  out.push(
    CONSTR_WA.budgetProject(
      project.name,
      fmtMoney(b.plannedCost),
      fmtMoney(b.actualCost),
      fmtMoney(b.plannedCost - b.actualCost),
      fmtMoney(b.forecastCost),
    ),
  )
  const top = [...b.rows]
    .filter(r => r.remaining > 0)
    .sort((x, y) => y.remaining - x.remaining)
    .slice(0, 3)
  if (top.length) out.push(`${CONSTR_WA.budgetTop} ${top.map(r => `${r.name} ${fmtMoney(r.remaining)}`).join('; ')}.`)
  for (const a of b.alerts) out.push(`⚠️ ${a.text}`)
  out.push(link)
  return out.join('\n')
}

// ─── Codzienne ostrzeżenia ────────────────────────────────────────────────────

/**
 * Raz dziennie (cron daily): aktywne projekty z budżetem → ostrzeżenia; NOWE ostrzeżenie (którego nie było w poprzednim
 * powiadomieniu) idzie do dzwonka firmy z linkiem do projektu.
 */
export async function runBudgetAlerts(deadline: number) {
  const db = createServiceRoleClient()
  const { data: withLines, error } = await allRows(db.from('project_budget_lines').select('project_id'))
  if (error) return { error: safeErrorText(error.message) }
  const ids = [...new Set(((withLines ?? []) as { project_id: string }[]).map(r => r.project_id))]
  if (!ids.length) return { checked: 0, notified: 0 }
  const { data: ps } = await db.from('projects').select('*').in('id', ids).eq('status', 'active')
  const projects = (ps ?? []) as (Project & { budget_revenue?: number | null })[]
  const states = await loadAlertStates(projects.map(p => p.id))
  // najpierw te, które najdawniej sprawdzano
  projects.sort((a, b) => String(states.get(a.id)?.at ?? '').localeCompare(String(states.get(b.id)?.at ?? '')))
  let checked = 0
  let notified = 0
  for (const p of projects) {
    if (Date.now() > deadline) break
    try {
      const b = await loadBudget(p, { withJournal: true, light: true })
      checked++
      if (b.needsMigration) continue
      const prev = (await loadAlertStates([p.id])).get(p.id)
      const fresh = newAlerts(prev?.notified, b.alerts)
      if (!fresh.length) continue
      const { error: e } = await db.from('client_notifications').insert({
        company_id: p.company_id,
        title: ALERT_T.notifTitle(p.name),
        body: [...fresh.map(a => a.text), ALERT_T.notifMore].join('\n'),
        type: 'project_budget_alert',
        status: 'unread',
        metadata: { link: `/invoices/projects/${p.id}`, project_id: p.id, codes: fresh.map(a => a.code) },
      })
      if (e) {
        console.error('[construction] powiadomienie:', e.message)
        continue
      }
      notified++
      await saveAlertState(
        p,
        b.alerts,
        { ...b.money, roi: b.profit.forecast.roi, margin: b.profit.forecast.margin },
        b.alerts.map(a => a.key),
      )
    } catch (e) {
      console.error('[construction] ostrzeżenia projektu:', (e as Error).message)
    }
  }
  return { checked, notified }
}
