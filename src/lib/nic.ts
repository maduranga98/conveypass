/**
 * Sri Lankan National Identity Card number. Old format: 9 digits + V or X. New format: 12 digits.
 * Duplicated on purpose in `functions/src/nic.ts` (functions deploy from their own folder). Change both, plus tests.
 */
const NIC_PATTERN = /^(\d{9}[VX]|\d{12})$/

/** Uppercase, no spaces or dashes. */
export const normaliseNic = (raw: string): string => raw.replace(/[\s-]/g, '').toUpperCase()

export const isValidNic = (raw: string): boolean => NIC_PATTERN.test(normaliseNic(raw))
