import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

interface SyncLogsRequest {
  company_id: string
  import_log_id?: string
}

interface ProcessingLog {
  id: string
  step: string
  status: 'success' | 'warning' | 'error'
  message: string
  ksef_number?: string
  invoice_number?: string
  error_code?: string
  created_at: string
}

interface SyncLogsResponse {
  success: boolean
  import_log?: Record<string, unknown>
  processing_logs: ProcessingLog[]
  summary?: {
    total: number
    success: number
    warning: number
    error: number
  }
  error?: string
}

export async function GET(request: NextRequest): Promise<NextResponse<SyncLogsResponse>> {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'))
  if (__g.error) return __g.error as never
  const adminSupabase = createServiceRoleClient()

  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    const importLogId = searchParams.get('import_log_id')

    if (!companyId) {
      return NextResponse.json(
        {
          success: false,
          processing_logs: [],
          error: 'company_id jest wymagany',
        },
        { status: 400 }
      )
    }

    // Get main import log if specified
    let importLog = null
    if (importLogId) {
      const { data } = await adminSupabase
        .from('ksef_import_logs')
        .select('*')
        .eq('id', importLogId)
        .eq('company_id', companyId)
        .single()

      importLog = data
    }

    // Get processing logs
    let query = adminSupabase
      .from('ksef_invoice_processing_logs')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: true })

    if (importLogId) {
      query = query.eq('import_log_id', importLogId)
    } else {
      // If no import_log_id, get recent logs (last 24 hours)
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      query = query.gte('created_at', yesterday)
    }

    const { data: logs, error: logsError } = await query.limit(1000)

    if (logsError) {
      return NextResponse.json(
        {
          success: false,
          processing_logs: [],
          error: `Nie udało się pobrać logów: ${logsError.message}`,
        },
        { status: 500 }
      )
    }

    // Calculate summary
    const summary = {
      total: logs?.length || 0,
      success: logs?.filter((l) => l.status === 'success').length || 0,
      warning: logs?.filter((l) => l.status === 'warning').length || 0,
      error: logs?.filter((l) => l.status === 'error').length || 0,
    }

    return NextResponse.json(
      {
        success: true,
        import_log: importLog,
        processing_logs: logs || [],
        summary,
      },
      { status: 200 }
    )
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        processing_logs: [],
        error: `Błąd serwera: ${error instanceof Error ? error.message : 'nieznany błąd'}`,
      },
      { status: 500 }
    )
  }
}
