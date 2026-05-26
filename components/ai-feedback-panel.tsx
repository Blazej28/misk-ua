'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { Check, ThumbsUp, AlertCircle, PenLine, X, Send, Loader2, MessageSquare, Sparkles } from 'lucide-react'

interface AIFeedbackPanelProps {
  messageId?: string
  aiInteractionId?: string
  aiAnswer: string
  originalCustomerMessage?: string
  companyId?: string
  conversationId?: string
  intentKey?: string
  detectedIntent?: string
  aiConfidence?: number
  accountantId: string
  compact?: boolean
  onFeedbackSubmitted?: (feedbackType: string) => void
  existingFeedback?: {
    feedbackType: string
    qualityScore: number
  } | null
}

type FeedbackType = 'ok' | 'acceptable' | 'suggest_better' | 'wrong' | 'correction_sent'

export function AIFeedbackPanel({
  messageId,
  aiInteractionId,
  aiAnswer,
  originalCustomerMessage,
  companyId,
  conversationId,
  intentKey,
  detectedIntent,
  aiConfidence,
  accountantId,
  compact = false,
  onFeedbackSubmitted,
  existingFeedback
}: AIFeedbackPanelProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [feedbackType, setFeedbackType] = useState<FeedbackType | null>(null)
  const [correctedAnswer, setCorrectedAnswer] = useState('')
  const [feedbackNote, setFeedbackNote] = useState('')
  const [shouldSendCorrection, setShouldSendCorrection] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submittedFeedback, setSubmittedFeedback] = useState<string | null>(
    existingFeedback?.feedbackType || null
  )
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  
  const handleQuickFeedback = async (type: 'ok' | 'acceptable') => {
    setIsSubmitting(true)
    setStatusMessage(null)
    
    try {
      const response = await fetch('/api/ai/answer-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageId,
          aiInteractionId,
          aiAnswer,
          originalCustomerMessage,
          companyId,
          conversationId,
          intentKey,
          detectedIntent,
          aiConfidence,
          accountantId,
          feedbackType: type,
          shouldLearn: true
        })
      })
      
      const result = await response.json()
      
      if (response.ok) {
        setSubmittedFeedback(type)
        setStatusMessage(result.message)
        onFeedbackSubmitted?.(type)
        setTimeout(() => setStatusMessage(null), 3000)
      } else {
        setStatusMessage(result.error || 'Wystąpił błąd')
      }
    } catch {
      setStatusMessage('Błąd połączenia')
    } finally {
      setIsSubmitting(false)
    }
  }
  
  const handleDetailedFeedback = async () => {
    if (!feedbackType) return
    if ((feedbackType === 'suggest_better' || feedbackType === 'wrong' || feedbackType === 'correction_sent') && !correctedAnswer.trim()) {
      setStatusMessage('Podaj poprawioną odpowiedź')
      return
    }
    
    setIsSubmitting(true)
    setStatusMessage(null)
    
    const finalFeedbackType = shouldSendCorrection ? 'correction_sent' : feedbackType
    
    try {
      const response = await fetch('/api/ai/answer-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageId,
          aiInteractionId,
          aiAnswer,
          originalCustomerMessage,
          companyId,
          conversationId,
          intentKey,
          detectedIntent,
          aiConfidence,
          accountantId,
          feedbackType: finalFeedbackType,
          correctedAnswer: correctedAnswer.trim() || null,
          feedbackNote: feedbackNote.trim() || null,
          shouldLearn: true,
          shouldSendCorrection
        })
      })
      
      const result = await response.json()
      
      if (response.ok) {
        setSubmittedFeedback(finalFeedbackType)
        setStatusMessage(result.message)
        setIsOpen(false)
        setCorrectedAnswer('')
        setFeedbackNote('')
        setShouldSendCorrection(false)
        setFeedbackType(null)
        onFeedbackSubmitted?.(finalFeedbackType)
        setTimeout(() => setStatusMessage(null), 3000)
      } else {
        setStatusMessage(result.error || 'Wystąpił błąd')
      }
    } catch {
      setStatusMessage('Błąd połączenia')
    } finally {
      setIsSubmitting(false)
    }
  }
  
  // Already reviewed
  if (submittedFeedback) {
    return (
      <div className="flex items-center gap-2">
        <Badge 
          variant="outline" 
          className={`text-xs ${
            submittedFeedback === 'ok' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
            submittedFeedback === 'acceptable' ? 'bg-amber-50 text-amber-700 border-amber-200' :
            submittedFeedback === 'correction_sent' ? 'bg-blue-50 text-blue-700 border-blue-200' :
            'bg-rose-50 text-rose-700 border-rose-200'
          }`}
        >
          {submittedFeedback === 'ok' && 'Poprawna'}
          {submittedFeedback === 'acceptable' && 'Częściowo OK'}
          {submittedFeedback === 'suggest_better' && 'Sugestia zapisana'}
          {submittedFeedback === 'wrong' && 'Poprawiona'}
          {submittedFeedback === 'correction_sent' && 'Sprostowanie wysłane'}
        </Badge>
        {statusMessage && (
          <span className="text-xs text-muted-foreground animate-in fade-in">{statusMessage}</span>
        )}
      </div>
    )
  }
  
  // Compact mode - just buttons
  if (compact) {
    return (
      <TooltipProvider>
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                onClick={() => handleQuickFeedback('ok')}
                disabled={isSubmitting}
              >
                {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>OK</TooltipContent>
          </Tooltip>
          
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0 text-amber-600 hover:text-amber-700 hover:bg-amber-50"
                onClick={() => handleQuickFeedback('acceptable')}
                disabled={isSubmitting}
              >
                <ThumbsUp className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Może być</TooltipContent>
          </Tooltip>
          
          <Popover open={isOpen} onOpenChange={setIsOpen}>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                    disabled={isSubmitting}
                  >
                    <PenLine className="h-3.5 w-3.5" />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>Zasugeruj lepszą</TooltipContent>
            </Tooltip>
            <PopoverContent className="w-80" align="end">
              <FeedbackForm 
                feedbackType={feedbackType}
                setFeedbackType={setFeedbackType}
                correctedAnswer={correctedAnswer}
                setCorrectedAnswer={setCorrectedAnswer}
                feedbackNote={feedbackNote}
                setFeedbackNote={setFeedbackNote}
                shouldSendCorrection={shouldSendCorrection}
                setShouldSendCorrection={setShouldSendCorrection}
                isSubmitting={isSubmitting}
                statusMessage={statusMessage}
                onSubmit={handleDetailedFeedback}
                onCancel={() => setIsOpen(false)}
                showConversationId={!!conversationId}
              />
            </PopoverContent>
          </Popover>
          
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                onClick={() => {
                  setFeedbackType('wrong')
                  setIsOpen(true)
                }}
                disabled={isSubmitting}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Zła odpowiedź</TooltipContent>
          </Tooltip>
          
          {statusMessage && (
            <span className="text-xs text-muted-foreground ml-1">{statusMessage}</span>
          )}
        </div>
      </TooltipProvider>
    )
  }
  
  // Full mode with labels
  return (
    <div className="ai-feedback-panel border border-border/50 rounded-lg p-3 bg-muted/30">
      <div className="flex items-center gap-2 mb-2">
        <Sparkles className="h-4 w-4 text-primary/70" />
        <span className="text-sm font-medium text-foreground/80">Oceń odpowiedź AI</span>
      </div>
      
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700"
          onClick={() => handleQuickFeedback('ok')}
          disabled={isSubmitting}
        >
          {isSubmitting ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Check className="h-3 w-3 mr-1" />}
          OK
        </Button>
        
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-700"
          onClick={() => handleQuickFeedback('acceptable')}
          disabled={isSubmitting}
        >
          <ThumbsUp className="h-3 w-3 mr-1" />
          Może być
        </Button>
        
        <Popover open={isOpen} onOpenChange={setIsOpen}>
          <PopoverTrigger asChild>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700"
              disabled={isSubmitting}
            >
              <PenLine className="h-3 w-3 mr-1" />
              Zasugeruj lepszą
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80" align="start">
            <FeedbackForm 
              feedbackType={feedbackType}
              setFeedbackType={setFeedbackType}
              correctedAnswer={correctedAnswer}
              setCorrectedAnswer={setCorrectedAnswer}
              feedbackNote={feedbackNote}
              setFeedbackNote={setFeedbackNote}
              shouldSendCorrection={shouldSendCorrection}
              setShouldSendCorrection={setShouldSendCorrection}
              isSubmitting={isSubmitting}
              statusMessage={statusMessage}
              onSubmit={handleDetailedFeedback}
              onCancel={() => setIsOpen(false)}
              showConversationId={!!conversationId}
            />
          </PopoverContent>
        </Popover>
        
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700"
          onClick={() => {
            setFeedbackType('wrong')
            setIsOpen(true)
          }}
          disabled={isSubmitting}
        >
          <AlertCircle className="h-3 w-3 mr-1" />
          Zła odpowiedź
        </Button>
      </div>
      
      {statusMessage && (
        <p className="text-xs text-muted-foreground mt-2 animate-in fade-in">{statusMessage}</p>
      )}
    </div>
  )
}

// Extracted form component
function FeedbackForm({
  feedbackType,
  setFeedbackType,
  correctedAnswer,
  setCorrectedAnswer,
  feedbackNote,
  setFeedbackNote,
  shouldSendCorrection,
  setShouldSendCorrection,
  isSubmitting,
  statusMessage,
  onSubmit,
  onCancel,
  showConversationId
}: {
  feedbackType: FeedbackType | null
  setFeedbackType: (type: FeedbackType) => void
  correctedAnswer: string
  setCorrectedAnswer: (value: string) => void
  feedbackNote: string
  setFeedbackNote: (value: string) => void
  shouldSendCorrection: boolean
  setShouldSendCorrection: (value: boolean) => void
  isSubmitting: boolean
  statusMessage: string | null
  onSubmit: () => void
  onCancel: () => void
  showConversationId: boolean
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="font-medium text-sm">
          {feedbackType === 'wrong' ? 'Popraw odpowiedź' : 'Lepsza odpowiedź na przyszłość'}
        </h4>
        <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={onCancel}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      
      {!feedbackType && (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={feedbackType === 'suggest_better' ? 'default' : 'outline'}
            className="flex-1 h-8 text-xs"
            onClick={() => setFeedbackType('suggest_better')}
          >
            <PenLine className="h-3 w-3 mr-1" />
            Sugestia
          </Button>
          <Button
            size="sm"
            variant={feedbackType === 'wrong' ? 'default' : 'outline'}
            className="flex-1 h-8 text-xs"
            onClick={() => setFeedbackType('wrong')}
          >
            <AlertCircle className="h-3 w-3 mr-1" />
            Błędna
          </Button>
        </div>
      )}
      
      <Textarea
        placeholder={feedbackType === 'wrong' ? 'Wpisz poprawną odpowiedź...' : 'Wpisz lepszą odpowiedź...'}
        value={correctedAnswer}
        onChange={(e) => setCorrectedAnswer(e.target.value)}
        className="min-h-[80px] text-sm"
      />
      
      <Textarea
        placeholder="Notatka (opcjonalna)"
        value={feedbackNote}
        onChange={(e) => setFeedbackNote(e.target.value)}
        className="min-h-[40px] text-sm"
      />
      
      {showConversationId && feedbackType === 'wrong' && (
        <div className="flex items-center space-x-2">
          <Checkbox
            id="send-correction"
            checked={shouldSendCorrection}
            onCheckedChange={(checked) => setShouldSendCorrection(checked === true)}
          />
          <Label htmlFor="send-correction" className="text-xs text-muted-foreground cursor-pointer">
            Wyślij sprostowanie do klienta
          </Label>
        </div>
      )}
      
      {statusMessage && (
        <p className="text-xs text-rose-600">{statusMessage}</p>
      )}
      
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Anuluj
        </Button>
        <Button
          size="sm"
          className="flex-1"
          onClick={onSubmit}
          disabled={isSubmitting || !correctedAnswer.trim()}
        >
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : shouldSendCorrection ? (
            <>
              <Send className="h-3 w-3 mr-1" />
              Wyślij sprostowanie
            </>
          ) : (
            <>
              <MessageSquare className="h-3 w-3 mr-1" />
              Zapisz jako wzorzec
            </>
          )}
        </Button>
      </div>
    </div>
  )
}

// Smaller inline badge for message list
export function AIFeedbackBadge({ 
  feedbackType 
}: { 
  feedbackType: string | null 
}) {
  if (!feedbackType) return null
  
  return (
    <Badge 
      variant="outline" 
      className={`text-[10px] px-1.5 py-0 h-5 ${
        feedbackType === 'ok' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' :
        feedbackType === 'acceptable' ? 'bg-amber-50 text-amber-600 border-amber-200' :
        feedbackType === 'correction_sent' ? 'bg-blue-50 text-blue-600 border-blue-200' :
        'bg-rose-50 text-rose-600 border-rose-200'
      }`}
    >
      {feedbackType === 'ok' && 'OK'}
      {feedbackType === 'acceptable' && 'OK~'}
      {feedbackType === 'suggest_better' && 'Sugestia'}
      {feedbackType === 'wrong' && 'Poprawione'}
      {feedbackType === 'correction_sent' && 'Sprostowanie'}
    </Badge>
  )
}
