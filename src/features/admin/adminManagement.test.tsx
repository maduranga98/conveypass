// Company admins can create and manage other admins (never themselves, except renaming).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const users = vi.hoisted(() => ({ data: [] as unknown[] }))
vi.mock('@/lib/firebase', () => ({ db: {}, auth: {}, functions: {} }))
vi.mock('@/lib/api', () => ({ createUser: vi.fn(), updateUser: vi.fn(), resetCredential: vi.fn() }))
vi.mock('@/features/auth/useAuth', () => ({ useSession: () => ({ uid: 'adminA', claims: { role: 'admin', tenantId: 'T1' }, profile: {} }) }))
vi.mock('@/features/passes/queries', () => ({ useTenant: () => ({ data: { name: 'Acme', timezone: 'Asia/Colombo' } }) }))
vi.mock('@/features/shared/queries', () => ({
  useDriverAccounts: () => ({ data: new Map(), isPending: false, isError: false }),
  useContractorList: () => ({ data: [{ id: 'c1', name: 'Haul Co', status: 'active' }], isPending: false, isError: false }),
}))
vi.mock('./queries', () => ({
  useUsers: () => ({ isPending: false, isError: false, data: users.data, refetch: vi.fn() }),
  useContractors: () => ({ isPending: false, isError: false, data: [{ id: 'c1', name: 'Haul Co', status: 'active' }] }),
}))

import { AdminsCard } from './AdminsCard'
import { CreateUserDrawer } from './CreateUserDrawer'
import UsersPage from './UsersPage'

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

const row = (id: string, role: string, name: string, over: Record<string, unknown> = {}) => ({
  id, tenantId: 'T1', role, name, email: `${id}@x.test`, phone: null, contractorId: null, status: 'active', mustChangePassword: false, ...over,
})
const wrap = (ui: React.ReactElement) => <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>

describe('Create user form', () => {
  it('offers Admin as a role, last, with the other roles', () => {
    render(wrap(<CreateUserDrawer open onClose={vi.fn()} />))
    const select = screen.getByLabelText('Role') as HTMLSelectElement
    const options = [...select.options].map((o) => o.text)
    expect(options).toContain('Admin')
    expect(options.at(-1)).toBe('Admin')
    expect(options).toEqual(expect.arrayContaining(['Officer', 'Supervisor', 'Driver', 'Security']))
  })
})

describe('Users page', () => {
  it('other admins get edit, reset and disable; your own row has edit only', () => {
    users.data = [row('adminA', 'admin', 'Ada Admin'), row('admin2', 'admin', 'Bob Admin')]
    render(wrap(<UsersPage />))
    const rowOf = (name: string) => screen.getAllByText(name).map((el) => el.closest('tr')).find(Boolean) as HTMLElement
    expect(within(rowOf('Ada Admin')).getAllByRole('button')).toHaveLength(1)
    expect(within(rowOf('Bob Admin')).getAllByRole('button').length).toBeGreaterThanOrEqual(3)
  })
})

describe('Settings: Admins card', () => {
  it('lists admin names, emails and status', () => {
    users.data = [row('adminA', 'admin', 'Ada Admin'), row('admin2', 'admin', 'Bob Admin', { status: 'disabled' })]
    render(wrap(<AdminsCard />))
    expect(screen.getByText('Ada Admin')).toBeInTheDocument()
    expect(screen.getByText('admin2@x.test')).toBeInTheDocument()
    expect(screen.getByText('Disabled')).toBeInTheDocument()
  })
})
