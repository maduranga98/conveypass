import { useSession } from '@/features/auth/useAuth'

/** One set of feature components serves all: `admin` and `officer` see the whole tenant, `supervisor` is locked to their contractor. */
export type Scope = 'admin' | 'officer' | 'supervisor'

export const scopePath = (scope: Scope, page: 'vehicles' | 'drivers' | 'qr' | 'contractors'): string => `/${scope}/${page}`

/** Tenant and contractor come from the verified token claims, never from component props. */
export function useScope(scope: Scope) {
  const { claims } = useSession()
  return {
    tenantId: claims.tenantId,
    contractorId: scope === 'supervisor' ? claims.contractorId : null,
    /** Tenant-wide (admin and officer): picks a contractor instead of being locked to one. */
    isAdmin: scope !== 'supervisor',
    /** A supervisor whose token has no contractor cannot load anything. */
    ready: scope !== 'supervisor' || claims.contractorId !== null,
  }
}
