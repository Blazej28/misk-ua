'use client'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Loader2, AlertTriangle, AlertCircle, CheckCircle2, Info } from 'lucide-react'
import { cn } from '@/lib/utils'

export type ConfirmationVariant = 'danger' | 'warning' | 'info' | 'success'

interface ConfirmationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  helperText?: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: ConfirmationVariant
  loading?: boolean
  onConfirm: () => void | Promise<void>
  onCancel?: () => void
}

const variantConfig: Record<ConfirmationVariant, {
  icon: typeof AlertTriangle
  iconBgClass: string
  iconColorClass: string
  buttonClass: string
}> = {
  danger: {
    icon: AlertCircle,
    iconBgClass: 'bg-red-500/20',
    iconColorClass: 'text-red-400',
    buttonClass: 'bg-red-600 hover:bg-red-700 text-white border-red-600',
  },
  warning: {
    icon: AlertTriangle,
    iconBgClass: 'bg-amber-500/20',
    iconColorClass: 'text-amber-400',
    buttonClass: 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600',
  },
  info: {
    icon: Info,
    iconBgClass: 'bg-blue-500/20',
    iconColorClass: 'text-blue-400',
    buttonClass: 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600',
  },
  success: {
    icon: CheckCircle2,
    iconBgClass: 'bg-emerald-500/20',
    iconColorClass: 'text-emerald-400',
    buttonClass: 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600',
  },
}

export function ConfirmationDialog({
  open,
  onOpenChange,
  title,
  description,
  helperText,
  confirmLabel = 'Potwierdź',
  cancelLabel = 'Anuluj',
  variant = 'warning',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  const config = variantConfig[variant]
  const IconComponent = config.icon

  const handleCancel = () => {
    if (loading) return
    onCancel?.()
    onOpenChange(false)
  }

  const handleConfirm = async () => {
    if (loading) return
    await onConfirm()
  }

  return (
    <AlertDialog open={open} onOpenChange={(open) => !loading && onOpenChange(open)}>
      <AlertDialogContent className="bg-zinc-900 border-zinc-700 text-white max-w-md">
        <AlertDialogHeader>
          <div className="flex items-start gap-4">
            <div className={cn('p-3 rounded-full shrink-0', config.iconBgClass)}>
              <IconComponent className={cn('h-6 w-6', config.iconColorClass)} />
            </div>
            <div className="flex-1 min-w-0">
              <AlertDialogTitle className="text-white text-lg font-semibold">
                {title}
              </AlertDialogTitle>
              <AlertDialogDescription className="text-zinc-300 mt-2">
                {description}
              </AlertDialogDescription>
              {helperText && (
                <p className="text-sm text-zinc-500 mt-3 leading-relaxed">
                  {helperText}
                </p>
              )}
            </div>
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter className="mt-6 gap-2 sm:gap-2">
          <AlertDialogCancel
            onClick={handleCancel}
            disabled={loading}
            className="bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700 hover:text-white disabled:opacity-50"
          >
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={loading}
            className={cn(config.buttonClass, 'disabled:opacity-50')}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Przetwarzanie...
              </>
            ) : (
              confirmLabel
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Helper hook for managing confirmation dialog state
export interface ConfirmationState {
  open: boolean
  title: string
  description: string
  helperText?: string
  confirmLabel?: string
  cancelLabel?: string
  variant: ConfirmationVariant
  loading: boolean
  onConfirm: () => void | Promise<void>
}

export const initialConfirmationState: ConfirmationState = {
  open: false,
  title: '',
  description: '',
  helperText: undefined,
  confirmLabel: 'Potwierdź',
  cancelLabel: 'Anuluj',
  variant: 'warning',
  loading: false,
  onConfirm: () => {},
}
