import { describe, expect, it } from 'vitest'
import * as fn from '../../functions/src/firstDayLogic'
import * as web from './firstDayLogic'

describe('first-day logic', () => {
  it('exports the same constants and behaves identically in the web and functions copies', () => {
    expect(Object.keys(web).sort()).toEqual(Object.keys(fn).sort())
    for (const k of ['FIRST_DAY_STATUSES', 'CORRECTION_STATUSES', 'DEFAULT_FIRST_DAY_SETTINGS', 'CORRECTION_PRESET_HOURS', 'MAX_FIRST_DAY_PHOTOS', 'FIRST_DAY_NOTE_MIN', 'FIRST_DAY_NOTE_MAX', 'DOCUMENTS_EXPIRED_LABEL'] as const) {
      expect(web[k]).toEqual(fn[k])
    }
    for (const s of fn.FIRST_DAY_STATUSES) {
      expect(web.isFinalStatus(s)).toBe(fn.isFinalStatus(s))
      expect(web.isOpenStatus(s)).toBe(fn.isOpenStatus(s))
      expect(web.isPassedStatus(s)).toBe(fn.isPassedStatus(s))
    }
  })

  it('decides gate states, correction hours and extensions identically', () => {
    const settings = [fn.DEFAULT_FIRST_DAY_SETTINGS, { ...fn.DEFAULT_FIRST_DAY_SETTINGS, requireFirstDayInspection: true, allowEntryDuringCorrection: false }]
    for (const s of settings) {
      for (const status of fn.FIRST_DAY_STATUSES) {
        for (const correctionDeadline of [null, 1000, 5000]) {
          for (const now of [500, 2000, 9000]) {
            expect(web.firstDayGate({ status, correctionDeadline }, s, now)).toEqual(fn.firstDayGate({ status, correctionDeadline }, s, now))
          }
        }
      }
      expect(web.firstDayGate(null, s, 1)).toEqual(fn.firstDayGate(null, s, 1))
      for (const h of [undefined, 0, 1, 24, 336, 337, 5000]) expect(web.correctionHoursFor(h, s)).toBe(fn.correctionHoursFor(h, s))
      const p = { submittedAt: 0, currentDeadline: 3_600_000, newDeadline: 7_200_000, nowMs: 1000 }
      expect(web.extensionOk(p, s)).toBe(fn.extensionOk(p, s))
      expect(web.extensionOk({ ...p, newDeadline: 400 * 3_600_000 }, s)).toBe(fn.extensionOk({ ...p, newDeadline: 400 * 3_600_000 }, s))
    }
  })

  it('evaluates answers identically (item 37 inverted, N/A, evidence)', () => {
    const items = [
      { id: 'a', order: 1, passAnswer: 'Y' as const, allowNA: false, critical: true, requiresEvidenceOnFail: true },
      { id: 'b', order: 2, passAnswer: 'N' as const, allowNA: true, critical: false, requiresEvidenceOnFail: true },
    ]
    const cases = [
      {},
      { a: { answer: 'Y' as const }, b: { answer: 'N' as const } },
      { a: { answer: 'N' as const }, b: { answer: 'Y' as const, note: 'modified' } },
      { a: { answer: 'NA' as const }, b: { answer: 'NA' as const } },
      { a: { answer: 'N' as const, photoPaths: ['x'] }, b: { answer: 'Y' as const } },
    ]
    for (const c of cases) expect(web.evaluateInspection(items, c)).toEqual(fn.evaluateInspection(items, c))
    expect(web.expiredDocuments({ insuranceExpiry: '2026-01-01' }, '2026-02-01')).toEqual(fn.expiredDocuments({ insuranceExpiry: '2026-01-01' }, '2026-02-01'))
  })
})
