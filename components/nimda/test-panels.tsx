'use client'

import { useState } from 'react'
import { Briefcase, Building2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { enterDemoCompany } from '@/components/demo/demo-kind-picker'
import { TEST_PANELS, type TestPanel } from '@/lib/demo/test-panels'

/**
 * „Testowa księgowa” / „Testowa firma”: superadmin wchodzi w swoje demo jednym kliknięciem, bez rejestracji.
 * Z panelu superadmina: /api/demo/enter (sesja superadmina czeka na „Wróć do Panelu superadmina”);
 * w trakcie demo (inDemo): /api/demo/add przełącza na drugi testowy panel tego samego konta demo.
 */
export function TestPanelButtons({
  panels = ['ksiegowa', 'firma'],
  demoUserId,
  className,
}: {
  panels?: TestPanel[]
  /** Id konta demo, gdy przełączamy się już w trakcie demo. */
  demoUserId?: string
  className?: string
}) {
  const [busy, setBusy] = useState<TestPanel | null>(null)

  const open = async (panel: TestPanel) => {
    setBusy(panel)
    const r = await fetch(demoUserId ? '/api/demo/add' : '/api/demo/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: TEST_PANELS[panel].kind }),
    }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    const userId = demoUserId ?? j.demoUserId
    if (!r?.ok || !j.companyId || !userId) {
      setBusy(null)
      toast.error(j.error ?? 'Nie udało się otworzyć testowego panelu. Spróbuj ponownie.')
      return
    }
    enterDemoCompany(userId, j.companyId, j.accountant === true)
  }

  return panels.map(p => {
    const Icon = busy === p ? Loader2 : p === 'ksiegowa' ? Briefcase : Building2
    return (
      <Button
        key={p}
        size="sm"
        variant="outline"
        className={className}
        onClick={() => open(p)}
        disabled={busy !== null}
        title={TEST_PANELS[p].hint}
      >
        <Icon className={busy === p ? 'mr-1.5 h-3.5 w-3.5 animate-spin' : 'mr-1.5 h-3.5 w-3.5'} />
        {TEST_PANELS[p].label}
      </Button>
    )
  })
}
