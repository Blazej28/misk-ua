import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { contractFonts } from '@/lib/hr/contracts/pdf-fonts'
import { getSessionUser } from '@/lib/session'

/**
 * GET /api/analiza-plikow/czcionka?w=regular|bold – czcionka TTF z polskimi, słowackimi i ukraińskimi znakami
 * do PDF tworzonego w przeglądarce (Analiza plików: dane nie wychodzą z przeglądarki, tylko czcionka przychodzi z serwera).
 */
export async function GET(request: NextRequest) {
  if (!(await getSessionUser())) return apiError(401, 'login')
  const fonts = await contractFonts()
  const bytes = request.nextUrl.searchParams.get('w') === 'bold' ? fonts.bold : fonts.regular
  return new NextResponse(Buffer.from(bytes), {
    headers: { 'Content-Type': 'font/ttf', 'Cache-Control': 'private, max-age=604800' },
  })
}
