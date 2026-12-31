'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import {
  Phone,
  Plus,
  Trash2,
  Star,
  MessageSquare,
  FileText,
  Building2,
  Loader2,
  Save,
  Users,
  UserCheck,
  AlertTriangle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'
import type { CompanyPhone } from '@/lib/types'
import { normalizePhone } from '@/lib/phone'
import { memberRoleLabel } from '@/lib/team'

/** Osoba z dostępem do firmy i numer WhatsApp z jej konta (to po nim MiSKa rozpoznaje nadawcę). */
interface AccessMember {
  id: string
  name: string
  phone: string | null
  role: string
  permissions: string[]
}

const ACCESS_PAGE = '/client/my-accountants'

export default function CompanyPhonesPage() {
  const { activeCompany } = useApp()
  const [phones, setPhones] = useState<CompanyPhone[]>([])
  const [loading, setLoading] = useState(true)
  const [members, setMembers] = useState<AccessMember[] | null>(null)
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const [phoneForm, setPhoneForm] = useState({
    phone_number: '',
    contact_name: '',
    is_primary: false,
    receives_whatsapp: true,
    can_send_documents: true,
    notes: '',
  })

  // Pobierz numery telefonów firmy
  useEffect(() => {
    if (!activeCompany) return

    const fetchPhones = async () => {
      setLoading(true)
      try {
        const response = await fetch(`/api/company-phones?company_id=${activeCompany.id}`)
        const data = await response.json()

        if (response.ok) {
          setPhones(data.phones || [])
        } else {
          toast.error(data.error || 'Błąd pobierania numerów')
        }
      } catch (error) {
        toast.error('Błąd połączenia z serwerem')
      } finally {
        setLoading(false)
      }
    }

    fetchPhones()
  }, [activeCompany])

  // Osoby z dostępem do firmy – ich numery z kont uzupełniają się tu same
  useEffect(() => {
    if (!activeCompany) return
    let cancelled = false
    setMembers(null)
    fetch(`/api/team?companyId=${encodeURIComponent(activeCompany.id)}`)
      .then(r => r.json().catch(() => ({})))
      .then(d => {
        if (!cancelled) setMembers(Array.isArray(d?.members) ? (d.members as AccessMember[]) : [])
      })
      .catch(() => {
        if (!cancelled) setMembers([])
      })
    return () => {
      cancelled = true
    }
  }, [activeCompany])

  /** Numer z ręcznej listy należy do konta osoby z dostępem? (tylko wtedy działa na WhatsAppie) */
  const memberByPhone = new Map<string, AccessMember>()
  for (const m of members ?? []) {
    const n = normalizePhone(m.phone ?? '')
    if (n) memberByPhone.set(n, m)
  }
  const withPhone = (members ?? []).filter(m => normalizePhone(m.phone ?? ''))
  const withoutPhone = (members ?? []).filter(m => !normalizePhone(m.phone ?? ''))

  const handleAddPhone = async () => {
    if (!activeCompany || !phoneForm.phone_number) {
      toast.error('Wprowadź numer telefonu')
      return
    }

    setSaving(true)
    try {
      const response = await fetch('/api/company-phones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          ...phoneForm,
        }),
      })

      const data = await response.json()

      if (response.ok) {
        // Odśwież listę
        const refreshResponse = await fetch(`/api/company-phones?company_id=${activeCompany.id}`)
        const refreshData = await refreshResponse.json()
        setPhones(refreshData.phones || [])

        toast.success('Dodano numer telefonu')
        setIsAddDialogOpen(false)
        setPhoneForm({
          phone_number: '',
          contact_name: '',
          is_primary: false,
          receives_whatsapp: true,
          can_send_documents: true,
          notes: '',
        })
      } else {
        toast.error(data.error || 'Błąd dodawania numeru')
      }
    } catch (error) {
      toast.error('Błąd połączenia z serwerem')
    } finally {
      setSaving(false)
    }
  }

  const handleDeletePhone = async (phone: CompanyPhone) => {
    if (!confirm(`Czy na pewno usunąć numer ${phone.phone_number}?`)) return

    try {
      const response = await fetch(`/api/company-phones?id=${phone.id}`, {
        method: 'DELETE',
      })

      if (response.ok) {
        setPhones(phones.filter(p => p.id !== phone.id))
        toast.success('Usunięto numer telefonu')
      } else {
        const data = await response.json()
        toast.error(data.error || 'Błąd usuwania numeru')
      }
    } catch (error) {
      toast.error('Błąd połączenia z serwerem')
    }
  }

  const handleSetPrimary = async (phone: CompanyPhone) => {
    if (!activeCompany) return

    try {
      const response = await fetch('/api/company-phones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          phone_number: phone.phone_number,
          contact_name: phone.contact_name,
          is_primary: true,
          receives_whatsapp: phone.receives_whatsapp,
          can_send_documents: phone.can_send_documents,
          notes: phone.notes,
        }),
      })

      if (response.ok) {
        // Odśwież listę
        const refreshResponse = await fetch(`/api/company-phones?company_id=${activeCompany.id}`)
        const refreshData = await refreshResponse.json()
        setPhones(refreshData.phones || [])
        toast.success('Ustawiono główny numer')
      }
    } catch (error) {
      toast.error('Błąd aktualizacji')
    }
  }

  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Building2 className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Phone className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Numery telefonów WhatsApp</h1>
          </div>
          <p className="text-muted-foreground">{activeCompany.name} - zarządzanie numerami kontaktowymi</p>
        </div>

        <Button onClick={() => setIsAddDialogOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Dodaj numer
        </Button>
      </div>

      {/* Info card */}
      <Card className="bg-blue-50 border-blue-200">
        <CardContent className="pt-4">
          <div className="flex gap-3">
            <Users className="h-5 w-5 text-blue-600 mt-0.5" />
            <div className="text-sm text-blue-800">
              <p className="font-medium">Skąd MiSKa wie, kto pisze na WhatsAppie</p>
              <p className="text-blue-700">
                MiSKa rozpoznaje nadawcę po numerze zapisanym na koncie osoby, która ma dostęp do firmy. Te numery
                pokazują się niżej same. Żeby pracownik mógł wysyłać dokumenty na WhatsAppie, dodaj go w „Dostępach
                firmy” i wpisz mu numer (osoba potwierdza go kodem z WhatsAppa). Jeden numer może obsługiwać kilka firm,
                jeśli ta osoba ma dostęp do każdej z nich.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Numery osób z dostępem (z kont, uzupełniają się same) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-green-700 dark:text-green-400" />
            Osoby z dostępem ({members?.length ?? 0})
          </CardTitle>
          <CardDescription>
            Numery z kont osób, które mają dostęp do firmy {activeCompany.name}. Z tych numerów można pisać do MiSKi i
            wysyłać dokumenty na WhatsAppie. Uzupełniają się same.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {members === null ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : members.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">Brak osób z dostępem do podglądu.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Osoba</TableHead>
                  <TableHead>Rola</TableHead>
                  <TableHead>Numer WhatsApp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...withPhone, ...withoutPhone].map(m => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">{m.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {memberRoleLabel(m.role, m.permissions ?? [])}
                    </TableCell>
                    <TableCell>
                      {normalizePhone(m.phone ?? '') ? (
                        <span className="flex items-center gap-2">
                          {m.phone}
                          <Badge variant="outline" className="text-green-700 border-green-300">
                            <MessageSquare className="h-3 w-3 mr-1" />
                            Działa na WhatsAppie
                          </Badge>
                        </span>
                      ) : (
                        <span className="flex items-center gap-2 text-sm text-amber-700">
                          <AlertTriangle className="h-4 w-4" />
                          brak numeru –{' '}
                          <Link href={ACCESS_PAGE} className="underline">
                            wpisz w Dostępach firmy
                          </Link>
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Phones list */}
      <Card>
        <CardHeader>
          <CardTitle>Dodatkowe numery kontaktowe ({phones.length})</CardTitle>
          <CardDescription>
            Numery wpisane ręcznie, np. do kontaktu z firmą. Numer działa na WhatsAppie tylko wtedy, gdy jest na koncie
            osoby z dostępem (tabela wyżej).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : phones.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Phone className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p>Brak dodatkowych numerów</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer telefonu</TableHead>
                  <TableHead>Osoba kontaktowa</TableHead>
                  <TableHead>Uprawnienia</TableHead>
                  <TableHead>Notatki</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {phones.map(phone => (
                  <TableRow key={phone.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        {phone.phone_number}
                        {phone.is_primary && (
                          <Badge className="bg-amber-100 text-amber-800 border-amber-200">
                            <Star className="h-3 w-3 mr-1" />
                            Główny
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div>{phone.contact_name || '-'}</div>
                      {members !== null &&
                        (() => {
                          const owner = memberByPhone.get(normalizePhone(phone.phone_number) ?? '')
                          return owner ? (
                            <div className="text-xs text-green-700">Konto: {owner.name} – działa na WhatsAppie</div>
                          ) : (
                            <div className="text-xs text-amber-700">
                              Nie działa na WhatsAppie – numer nie jest na koncie osoby z dostępem
                            </div>
                          )
                        })()}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1.5">
                        {phone.receives_whatsapp && (
                          <Badge variant="outline" className="text-green-700 border-green-300">
                            <MessageSquare className="h-3 w-3 mr-1" />
                            WhatsApp
                          </Badge>
                        )}
                        {phone.can_send_documents && (
                          <Badge variant="outline" className="text-blue-700 border-blue-300">
                            <FileText className="h-3 w-3 mr-1" />
                            Dokumenty
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">{phone.notes || '-'}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {!phone.is_primary && (
                          <Button
                            aria-label="Oznacz gwiazdką"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleSetPrimary(phone)}
                          >
                            <Star className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          aria-label="Usuń"
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => handleDeletePhone(phone)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add Phone Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj numer telefonu</DialogTitle>
            <DialogDescription>
              Dodatkowy numer kontaktowy firmy {activeCompany.name}. Żeby ktoś mógł pisać do MiSKi i wysyłać dokumenty
              na WhatsAppie, dodaj go w „Dostępach firmy” i wpisz mu tam numer.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="phone_number">Numer telefonu *</Label>
              <Input
                id="phone_number"
                placeholder="+380 50 123 45 67"
                value={phoneForm.phone_number}
                onChange={e => setPhoneForm(prev => ({ ...prev, phone_number: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="contact_name">Osoba kontaktowa</Label>
              <Input
                id="contact_name"
                placeholder="Jan Kowalski"
                value={phoneForm.contact_name}
                onChange={e => setPhoneForm(prev => ({ ...prev, contact_name: e.target.value }))}
              />
            </div>

            <div className="space-y-3">
              <Label>Uprawnienia</Label>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id="is_primary"
                  checked={phoneForm.is_primary}
                  onCheckedChange={checked => setPhoneForm(prev => ({ ...prev, is_primary: !!checked }))}
                />
                <label htmlFor="is_primary" className="text-sm cursor-pointer flex items-center gap-2">
                  <Star className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                  Główny numer kontaktowy
                </label>
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id="receives_whatsapp"
                  checked={phoneForm.receives_whatsapp}
                  onCheckedChange={checked => setPhoneForm(prev => ({ ...prev, receives_whatsapp: !!checked }))}
                />
                <label htmlFor="receives_whatsapp" className="text-sm cursor-pointer flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-green-700 dark:text-green-400" />
                  Odbiera wiadomości WhatsApp
                </label>
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id="can_send_documents"
                  checked={phoneForm.can_send_documents}
                  onCheckedChange={checked => setPhoneForm(prev => ({ ...prev, can_send_documents: !!checked }))}
                />
                <label htmlFor="can_send_documents" className="text-sm cursor-pointer flex items-center gap-2">
                  <FileText className="h-4 w-4 text-blue-600" />
                  Może wysyłać dokumenty
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes">Notatki</Label>
              <Input
                id="notes"
                placeholder="np. Numer służbowy prezesa"
                value={phoneForm.notes}
                onChange={e => setPhoneForm(prev => ({ ...prev, notes: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddPhone} disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Zapisywanie...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Dodaj numer
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
