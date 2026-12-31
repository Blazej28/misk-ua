import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireHrAccess } from '@/lib/hr/access'
import { reconcileAll } from '@/lib/hr/payroll-recon/core'
import {
  deleteImport,
  getImport,
  listImports,
  listMarks,
  loadMiskPeople,
  saveImport,
  setMark,
} from '@/lib/hr/payroll-recon/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const UUID = /^[0-9a-f-]{36}$/i
const missingTable = (m: string) => /hr_payroll_recon|does not exist|schema cache/i.test(m)

/**
 * GET /api/hr/payroll-recon?companyId=…&source=misk&from=RRRR-MM&to=RRRR-MM – rozliczenie z danych MiSK
 * GET /api/hr/payroll-recon?companyId=…&source=import:<id>                  – z wgranego wydruku konta 231
 * Zwraca osoby (należne, wypłacono, różnica, listy z dopasowanymi wypłatami, wypłaty bez listy), sumy,
 * oznaczenia osób i listę wgranych wydruków. Uprawnienie: Kadry.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const source = sp.get('source') || 'misk'
  try {
    let people
    if (source === 'misk') {
      const from = sp.get('from') ?? ''
      const to = sp.get('to') ?? ''
      if (!MONTH.test(from) || !MONTH.test(to) || from > to)
        return NextResponse.json({ error: 'Оберіть період (від – до)' }, { status: 400 })
      if ((+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5) - +from.slice(5)) > 35)
        return NextResponse.json({ error: 'Не більше 36 місяців одночасно' }, { status: 400 })
      people = await loadMiskPeople(companyId!, from, to)
    } else if (source.startsWith('import:') && UUID.test(source.slice(7))) {
      people = await getImport(companyId!, source.slice(7))
      if (!people) return NextResponse.json({ error: 'Виписку не знайдено' }, { status: 404 })
    } else {
      return NextResponse.json({ error: 'Невірне джерело' }, { status: 400 })
    }
    const result = reconcileAll(people)
    const [marks, imports] = await Promise.all([
      listMarks(companyId!, source).catch(() => []),
      listImports(companyId!).catch(() => []),
    ])
    return NextResponse.json({ ...result, marks, imports })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}

const money = z.number().finite().min(-100_000_000).max(100_000_000)
const str = (max: number) => z.string().max(max)
const PersonSchema = z.object({
  key: str(200).min(1),
  name: str(200),
  dues: z
    .array(
      z.object({
        id: str(300),
        period: z.string().regex(MONTH).nullable(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        label: str(200),
        kind: str(60).nullable().optional(),
        due: money,
        deductions: money,
      }),
    )
    .max(5000),
  payments: z
    .array(
      z.object({
        id: str(300),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        amount: money,
        title: str(500),
        source: str(100),
      }),
    )
    .max(10000),
})

const Body = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('import'),
    companyId: z.string().min(1),
    name: str(200),
    rows: z.number().int().min(0).max(1_000_000),
    people: z.array(PersonSchema).min(1).max(5000),
  }),
  z.object({ action: z.literal('deleteImport'), companyId: z.string().min(1), id: z.string().regex(UUID) }),
  z.object({
    action: z.literal('mark'),
    companyId: z.string().min(1),
    source: str(80).min(1),
    personKey: str(200).min(1),
    status: z.enum(['demand_sent', 'deduct_next', 'settled']).nullable(),
    amount: money.nullable().optional(),
    note: str(1000).nullable().optional(),
  }),
])

/**
 * POST /api/hr/payroll-recon
 *   { action: 'import', companyId, name, rows, people } – zapis wydruku konta 231 (odczytany w przeglądarce)
 *   { action: 'deleteImport', companyId, id }
 *   { action: 'mark', companyId, source, personKey, status|null, amount?, note? } – „Wezwano do zwrotu”,
 *     „Do potrącenia z następnej wypłaty”, „Wyjaśnione” albo cofnięcie oznaczenia
 */
export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Невірні дані' }, { status: 400 })
  const body = parsed.data
  const auth = await requireHrAccess(body.companyId, { write: true })
  if (auth.error) return auth.error
  const userId = auth.access.user.id
  try {
    if (body.action === 'import') {
      const id = await saveImport(body.companyId, userId, body.name, body.people, body.rows)
      return NextResponse.json({ id })
    }
    if (body.action === 'deleteImport') {
      await deleteImport(body.companyId, body.id)
      return NextResponse.json({ ok: true })
    }
    if (body.source !== 'misk' && !(body.source.startsWith('import:') && UUID.test(body.source.slice(7))))
      return NextResponse.json({ error: 'Невірне джерело' }, { status: 400 })
    await setMark(
      body.companyId,
      userId,
      body.source,
      body.personKey,
      body.status ? { status: body.status, amount: body.amount ?? null, note: body.note ?? null } : null,
    )
    return NextResponse.json({ ok: true })
  } catch (e) {
    const msg = (e as Error).message
    if (missingTable(msg))
      return NextResponse.json({ error: 'Модуль ще встановлюється – спробуйте за кілька хвилин.' }, { status: 503 })
    return NextResponse.json({ error: safeErrorText(msg) }, { status: safeErrorStatus(msg) })
  }
}
