'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, FileDown, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import {
  KSEF_OFFICE_FEATURE_LABELS,
  KSEF_OFFICE_FEATURES_KEY,
  parseKsefOfficeFeatures,
  type KsefOfficeFeatures,
} from '@/lib/ksef/office-features'

/** Superadmin: włączanie i wyłączanie trzech funkcji KSeF dla biur (dla wszystkich firm naraz). */
export default function KsefOfficeFeaturesPage() {
  const [features, setFeatures] = useState<KsefOfficeFeatures | null>(null)
  const [saving, setSaving] = useState<keyof KsefOfficeFeatures | null>(null)

  useEffect(() => {
    fetch('/api/nimda?type=settings', { cache: 'no-store' })
      .then(r => r.json())
      .then(d => setFeatures(parseKsefOfficeFeatures(d?.settings?.[KSEF_OFFICE_FEATURES_KEY] ?? null)))
      .catch(() => setFeatures(parseKsefOfficeFeatures(null)))
  }, [])

  const toggle = async (key: keyof KsefOfficeFeatures, value: boolean) => {
    if (!features) return
    const next = { ...features, [key]: value }
    setSaving(key)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update-setting', key: KSEF_OFFICE_FEATURES_KEY, value: JSON.stringify(next) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!data.success) throw new Error(data.error || 'Nie udało się zapisać')
      setFeatures(next)
      toast.success(value ? 'Włączone' : 'Wyłączone')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div>
        <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-4 w-4" /> Panel
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <FileDown className="h-6 w-6 text-sky-400" /> Funkcje KSeF dla biur
        </h1>
        <p className="text-sm text-zinc-400">
          Wyłączona funkcja znika dla wszystkich biur i klientów. Zapisane pytania i odpowiedzi zostają w bazie i wrócą
          po ponownym włączeniu.
        </p>
      </div>

      {!features ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      ) : (
        <div className="space-y-2">
          {(Object.keys(KSEF_OFFICE_FEATURE_LABELS) as (keyof KsefOfficeFeatures)[]).map(k => (
            <Card key={k} className="border-zinc-800 bg-zinc-900">
              <CardContent className="flex items-start gap-3 p-4">
                <div className="flex-1">
                  <p className="font-medium text-white">{KSEF_OFFICE_FEATURE_LABELS[k].label}</p>
                  <p className="text-sm text-zinc-400">{KSEF_OFFICE_FEATURE_LABELS[k].desc}</p>
                </div>
                {saving === k ? (
                  <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
                ) : (
                  <Switch
                    checked={features[k]}
                    onCheckedChange={v => toggle(k, v)}
                    aria-label={KSEF_OFFICE_FEATURE_LABELS[k].label}
                  />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
