import { NextRequest, NextResponse } from 'next/server'
import { MT } from '@/lib/mail/texts'
import { mailErrorResponse, noStore, requireMailAccount } from '@/lib/mail/api'
import { withMailSession } from '@/lib/mail/session'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const ref = (folder: unknown, mid: unknown) =>
  typeof folder === 'string' && typeof mid === 'string' && folder.length <= 500 && mid && mid.length <= 500
    ? { folder, mid }
    : null

/** GET /api/poczta/accounts/[id]/message?folder=&id= — pełna wiadomość (treść, załączniki); oznacza jako przeczytaną. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id)
  if (g.error) return g.error
  const r = ref(request.nextUrl.searchParams.get('folder'), request.nextUrl.searchParams.get('id'))
  if (!r) return NextResponse.json({ error: MT.errMessage }, { status: 400 })
  try {
    return NextResponse.json(
      {
        message: await withMailSession(
          g.account,
          // Sam podgląd nie zmienia skrzynki: mail zostaje nieprzeczytany dla jej właściciela
          s => s.get(r.folder, r.mid, g.access.readOnly || request.nextUrl.searchParams.get('peek') === '1'),
          'wiadomosc-get',
        ),
      },
      noStore,
    )
  } catch (e) {
    return mailErrorResponse(e)
  }
}

/** PATCH — { folder, id, seen?, flagged? } */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id, { write: true })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const r = ref(b.folder, b.id)
  if (!r) return NextResponse.json({ error: MT.errMessage }, { status: 400 })
  const flags = {
    seen: typeof b.seen === 'boolean' ? b.seen : undefined,
    flagged: typeof b.flagged === 'boolean' ? b.flagged : undefined,
  }
  try {
    await withMailSession(g.account, s => s.setFlags(r.folder, r.mid, flags), 'wiadomosc-setFlags')
    return NextResponse.json({ ok: true }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}

/** DELETE — { folder, id }: do kosza (w koszu: na stałe). */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id, { write: true })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const r = ref(b.folder, b.id)
  if (!r) return NextResponse.json({ error: MT.errMessage }, { status: 400 })
  try {
    return NextResponse.json(
      { ok: true, result: await withMailSession(g.account, s => s.remove(r.folder, r.mid), 'wiadomosc-remove') },
      noStore,
    )
  } catch (e) {
    return mailErrorResponse(e)
  }
}
