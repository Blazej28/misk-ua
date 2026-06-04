'use client'

import { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { AlertCircle, Loader2, CheckCircle2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'

interface IntegrationRequestModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  companyId: string
  userEmail?: string
  userName?: string
}

type SubmitStatus = 'idle' | 'loading' | 'success' | 'error'

export function IntegrationRequestModal({
  open,
  onOpenChange,
  companyId,
  userEmail = '',
  userName = '',
}: IntegrationRequestModalProps) {
  const [systemName, setSystemName] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState('medium')
  const [contactEmail, setContactEmail] = useState(userEmail)
  const [emailError, setEmailError] = useState('')
  const [submitStatus, setSubmitStatus] = useState<SubmitStatus>('idle')
  const [errorMessage, setErrorMessage] = useState('')

  // Email validation regex
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

  // Validate email format
  const validateEmail = (email: string): boolean => {
    if (!email.trim()) return false
    return emailRegex.test(email)
  }

  // Automatycznie uzupełnij email
  useEffect(() => {
    if (userEmail) {
      setContactEmail(userEmail)
      setEmailError('')
    }
  }, [userEmail, open])

  // Reset formularza gdy modal się zamyka
  useEffect(() => {
    if (!open) {
      setSystemName('')
      setDescription('')
      setPriority('medium')
      setContactEmail(userEmail)
      setEmailError('')
      setSubmitStatus('idle')
      setErrorMessage('')
    }
  }, [open, userEmail])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // Walidacja
    if (!systemName.trim()) {
      toast.error('Nazwa systemu/integracji jest wymagana')
      return
    }

    if (!description.trim()) {
      toast.error('Opis potrzeby jest wymagany')
      return
    }

    if (!contactEmail.trim()) {
      setEmailError('Email kontaktowy jest wymagany')
      toast.error('Email kontaktowy jest wymagany')
      return
    }

    if (!validateEmail(contactEmail)) {
      setEmailError('Wpisz poprawny adres e-mail (np. test@example.com)')
      toast.error('Wpisz poprawny adres e-mail')
      return
    }

    if (!companyId) {
      toast.error('Nie wybrano firmy. Odśwież stronę i spróbuj ponownie.')
      return
    }

    setSubmitStatus('loading')
    setErrorMessage('')
    setEmailError('')

    try {
      const response = await fetch('/api/integrations/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_name: systemName.trim(),
          description: description.trim(),
          priority,
          contact_email: contactEmail.trim(),
          company_id: companyId,
        }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        setSubmitStatus('success')
        toast.success('Zgłoszenie zostało wysłane pomyślnie')

        // Zamknij modal po 2 sekundach
        setTimeout(() => {
          onOpenChange(false)
          setSubmitStatus('idle')
        }, 2000)
      } else {
        setSubmitStatus('error')
        const errMsg = data.error || 'Nie udało się wysłać zgłoszenia'
        setErrorMessage(errMsg)
        toast.error(errMsg)
      }
    } catch (error) {
      console.error('Error submitting integration request:', error)
      setSubmitStatus('error')
      setErrorMessage('Błąd połączenia. Sprawdź swoje połączenie internetowe.')
      toast.error('Błąd podczas wysyłania zgłoszenia')
    }
  }

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newEmail = e.target.value
    setContactEmail(newEmail)
    // Wyczyść błąd gdy użytkownik zaczyna pisać
    if (emailError && newEmail.trim()) {
      setEmailError('')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Zgłoś potrzebę integracji</DialogTitle>
          <DialogDescription>
            Powiedz nam, z jakim systemem chcesz połączyć SuperKsięgową
          </DialogDescription>
        </DialogHeader>

        {submitStatus === 'success' ? (
          <div className="flex flex-col items-center justify-center py-8 space-y-4">
            <div className="rounded-full bg-green-100 p-3">
              <CheckCircle2 className="h-8 w-8 text-green-600" />
            </div>
            <div className="text-center">
              <h3 className="font-semibold text-lg">Dziękujemy!</h3>
              <p className="text-sm text-muted-foreground mt-2">
                Twoje zgłoszenie zostało przekazane administratorowi.
              </p>
              <p className="text-xs text-muted-foreground mt-4">
                Odpowiemy na adres: <span className="font-mono">{contactEmail}</span>
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {submitStatus === 'error' && errorMessage && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="system-name">
                Nazwa systemu / integracji <span className="text-red-500">*</span>
              </Label>
              <Input
                id="system-name"
                placeholder="np. Allegro, Amazon, SAP..."
                value={systemName}
                onChange={(e) => setSystemName(e.target.value)}
                disabled={submitStatus === 'loading'}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">
                Opis potrzeby <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="description"
                placeholder="Opisz, w jaki sposób chcesz wykorzystać tę integrację..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={submitStatus === 'loading'}
                className="resize-none"
                rows={4}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="priority">
                Priorytet <span className="text-red-500">*</span>
              </Label>
              <Select value={priority} onValueChange={setPriority} disabled={submitStatus === 'loading'}>
                <SelectTrigger id="priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Niski</SelectItem>
                  <SelectItem value="medium">Średni</SelectItem>
                  <SelectItem value="high">Wysoki</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="email">
                Email kontaktowy <span className="text-red-500">*</span>
              </Label>
              <Input
                id="email"
                type="email"
                placeholder={userEmail || 'twoj@email.com'}
                value={contactEmail}
                onChange={handleEmailChange}
                disabled={submitStatus === 'loading'}
                className={emailError ? 'border-red-500 focus-visible:ring-red-500' : ''}
              />
              <p className="text-xs text-muted-foreground">
                Podpowiedzieliśmy email z Twojego konta. Możesz wpisać inny adres do kontaktu.
              </p>
              {emailError && (
                <p className="text-xs text-red-500 font-medium">{emailError}</p>
              )}
            </div>

            <DialogFooter className="pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitStatus === 'loading'}
              >
                Anuluj
              </Button>
              <Button type="submit" disabled={submitStatus === 'loading'}>
                {submitStatus === 'loading' ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Wysyłam...
                  </>
                ) : (
                  'Wyślij zgłoszenie'
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
