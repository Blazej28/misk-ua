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
import { Plus, AlertTriangle, Phone, Mail, Loader2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'
import type { InsurancePolicy } from '@/lib/types'
import { INSURANCE_POLICY_TYPE_LABELS, INSURANCE_POLICY_STATUS_LABELS } from '@/lib/types'

export default function ClientInsurancePage() {
  const { activeCompany } = useApp()
  const [policies, setPolicies] = useState<InsurancePolicy[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [formData, setFormData] = useState({
    policy_number: '',
    policy_type: 'oc_auto' as const,
    insurer_name: '',
    end_date: '',
    premium_amount: 0,
  })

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
    if (!activeCompany || !formData.policy_number || !formData.insurer_name) {
      toast.error('Uzupełnij wymagane pola')
      return
    }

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

      if (response.ok) {
        toast.success('Polisa dodana pomyślnie')
        setIsAddOpen(false)
        setFormData({
          policy_number: '',
          policy_type: 'oc_auto',
          insurer_name: '',
          end_date: '',
          premium_amount: 0,
        })
        await fetchPolicies()
      }
    } catch (error) {
      toast.error('Błąd dodania polisy')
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
                    {policy.premium_amount > 0 && (
                      <p><span className="font-medium">Składka:</span> {policy.premium_amount.toLocaleString('pl-PL')} PLN</p>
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
              <Label>Data wygaśnięcia *</Label>
              <Input
                type="date"
                value={formData.end_date}
                onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
              />
            </div>

            <div>
              <Label>Składka (PLN)</Label>
              <Input
                type="number"
                value={formData.premium_amount}
                onChange={(e) => setFormData({ ...formData, premium_amount: parseFloat(e.target.value) })}
              />
            </div>

            <div className="flex gap-2 pt-4">
              <Button variant="outline" onClick={() => setIsAddOpen(false)} className="flex-1">
                Anuluj
              </Button>
              <Button onClick={handleAddPolicy} className="flex-1 bg-blue-600">
                Dodaj
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
