'use client'

import { APP_LOCALE } from '@/lib/country'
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
import { Checkbox } from '@/components/ui/checkbox'
import { PaymentStatus } from '@/components/insurance/payment-status'
import { PolicyVehicleField, type PolicyVehicleLink, type VehicleBrief } from '@/components/insurance/policy-vehicle'
import { PolicyFileField, AttachPaymentButton, fillEmpty, type PolicyFile } from '@/components/insurance/policy-files'
import { Plus, AlertTriangle, Phone, Mail, Loader2, Bell, BellOff, FileText, Receipt, Download } from 'lucide-react'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'
import { daysUntil, todayInPoland } from '@/lib/insurance/status'
import type { InsurancePolicy, InsurancePolicyType } from '@/lib/types'
import { INSURANCE_POLICY_TYPE_LABELS, INSURANCE_POLICY_STATUS_LABELS } from '@/lib/types'

export default function ClientInsurancePage() {
  const { activeCompany } = useApp()
  const [policies, setPolicies] = useState<InsurancePolicy[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [fileBusy, setFileBusy] = useState(false)
  const [policyFile, setPolicyFile] = useState<PolicyFile | null>(null)
  const [paymentFile, setPaymentFile] = useState<PolicyFile | null>(null)
  const [paymentLater, setPaymentLater] = useState(false)
  const emptyForm = () => ({
    policy_number: '',
    policy_type: 'oc_auto' as InsurancePolicyType,
    insurer_name: '',
    insured_object: '',
    start_date: todayInPoland(),
    end_date: '',
    premium_amount: '',
    reminders_enabled: true,
  })
  const [formData, setFormData] = useState(emptyForm)
  // Auta firmy (moduł Pojazdy): auto polisy wynika z numeru rejestracyjnego / VIN na polisie
  const [vehicles, setVehicles] = useState<VehicleBrief[] | null>(null)
  const loadVehicles = () => {
    if (!activeCompany) return
    fetch(`/api/vehicles?company_id=${activeCompany.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => setVehicles(d ? (d.vehicles ?? []) : null))
      .catch(() => setVehicles(null))
  }
  useEffect(loadVehicles, [activeCompany])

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
      toast.error(
        policyFile
          ? 'AI nie odczytało wszystkiego z pliku — uzupełnij numer polisy, ubezpieczyciela i datę końca'
          : 'Uzupełnij dane albo dodaj plik polisy, a AI odczyta je za Ciebie',
      )
      return
    }
    if (!paymentFile && !paymentLater) {
      toast.error('Dołącz potwierdzenie przelewu z banku albo zaznacz „Dołączę później (do 7 dni)”')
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
          source: policyFile ? 'upload' : 'manual',
          document_url: policyFile?.url ?? null,
          document_name: policyFile?.name ?? null,
          payment_confirmation_url: paymentFile?.url ?? null,
          payment_confirmation_name: paymentFile?.name ?? null,
          payment_later: !paymentFile && paymentLater,
        }),
      })
      const data = await response.json().catch(() => ({}))

      if (response.ok) {
        // Stara polisa: zapisujemy, ale mówimy wprost, że jest nieaktualna
        if (formData.end_date && formData.end_date < todayInPoland()) {
          toast.warning(
            `Polisa dodana, ale jest nieaktualna – ochrona skończyła się ${formData.end_date.split('-').reverse().join('.')}. Na liście ma oznaczenie „Wygasła”.`,
            { duration: 10000 },
          )
        } else toast.success('Polisa dodana pomyślnie')
        setIsAddOpen(false)
        setFormData(emptyForm())
        setPolicyFile(null)
        setPaymentFile(null)
        setPaymentLater(false)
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

  const onExtracted = (ex: Parameters<typeof fillEmpty>[1]) => {
    const base = emptyForm()
    setFormData(f => {
      const r = fillEmpty(f, ex, { policy_type: base.policy_type, start_date: base.start_date })
      if (r.filled) toast.success(`AI uzupełniło ${r.filled} pól z pliku — sprawdź je przed zapisem`)
      else toast.info('Pola były już wypełnione — dane z pliku nie zmieniły formularza')
      return r.form
    })
  }

  const expiringSoon = policies.filter(p => p.status === 'expiring_soon').length
  const expired = policies.filter(p => p.status === 'expired')
  const unpaid = policies.filter(p => !p.payment_confirmation_url && p.status !== 'cancelled').length
  const today = todayInPoland()
  const overduePay = policies.filter(
    p => !p.payment_confirmation_url && p.status !== 'cancelled' && p.payment_due_date && p.payment_due_date < today,
  )

  if (!activeCompany) {
    return (
      <Alert>
        <AlertDescription>Wybierz firmę</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Moje polisy ubezpieczeniowe</h1>
        </div>
        <Button onClick={() => setIsAddOpen(true)} className="bg-blue-600 hover:bg-blue-700">
          <Plus className="h-4 w-4 mr-2" />
          Dodaj polisę
        </Button>
      </div>

      {expiringSoon > 0 && (
        <Alert className="border-yellow-200 bg-yellow-50">
          <AlertTriangle className="h-4 w-4 text-yellow-700 dark:text-yellow-400" />
          <AlertDescription className="text-yellow-800">{expiringSoon} polis wygasa w ciągu 30 dni</AlertDescription>
        </Alert>
      )}

      {expired.length > 0 && (
        <Alert className="border-red-200 bg-red-50">
          <AlertTriangle className="h-4 w-4 text-red-600" />
          <AlertDescription className="text-red-800">
            Nieaktualne polisy (ochrona już się skończyła): {expired.map(p => p.policy_number).join(', ')}. Dodaj
            aktualną polisę albo usuń starą z listy.
          </AlertDescription>
        </Alert>
      )}

      {overduePay.length > 0 && (
        <Alert className="border-red-600 bg-red-100">
          <AlertTriangle className="h-4 w-4 text-red-700" />
          <AlertDescription className="text-red-900 font-medium">
            Minął 7-dniowy termin na potwierdzenie płatności: {overduePay.map(p => p.policy_number).join(', ')}. Dołącz
            potwierdzenie przelewu z banku na karcie polisy.
          </AlertDescription>
        </Alert>
      )}

      {unpaid > 0 && (
        <Alert className="border-red-200 bg-red-50">
          <Receipt className="h-4 w-4 text-red-600" />
          <AlertDescription className="text-red-800">
            {unpaid === 1 ? '1 polisa nie ma' : `${unpaid} polis nie ma`} potwierdzenia płatności. Dołącz je na karcie
            polisy.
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
            const endDate = new Date(policy.end_date + 'T12:00:00')
            const daysLeft = daysUntil(policy.end_date, today)

            return (
              <Card
                key={policy.id}
                className={
                  policy.status === 'expiring_soon'
                    ? 'border-yellow-200 bg-yellow-50'
                    : policy.status === 'expired'
                      ? 'border-red-200 bg-red-50'
                      : ''
                }
              >
                <CardContent className="pt-6 space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-mono font-bold text-sm">{policy.policy_number}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {INSURANCE_POLICY_TYPE_LABELS[policy.policy_type]}
                      </p>
                    </div>
                    <Badge variant={policy.status === 'active' ? 'default' : 'destructive'}>
                      {INSURANCE_POLICY_STATUS_LABELS[policy.status]}
                    </Badge>
                  </div>

                  <div className="space-y-2 text-sm">
                    <p>
                      <span className="font-medium">Ubezpieczyciel:</span> {policy.insurer_name}
                    </p>
                    {policy.insured_object && (
                      <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5">
                        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Dotyczy</p>
                        <p className="mt-1 text-base font-medium leading-relaxed text-foreground break-words">
                          {policy.insured_object}
                        </p>
                      </div>
                    )}
                    {vehicles && (
                      <PolicyVehicleField
                        companyId={activeCompany.id}
                        policyId={policy.id}
                        policyType={policy.policy_type}
                        vehicleId={policy.vehicle_id ?? null}
                        link={(policy as InsurancePolicy & { vehicle_link?: PolicyVehicleLink }).vehicle_link}
                        vehicles={vehicles}
                        onChanged={() => {
                          fetchPolicies()
                          loadVehicles()
                        }}
                      />
                    )}
                    <p>
                      <span className="font-medium">Wygasa:</span> {endDate.toLocaleDateString(APP_LOCALE)} ({daysLeft}{' '}
                      dni)
                    </p>
                    <button
                      type="button"
                      onClick={() => toggleReminders(policy)}
                      className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                      title="Kliknij, aby włączyć lub wyłączyć"
                    >
                      {policy.reminders_enabled === false ? (
                        <>
                          <BellOff className="h-3.5 w-3.5" /> Przypomnienia wyłączone
                        </>
                      ) : (
                        <>
                          <Bell className="h-3.5 w-3.5" /> Przypomnienie miesiąc i tydzień przed końcem
                        </>
                      )}
                    </button>
                    {Number(policy.premium_amount) > 0 && (
                      <p>
                        <span className="font-medium">Składka:</span>{' '}
                        {Number(policy.premium_amount).toLocaleString(APP_LOCALE)} PLN
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t text-sm">
                    {policy.document_url && (
                      <a
                        href={policy.document_url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 text-blue-600 hover:underline [overflow-wrap:anywhere]"
                      >
                        <FileText className="h-4 w-4" /> {policy.document_name || 'Plik polisy'}
                      </a>
                    )}
                    {(policy.linked_documents ?? []).map(d => (
                      <a
                        key={d.id}
                        href={d.url ?? `/client/documents?doc=${d.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 text-blue-600 hover:underline [overflow-wrap:anywhere]"
                      >
                        <FileText className="h-4 w-4" /> {d.name}
                      </a>
                    ))}
                    {policy.payment_confirmation_url ? (
                      <a
                        href={policy.payment_confirmation_url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 text-green-700 hover:underline [overflow-wrap:anywhere]"
                      >
                        <Receipt className="h-4 w-4" /> Potwierdzenie płatności
                        {policy.payment_confirmation_name ? `: ${policy.payment_confirmation_name}` : ''}
                      </a>
                    ) : (
                      <div className="space-y-2">
                        <PaymentStatus policy={policy} />
                        <div>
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
                        </div>
                      </div>
                    )}
                    {policy.document_url && policy.payment_confirmation_url && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left"
                        asChild
                      >
                        <a href={`/api/insurance-policies/bundle?id=${policy.id}`}>
                          <Download className="h-4 w-4 mr-1.5" /> Pobierz polisę z potwierdzeniem (PDF)
                        </a>
                      </Button>
                    )}
                  </div>

                  {policy.agent_name && (
                    <div className="pt-2 border-t">
                      <p className="text-xs font-medium mb-2">Agent ubezpieczeniowy</p>
                      <p className="text-sm font-medium">{policy.agent_name}</p>
                      <div className="flex gap-2 mt-2">
                        {policy.agent_phone && (
                          <Button size="sm" variant="ghost" asChild>
                            <a aria-label="Zadzwoń" href={`tel:${policy.agent_phone}`}>
                              <Phone className="h-4 w-4" />
                            </a>
                          </Button>
                        )}
                        {policy.agent_email && (
                          <Button size="sm" variant="ghost" asChild>
                            <a aria-label="Wyślij e-mail" href={`mailto:${policy.agent_email}`}>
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
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Dodaj polisę</DialogTitle>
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
              onExtracted={onExtracted}
              onBusyChange={setFileBusy}
            />

            <div>
              <Label>Numer polisy *</Label>
              <Input
                aria-label="Numer polisy"
                value={formData.policy_number}
                onChange={e => setFormData({ ...formData, policy_number: e.target.value })}
              />
            </div>

            <div>
              <Label>Typ polisy *</Label>
              <Select
                value={formData.policy_type}
                onValueChange={v => setFormData({ ...formData, policy_type: v as any })}
              >
                <SelectTrigger aria-label="Typ polisy">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(INSURANCE_POLICY_TYPE_LABELS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Ubezpieczyciel *</Label>
              <Input
                aria-label="Ubezpieczyciel"
                value={formData.insurer_name}
                onChange={e => setFormData({ ...formData, insurer_name: e.target.value })}
                placeholder="PZU, ERGO..."
              />
            </div>

            <div>
              <Label>Przedmiot ubezpieczenia</Label>
              <Input
                aria-label="Przedmiot ubezpieczenia"
                value={formData.insured_object}
                onChange={e => setFormData({ ...formData, insured_object: e.target.value })}
                placeholder="np. nr rejestracyjny lub adres"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Auto z Pojazdów przypiszemy samo po numerze rejestracyjnym lub VIN.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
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
                <Label>Data końca *</Label>
                <Input
                  aria-label="Data końca"
                  type="date"
                  value={formData.end_date}
                  onChange={e => setFormData({ ...formData, end_date: e.target.value })}
                />
              </div>
            </div>

            <div>
              <Label>Składka (грн)</Label>
              <Input
                aria-label="Składka (PLN)"
                type="number"
                min={0}
                inputMode="decimal"
                value={formData.premium_amount}
                onChange={e => setFormData({ ...formData, premium_amount: e.target.value })}
              />
            </div>

            <div className="flex items-start justify-between gap-4 rounded-md border p-3">
              <div>
                <Label htmlFor="policy-reminders">Przypomnij o końcu polisy</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Miesiąc i tydzień przed datą końca (w aplikacji i e-mailem)
                </p>
              </div>
              <Switch
                id="policy-reminders"
                checked={formData.reminders_enabled}
                onCheckedChange={v => setFormData({ ...formData, reminders_enabled: v })}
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

            <div className="flex gap-2 pt-4">
              <Button variant="outline" onClick={() => setIsAddOpen(false)} className="flex-1">
                Anuluj
              </Button>
              <Button onClick={handleAddPolicy} disabled={isSaving || fileBusy} className="flex-1 bg-blue-600">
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
