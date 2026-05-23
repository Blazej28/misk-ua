'use client'

import { useState, useEffect } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Users, UserPlus, Lock, Trash2, Mail, Phone, Star, Shield } from 'lucide-react'
import { toast } from 'sonner'

interface Accountant {
  id: string
  name: string
  email: string
  phone: string | null
  is_primary: boolean
  is_locked: boolean
  created_at: string
}

export default function MyAccountantsPage() {
  const { currentUser } = useApp()
  const [accountants, setAccountants] = useState<Accountant[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [addByEmail, setAddByEmail] = useState('')
  const [isAdding, setIsAdding] = useState(false)

  // Fetch user's accountants
  useEffect(() => {
    const fetchAccountants = async () => {
      setIsLoading(true)
      try {
        const response = await fetch(`/api/user-accountants?userId=${currentUser.id}`)
        if (response.ok) {
          const data = await response.json()
          setAccountants(data.accountants || [])
        }
      } catch (error) {
        console.error('Error fetching accountants:', error)
        toast.error('Nie udało się pobrać listy księgowych')
      } finally {
        setIsLoading(false)
      }
    }

    fetchAccountants()
  }, [currentUser.id])

  const handleAddAccountant = async () => {
    if (!addByEmail.trim()) {
      toast.error('Podaj adres email księgowej')
      return
    }

    setIsAdding(true)
    try {
      const response = await fetch('/api/user-accountants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.id,
          accountantEmail: addByEmail,
          isPrimary: accountants.length === 0, // First accountant is primary
          isLocked: false, // Manually added can be removed
        }),
      })

      if (response.ok) {
        const data = await response.json()
        setAccountants(prev => [...prev, data.accountant])
        setAddByEmail('')
        setIsAddDialogOpen(false)
        toast.success('Księgowa została dodana')
      } else {
        const data = await response.json()
        toast.error(data.error || 'Nie udało się dodać księgowej')
      }
    } catch (error) {
      console.error('Error adding accountant:', error)
      toast.error('Wystąpił błąd')
    } finally {
      setIsAdding(false)
    }
  }

  const handleRemoveAccountant = async (accountantId: string, isLocked: boolean) => {
    if (isLocked) {
      toast.error('Nie można usunąć głównej księgowej przypisanej przez link rejestracyjny')
      return
    }

    try {
      const response = await fetch(`/api/user-accountants?userId=${currentUser.id}&accountantId=${accountantId}`, {
        method: 'DELETE',
      })

      if (response.ok) {
        setAccountants(prev => prev.filter(a => a.id !== accountantId))
        toast.success('Księgowa została usunięta')
      } else {
        toast.error('Nie udało się usunąć księgowej')
      }
    } catch (error) {
      console.error('Error removing accountant:', error)
      toast.error('Wystąpił błąd')
    }
  }

  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }

  const primaryAccountant = accountants.find(a => a.is_primary)
  const otherAccountants = accountants.filter(a => !a.is_primary)

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Moje księgowe</h1>
        <p className="text-muted-foreground">
          Zarządzaj osobami które mają dostęp do Twoich dokumentów księgowych
        </p>
      </div>

      {/* Primary Accountant */}
      {primaryAccountant && (
        <Card className="border-primary/50 bg-primary/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Star className="h-5 w-5 text-primary fill-primary" />
              Główna księgowa
            </CardTitle>
            <CardDescription>
              {primaryAccountant.is_locked 
                ? 'Przypisana przez link rejestracyjny - nie można zmienić'
                : 'Twoja główna księgowa z pełnym dostępem do dokumentów'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4">
              <Avatar className="h-16 w-16">
                <AvatarFallback className="bg-primary text-primary-foreground text-xl">
                  {getInitials(primaryAccountant.name)}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  {primaryAccountant.name}
                  {primaryAccountant.is_locked && (
                    <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">
                      <Lock className="h-3 w-3 mr-1" />
                      Zablokowana
                    </Badge>
                  )}
                </h3>
                <div className="flex flex-col gap-1 mt-1 text-sm text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4" />
                    {primaryAccountant.email}
                  </div>
                  {primaryAccountant.phone && (
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4" />
                      {primaryAccountant.phone}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge className="bg-primary">
                  <Shield className="h-3 w-3 mr-1" />
                  Pełny dostęp
                </Badge>
              </div>
            </div>
            {primaryAccountant.is_locked && (
              <Alert className="mt-4 border-amber-200 bg-amber-50">
                <Lock className="h-4 w-4 text-amber-600" />
                <AlertDescription className="text-amber-800">
                  Ta księgowa została przypisana automatycznie podczas rejestracji przez link referral i nie może być usunięta.
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      )}

      {/* Other Accountants */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Dodatkowe osoby z dostępem
            </CardTitle>
            <CardDescription>
              Możesz dodać dodatkowe osoby które będą mieć dostęp do Twoich dokumentów
            </CardDescription>
          </div>
          <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
            <DialogTrigger asChild>
              <Button>
                <UserPlus className="mr-2 h-4 w-4" />
                Dodaj księgową
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Dodaj księgową</DialogTitle>
                <DialogDescription>
                  Podaj adres email księgowej która ma mieć dostęp do Twoich dokumentów
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="grid gap-2">
                  <Label htmlFor="email">Email księgowej</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="ksiegowa@example.com"
                    value={addByEmail}
                    onChange={(e) => setAddByEmail(e.target.value)}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
                  Anuluj
                </Button>
                <Button onClick={handleAddAccountant} disabled={isAdding}>
                  {isAdding ? 'Dodawanie...' : 'Dodaj'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">Ładowanie...</div>
          ) : otherAccountants.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Users className="h-12 w-12 mx-auto mb-3 opacity-30" />
              <p>Nie masz dodatkowych księgowych</p>
              <p className="text-sm mt-1">Kliknij &quot;Dodaj księgową&quot; żeby zaprosić kolejną osobę</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Księgowa</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Telefon</TableHead>
                  <TableHead>Data dodania</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {otherAccountants.map((accountant) => (
                  <TableRow key={accountant.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="h-8 w-8">
                          <AvatarFallback className="bg-muted text-muted-foreground text-xs">
                            {getInitials(accountant.name)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="font-medium">{accountant.name}</span>
                      </div>
                    </TableCell>
                    <TableCell>{accountant.email}</TableCell>
                    <TableCell>{accountant.phone || '-'}</TableCell>
                    <TableCell>
                      {new Date(accountant.created_at).toLocaleDateString('pl-PL')}
                    </TableCell>
                    <TableCell className="text-right">
                      {accountant.is_locked ? (
                        <Badge variant="outline" className="bg-amber-50 text-amber-700">
                          <Lock className="h-3 w-3 mr-1" />
                          Zablokowana
                        </Badge>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRemoveAccountant(accountant.id, accountant.is_locked)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Info */}
      {!primaryAccountant && accountants.length === 0 && (
        <Alert>
          <Users className="h-4 w-4" />
          <AlertDescription>
            Nie masz jeszcze przypisanej księgowej. Możesz dodać księgową ręcznie lub poprosić ją o wysłanie Ci linku rejestracyjnego.
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
