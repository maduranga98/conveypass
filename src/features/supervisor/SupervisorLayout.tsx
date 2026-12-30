import { CalendarCheck, ClipboardCheck, ClipboardPen, Footprints, Home, LogOut, Menu, QrCode, ShieldAlert, Truck, UserRound, UserRoundPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useMatch } from 'react-router-dom'
import { BrandMark } from '@/components/BrandMark'
import { cn } from '@/lib/cn'
import { strings } from '@/lib/strings'
import { useAuth, useSession } from '@/features/auth/useAuth'
import { usePendingCount } from '@/features/passes/usePendingCount'
import { Bell } from '@/features/notifications/Bell'
import { PushOptInCard } from '@/features/notifications/PushOptInCard'
import { useAwaitingReview } from '@/features/penalties/feed'
import { useContractorList } from '@/features/shared/queries'
import { Modal } from '@/components/ui/Modal'
import { NotificationBanner } from '@/components/ui/NotificationBanner'
import { useMediaQuery } from '@/lib/useMediaQuery'

const t = strings.supervisor

const nav = [
  { to: '/supervisor', label: t.nav.home, short: t.nav.home, icon: Home, end: true },
  { to: '/supervisor/approvals', label: t.nav.approvals, short: t.nav.approvals, icon: ClipboardCheck, end: false },
  { to: '/supervisor/daily', label: t.nav.daily, short: t.nav.dailyShort, icon: CalendarCheck, end: false },
  { to: '/supervisor/assign-drivers', label: t.nav.assign, short: t.nav.assignShort, icon: UserRoundPlus, end: false },
  { to: '/supervisor/penalties', label: t.nav.penalties, short: t.nav.penalties, icon: ShieldAlert, end: false },
  { to: '/supervisor/first-day', label: strings.firstDay.nav, short: strings.firstDay.navShort, icon: ClipboardPen, end: false },
  { to: '/supervisor/visits', label: t.nav.visits, short: t.nav.visits, icon: Footprints, end: false },
  { to: '/supervisor/vehicles', label: t.nav.vehicles, short: t.nav.vehicles, icon: Truck, end: false },
  { to: '/supervisor/drivers', label: t.nav.drivers, short: t.nav.drivers, icon: Users, end: false },
  { to: '/supervisor/qr', label: t.nav.qr, short: t.nav.qrShort, icon: QrCode, end: false },
] as const

/** Phones show the daily jobs as tabs; everything else is one tap away under More, so the bar stays a single row. */
const TAB_COUNT = 4
const tabs = nav.slice(0, TAB_COUNT)
const more = nav.slice(TAB_COUNT)

const tabClass = (active: boolean) =>
  cn(
    'relative flex h-16 w-full flex-col items-center justify-center gap-1 text-xs font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
    active ? 'text-ink before:absolute before:inset-x-4 before:top-0 before:h-1 before:rounded-b-full before:bg-accent' : 'text-slate-600 hover:text-ink',
  )

const sheetItem = 'rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus'

const darkFocus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-solid'

/** Count bubble for the Approvals item: amber with red text, the app's "waiting" colour. */
function PendingBadge({ count, className, label }: { count: number | null; className?: string; label?: string }) {
  if (count === null || count === 0) return null
  return (
    <span aria-label={label ?? t.homePending(count)} className={cn('grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-bold leading-5 text-ink', className)}>
      {count >= 100 ? '99+' : count}
    </span>
  )
}

/**
 * Responsive shell. Desktop (lg): a brand red sidebar with the logo, navigation, account and sign out. Phone and
 * tablet: a red top bar and a bottom tab bar (hidden on the review screen, which has its own Approve/Reject bar).
 */
export default function SupervisorLayout() {
  const { profile, claims } = useSession()
  const { signOut } = useAuth()
  const contractors = useContractorList('supervisor')
  const { count } = usePendingCount('supervisor')
  const reviews = useAwaitingReview(claims.contractorId !== null)
  const contractorName = contractors.data?.[0]?.name ?? strings.app.name
  const reviewing = useMatch('/supervisor/approvals/:passId') !== null
  // One bell on the page (its panel and listeners are not meant to exist twice): sidebar on desktop, top bar below.
  const desktop = useMediaQuery('(min-width: 1024px)')
  const { pathname } = useLocation()
  const inMore = more.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = () => setMenuOpen(false)
  const penaltyBadge = reviews.waiting.length

  return (
    <div className="min-h-dvh bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col bg-brand text-on-solid lg:flex print:hidden">
        <div className="flex items-center gap-3 px-5 pb-4 pt-5">
          <BrandMark className="size-10 bg-surface" />
          <div className="min-w-0">
            <p className="truncate text-base font-bold tracking-tight">{strings.app.name}</p>
            <p className="truncate text-xs text-slate-300">{contractorName}</p>
          </div>
          {desktop && <Bell tone="dark" align="left" className="ml-auto" />}
        </div>
        <nav aria-label={t.mainNav} className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold',
                  darkFocus,
                  isActive ? 'bg-accent text-ink' : 'text-slate-300 hover:bg-brand-hover hover:text-on-solid',
                )
              }
            >
              <Icon aria-hidden className="size-5 shrink-0" />
              <span className="flex-1">{label}</span>
              {to === '/supervisor/approvals' && <PendingBadge count={count} className="bg-surface" />}
              {to === '/supervisor/penalties' && <PendingBadge count={reviews.waiting.length} label={strings.penalties.verify.badge(reviews.waiting.length)} className="bg-surface" />}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-1 border-t border-slate-700 p-3">
          <div className="px-3 pb-1">
            <p className="truncate text-sm font-semibold">{profile.name}</p>
            <p className="truncate text-xs text-slate-300">{t.role}</p>
          </div>
          <Link to="/settings" className={cn('flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-300 hover:bg-brand-hover hover:text-on-solid', darkFocus)}>
            <UserRound aria-hidden className="size-5" />
            {t.nav.account}
          </Link>
          <button
            type="button"
            onClick={() => void signOut()}
            className={cn('flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-300 hover:bg-brand-hover hover:text-on-solid', darkFocus)}
          >
            <LogOut aria-hidden className="size-5" />
            {strings.common.signOut}
          </button>
        </div>
      </aside>

      {/* Phone and tablet top bar */}
      <header className="sticky top-0 z-20 bg-brand text-on-solid lg:hidden print:hidden">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
          <BrandMark className="size-9 bg-surface" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold tracking-tight">{contractorName}</p>
            <p className="truncate text-xs text-slate-300">{profile.name}</p>
          </div>
          {!desktop && <Bell tone="dark" />}
        </div>
      </header>

      <div className={cn('lg:pl-64', reviewing ? 'pb-0' : 'pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0', 'print:p-0')}>
        <main className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8 print:max-w-none print:p-0">
          {/* Not while reviewing: the pass itself has to be the first thing on screen. */}
          {!reviewing && <div className="pb-4 empty:hidden print:hidden"><PushOptInCard /></div>}
          {claims.contractorId ? (
            <Outlet />
          ) : (
            <NotificationBanner tone="warning" role="alert">{t.noContractor}</NotificationBanner>
          )}
        </main>
      </div>

      {/* Phone and tablet bottom tabs */}
      {!reviewing && (
        <nav aria-label={t.mainNav} className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
          <ul className="mx-auto grid max-w-3xl grid-cols-5">
            {tabs.map(({ to, short, icon: Icon, end }) => (
              <li key={to}>
                <NavLink to={to} end={end} className={({ isActive }) => tabClass(isActive)}>
                  <span className="relative">
                    <Icon aria-hidden className="size-5" />
                    {to === '/supervisor/approvals' && <PendingBadge count={count} className="absolute -right-3.5 -top-2" />}
                  </span>
                  {short}
                </NavLink>
              </li>
            ))}
            <li>
              <button type="button" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className={tabClass(inMore)}>
                <span className="relative">
                  <Menu aria-hidden className="size-5" />
                  <PendingBadge count={penaltyBadge} label={strings.penalties.verify.badge(penaltyBadge)} className="absolute -right-3.5 -top-2" />
                </span>
                {t.nav.more}
              </button>
            </li>
          </ul>
        </nav>
      )}

      <Modal open={menuOpen && !desktop} onClose={closeMenu} title={t.nav.more} variant="sheet">
        <nav aria-label={t.nav.more}>
          <ul className="grid grid-cols-3 gap-2">
            {more.map(({ to, short, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  onClick={closeMenu}
                  className={({ isActive }) =>
                    cn('flex h-20 flex-col items-center justify-center gap-2 text-center text-xs font-semibold', sheetItem, isActive ? 'bg-accent-soft text-ink' : 'bg-slate-50 text-slate-700')
                  }
                >
                  <span className="relative">
                    <Icon aria-hidden className="size-6" />
                    {to === '/supervisor/penalties' && <PendingBadge count={penaltyBadge} label={strings.penalties.verify.badge(penaltyBadge)} className="absolute -right-3.5 -top-2" />}
                  </span>
                  {short}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-4 border-t border-slate-100 pt-2">
          <Link to="/settings" onClick={closeMenu} className={cn('flex h-12 items-center gap-3 px-2 text-sm font-semibold text-ink hover:bg-slate-50', sheetItem)}>
            <UserRound aria-hidden className="size-5" />
            <span className="min-w-0 flex-1 truncate">{t.nav.account}</span>
          </Link>
          <button type="button" onClick={() => void signOut()} className={cn('flex h-12 w-full items-center gap-3 px-2 text-sm font-semibold text-ink hover:bg-slate-50', sheetItem)}>
            <LogOut aria-hidden className="size-5" />
            {strings.common.signOut}
          </button>
        </div>
      </Modal>
    </div>
  )
}
