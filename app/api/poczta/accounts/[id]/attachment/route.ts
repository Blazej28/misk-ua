import { NextRequest, NextResponse } from 'next/server'
import { MT } from '@/lib/mail/texts'
import { mailErrorResponse, requireMailAccount } from '@/lib/mail/api'
import { withMailSession } from '@/lib/mail/session'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/poczta/accounts/[id]/attachment?folder=&id=&att=[&inline=1] — plik załącznika.
 * Wysyłany strumieniem w kawałkach (większe pliki niż limit zwykłej odpowiedzi funkcji).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id)
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const folder = sp.get('folder') ?? ''
  const mid = sp.get('id') ?? ''
  const att = sp.get('att') ?? ''
  if (!mid || !att || folder.length > 500 || mid.length > 500 || att.length > 500)
    return NextResponse.json({ error: MT.errAttachment }, { status: 400 })
  try {
    const a = await withMailSession(g.account, s => s.attachment(folder, mid, att), 'zalacznik-attachment')
    const bytes = a.content
    const CHUNK = 256 * 1024
    let pos = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pos >= bytes.length) return controller.close()
        controller.enqueue(bytes.subarray(pos, pos + CHUNK))
        pos += CHUNK
      },
    })
    // Podgląd w przeglądarce tylko dla bezpiecznych typów (obraz, PDF); reszta jako pobranie
    const safeInline =
      sp.get('inline') === '1' && /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/i.test(a.contentType)
    const name = encodeURIComponent(a.filename).replace(/['()]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    return new Response(stream, {
      headers: {
        'Content-Type': safeInline ? a.contentType : a.contentType || 'application/octet-stream',
        'Content-Length': String(bytes.length),
        'Content-Disposition': `${safeInline ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    return mailErrorResponse(e)
  }
}
