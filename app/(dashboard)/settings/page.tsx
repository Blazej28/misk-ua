'use client'

import { useState } from 'react'
import {
  Settings,
  Building2,
  Save,
  Upload,
  Trash2,
  AlertTriangle,
  Calculator,
  ArrowRight,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Separator } from '@/components/ui/separator'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { toast } from 'sonner'
import Link from 'next/link'

export default function SettingsPage() {
  const { activeCompany } = useApp()
  const { updateCompany, deleteCompany } = useDataStore()
  
  const [formData, setFormData] = useState({
    name: activeCompany?.name || '',
    nip: activeCompany?.nip || '',
    address: activeCompany?.address || '',
    city: activeCompany?.city || '',
    postal_code: activeCompany?.postal_code || '',
  })
  
  const [isSaving, setIsSaving] = useState(false)
  
  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć ustawienia</p>
      </div>
    )
  }
  
  const handleSave = () => {
    setIsSaving(true)
    
    updateCompany(activeCompany.id, {
      name: formData.name,
      nip: formData.nip,
      address: formData.address,
      city: formData.city,
      postal_code: formData.postal_code,
    })
    
    setTimeout(() => {
      setIsSaving(false)
      toast.success('Ustawienia zostały zapisane')
    }, 500)
  }
  
  const handleDelete = () => {
    deleteCompany(activeCompany.id)
    toast.success('Firma została usunięta')
  }
  
  return (
    <div className="space-y-6 max-w-2xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Ustawienia firmy</h1>
        <p className="text-muted-foreground">
          Zarządzaj danymi firmy {activeCompany.name}
        </p>
      </div>
      
      {/* Company Details */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            Dane firmy
          </CardTitle>
          <CardDescription>
            Podstawowe informacje o firmie
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Nazwa firmy</Label>
            <Input
              id="name"
              value={formData.name}
              onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
            />
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="nip">NIP</Label>
            <Input
              id="nip"
              value={formData.nip}
              onChange={(e) => setFormData(prev => ({ ...prev, nip: e.target.value }))}
            />
          </div>
          
          <Separator />
          
          <div className="space-y-2">
            <Label htmlFor="address">Adres</Label>
            <Input
              id="address"
              value={formData.address}
              onChange={(e) => setFormData(prev => ({ ...prev, address: e.target.value }))}
            />
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="postal_code">Kod pocztowy</Label>
              <Input
                id="postal_code"
                value={formData.postal_code}
                onChange={(e) => setFormData(prev => ({ ...prev, postal_code: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="city">Miasto</Label>
              <Input
                id="city"
                value={formData.city}
                onChange={(e) => setFormData(prev => ({ ...prev, city: e.target.value }))}
              />
            </div>
          </div>
          
          <div className="flex justify-end pt-4">
            <Button onClick={handleSave} disabled={isSaving}>
              <Save className="h-4 w-4 mr-2" />
              {isSaving ? 'Zapisywanie...' : 'Zapisz zmiany'}
            </Button>
          </div>
        </CardContent>
      </Card>
      
      {/* Accounting Profile (JDG) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calculator className="h-5 w-5" />
            Profil księgowy (JDG)
          </CardTitle>
          <CardDescription>
            Forma opodatkowania, VAT i cechy firmy dla automatycznej checklisty
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Skonfiguruj profil księgowy firmy - określa automatycznie generowane pozycje na miesięcznej checkliście.
            </p>
            <Button variant="outline" asChild>
              <Link href="/settings/accounting-profile">
                Konfiguruj profil
                <ArrowRight className="h-4 w-4 ml-2" />
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
      
      {/* Logo Upload */}
      <Card>
        <CardHeader>
          <CardTitle>Logo firmy</CardTitle>
          <CardDescription>
            Logo wyświetlane na fakturach i dokumentach
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-4">
            <div className="h-20 w-20 bg-muted rounded-lg flex items-center justify-center">
              <Building2 className="h-8 w-8 text-muted-foreground" />
            </div>
            <div>
              <Button variant="outline">
                <Upload className="h-4 w-4 mr-2" />
                Prześlij logo
              </Button>
              <p className="text-xs text-muted-foreground mt-2">
                PNG, JPG do 2MB. Zalecany rozmiar: 200x200px
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
      
      {/* Danger Zone */}
      <Card className="border-red-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-red-600">
            <AlertTriangle className="h-5 w-5" />
            Strefa zagrożenia
          </CardTitle>
          <CardDescription>
            Nieodwracalne akcje dotyczące firmy
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">
                <Trash2 className="h-4 w-4 mr-2" />
                Usuń firmę
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Czy na pewno chcesz usunąć firmę?</AlertDialogTitle>
                <AlertDialogDescription>
                  Ta akcja jest nieodwracalna. Wszystkie dane firmy, dokumenty, faktury i historia działań zostaną trwale usunięte.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Anuluj</AlertDialogCancel>
                <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
                  Usuń firmę
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardContent>
      </Card>
    </div>
  )
}
