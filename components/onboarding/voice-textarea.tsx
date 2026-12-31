'use client'

import { useEffect, useRef } from 'react'
import { Textarea } from '@/components/ui/textarea'
import { MicButton, useDictation } from '@/components/si-msk/miska-voice'
import { cn } from '@/lib/utils'

/** Pole tekstowe z mikrofonem (dyktowanie w języku wersji, przeglądarka). */
export function VoiceTextarea({
  value,
  onChange,
  placeholder,
  rows = 6,
  disabled,
  label,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  rows?: number
  disabled?: boolean
  /** Nazwa pola dla czytnika ekranu. */
  label?: string
}) {
  const ref = useRef(value)
  ref.current = value
  const dict = useDictation({
    getText: () => ref.current,
    setText: onChange,
    onDone: () => undefined,
    manualStop: true,
  })
  // wysłanie odpowiedzi kończy nagrywanie, żeby stary tekst nie wrócił do pola
  const { listening, stop } = dict
  useEffect(() => {
    if (disabled && listening) stop()
  }, [disabled, listening, stop])
  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <Textarea
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          rows={rows}
          disabled={disabled}
          aria-label={label}
          className="flex-1 bg-card"
        />
        {dict.supported && (
          <MicButton
            listening={listening}
            onClick={dict.toggle}
            disabled={disabled}
            className="size-12 bg-card"
            label="Mów, a program zapisze"
            activeLabel="Zakończ nagrywanie"
          />
        )}
      </div>
      {dict.supported ? (
        <p
          className={cn('text-sm', listening ? 'font-medium text-red-700 dark:text-red-400' : 'text-muted-foreground')}
        >
          {listening
            ? 'Nagrywam. Możesz robić przerwy, mikrofon wyłączy się dopiero, gdy go klikniesz.'
            : 'Możesz pisać albo kliknąć mikrofon i powiedzieć to głosem.'}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">На телефоні можна також скористатися мікрофоном на клавіатурі.</p>
      )}
    </div>
  )
}
