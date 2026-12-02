import { describe, expect, it } from 'vitest'
import * as fn from '../../functions/src/nic'
import * as web from './nic'

describe('NIC number', () => {
  const cases: [string, boolean][] = [
    ['123456789V', true],
    ['123456789x', true],
    ['199012345678', true],
    [' 1990-1234 5678 ', true],
    ['12345678V', false],
    ['1234567890123', false],
    ['12345678901', false],
    ['ABCDEFGHIJ', false],
    ['', false],
  ]

  it.each(cases)('%s -> %s', (value, ok) => {
    expect(web.isValidNic(value)).toBe(ok)
    expect(fn.isValidNic(value)).toBe(ok)
  })

  it('normalises the same way in both copies', () => {
    expect(web.normaliseNic(' 1990-1234 5678 ')).toBe('199012345678')
    expect(web.normaliseNic('123456789x')).toBe('123456789X')
    for (const [value] of cases) expect(fn.normaliseNic(value)).toBe(web.normaliseNic(value))
  })
})
