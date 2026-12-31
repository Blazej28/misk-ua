import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/client-comm/server'
import { CC_T } from '@/lib/client-comm/texts'

export const dynamic = 'force-dynamic'

/**
 * Bezpieczny link do pliku wysłanego klientowi (np. SMS-em): /k/<token>. Losowy token (48 znaków), data ważności,
 * licznik otwarć. Przekierowuje na podpisany adres pliku ważny 5 minut.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const html = (msg: string, status: number) =>
    new NextResponse(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${msg}</title><p style="font-family:sans-serif;padding:24px">${msg}</p>`,
      {
        status,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
      },
    )
  if (!/^[0-9a-f]{48}$/.test(token)) return html(CC_T.link.notFound, 404)
  const d = db()
  const { data: f } = await d
    .from('customer_shared_files')
    .select('token, bucket, path, file_name, expires_at, open_count')
    .eq('token', token)
    .maybeSingle()
  if (!f) return html(CC_T.link.notFound, 404)
  if (new Date(f.expires_at as string).getTime() < Date.now()) return html(CC_T.link.expired, 410)
  const { data } = await d.storage.from(f.bucket as string).createSignedUrl(f.path as string, 300, { download: false })
  if (!data?.signedUrl) return html(CC_T.link.notFound, 404)
  await d
    .from('customer_shared_files')
    .update({ open_count: Number(f.open_count ?? 0) + 1, last_opened_at: new Date().toISOString() })
    .eq('token', token)
  return NextResponse.redirect(data.signedUrl, {
    status: 302,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  })
}
