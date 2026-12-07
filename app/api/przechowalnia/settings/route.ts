import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, readBody } from '@/lib/przechowalnia/api'
import { getSettings, saveSettings } from '@/lib/przechowalnia/server'
import { smsConfigured } from '@/lib/przechowalnia/notify'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  return NextResponse.json({ settings: await getSettings(companyId!), sms_configured: smsConfigured() })
}

export async function PUT(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await saveSettings(companyId!, body)
  return 'error' in r ? errorJson(r.error) : NextResponse.json({ settings: r })
}
