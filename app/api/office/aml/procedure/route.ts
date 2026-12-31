import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { amlContext } from '@/lib/aml/server'
import { AML_T } from '@/lib/aml/texts'
import { buildProcedure } from '@/lib/aml/procedure-core'
import { adoptedContent, adoptedProcedures, procedureLaw, procedureSettings } from '@/lib/aml/procedure-server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

/** GET /api/office/aml/procedure?office=&id= — wersja według obecnej ustawy, zmiany i przyjęte wersje; id = treść przyjętej. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const c = await amlContext(sp.get('office'))
  if (c.error) return c.error
  try {
    const id = sp.get('id')
    if (id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(404, AML_T.errors.load)
      const doc = await adoptedContent(c.ctx.officeKey, id)
      return doc ? NextResponse.json({ success: true, doc }, { headers: NO_STORE }) : jsonError(404, AML_T.errors.load)
    }
    const [law, versions, settings] = await Promise.all([
      procedureLaw(),
      adoptedProcedures(c.ctx.officeKey),
      procedureSettings(c.ctx.officeKey),
    ])
    const current = versions[0]?.law_key === law.key
    // Data wpisana ręcznie = procedura przyjęta przed wersjami w MiSK
    const hasOlder = versions.length > 0 || !!settings?.procedure_adopted_at
    return NextResponse.json(
      {
        success: true,
        law,
        versions: versions.map(({ id, version, adopted_at }) => ({ id, version, adopted_at })),
        state: current ? 'current' : hasOlder && (versions.length || law.changes.length) ? 'outdated' : 'none',
        responsible: settings?.responsible_name ?? null,
        doc: buildProcedure(
          { office: c.ctx.officeName, responsible: settings?.responsible_name ?? null, adopted: null },
          law.changes,
        ),
      },
      { headers: NO_STORE },
    )
  } catch (e) {
    console.error('[aml-procedura]', safeErrorText(e))
    return jsonError(500, AML_T.errors.load)
  }
}
