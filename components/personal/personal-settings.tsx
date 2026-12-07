'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Bell, KeyRound, Loader2, Save, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { refreshPersonal } from '@/lib/personal/use-personal'

interface Form {
  first_name: string
  last_name: string
  tax_office: string
}

/**
 * «Приватне» → «Налаштування»: особисті налаштування (не фірми). Їх відкривають також шестерня у верхній панелі
 * і «Налаштування» в меню облікового запису, коли ви в приватній частині.
 */
export function PersonalSettings({ onSaved }: { onSaved?: () => void }) {
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch('/api/konto-prywatne', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        const a = (j.account ?? {}) as Record<string, string | null>
        setForm({ first_name: a.first_name ?? '', last_name: a.last_name ?? '', tax_office: a.tax_office ?? '' })
      })
      .catch(() => setForm({ first_name: '', last_name: '', tax_office: '' }))
  }, [])

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      const res = await fetch('/api/konto-prywatne', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'update', ...form }) })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Не вдалося зберегти')
      toast.success('Збережено')
      refreshPersonal()
      onSaved?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const input = (key: keyof Form, label: string, placeholder?: string) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input value={form?.[key] ?? ''} placeholder={placeholder} onChange={e => setForm(f => (f ? { ...f, [key]: e.target.value } : f))} />
    </div>
  )

  return (
    <div className="space-y-3">
      <Card>
        <CardHeader className="p-3 pb-1.5"><CardTitle className="flex items-center gap-2 text-sm"><UserRound className="h-4 w-4" /> Мої дані</CardTitle></CardHeader>
        <CardContent className="space-y-3 p-3 pt-0">
          {!form ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Завантаження…</p>
          ) : (
            <>
              <div className="grid gap-x-3 gap-y-2 sm:grid-cols-3">
                {input('first_name', "Ім'я")}
                {input('last_name', 'Прізвище')}
                {input('tax_office', 'Податкова інспекція')}
              </div>
              <Button size="sm" onClick={save} disabled={saving}>{saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />} Зберегти</Button>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-3 pb-1.5"><CardTitle className="text-sm">Обліковий запис</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2 p-3 pt-0">
          <Button size="sm" variant="outline" asChild><Link href="/settings/password"><KeyRound className="mr-1.5 h-3.5 w-3.5" /> Змінити пароль</Link></Button>
          <Button size="sm" variant="outline" asChild><Link href="/settings/notifications"><Bell className="mr-1.5 h-3.5 w-3.5" /> Сповіщення</Link></Button>
        </CardContent>
      </Card>
    </div>
  )
}
