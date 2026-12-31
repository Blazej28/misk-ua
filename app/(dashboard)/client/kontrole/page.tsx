'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Download, FileSearch, Landmark, Loader2, Plus } from 'lucide-react'
import { useApp } from '@/lib/context'
import { DocumentsPageTabs } from '@/components/nav/page-tabs'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { NewInspectionDialog } from '@/components/inspections/new-inspection-dialog'
import { dateLabel, periodLabel, type InspectionTemplate } from '@/lib/inspections/core'
import type { InspectionRow } from '@/lib/inspections/store'
import { IT } from '@/lib/inspections/texts'

/** Moje dokumenty → zakładka „Kontrola z urzędu”: lista kontroli i „Nowa kontrola”. Plik identyczny w PL, SK i UA. */
function InspectionsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const sp = useSearchParams()
  const fromDoc = sp.get('z_dokumentu')
  const [rows, setRows] = useState<InspectionRow[] | null>(null)
  const [templates, setTemplates] = useState<InspectionTemplate[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [open, setOpen] = useState<null | 'form' | 'notice' | 'export'>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    const r = await fetch(`/api/kontrole?company_id=${encodeURIComponent(companyId)}`).catch(() => null)
    const j = (await r?.json().catch(() => null)) as {
      inspections?: InspectionRow[]
      templates?: InspectionTemplate[]
      canEdit?: boolean
      message?: string
      error?: string
    } | null
    setRows(j?.inspections ?? [])
    setTemplates(j?.templates ?? [])
    setCanEdit(!!j?.canEdit)
    setMessage(j?.message ?? (r?.ok ? null : (j?.error ?? IT.errLoad)))
  }, [companyId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (fromDoc && canEdit && templates.length) setOpen('notice')
  }, [fromDoc, canEdit, templates.length])

  // ?rodzaj=eksport_danych (link z MiSKi albo z opisu programu): od razu okno eksportu danych firmy
  const kindParam = sp.get('rodzaj')
  useEffect(() => {
    if (kindParam === 'eksport_danych' && canEdit && templates.some(t => t.key === kindParam)) setOpen('export')
  }, [kindParam, canEdit, templates])

  if (!companyId || rows === null)
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {IT.loading}
      </div>
    )

  return (
    <div className="space-y-4">
      <DocumentsPageTabs />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Landmark className="h-5 w-5 text-primary" /> {IT.title}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{IT.intro}</p>
          <p className="mt-1 text-xs text-muted-foreground">{IT.hintMiska}</p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setOpen('notice')}>
              <FileSearch className="mr-1.5 h-4 w-4" /> {IT.fromNotice}
            </Button>
            {templates.some(t => t.key === 'eksport_danych') && (
              <Button variant="outline" onClick={() => setOpen('export')}>
                <Download className="mr-1.5 h-4 w-4" /> {IT.exportData}
              </Button>
            )}
            <Button onClick={() => setOpen('form')}>
              <Plus className="mr-1.5 h-4 w-4" /> {IT.newInspection}
            </Button>
          </div>
        )}
      </div>
      {message && <p className="rounded bg-amber-50 p-3 text-sm text-amber-900">{message}</p>}
      {!canEdit && <p className="text-xs text-muted-foreground">{IT.onlyOwner}</p>}
      {rows.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">{IT.none}</CardContent>
        </Card>
      ) : (
        <div className="grid gap-2">
          {rows.map(r => (
            <Link key={r.id} href={`/client/kontrole/${r.id}`}>
              <Card className="transition-colors hover:bg-muted/40">
                <CardContent className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{r.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.authority} · {periodLabel(r.period_from, r.period_to)}
                      {r.deadline ? ` · ${IT.deadlineLabel(dateLabel(r.deadline))}` : ''}
                    </p>
                  </div>
                  <Badge variant={r.status === 'closed' ? 'secondary' : r.status === 'ready' ? 'default' : 'outline'}>
                    {IT.statusLabel[r.status] ?? r.status}
                  </Badge>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
      {open && (
        <NewInspectionDialog
          open
          onOpenChange={v => {
            if (!v) setOpen(null)
          }}
          companyId={companyId}
          templates={templates}
          startWithNotice={open === 'notice'}
          initialKind={open === 'export' ? 'eksport_danych' : undefined}
          noticeDocumentId={open === 'notice' ? fromDoc : null}
          onCreated={id => router.push(`/client/kontrole/${id}`)}
        />
      )}
    </div>
  )
}

export default function Page() {
  return (
    <Suspense>
      <InspectionsPage />
    </Suspense>
  )
}
