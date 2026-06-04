'use client'

import { useState } from 'react'
import { MessageCircle, Send, Loader2, ArrowLeft } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useApp } from '@/lib/context'
import Link from 'next/link'

export default function ClientHelpPage() {
  const { activeCompany } = useApp()
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  
  const handleSend = async () => {
    if (!input.trim()) return
    
    const userMessage = input
    setInput('')
    setMessages(prev => [...prev, { role: 'user', content: userMessage }])
    setLoading(true)
    
    try {
      // TODO: Connect to actual AI endpoint
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMessage,
          company_id: activeCompany?.id,
          context: 'client'
        })
      }).catch(() => null)
      
      if (response?.ok) {
        const data = await response.json()
        setMessages(prev => [...prev, { role: 'assistant', content: data.response }])
      } else {
        setMessages(prev => [...prev, { 
          role: 'assistant', 
          content: 'Przepraszam, AI asystent jest tymczasowo niedostępny. Skontaktuj się z księgową.'
        }])
      }
    } catch (error) {
      setMessages(prev => [...prev, { 
        role: 'assistant', 
        content: 'Błąd połączenia. Spróbuj ponownie lub skontaktuj się z księgową.'
      }])
    } finally {
      setLoading(false)
    }
  }
  
  if (!activeCompany) {
    return (
      <div className="p-6">
        <div className="text-center">
          <p className="text-muted-foreground">Wybierz firmę aby korzystać z pomocy AI</p>
        </div>
      </div>
    )
  }
  
  return (
    <div className="space-y-6 max-w-3xl">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link href="/client">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <MessageCircle className="h-6 w-6 text-primary" />
            Asystent AI
          </h1>
          <p className="text-muted-foreground">
            Zapytaj o podatki, dokumenty, faktury i terminy
          </p>
        </div>
      </div>
      
      {/* Coming Soon Alert */}
      <Card className="border-amber-200 bg-amber-50">
        <CardContent className="pt-6">
          <p className="text-sm text-amber-900">
            <strong>Asystent AI jest w przygotowaniu.</strong> Ta funkcjonalność będzie dostępna wkrótce. 
            W tym czasie skontaktuj się z księgową poprzez formularz kontaktowy lub e-mail.
          </p>
        </CardContent>
      </Card>
      
      {/* Chat Container - Disabled */}
      <Card className="flex flex-col h-[600px] opacity-50 pointer-events-none">
        <CardHeader className="border-b">
          <CardTitle className="text-lg">Rozmowa z AI</CardTitle>
          <CardDescription>
            Asystent pomoże Ci z pytaniami dotyczącymi {activeCompany.name}
          </CardDescription>
        </CardHeader>
        
        {/* Messages */}
        <CardContent className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
              <MessageCircle className="h-12 w-12 mb-2 opacity-20" />
              <p>Rozpocznij rozmowę z AI</p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div 
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div 
                  className={`max-w-xs px-4 py-2 rounded-lg ${
                    msg.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  <p className="text-sm">{msg.content}</p>
                </div>
              </div>
            ))
          )}
          
          {loading && (
            <div className="flex justify-start">
              <div className="bg-muted p-3 rounded-lg flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span className="text-sm text-muted-foreground">AI pisze odpowiedź...</span>
              </div>
            </div>
          )}
        </CardContent>
        
        {/* Input */}
        <div className="border-t p-4 flex gap-2">
          <Input
            placeholder="Wpisz pytanie..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyPress={(e) => e.key === 'Enter' && !loading && handleSend()}
            disabled={loading}
          />
          <Button 
            size="icon"
            onClick={handleSend}
            disabled={loading || !input.trim()}
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </Card>
      
      {/* Tips */}
      <Card className="bg-blue-50 border-blue-200">
        <CardHeader>
          <CardTitle className="text-base">Pytania przykładowe:</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-sm text-muted-foreground">
            • Ile muszę zapłacić ZUS w tym miesiącu?
          </p>
          <p className="text-sm text-muted-foreground">
            • Kiedy jest termin składania podatku?
          </p>
          <p className="text-sm text-muted-foreground">
            • Jakie dokumenty brakują?
          </p>
          <p className="text-sm text-muted-foreground">
            • Jaki jest status moich faktur?
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
