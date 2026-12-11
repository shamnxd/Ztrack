import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'

import { cn } from '@/lib/utils/cn'

export interface FaqAccordionItem {
  readonly id: string
  readonly question: string
  readonly answer: string
}

export function FaqAccordion({ items }: { items: readonly FaqAccordionItem[] }) {
  const [openId, setOpenId] = useState<string | null>(items[0]?.id ?? null)
  const baseId = useId()

  return (
    <div className="divide-line border-line divide-y border-b bg-transparent">
      {items.map((item) => {
        const isOpen = openId === item.id
        const panelId = `${baseId}-panel-${item.id}`
        const buttonId = `${baseId}-button-${item.id}`

        return (
          <div key={item.id} className="bg-transparent">
            <h3>
              <button
                id={buttonId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenId(isOpen ? null : item.id)}
                className="group flex w-full cursor-pointer items-center justify-between gap-4 bg-transparent py-4.5 text-start"
              >
                <span className="text-ink group-hover:text-brand-700 text-[0.9375rem] font-medium transition-colors">
                  {item.question}
                </span>
                <ChevronDown
                  className={cn(
                    'text-ink-muted size-4 shrink-0 transition-transform duration-200',
                    isOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>
            </h3>
            {isOpen ? (
              <div id={panelId} role="region" aria-labelledby={buttonId} className="pb-4.5 pe-8">
                <p className="text-ink-muted text-[0.8125rem] leading-6 font-light">
                  {item.answer}
                </p>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
