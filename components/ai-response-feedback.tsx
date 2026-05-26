'use client'

import { useState } from 'react'
import { 
  Bot, 
  Send, 
  Check, 
  X, 
  Edit3, 
  ThumbsUp, 
  ThumbsDown,
  Loader2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  MessageSquare
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { 
  Collapsible, 
  CollapsibleContent, 
  CollapsibleTrigger 
} from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import type { AccountantFeedbackType, AIResponseStatus } from '@/lib/types'

// Intent labels - user-friendly names
const INTENT_LABELS: Record<string, string> = {
  'zus_amount_query': 'Pytanie o ZUS',
  'vat_amount_query': 'Pytanie o VAT',
  'pit_amount_query': 'Pytanie o PIT',
  'cit_amount_query': 'Pytanie o CIT',
  'ask_all_taxes_due': 'Wszystkie podatki',
  'payment_deadline': 'Termin płatności',
  'missing_documents': 'Brakujące dokumenty',
  'monthly_status_query': 'Status miesiąca',
  'document_upload': 'Wysłanie dokumentu',
  'greeting': 'Powitanie',
  'help_request': 'Prośba o pomoc',
  'invoice_cost_question': 'Pytanie o koszty faktury',
  'car_expense_question': 'Koszty samochodu',
  'unknown_intent': 'Nierozpoznane',
}

interface AIResponseFeedbackProps {
  messageId: string
  interactionId?: string
  customerMessage: string
  aiDraftAnswer: string
  confidence: number
  detectedIntent?: string
  status: AIResponseStatus
  accountantUserId?: string
  onSendResponse?: (finalAnswer: string, feedback: AccountantFeedbackType, options?: {
    learnAsTemplate?: boolean
    feedbackNote?: string
  }) => Promise<void>
  onFeedback?: (feedback: AccountantFeedbackType, options?: {
    learnAsTemplate?: boolean
    feedbackNote?: string
  }) => Promise<void>
  className?: string
}

export function AIResponseFeedback({
  messageId,
  interactionId,
  customerMessage,
  aiDraftAnswer,
  confidence,
  detectedIntent,
  status,
  accountantUserId,
  onSendResponse,
  onFeedback,
  className,
}: AIResponseFeedbackProps) {
  const [isOpen, setIsOpen] = useState(true)
  const [isEditing, setIsEditing] = useState(false)
  const [editedAnswer, setEditedAnswer] = useState(aiDraftAnswer)
  const [isLoading, setIsLoading] = useState(false)
  const [actionType, setActionType] = useState<'approve' | 'edit' | 'reject' | 'good' | 'wrong' | null>(null)
  
  // New states for learning
  const [learnAsTemplate, setLearnAsTemplate] = useState(true)
  const [feedbackNote, setFeedbackNote] = useState('')
  const [showNoteField, setShowNoteField] = useState(false)
  
  // Get user-friendly intent label
  const getIntentLabel = (intent?: string) => {
    if (!intent) return null
    return INTENT_LABELS[intent] || intent.replace(/_/g, ' ')
  }
  
  // Confidence display
  const getConfidenceInfo = () => {
    if (confidence >= 80) return { 
      color: 'text-emerald-600 bg-emerald-50 border-emerald-200',
      label: 'Wysoka pewność'
    }
    if (confidence >= 60) return { 
      color: 'text-amber-600 bg-amber-50 border-amber-200',
      label: 'Średnia pewność'
    }
    return { 
      color: 'text-red-600 bg-red-50 border-red-200',
      label: 'Niska pewność'
    }
  }
  
  const confidenceInfo = getConfidenceInfo()
  
  // Handle approve and send
  const handleApprove = async () => {
    setActionType('approve')
    setIsLoading(true)
    try {
      if (onSendResponse) {
        await onSendResponse(aiDraftAnswer, 'approved', {
          learnAsTemplate,
          feedbackNote: feedbackNote.trim() || undefined,
        })
      }
      toast.success('Odpowiedź zatwierdzona i wysłana')
    } catch (error) {
      toast.error('Błąd wysyłania odpowiedzi')
    } finally {
      setIsLoading(false)
      setActionType(null)
    }
  }
  
  // Handle edit and send
  const handleEditAndSend = async () => {
    if (!editedAnswer.trim()) {
      toast.error('Odpowiedź nie może być pusta')
      return
    }
    
    setActionType('edit')
    setIsLoading(true)
    try {
      if (onSendResponse) {
        await onSendResponse(editedAnswer, 'edited', {
          learnAsTemplate,
          feedbackNote: feedbackNote.trim() || undefined,
        })
      }
      toast.success('Poprawiona odpowiedź wysłana')
      setIsEditing(false)
    } catch (error) {
      toast.error('Błąd wysyłania odpowiedzi')
    } finally {
      setIsLoading(false)
      setActionType(null)
    }
  }
  
  // Handle reject
  const handleReject = async () => {
    setActionType('reject')
    setIsLoading(true)
    try {
      if (onFeedback) {
        await onFeedback('rejected', {
          learnAsTemplate: false,
          feedbackNote: feedbackNote.trim() || undefined,
        })
      }
      toast.success('Odpowiedź AI odrzucona')
    } catch (error) {
      toast.error('Błąd zapisywania')
    } finally {
      setIsLoading(false)
      setActionType(null)
    }
  }
  
  // Handle mark as good
  const handleMarkGood = async () => {
    setActionType('good')
    setIsLoading(true)
    try {
      if (onFeedback) {
        await onFeedback('marked_good', {
          learnAsTemplate,
          feedbackNote: feedbackNote.trim() || undefined,
        })
      }
      toast.success('Oznaczono jako dobrą odpowiedź')
    } catch (error) {
      toast.error('Błąd zapisywania')
    } finally {
      setIsLoading(false)
      setActionType(null)
    }
  }
  
  // Handle mark as wrong
  const handleMarkWrong = async () => {
    setActionType('wrong')
    setIsLoading(true)
    try {
      if (onFeedback) {
        await onFeedback('marked_wrong', {
          learnAsTemplate: false,
          feedbackNote: feedbackNote.trim() || undefined,
        })
      }
      toast.success('Oznaczono jako błędną odpowiedź')
    } catch (error) {
      toast.error('Błąd zapisywania')
    } finally {
      setIsLoading(false)
      setActionType(null)
    }
  }
  
  // Already processed - show simpler view
  if (status !== 'pending_accountant_approval' && status !== 'draft_generated') {
    return (
      <div className={cn(
        'border rounded-lg p-3 bg-slate-50',
        className
      )}>
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Bot className="h-4 w-4" />
          <span>Propozycja AI</span>
          <Badge variant="outline" className={cn('text-xs ml-auto', confidenceInfo.color)}>
            {confidence.toFixed(0)}%
          </Badge>
        </div>
        <p className="text-sm mt-2 text-slate-700">{aiDraftAnswer}</p>
        <Badge variant="secondary" className="mt-2 text-xs">
          {status === 'approved_by_accountant' && 'Zatwierdzone'}
          {status === 'edited_by_accountant' && 'Poprawione'}
          {status === 'rejected_by_accountant' && 'Odrzucone'}
          {status === 'marked_good_by_accountant' && 'Oznaczone jako dobre'}
          {status === 'marked_wrong_by_accountant' && 'Oznaczone jako błędne'}
          {status === 'auto_sent' && 'Wysłane automatycznie'}
          {status === 'sent_to_client' && 'Wysłane'}
        </Badge>
      </div>
    )
  }
  
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className={className}>
      <div className="border border-blue-200 rounded-lg bg-blue-50/50">
        {/* Header */}
        <CollapsibleTrigger asChild>
          <div className="flex items-center gap-3 p-3 cursor-pointer hover:bg-blue-100/50 transition-colors rounded-t-lg">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-full bg-blue-100">
                <Bot className="h-4 w-4 text-blue-600" />
              </div>
              <span className="text-sm font-medium text-slate-700">Propozycja AI</span>
            </div>
            
            <Badge variant="outline" className={cn('text-xs', confidenceInfo.color)}>
              <Sparkles className="h-3 w-3 mr-1" />
              {confidenceInfo.label}
            </Badge>
            
            {detectedIntent && (
              <Badge variant="secondary" className="text-xs bg-slate-100 text-slate-600">
                {getIntentLabel(detectedIntent)}
              </Badge>
            )}
            
            <div className="ml-auto">
              {isOpen ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </div>
          </div>
        </CollapsibleTrigger>
        
        <CollapsibleContent>
          <div className="px-3 pb-3 space-y-3">
            {/* AI Draft Answer */}
            {!isEditing ? (
              <div className="p-3 bg-white rounded-lg border border-slate-200">
                <p className="text-sm whitespace-pre-wrap text-slate-700">{aiDraftAnswer}</p>
              </div>
            ) : (
              <Textarea
                value={editedAnswer}
                onChange={(e) => setEditedAnswer(e.target.value)}
                className="min-h-[100px] text-sm bg-white"
                placeholder="Edytuj odpowiedź..."
              />
            )}
            
            {/* Learning checkbox */}
            <div className="flex items-center gap-2 p-2 bg-white rounded-lg border border-slate-200">
              <Checkbox
                id="learn-template"
                checked={learnAsTemplate}
                onCheckedChange={(checked) => setLearnAsTemplate(checked === true)}
              />
              <Label 
                htmlFor="learn-template" 
                className="text-sm text-slate-600 cursor-pointer flex items-center gap-1.5"
              >
                <GraduationCap className="h-4 w-4 text-blue-500" />
                Ucz AI na tej odpowiedzi
              </Label>
            </div>
            
            {/* Optional note field */}
            {showNoteField ? (
              <div className="space-y-1">
                <Label className="text-xs text-slate-500">
                  Notatka (opcjonalnie)
                </Label>
                <Input
                  value={feedbackNote}
                  onChange={(e) => setFeedbackNote(e.target.value)}
                  placeholder="Dlaczego poprawiono lub odrzucono?"
                  className="text-sm bg-white"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowNoteField(true)}
                className="text-xs text-slate-500 hover:text-slate-700 flex items-center gap-1"
              >
                <MessageSquare className="h-3 w-3" />
                Dodaj notatke
              </button>
            )}
            
            {/* Action buttons */}
            <div className="flex flex-wrap gap-2">
              {!isEditing ? (
                <>
                  {/* Primary actions */}
                  <Button 
                    size="sm" 
                    onClick={handleApprove}
                    disabled={isLoading}
                    className="bg-emerald-600 hover:bg-emerald-700"
                  >
                    {isLoading && actionType === 'approve' ? (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4 mr-1" />
                    )}
                    Zatwierdź i wyślij
                  </Button>
                  
                  <Button 
                    size="sm" 
                    variant="outline"
                    onClick={() => setIsEditing(true)}
                    disabled={isLoading}
                    className="border-slate-300 text-slate-700"
                  >
                    <Edit3 className="h-4 w-4 mr-1" />
                    Popraw
                  </Button>
                  
                  <Button 
                    size="sm" 
                    variant="outline"
                    onClick={handleReject}
                    disabled={isLoading}
                    className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                  >
                    {isLoading && actionType === 'reject' ? (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    ) : (
                      <X className="h-4 w-4 mr-1" />
                    )}
                    Odrzuć
                  </Button>
                  
                  {/* Feedback buttons */}
                  <div className="flex gap-1 ml-auto">
                    <Button 
                      size="sm" 
                      variant="ghost"
                      onClick={handleMarkGood}
                      disabled={isLoading}
                      className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                      title="Dobra odpowiedź (nie wysyłaj)"
                    >
                      {isLoading && actionType === 'good' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ThumbsUp className="h-4 w-4" />
                      )}
                    </Button>
                    
                    <Button 
                      size="sm" 
                      variant="ghost"
                      onClick={handleMarkWrong}
                      disabled={isLoading}
                      className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      title="Błędna odpowiedź (nie wysyłaj)"
                    >
                      {isLoading && actionType === 'wrong' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ThumbsDown className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <Button 
                    size="sm" 
                    onClick={handleEditAndSend}
                    disabled={isLoading || !editedAnswer.trim()}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    {isLoading && actionType === 'edit' ? (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4 mr-1" />
                    )}
                    Wyślij poprawioną
                  </Button>
                  
                  <Button 
                    size="sm" 
                    variant="outline"
                    onClick={() => {
                      setIsEditing(false)
                      setEditedAnswer(aiDraftAnswer)
                    }}
                    disabled={isLoading}
                    className="border-slate-300 text-slate-700"
                  >
                    Anuluj
                  </Button>
                </>
              )}
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}

// Simplified version for showing AI response in message thread
interface AIResponseBadgeProps {
  confidence: number
  status?: AIResponseStatus
  className?: string
}

export function AIResponseBadge({ confidence, status, className }: AIResponseBadgeProps) {
  const getConfidenceColor = () => {
    if (confidence >= 80) return 'text-emerald-600 bg-emerald-50 border-emerald-200'
    if (confidence >= 60) return 'text-amber-600 bg-amber-50 border-amber-200'
    return 'text-red-600 bg-red-50 border-red-200'
  }
  
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Badge variant="outline" className={cn('text-xs', getConfidenceColor())}>
        <Bot className="h-3 w-3 mr-1" />
        AI {confidence.toFixed(0)}%
      </Badge>
      {status && status !== 'draft_generated' && (
        <Badge variant="secondary" className="text-xs bg-slate-100 text-slate-600">
          {status === 'auto_sent' && 'Auto'}
          {status === 'approved_by_accountant' && 'Zatwierdzone'}
          {status === 'edited_by_accountant' && 'Poprawione'}
          {status === 'marked_good_by_accountant' && 'Dobre'}
          {status === 'marked_wrong_by_accountant' && 'Błędne'}
        </Badge>
      )}
    </div>
  )
}
