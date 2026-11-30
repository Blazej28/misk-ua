'use client'

import {
  HelpCircle,
  Book,
  MessageSquare,
  Phone,
  Mail,
  FileText,
  Video,
  ExternalLink,
  Sparkles,
} from 'lucide-react'
import Link from 'next/link'
import { COMPANY } from '@/lib/company/info'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'

const faqs = [
  {
    question: 'Jak dodać nową firmę?',
    answer: 'Aby dodać nową firmę, przejdź do sekcji "Użytkownicy i uprawnienia" i kliknij przycisk "Dodaj firmę". Wypełnij wymagane dane takie jak nazwa, NIP i adres.',
  },
  {
    question: 'Jak wysłać dokumenty przez WhatsApp?',
    answer: 'Wystarczy wysłać zdjęcie lub PDF dokumentu na numer WhatsApp przypisany do Twojej firmy. AI automatycznie rozpozna dokument i wprowadzi dane do systemu.',
  },
  {
    question: 'Kto ma dostęp do moich danych?',
    answer: 'Dostęp do danych firmy mają tylko użytkownicy, którym nadałeś uprawnienia. Księgowa widzi wszystkie dane niezbędne do rozliczeń. Możesz zarządzać uprawnieniami w sekcji "Użytkownicy i uprawnienia".',
  },
  {
    question: 'Jak zmienić fakturzystę?',
    answer: 'W sekcji "Użytkownicy i uprawnienia" możesz dodać nowego użytkownika z rolą "Fakturzysta" lub zmienić rolę istniejącego użytkownika. Fakturzysta ma dostęp tylko do wystawiania faktur.',
  },
  {
    question: 'Co jeśli AI źle rozpozna dokument?',
    answer: 'Wszystkie dokumenty rozpoznane przez AI trafiają do kolejki zatwierdzenia. Księgowa sprawdza dane przed ich zaksięgowaniem i może je poprawić lub odrzucić.',
  },
  {
    question: 'Jak potwierdzić kompletność dokumentów za miesiąc?',
    answer: 'W sekcji "Rozliczenie miesiąca" znajdziesz przycisk "Potwierdzam komplet dokumentów". Po kliknięciu księgowa otrzyma powiadomienie i rozpocznie sprawdzanie.',
  },
]

export default function HelpPage() {
  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pomoc</h1>
        <p className="text-muted-foreground">
          Znajdź odpowiedzi na pytania i skontaktuj się z nami
        </p>
      </div>
      
      {/* Quick Links */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="cursor-pointer hover:bg-muted/50 transition-colors">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center text-center">
              <div className="p-3 bg-primary/10 rounded-lg mb-3">
                <Book className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-medium">Dokumentacja</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Pełna dokumentacja systemu
              </p>
            </div>
          </CardContent>
        </Card>
        
        <Card className="cursor-pointer hover:bg-muted/50 transition-colors">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center text-center">
              <div className="p-3 bg-primary/10 rounded-lg mb-3">
                <Video className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-medium">Poradniki wideo</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Naucz się korzystać z systemu
              </p>
            </div>
          </CardContent>
        </Card>
        
        <Card className="cursor-pointer hover:bg-muted/50 transition-colors">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center text-center">
              <div className="p-3 bg-primary/10 rounded-lg mb-3">
                <FileText className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-medium">Szablony</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Pobierz szablony dokumentów
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* FAQ */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HelpCircle className="h-5 w-5" />
            Często zadawane pytania
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Accordion type="single" collapsible className="w-full">
            {faqs.map((faq, index) => (
              <AccordionItem key={index} value={`item-${index}`}>
                <AccordionTrigger>{faq.question}</AccordionTrigger>
                <AccordionContent>
                  {faq.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </CardContent>
      </Card>
      
      {/* Contact */}
      <Card>
        <CardHeader>
          <CardTitle>Kontakt z pomocą techniczną</CardTitle>
          <CardDescription>
            Nie znalazłeś odpowiedzi? Skontaktuj się z nami
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-3">
            <a href={COMPANY.emailHref} className="flex items-center gap-3 p-4 bg-muted rounded-lg hover:bg-muted/70">
              <Mail className="h-5 w-5 text-primary shrink-0" />
              <div className="min-w-0">
                <p className="font-medium">Email</p>
                <p className="text-sm text-muted-foreground break-all">{COMPANY.email}</p>
              </div>
            </a>
            <a href={COMPANY.phoneHref} className="flex items-center gap-3 p-4 bg-muted rounded-lg hover:bg-muted/70">
              <Phone className="h-5 w-5 text-primary shrink-0" />
              <div>
                <p className="font-medium">Telefon</p>
                <p className="text-sm text-muted-foreground">{COMPANY.phone}</p>
                <p className="text-xs text-muted-foreground">godz. 9:00–18:00</p>
              </div>
            </a>
            <a href={COMPANY.whatsappHref} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 p-4 bg-muted rounded-lg hover:bg-muted/70">
              <MessageSquare className="h-5 w-5 text-primary shrink-0" />
              <div>
                <p className="font-medium">Czat WhatsApp</p>
                <p className="text-sm text-muted-foreground">całą dobę, 24/7</p>
              </div>
            </a>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild>
              <a href={COMPANY.whatsappHref} target="_blank" rel="noopener noreferrer">
                <MessageSquare className="h-4 w-4 mr-2" />
                Rozpocznij czat z pomocą
              </a>
            </Button>
            <Button asChild variant="outline">
              <Link href="/si-msk">
                <Sparkles className="h-4 w-4 mr-2" />
                Zapytaj MiSKĘ
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
