'use client'

import { APP_LOCALE } from '@/lib/country'
import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { PaymentStatus } from '@/components/insurance/payment-status'
import { PolicyFileField, AttachPaymentButton, fillEmpty, type PolicyFile } from '@/components/insurance/policy-files'
import {
  Plus,
  Search,
  Filter,
  Download,
  Eye,
  MoreHorizontal,
  AlertTriangle,
  Loader2,
  Shield,
  Calendar,
  Banknote,
  Phone,
  Mail,
  FileText,
  TrendingUp,
  AlertCircle,
} from 'lucide-react'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'
import type { InsurancePolicy, InsurancePolicyType, InsurancePolicyStatus } from '@/lib/types'
import { INSURANCE_POLICY_TYPE_LABELS, INSURANCE_POLICY_STATUS_LABELS } from '@/lib/types'

export default function InsurancePoliciesPage() {
  const { activeCompany } = useApp()
  const [policies, setPolicies] = useState<InsurancePolicy[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [fileBusy, setFileBusy] = useState(false)
  const [policyFile, setPolicyFile] = useState<PolicyFile | null>(null)
  const [paymentFile, setPaymentFile] = useState<PolicyFile | null>(null)
  const [paymentLater, setPaymentLater] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [filterType, setFilterType] = useState<InsurancePolicyType | 'all'>('all')
  const [filterStatus, setFilterStatus] = useState<InsurancePolicyStatus | 'all'>('all')
  const [formData, setFormData] = useState({
    policy_number: '',
    policy_type: 'oc_auto' as InsurancePolicyType,
    insurer_name: '',
    insured_object: '',
    start_date: '',
    end_date: '',
    premium_amount: 0,
    premium_frequency: 'annual' as const,
    next_payment_date: '',
    next_payment_amount: 0,
    agent_name: '',
    agent_phone: '',
    agent_email: '',
    notes: '',
    reminders_enabled: true,
  })

  // Pobierz polisy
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

  // Dodaj polisę
  const handleAddPolicy = async () => {
    if (!activeCompany) return
    if (
      !formData.policy_number.trim() ||
      !formData.policy_type ||
      !formData.insurer_name.trim() ||
      !formData.end_date
    ) {
      toast.error('Uzupełnij dane albo dodaj plik polisy, a AI odczyta je za Ciebie')
      return
    }
    if (!paymentFile && !paymentLater) {
      toast.error('Dołącz potwierdzenie przelewu z banku albo zaznacz „Dołączę później (do 7 dni)”')
      return
    }

    try {
      const response = await fetch('/api/insurance-policies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          company_id: activeCompany.id,
          source: policyFile ? 'upload' : 'manual',
          document_url: policyFile?.url ?? null,
          document_name: policyFile?.name ?? null,
          payment_confirmation_url: paymentFile?.url ?? null,
          payment_confirmation_name: paymentFile?.name ?? null,
          payment_later: !paymentFile && paymentLater,
        }),
      })

      const result = await response.json().catch(() => ({}))
      if (response.ok) {
        toast.success('Polisa dodana pomyślnie')
        setIsAddOpen(false)
        setFormData({
          policy_number: '',
          policy_type: 'oc_auto',
          insurer_name: '',
          insured_object: '',
          start_date: '',
          end_date: '',
          premium_amount: 0,
          premium_frequency: 'annual',
          next_payment_date: '',
          next_payment_amount: 0,
          agent_name: '',
          agent_phone: '',
          agent_email: '',
          notes: '',
          reminders_enabled: true,
        })
        setPolicyFile(null)
        setPaymentFile(null)
        setPaymentLater(false)
        await fetchPolicies()
      } else {
        toast.error(result.error || 'Nie udało się dodać polisy')
      }
    } catch (error) {
      console.error('Error adding policy:', error)
      toast.error('Błąd komunikacji z serwerem')
    }
  }

  // Usuń polisę
  const handleDeletePolicy = async (id: string) => {
    if (!confirm('Czy na pewno chcesz usunąć tę polisę?')) return
    try {
      const response = await fetch(`/api/insurance-policies?id=${id}`, {
        method: 'DELETE',
      })
      if (response.ok) {
        toast.success('Polisa usunięta')
        await fetchPolicies()
      } else {
        toast.error('Błąd usuwania polisy')
      }
    } catch (error) {
      console.error('Error deleting policy:', error)
      toast.error('Błąd komunikacji')
    }
  }

  // Filtruj polisy
  const filteredPolicies = policies.filter(p => {
    const matchesSearch =
      p.policy_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.insurer_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (p.insured_object && p.insured_object.toLowerCase().includes(searchTerm.toLowerCase()))
    const matchesType = filterType === 'all' || p.policy_type === filterType
    const matchesStatus = filterStatus === 'all' || p.status === filterStatus
    return matchesSearch && matchesType && matchesStatus
  })

  // Statystyki
  const stats = {
    active: policies.filter(p => p.status === 'active').length,
    expiringSoon: policies.filter(p => p.status === 'expiring_soon').length,
    expired: policies.filter(p => p.status === 'expired').length,
    totalPremium: policies.reduce((sum, p) => sum + (Number(p.premium_amount) || 0), 0),
  }

  if (!activeCompany) {
    return (
      <Alert>
        <AlertDescription>Wybierz firmę aby zobaczyć polisy</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-6">
      {/* Alert o wygasających polisach */}
      {stats.expiringSoon > 0 && (
        <Alert className="border-yellow-200 bg-yellow-50">
          <AlertTriangle className="h-4 w-4 text-yellow-700 dark:text-yellow-400" />
          <AlertDescription className="text-yellow-800">
            Uwaga: {stats.expiringSoon} polis wygasa w ciągu 30 dni
            <Button size="sm" variant="outline" className="ml-2 h-6">
              Pokaż
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Statystyki */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Aktywne polisy</p>
                <p className="text-2xl font-bold text-green-700 dark:text-green-400">{stats.active}</p>
              </div>
              <Shield className="h-8 w-8 text-green-200" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Wygasające</p>
                <p className="text-2xl font-bold text-yellow-700 dark:text-yellow-400">{stats.expiringSoon}</p>
              </div>
              <AlertCircle className="h-8 w-8 text-yellow-200" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Wygasłe</p>
                <p className="text-2xl font-bold text-red-600">{stats.expired}</p>
              </div>
              <AlertTriangle className="h-8 w-8 text-red-200" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Roczna składka</p>
                <p className="text-2xl font-bold">{stats.totalPremium.toLocaleString(APP_LOCALE)} PLN</p>
              </div>
              <Banknote className="h-8 w-8 text-blue-200" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filtry i akcje */}
      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="flex gap-4 flex-wrap">
            <div className="flex-1 min-w-64">
              <Input
                placeholder="Wyszukaj po numerze, ubezpieczycielu..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="h-9"
              />
            </div>
            <Select value={filterType} onValueChange={v => setFilterType(v as any)}>
              <SelectTrigger className="w-40 h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie typy</SelectItem>
                {Object.entries(INSURANCE_POLICY_TYPE_LABELS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={filterStatus} onValueChange={v => setFilterStatus(v as any)}>
              <SelectTrigger className="w-40 h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie statusy</SelectItem>
                {Object.entries(INSURANCE_POLICY_STATUS_LABELS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button onClick={() => setIsAddOpen(true)} className="bg-blue-600 hover:bg-blue-700">
              <Plus className="h-4 w-4 mr-2" />
              Dodaj polisę
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Tabela polis */}
      <Card>
        <CardContent className="pt-6">
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : filteredPolicies.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">Brak polis spełniających kryteria</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b">
                  <tr>
                    <th className="text-left py-3 px-4 font-medium">Nr polisy</th>
                    <th className="text-left py-3 px-4 font-medium">Typ</th>
                    <th className="text-left py-3 px-4 font-medium">Ubezpieczyciel</th>
                    <th className="text-left py-3 px-4 font-medium">Przedmiot</th>
                    <th className="text-left py-3 px-4 font-medium">Wygasa</th>
                    <th className="text-left py-3 px-4 font-medium">Składka</th>
                    <th className="text-left py-3 px-4 font-medium">Agent</th>
                    <th className="text-left py-3 px-4 font-medium">Status</th>
                    <th className="text-left py-3 px-4 font-medium">Akcje</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPolicies.map(policy => {
                    const endDate = new Date(policy.end_date + 'T12:00:00')
                    const daysLeft = Math.ceil((endDate.getTime() - Date.now()) / 86400000)
                    const dateColor =
                      daysLeft < 0
                        ? 'text-red-600'
                        : daysLeft <= 30
                          ? 'text-yellow-700 dark:text-yellow-400'
                          : 'text-gray-600'

                    return (
                      <tr key={policy.id} className="border-b hover:bg-gray-50">
                        <td className="py-3 px-4 font-mono text-sm">{policy.policy_number}</td>
                        <td className="py-3 px-4">
                          <Badge variant="outline">{INSURANCE_POLICY_TYPE_LABELS[policy.policy_type]}</Badge>
                        </td>
                        <td className="py-3 px-4">{policy.insurer_name}</td>
                        <td className="py-3 px-4 text-xs text-muted-foreground">{policy.insured_object || '-'}</td>
                        <td className={`py-3 px-4 font-medium ${dateColor}`}>
                          {endDate.toLocaleDateString(APP_LOCALE)}
                        </td>
                        <td className="py-3 px-4">{Number(policy.premium_amount).toLocaleString(APP_LOCALE)} PLN</td>
                        <td className="py-3 px-4 text-sm">
                          {policy.agent_name && (
                            <div className="space-y-1">
                              <p className="font-medium">{policy.agent_name}</p>
                              <div className="flex gap-2">
                                {policy.agent_phone && (
                                  <a
                                    aria-label="Zadzwoń"
                                    href={`tel:${policy.agent_phone}`}
                                    className="text-blue-600 hover:underline"
                                  >
                                    <Phone className="h-3 w-3" />
                                  </a>
                                )}
                                {policy.agent_email && (
                                  <a
                                    aria-label="Wyślij e-mail"
                                    href={`mailto:${policy.agent_email}`}
                                    className="text-blue-600 hover:underline"
                                  >
                                    <Mail className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-col items-start gap-1">
                            <Badge
                              variant={
                                policy.status === 'active'
                                  ? 'default'
                                  : policy.status === 'expiring_soon'
                                    ? 'secondary'
                                    : 'destructive'
                              }
                            >
                              {INSURANCE_POLICY_STATUS_LABELS[policy.status]}
                            </Badge>
                            {policy.payment_confirmation_url ? (
                              <a
                                href={policy.payment_confirmation_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs text-green-700 hover:underline"
                              >
                                Zapłacona (potwierdzenie)
                              </a>
                            ) : (
                              <>
                                <PaymentStatus policy={policy} />
                                <AttachPaymentButton
                                  companyId={activeCompany.id}
                                  policyId={policy.id}
                                  onDone={f =>
                                    setPolicies(ps =>
                                      ps.map(p =>
                                        p.id === policy.id
                                          ? { ...p, payment_confirmation_url: f.url, payment_confirmation_name: f.name }
                                          : p,
                                      ),
                                    )
                                  }
                                />
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex gap-2">
                            {policy.document_url && (
                              <Button
                                aria-label="Pobierz"
                                size="sm"
                                variant="ghost"
                                onClick={() => window.open(policy.document_url, '_blank')}
                              >
                                <Download className="h-4 w-4" />
                              </Button>
                            )}
                            {policy.document_url && policy.payment_confirmation_url && (
                              <Button
                                size="sm"
                                variant="ghost"
                                asChild
                                title="Pobierz polisę z potwierdzeniem płatności (jeden PDF)"
                              >
                                <a href={`/api/insurance-policies/bundle?id=${policy.id}`}>
                                  <FileText className="h-4 w-4" />
                                </a>
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => handleDeletePolicy(policy.id)}>
                              ✕
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal - Dodaj polisę */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Dodaj nową polisę ubezpieczeniową</DialogTitle>
            <DialogDescription>
              Dodaj plik polisy, a AI uzupełni puste pola. Możesz też wpisać dane ręcznie.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <PolicyFileField
              companyId={activeCompany.id}
              kind="policy"
              label="Plik polisy"
              value={policyFile}
              onChange={setPolicyFile}
              onBusyChange={setFileBusy}
              onExtracted={ex =>
                setFormData(f => {
                  const r = fillEmpty(f, ex, { policy_type: 'oc_auto', premium_frequency: 'annual' })
                  if (r.filled) toast.success(`AI uzupełniło ${r.filled} pól z pliku — sprawdź je przed zapisem`)
                  return r.form
                })
              }
            />
            {/* Dane polisy */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Numer polisy *</Label>
                <Input
                  aria-label="Numer polisy"
                  value={formData.policy_number}
                  onChange={e => setFormData({ ...formData, policy_number: e.target.value })}
                  placeholder="np. OC2026/123"
                />
              </div>
              <div>
                <Label>Typ polisy *</Label>
                <Select
                  value={formData.policy_type}
                  onValueChange={v => setFormData({ ...formData, policy_type: v as InsurancePolicyType })}
                >
                  <SelectTrigger aria-label="Typ polisy">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(INSURANCE_POLICY_TYPE_LABELS).map(([key, label]) => (
                      <SelectItem key={key} value={key}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label>Towarzystwo ubezpieczeniowe *</Label>
                <Input
                  aria-label="Towarzystwo ubezpieczeniowe"
                  value={formData.insurer_name}
                  onChange={e => setFormData({ ...formData, insurer_name: e.target.value })}
                  placeholder="PZU, ERGO Hestia, Allianz..."
                />
              </div>
              <div>
                <Label>Przedmiot ubezpieczenia</Label>
                <Input
                  aria-label="Przedmiot ubezpieczenia"
                  value={formData.insured_object}
                  onChange={e => setFormData({ ...formData, insured_object: e.target.value })}
                  placeholder="np. WA12345 lub adres nieruchomości"
                />
              </div>

              <div>
                <Label>Data początku</Label>
                <Input
                  aria-label="Data początku"
                  type="date"
                  value={formData.start_date}
                  onChange={e => setFormData({ ...formData, start_date: e.target.value })}
                />
              </div>
              <div>
                <Label>Data końca / wygaśnięcia *</Label>
                <Input
                  aria-label="Data końca / wygaśnięcia"
                  type="date"
                  value={formData.end_date}
                  onChange={e => setFormData({ ...formData, end_date: e.target.value })}
                />
              </div>

              <div>
                <Label>Składka roczna (грн)</Label>
                <Input
                  aria-label="Składka roczna (PLN)"
                  type="number"
                  value={formData.premium_amount}
                  onChange={e => setFormData({ ...formData, premium_amount: parseFloat(e.target.value) || 0 })}
                />
              </div>
              <div>
                <Label>Częstotliwość płatności</Label>
                <Select
                  value={formData.premium_frequency}
                  onValueChange={v => setFormData({ ...formData, premium_frequency: v as any })}
                >
                  <SelectTrigger aria-label="Częstotliwość płatności">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="one_time">Jednorazowa</SelectItem>
                    <SelectItem value="monthly">Miesięczna</SelectItem>
                    <SelectItem value="quarterly">Kwartalna</SelectItem>
                    <SelectItem value="annual">Roczna</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label>Data następnej płatności</Label>
                <Input
                  aria-label="Data następnej płatności"
                  type="date"
                  value={formData.next_payment_date}
                  onChange={e => setFormData({ ...formData, next_payment_date: e.target.value })}
                />
              </div>
              <div>
                <Label>Kwota następnej raty</Label>
                <Input
                  aria-label="Kwota następnej raty"
                  type="number"
                  value={formData.next_payment_amount}
                  onChange={e => setFormData({ ...formData, next_payment_amount: parseFloat(e.target.value) || 0 })}
                />
              </div>
            </div>

            {/* Dane agenta */}
            <div className="border-t pt-4">
              <p className="text-sm font-medium mb-3">Dane agenta (opcjonalne)</p>
              <div className="grid grid-cols-2 gap-4">
                <Input
                  placeholder="Imię i nazwisko"
                  value={formData.agent_name}
                  onChange={e => setFormData({ ...formData, agent_name: e.target.value })}
                />
                <Input
                  placeholder="Telefon"
                  value={formData.agent_phone}
                  onChange={e => setFormData({ ...formData, agent_phone: e.target.value })}
                />
                <Input
                  placeholder="Email"
                  type="email"
                  value={formData.agent_email}
                  onChange={e => setFormData({ ...formData, agent_email: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-start justify-between gap-4 rounded-md border p-3">
              <div>
                <Label htmlFor="admin-policy-reminders">Przypomnij o końcu polisy</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Miesiąc i tydzień przed datą końca (w aplikacji i e-mailem)
                </p>
              </div>
              <Switch
                id="admin-policy-reminders"
                checked={formData.reminders_enabled}
                onCheckedChange={v => setFormData({ ...formData, reminders_enabled: v })}
              />
            </div>

            {/* Notatki */}
            <div>
              <Label>Notatki</Label>
              <Textarea
                aria-label="Notatki"
                value={formData.notes}
                onChange={e => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Dodatkowe informacje..."
                rows={3}
              />
            </div>

            <div className="space-y-2 rounded-md border p-3">
              <PolicyFileField
                companyId={activeCompany.id}
                kind="payment"
                label="Potwierdzenie przelewu z banku"
                hint="Plik z banku (PDF) albo zdjęcie potwierdzenia płatności składki"
                required={!paymentLater}
                value={paymentFile}
                onChange={setPaymentFile}
                onBusyChange={setFileBusy}
              />
              {!paymentFile && (
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox
                    className="mt-0.5"
                    checked={paymentLater}
                    onCheckedChange={v => setPaymentLater(v === true)}
                  />
                  <span>
                    Dołączę później (do 7 dni)
                    <span className="block text-xs text-muted-foreground">
                      Codziennie przypomnimy w aplikacji i e-mailem, aż dołączysz potwierdzenie.
                    </span>
                  </span>
                </label>
              )}
            </div>

            {/* Przyciski */}
            <div className="flex gap-2 pt-4 border-t">
              <Button variant="outline" onClick={() => setIsAddOpen(false)} className="flex-1">
                Anuluj
              </Button>
              <Button onClick={handleAddPolicy} disabled={fileBusy} className="flex-1 bg-blue-600 hover:bg-blue-700">
                <Plus className="h-4 w-4 mr-2" />
                Dodaj polisę
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
