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
  ChevronUp
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { 
  Collapsible, 
  CollapsibleContent, 
  CollapsibleTrigger 
} from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import type { AccountantFeedbackType, AIResponseStatus } from '@/lib/types'

interface AIResponseFeedbackProps {
  messageId: string
  interactionId?: string
  customerMessage: string
  aiDraftAnswer: string
  confidence: number
  detectedIntent?: string
  status: AIResponseStatus
  onSendResponse?: (finalAnswer: string, feedback: AccountantFeedbackType) => Promise<void>
  onFeedback?: (feedback: AccountantFeedbackType) => Promise<void>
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
  onSendResponse,
  onFeedback,
  className,
}: AIResponseFeedbackProps) {
  const [isOpen, setIsOpen] = useState(true)
  const [isEditing, setIsEditing] = useState(false)
  const [editedAnswer, setEditedAnswer] = useState(aiDraftAnswer)
  const [isLoading, setIsLoading] = useState(false)
  const [actionType, setActionType] = useState<'approve' | 'edit' | 'reject' | 'good' | 'wrong' | null>(null)
  
  // Confidence color
  const getConfidenceColor = () => {
    if (confidence >= 80) return 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30'
    if (confidence >= 60) return 'text-amber-500 bg-amber-500/10 border-amber-500/30'
    return 'text-red-500 bg-red-500/10 border-red-500/30'
  }
  
  // Handle approve and send
  const handleApprove = async () => {
    setActionType('approve')
    setIsLoading(true)
    try {
      if (onSendResponse) {
        await onSendResponse(aiDraftAnswer, 'approved')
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
        await onSendResponse(editedAnswer, 'edited')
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
        await onFeedback('rejected')
      }
      toast.success('Odpowiedź AI odrzucona')
    } catch (error) {
      toast.error('Błąd zapisywania feedbacku')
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
        await onFeedback('marked_good')
      }
      toast.success('Oznaczono jako dobrą odpowiedź')
    } catch (error) {
      toast.error('Błąd zapisywania feedbacku')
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
        await onFeedback('marked_wrong')
      }
      toast.success('Oznaczono jako błędną odpowiedź')
    } catch (error) {
      toast.error('Błąd zapisywania feedbacku')
    } finally {
      setIsLoading(false)
      setActionType(null)
    }
  }
  
  // Already processed - show simpler view
  if (status !== 'pending_accountant_approval' && status !== 'draft_generated') {
    return (
      <div className={cn(
        'border rounded-lg p-3 bg-muted/30',
        className
      )}>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Bot className="h-4 w-4" />
          <span>Propozycja AI</span>
          <Badge variant="outline" className={cn('text-xs ml-auto', getConfidenceColor())}>
            {confidence.toFixed(0)}%
          </Badge>
        </div>
        <p className="text-sm mt-2">{aiDraftAnswer}</p>
        <Badge variant="secondary" className="mt-2 text-xs">
          {status === 'approved_by_accountant' && 'Zatwierdzone'}
          {status === 'edited_by_accountant' && 'Poprawione'}
          {status === 'rejected_by_accountant' && 'Odrzucone'}
          {status === 'auto_sent' && 'Wysłane automatycznie'}
          {status === 'sent_to_client' && 'Wysłane'}
        </Badge>
      </div>
    )
  }
  
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className={className}>
      <div className="border border-purple-500/30 rounded-lg bg-purple-500/5">
        {/* Header */}
        <CollapsibleTrigger asChild>
          <div className="flex items-center gap-3 p-3 cursor-pointer hover:bg-purple-500/10 transition-colors rounded-t-lg">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-full bg-purple-500/20">
                <Bot className="h-4 w-4 text-purple-500" />
              </div>
              <span className="text-sm font-medium">Propozycja AI</span>
            </div>
            
            <Badge variant="outline" className={cn('text-xs', getConfidenceColor())}>
              <Sparkles className="h-3 w-3 mr-1" />
              {confidence.toFixed(0)}% pewności
            </Badge>
            
            {detectedIntent && (
              <Badge variant="secondary" className="text-xs">
                {detectedIntent}
              </Badge>
            )}
            
            <div className="ml-auto">
              {isOpen ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              )}
            </div>
          </div>
        </CollapsibleTrigger>
        
        <CollapsibleContent>
          <div className="px-3 pb-3 space-y-3">
            {/* AI Draft Answer */}
            {!isEditing ? (
              <div className="p-3 bg-background rounded-lg border">
                <p className="text-sm whitespace-pre-wrap">{aiDraftAnswer}</p>
              </div>
            ) : (
              <Textarea
                value={editedAnswer}
                onChange={(e) => setEditedAnswer(e.target.value)}
                className="min-h-[100px] text-sm"
                placeholder="Edytuj odpowiedź..."
              />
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
                      title="Oznacz jako dobrą odpowiedź"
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
                      title="Oznacz jako błędną odpowiedź"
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
    if (confidence >= 80) return 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30'
    if (confidence >= 60) return 'text-amber-500 bg-amber-500/10 border-amber-500/30'
    return 'text-red-500 bg-red-500/10 border-red-500/30'
  }
  
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Badge variant="outline" className={cn('text-xs', getConfidenceColor())}>
        <Bot className="h-3 w-3 mr-1" />
        AI {confidence.toFixed(0)}%
      </Badge>
      {status && status !== 'draft_generated' && (
        <Badge variant="secondary" className="text-xs">
          {status === 'auto_sent' && 'Auto'}
          {status === 'approved_by_accountant' && 'Zatwierdzone'}
          {status === 'edited_by_accountant' && 'Poprawione'}
        </Badge>
      )}
    </div>
  )
}
