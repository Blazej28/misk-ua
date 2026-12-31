'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Loader2, Save, FileText, Calculator, Car, Phone, Globe, Shield, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import type { AccountingProfile, TaxationForm, VatStatus, BusinessType } from '@/lib/types'
import { TAXATION_FORM_LABELS, VAT_STATUS_LABELS, BUSINESS_TYPE_LABELS } from '@/lib/types'

interface AccountingProfileEditorProps {
  companyId: string
  companyName: string
  onSave?: (profile: AccountingProfile) => void
  readOnly?: boolean
}

const EMPTY_PROFILE: Partial<AccountingProfile> = {
  taxation_form: 'not_set',
  vat_status: 'no_vat',
  business_type: 'services',
  has_leasing: false,
  has_car: false,
  has_company_phone: false,
  has_foreign_subscriptions: false,
  has_insurance_policies: false,
  accountant_notes: '',
}

export function AccountingProfileEditor({
  companyId,
  companyName,
  onSave,
  readOnly = false,
}: AccountingProfileEditorProps) {
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [profile, setProfile] = useState<Partial<AccountingProfile>>(EMPTY_PROFILE)

  // Pobierz profil
  useEffect(() => {
    let off = false
    const fetchProfile = async () => {
      setIsLoading(true)
      setProfile(EMPTY_PROFILE)
      try {
        const res = await fetch(`/api/jdg?action=get-accounting-profile&companyId=${companyId}`)
        const data = await res.json()
        // Odpowiedź dla poprzedniej firmy: bez niej „Zapisz” wysłałoby jej profil do tej firmy
        if (off) return

        if (data.success && data.profile) {
          setProfile(data.profile)
        }
      } catch (error) {
        console.error('Error fetching profile:', error)
      } finally {
        if (!off) setIsLoading(false)
      }
    }

    fetchProfile()
    return () => {
      off = true
    }
  }, [companyId])

  // Zapisz profil
  const handleSave = async () => {
    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-accounting-profile',
          companyId,
          profile,
        }),
      })

      const data = await res.json()

      if (data.success) {
        toast.success('Profil księgowy został zapisany')
        if (onSave && data.profile) {
          onSave(data.profile)
        }
      } else {
        toast.error(data.error || 'Błąd zapisu profilu')
      }
    } catch (error) {
      toast.error('Błąd zapisu profilu')
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoading) {
    return (
      <Card className="bg-zinc-900 border-zinc-800">
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-white flex items-center gap-2">
              <Calculator className="h-5 w-5 text-emerald-400" />
              Profil księgowy
            </CardTitle>
            <CardDescription className="text-zinc-400">
              {companyName} - konfiguracja dla automatycznej checklisty
            </CardDescription>
          </div>
          {!readOnly && (
            <Button onClick={handleSave} disabled={isSaving} className="bg-emerald-700 hover:bg-emerald-800 text-white">
              {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              Zapisz
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Forma opodatkowania */}
        <div className="grid md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <Label className="text-zinc-300 flex items-center gap-2">
              <FileText className="h-4 w-4" />
              Forma opodatkowania
            </Label>
            <Select
              value={profile.taxation_form}
              onValueChange={v => setProfile({ ...profile, taxation_form: v as TaxationForm })}
              disabled={readOnly}
            >
              <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700">
                {Object.entries(TAXATION_FORM_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value} className="text-white hover:bg-zinc-800">
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label className="text-zinc-300 flex items-center gap-2">
              <Shield className="h-4 w-4" />
              Status VAT
            </Label>
            <Select
              value={profile.vat_status}
              onValueChange={v => setProfile({ ...profile, vat_status: v as VatStatus })}
              disabled={readOnly}
            >
              <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700">
                {Object.entries(VAT_STATUS_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value} className="text-white hover:bg-zinc-800">
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label className="text-zinc-300 flex items-center gap-2">
              <Calculator className="h-4 w-4" />
              Typ działalności
            </Label>
            <Select
              value={profile.business_type}
              onValueChange={v => setProfile({ ...profile, business_type: v as BusinessType })}
              disabled={readOnly}
            >
              <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700">
                {Object.entries(BUSINESS_TYPE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value} className="text-white hover:bg-zinc-800">
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Cechy firmy */}
        <div>
          <Label className="text-zinc-300 mb-3 block">Cechy firmy (wpływają na checklistę)</Label>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800">
              <div className="flex items-center gap-2">
                <Car className="h-4 w-4 text-blue-400" />
                <span className="text-sm text-zinc-300">Leasing</span>
              </div>
              <Switch
                aria-label="Leasing"
                checked={profile.has_leasing}
                onCheckedChange={v => setProfile({ ...profile, has_leasing: v })}
                disabled={readOnly}
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800">
              <div className="flex items-center gap-2">
                <Car className="h-4 w-4 text-amber-400" />
                <span className="text-sm text-zinc-300">Samochód firmowy</span>
              </div>
              <Switch
                aria-label="Samochód firmowy"
                checked={profile.has_car}
                onCheckedChange={v => setProfile({ ...profile, has_car: v })}
                disabled={readOnly}
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800">
              <div className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-emerald-400" />
                <span className="text-sm text-zinc-300">Telefon firmowy</span>
              </div>
              <Switch
                aria-label="Telefon firmowy"
                checked={profile.has_company_phone}
                onCheckedChange={v => setProfile({ ...profile, has_company_phone: v })}
                disabled={readOnly}
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-purple-400" />
                <span className="text-sm text-zinc-300">Subskrypcje zagraniczne</span>
              </div>
              <Switch
                aria-label="Subskrypcje zagraniczne"
                checked={profile.has_foreign_subscriptions}
                onCheckedChange={v => setProfile({ ...profile, has_foreign_subscriptions: v })}
                disabled={readOnly}
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-red-400" />
                <span className="text-sm text-zinc-300">Polisy ubezpieczeniowe</span>
              </div>
              <Switch
                aria-label="Polisy ubezpieczeniowe"
                checked={profile.has_insurance_policies}
                onCheckedChange={v => setProfile({ ...profile, has_insurance_policies: v })}
                disabled={readOnly}
              />
            </div>
          </div>
        </div>

        {/* Notatki księgowej */}
        <div className="space-y-2">
          <Label className="text-zinc-300">Notatki księgowej</Label>
          <Textarea
            aria-label="Notatki księgowej"
            value={profile.accountant_notes || ''}
            onChange={e => setProfile({ ...profile, accountant_notes: e.target.value })}
            placeholder="Dodatkowe informacje o firmie, specyficzne wymagania..."
            className="bg-zinc-800 border-zinc-700 text-white min-h-[100px]"
            disabled={readOnly}
          />
        </div>

        {/* Podsumowanie */}
        {profile.taxation_form !== 'not_set' && (
          <div className="p-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
            <h4 className="text-sm font-medium text-emerald-400 mb-2">Podsumowanie profilu</h4>
            <div className="flex flex-wrap gap-2">
              <Badge className="bg-zinc-700 text-zinc-200">
                {TAXATION_FORM_LABELS[profile.taxation_form as TaxationForm]}
              </Badge>
              <Badge className="bg-zinc-700 text-zinc-200">{VAT_STATUS_LABELS[profile.vat_status as VatStatus]}</Badge>
              <Badge className="bg-zinc-700 text-zinc-200">
                {BUSINESS_TYPE_LABELS[profile.business_type as BusinessType]}
              </Badge>
              {profile.has_leasing && (
                <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30">Leasing</Badge>
              )}
              {profile.has_car && (
                <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30">Samochód</Badge>
              )}
              {profile.has_company_phone && (
                <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30">Telefon</Badge>
              )}
              {profile.has_foreign_subscriptions && (
                <Badge className="bg-purple-500/20 text-purple-400 border-purple-500/30">Subskrypcje</Badge>
              )}
              {profile.has_insurance_policies && (
                <Badge className="bg-red-500/20 text-red-400 border-red-500/30">Polisy</Badge>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
