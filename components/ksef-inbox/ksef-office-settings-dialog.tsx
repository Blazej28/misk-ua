'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { KSEF_OFFICE_FEATURE_LABELS, type KsefOfficeFeatures } from '@/lib/ksef/office-features'

/**
 * Panel biura → KSeF klientów → „Ustawienia”: księgowa sama włącza i wyłącza u siebie trzy funkcje KSeF
 * (inne księgowe tego nie widzą). Funkcja wyłączona przez administratora jest nieaktywna dla wszystkich.
 */
export function KsefOfficeSettingsDialog({
  open,
  onOpenChange,
  global,
  mine,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  global: KsefOfficeFeatures
  mine: KsefOfficeFeatures
  onSaved: () => void
}) {
  const [saving, setSaving] = useState<keyof KsefOfficeFeatures | null>(null)

  const toggle = async (key: keyof KsefOfficeFeatures, value: boolean) => {
    setSaving(key)
    try {
      const r = await fetch('/api/office/ksef/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return toast.error(d.error ?? 'Nie udało się zapisać')
      toast.success(value ? 'Włączone u Ciebie' : 'Wyłączone u Ciebie')
      onSaved()
    } finally {
      setSaving(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ustawienia KSeF klientów</DialogTitle>
          <DialogDescription>
            Włączasz i wyłączasz te funkcje tylko u siebie – inne księgowe ustawiają je same.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {(Object.keys(KSEF_OFFICE_FEATURE_LABELS) as (keyof KsefOfficeFeatures)[]).map(k => (
            <div key={k} className="flex items-start gap-3 rounded-lg border p-3">
              <div className="flex-1">
                <p className="font-medium">{KSEF_OFFICE_FEATURE_LABELS[k].label}</p>
                <p className="text-sm text-muted-foreground">{KSEF_OFFICE_FEATURE_LABELS[k].desc}</p>
                {!global[k] && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                    Tymczasowo wyłączone przez administratora MiSK dla wszystkich.
                  </p>
                )}
              </div>
              {saving === k ? (
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              ) : (
                <Switch
                  checked={mine[k]}
                  disabled={!global[k]}
                  onCheckedChange={v => toggle(k, v)}
                  aria-label={KSEF_OFFICE_FEATURE_LABELS[k].label}
                />
              )}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
