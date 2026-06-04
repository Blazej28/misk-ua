'use client'

import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import { useApp } from '@/lib/context'
import { useToast } from '@/components/ui/use-toast'

interface IntegrationRequestModalProps {
  companyId: string
  trigger?: React.ReactNode
}

export function IntegrationRequestModal({
  companyId,
  trigger,
}: IntegrationRequestModalProps) {
  const { currentUser } = useApp()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [formData, setFormData] = useState({
    system_name: '',
    description: '',
    priority: 'medium',
    contact_email: currentUser?.email || '',
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // Validation
    if (!formData.system_name.trim()) {
      toast({
        title: 'Błąd',
        description: 'Nazwa systemu jest wymagana',
        variant: 'destructive',
      })
      return
    }

    if (!formData.description.trim()) {
      toast({
        title: 'Błąd',
        description: 'Opis potrzeby jest wymagany',
        variant: 'destructive',
      })
      return
    }

    if (!formData.contact_email.trim()) {
      toast({
        title: 'Błąd',
        description: 'Email kontaktowy jest wymagany',
        variant: 'destructive',
      })
      return
    }

    setIsLoading(true)

    try {
      const response = await fetch('/api/integrations/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          system_name: formData.system_name.trim(),
          description: formData.description.trim(),
          priority: formData.priority,
          contact_email: formData.contact_email.trim(),
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Błąd przy wysyłaniu zgłoszenia')
      }

      toast({
        title: 'Sukces',
        description: 'Zgłoszenie integracji zostało wysłane. Odpowiemy Ci jak najszybciej!',
      })

      // Reset form
      setFormData({
        system_name: '',
        description: '',
        priority: 'medium',
        contact_email: currentUser?.email || '',
      })

      setOpen(false)
    } catch (error) {
      toast({
        title: 'Błąd',
        description: error instanceof Error ? error.message : 'Nie udało się wysłać zgłoszenia',
        variant: 'destructive',
      })
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger || (
          <Button variant="outline" className="w-full">
            Zgłoś potrzebę integracji
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Zgłoś potrzebę integracji</DialogTitle>
          <DialogDescription>
            Powiedz nam, z jakim systemem chciałbyś się zintegrować. Nasz zespół przeanalizuje Twoją prośbę.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* System Name */}
          <div className="space-y-2">
            <Label htmlFor="system_name">Nazwa systemu/integracji</Label>
            <Input
              id="system_name"
              placeholder="np. Allegro, InPost, Payu"
              value={formData.system_name}
              onChange={(e) =>
                setFormData({ ...formData, system_name: e.target.value })
              }
              disabled={isLoading}
              required
            />
          </div>

          {/* Description */}
          <div className="space-y-2">
            <Label htmlFor="description">Opis potrzeby</Label>
            <Textarea
              id="description"
              placeholder="Opisz, do czego Ci potrzebna ta integracja i jakie dane chciałbyś wymienić"
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
              disabled={isLoading}
              rows={4}
              required
            />
          </div>

          {/* Priority */}
          <div className="space-y-2">
            <Label htmlFor="priority">Priorytet</Label>
            <Select
              value={formData.priority}
              onValueChange={(value) =>
                setFormData({ ...formData, priority: value })
              }
              disabled={isLoading}
            >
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

          {/* Contact Email */}
          <div className="space-y-2">
            <Label htmlFor="contact_email">Email kontaktowy</Label>
            <Input
              id="contact_email"
              type="email"
              value={formData.contact_email}
              onChange={(e) =>
                setFormData({ ...formData, contact_email: e.target.value })
              }
              disabled={isLoading}
              required
            />
          </div>

          {/* Buttons */}
          <div className="flex gap-2 pt-4">
            <Button
              type="submit"
              disabled={isLoading}
              className="flex-1"
            >
              {isLoading ? 'Wysyłanie...' : 'Wyślij zgłoszenie'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isLoading}
            >
              Anuluj
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
