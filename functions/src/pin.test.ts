import { describe, expect, it } from 'vitest'
import { assertPepper, DEV_PIN_PEPPER, formatPin, generatePin, identifierKey, isTrivialPin, normalisePin, PepperMissingError, pinKey } from './pin.js'
import { TEST_PEPPER } from './test-utils.js'

describe('isTrivialPin', () => {
  it.each([
    '000000', '777777', // one digit
    '123456', '654321', '012345', '987654', '901234', '554321', // runs of 4+
    '121212', '909090', // ^(\d\d)\1{2}$
    '482482', '100100', // ^(\d{3})\1$
    '112233', '202520', '147258', // deny list
    '400007', // four of one digit in a row
    '12345', '1234567', 'abcdef', // not 6 digits
  ])('flags %s', (pin) => expect(isTrivialPin(pin)).toBe(true))

  it.each(['482917', '593028', '704139', '135724', '908172'])('accepts %s', (pin) => expect(isTrivialPin(pin)).toBe(false))
})

describe('generatePin', () => {
  it('always 6 digits and never trivial (property test over many generations)', () => {
    for (let i = 0; i < 20_000; i++) {
      const pin = generatePin()
      expect(pin).toMatch(/^\d{6}$/)
      expect(isTrivialPin(pin)).toBe(false)
    }
  })
  it('pads short numbers and skips trivial draws', () => {
    const draws = [123456, 1234, 482917]
    expect(generatePin(() => draws.shift() as number)).toBe('482917')
    expect(generatePin(() => 48291)).toBe('048291')
  })
})

describe('normalisePin / formatPin', () => {
  it('strips spaces and dashes, refuses everything else', () => {
    expect(normalisePin('482 917')).toBe('482917')
    expect(normalisePin(' 482-917 ')).toBe('482917')
    for (const bad of ['48291', '4829173', '48291736', '482 91a', '', null, 482917, '٤٨٢٩١٧', 'x'.repeat(40)]) {
      expect(normalisePin(bad)).toBeNull()
    }
  })
  it('formats as 123 456', () => expect(formatPin('482917')).toBe('482 917'))
})

describe('keys', () => {
  it('pinKey is a stable HMAC-SHA256 hex that depends on the pepper', () => {
    const a = pinKey('48291736', TEST_PEPPER)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(pinKey('48291736', TEST_PEPPER)).toBe(a)
    expect(pinKey('48291736', DEV_PIN_PEPPER)).not.toBe(a)
    expect(a).not.toContain('48291736')
  })
  it('identifier keys separate IPs from devices', () => {
    expect(identifierKey('ip', 'x', TEST_PEPPER)).not.toBe(identifierKey('dev', 'x', TEST_PEPPER))
    expect(identifierKey('ip', '10.0.0.1', TEST_PEPPER)).toMatch(/^[0-9a-f]{32}$/)
  })
  it('refuses a missing or short pepper', () => {
    expect(() => assertPepper(undefined)).toThrow(PepperMissingError)
    expect(() => assertPepper('short')).toThrow(PepperMissingError)
    expect(() => pinKey('48291736', '')).toThrow(PepperMissingError)
    expect(assertPepper(TEST_PEPPER)).toBe(TEST_PEPPER)
  })
})
