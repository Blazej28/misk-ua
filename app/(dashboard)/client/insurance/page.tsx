'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Plus, AlertTriangle, Phone, Mail, Loader2, Bell, BellOff } from 'lucide-react'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'
import type { InsurancePolicy, InsurancePolicyType } from '@/lib/types'
import { INSURANCE_POLICY_TYPE_LABELS, INSURANCE_POLICY_STATUS_LABELS } from '@/lib/types'

export default function ClientInsurancePage() {
  const { activeCompany } = useApp()
  const [policies, setPolicies] = useState<InsurancePolicy[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const emptyForm = () => ({
    policy_number: '',
    policy_type: 'oc_auto' as InsurancePolicyType,
    insurer_name: '',
    insured_object: '',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: '',
    premium_amount: '',
    reminders_enabled: true,
  })
  const [formData, setFormData] = useState(emptyForm)

  useEffect(() => {
    if (!activeCompany) return
    fetchPolicies()
  }, [activeCompany])

  const fetchPolicies = async () => {
    if (!activeCompany) return
    setIsLoading(true)
    try {
      const response = await fetch(`/api/insurance-policies?company_id=${activeCompany.id}`)
      const data = await response.json()
      setPolicies(data.policies || [])
    } catch (error) {
      console.error('Error fetching policies:', error)
      toast.error('Błąd pobierania polis')
    } finally {
      setIsLoading(false)
    }
  }

  const handleAddPolicy = async () => {
    if (!activeCompany) return
    if (!formData.policy_number.trim() || !formData.insurer_name.trim() || !formData.end_date) {
      toast.error('Uzupełnij numer polisy, ubezpieczyciela i datę końca')
      return
    }

    setIsSaving(true)
    try {
      const response = await fetch('/api/insurance-policies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          company_id: activeCompany.id,
          source: 'manual',
        }),
      })
      const data = await response.json().catch(() => ({}))

      if (response.ok) {
        toast.success('Polisa dodana pomyślnie')
        setIsAddOpen(false)
        setFormData(emptyForm())
        await fetchPolicies()
      } else {
        toast.error(data.error || 'Nie udało się dodać polisy')
      }
    } catch (error) {
      toast.error('Błąd połączenia z serwerem')
    } finally {
      setIsSaving(false)
    }
  }

  const toggleReminders = async (policy: InsurancePolicy) => {
    const next = policy.reminders_enabled === false
    const response = await fetch('/api/insurance-policies', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: policy.id, reminders_enabled: next }),
    })
    if (response.ok) {
      toast.success(next ? 'Przypomnienia włączone' : 'Przypomnienia wyłączone')
      setPolicies(ps => ps.map(p => (p.id === policy.id ? { ...p, reminders_enabled: next } : p)))
    } else {
      toast.error('Nie udało się zmienić przypomnień')
    }
  }

  const expiringSoon = policies.filter(p => p.status === 'expiring_soon').length

  if (!activeCompany) {
    return <Alert><AlertDescription>Wybierz firmę</AlertDescription></Alert>
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Moje polisy ubezpieczeniowe</h1>
          <p className="text-muted-foreground mt-1">Zarządzaj swoimi polisami ubezpieczeniowymi</p>
        </div>
        <Button onClick={() => setIsAddOpen(true)} className="bg-blue-600 hover:bg-blue-700">
          <Plus className="h-4 w-4 mr-2" />
          Dodaj polisę
        </Button>
      </div>

      {expiringSoon > 0 && (
        <Alert className="border-yellow-200 bg-yellow-50">
          <AlertTriangle className="h-4 w-4 text-yellow-600" />
          <AlertDescription className="text-yellow-800">
            {expiringSoon} polis wygasa w ciągu 30 dni
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : policies.length === 0 ? (
        <Card>
          <CardContent className="pt-12 text-center">
            <p className="text-muted-foreground mb-4">Nie masz jeszcze żadnych polis</p>
            <Button onClick={() => setIsAddOpen(true)} variant="outline">
              <Plus className="h-4 w-4 mr-2" />
              Dodaj pierwszą polisę
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {policies.map(policy => {
            const endDate = new Date(policy.end_date)
            const daysLeft = Math.ceil((endDate.getTime() - Date.now()) / 86400000)

            return (
              <Card key={policy.id} className={policy.status === 'expiring_soon' ? 'border-yellow-200 bg-yellow-50' : policy.status === 'expired' ? 'border-red-200 bg-red-50' : ''}>
                <CardContent className="pt-6 space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-mono font-bold text-sm">{policy.policy_number}</p>
                      <p className="text-xs text-muted-foreground mt-1">{INSURANCE_POLICY_TYPE_LABELS[policy.policy_type]}</p>
                    </div>
                    <Badge variant={policy.status === 'active' ? 'default' : 'destructive'}>
                      {INSURANCE_POLICY_STATUS_LABELS[policy.status]}
                    </Badge>
                  </div>

                  <div className="space-y-2 text-sm">
                    <p><span className="font-medium">Ubezpieczyciel:</span> {policy.insurer_name}</p>
                    {policy.insured_object && (
                      <p><span className="font-medium">Dotyczy:</span> {policy.insured_object}</p>
                    )}
                    <p><span className="font-medium">Wygasa:</span> {endDate.toLocaleDateString('pl-PL')} ({daysLeft} dni)</p>
                    <button
                      type="button"
                      onClick={() => toggleReminders(policy)}
                      className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                      title="Kliknij, aby włączyć lub wyłączyć"
                    >
                      {policy.reminders_enabled === false ? (
                        <><BellOff className="h-3.5 w-3.5" /> Przypomnienia wyłączone</>
                      ) : (
                        <><Bell className="h-3.5 w-3.5" /> Przypomnienie miesiąc i tydzień przed końcem</>
                      )}
                    </button>
                    {Number(policy.premium_amount) > 0 && (
                      <p><span className="font-medium">Składka:</span> {Number(policy.premium_amount).toLocaleString('pl-PL')} PLN</p>
                    )}
                  </div>

                  {policy.agent_name && (
                    <div className="pt-2 border-t">
                      <p className="text-xs font-medium mb-2">Agent ubezpieczeniowy</p>
                      <p className="text-sm font-medium">{policy.agent_name}</p>
                      <div className="flex gap-2 mt-2">
                        {policy.agent_phone && (
                          <Button size="sm" variant="ghost" asChild>
                            <a href={`tel:${policy.agent_phone}`}>
                              <Phone className="h-4 w-4" />
                            </a>
                          </Button>
                        )}
                        {policy.agent_email && (
                          <Button size="sm" variant="ghost" asChild>
                            <a href={`mailto:${policy.agent_email}`}>
                              <Mail className="h-4 w-4" />
                            </a>
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj polisę</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label>Numer polisy *</Label>
              <Input
                value={formData.policy_number}
                onChange={(e) => setFormData({ ...formData, policy_number: e.target.value })}
              />
            </div>

            <div>
              <Label>Typ polisy *</Label>
              <Select value={formData.policy_type} onValueChange={(v) => setFormData({ ...formData, policy_type: v as any })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(INSURANCE_POLICY_TYPE_LABELS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Ubezpieczyciel *</Label>
              <Input
                value={formData.insurer_name}
                onChange={(e) => setFormData({ ...formData, insurer_name: e.target.value })}
                placeholder="PZU, ERGO..."
              />
            </div>

            <div>
              <Label>Przedmiot ubezpieczenia</Label>
              <Input
                value={formData.insured_object}
                onChange={(e) => setFormData({ ...formData, insured_object: e.target.value })}
                placeholder="np. nr rejestracyjny lub adres"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Data początku</Label>
                <Input
                  type="date"
                  value={formData.start_date}
                  onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                />
              </div>
              <div>
                <Label>Data końca *</Label>
                <Input
                  type="date"
                  value={formData.end_date}
                  onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
                />
              </div>
            </div>

            <div>
              <Label>Składka (PLN)</Label>
              <Input
                type="number"
                inputMode="decimal"
                value={formData.premium_amount}
                onChange={(e) => setFormData({ ...formData, premium_amount: e.target.value })}
              />
            </div>

            <div className="flex items-start justify-between gap-4 rounded-md border p-3">
              <div>
                <Label htmlFor="policy-reminders">Przypomnij o końcu polisy</Label>
                <p className="text-xs text-muted-foreground mt-1">Miesiąc i tydzień przed datą końca (w aplikacji i e-mailem)</p>
              </div>
              <Switch
                id="policy-reminders"
                checked={formData.reminders_enabled}
                onCheckedChange={(v) => setFormData({ ...formData, reminders_enabled: v })}
              />
            </div>

            <div className="flex gap-2 pt-4">
              <Button variant="outline" onClick={() => setIsAddOpen(false)} className="flex-1">
                Anuluj
              </Button>
              <Button onClick={handleAddPolicy} disabled={isSaving} className="flex-1 bg-blue-600">
                {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Dodaj
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
