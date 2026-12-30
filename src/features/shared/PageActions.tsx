import type { ReactNode } from 'react'

/**
 * The buttons beside a list's title. On a phone: the last one (the main action) is full width on top and the others
 * share the rows below it. From `sm` up: a plain wrapping row in source order.
 */
export function PageActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full flex-wrap gap-2 max-sm:*:grow max-sm:*:last:order-first max-sm:*:last:basis-full sm:w-auto">
      {children}
    </div>
  )
}
