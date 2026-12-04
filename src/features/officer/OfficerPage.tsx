import type { ReactNode } from 'react'

/** Page frame for the officer screens that do not pad themselves (the layout has none, so they would touch the screen edges). */
export function OfficerPage({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8">{children}</div>
}
