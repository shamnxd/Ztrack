import type { ReactNode } from 'react'

import { Card, CardBody } from '@/components/ui'
import { cn } from '@/lib/utils/cn'

export function StatTile({
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  tone?: 'neutral' | 'caution'
}) {
  return (
    <Card>
      <CardBody className="space-y-1">
        <p className="text-ink-subtle text-[0.75rem]">{label}</p>
        <p
          className={cn(
            'text-[1.5rem] leading-tight font-semibold tabular-nums',
            tone === 'caution' && 'text-caution-700',
          )}
          data-numeric=""
        >
          {value}
        </p>
        {hint ? <p className="text-ink-subtle text-[0.75rem]">{hint}</p> : null}
      </CardBody>
    </Card>
  )
}
