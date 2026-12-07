import { describe, expect, it } from 'vitest'
import { DRIVER_TEMPLATE_CSV, parseDriverCsv } from './csv'

const ok = (text: string) => {
  const r = parseDriverCsv(text)
  if (!r.ok) throw new Error(`parse failed: ${r.reason}`)
  return r.rows
}

describe('parseDriverCsv', () => {
  it('parses the template: every row valid', () => {
    const rows = ok(DRIVER_TEMPLATE_CSV)
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.value)).toBe(true)
    expect(rows[1]?.value).toEqual({ name: 'Nimal Silva', phone: '0712345678' })
  })

  it('accepts only a name column, header spellings and a BOM', () => {
    expect(ok('﻿Full Name\r\nA B').map((r) => r.value?.name)).toEqual(['A B'])
    const [r] = ok('Name,Contact Number,NIC,Licence No\nA,0771234567,901234567V,L1')
    expect(r?.value).toEqual({ name: 'A', phone: '0771234567', nicNo: '901234567V', licenseNo: 'L1' })
  })

  it('flags bad name, phone, NIC and licence per row, with line numbers', () => {
    const rows = ok('name,phone,nicNo,licenseNo\n,0771234567,,\nA,0112345678,,\nB,,12345,\nC,,,' + 'x'.repeat(31) + '\nD')
    expect(rows.map((r) => [r.line, r.value === null])).toEqual([[2, true], [3, true], [4, true], [5, true], [6, false]])
  })

  it('flags the same NIC twice in a file', () => {
    const rows = ok('name,nicNo\nA,901234567V\nB,901234567v')
    expect(rows[0]?.value).not.toBeNull()
    expect(rows[1]?.value).toBeNull()
  })

  it('rejects a file without a name column or without rows', () => {
    expect(parseDriverCsv('phone\n0771234567')).toEqual({ ok: false, reason: 'header' })
    expect(parseDriverCsv('name\n')).toEqual({ ok: false, reason: 'empty' })
    expect(parseDriverCsv('')).toEqual({ ok: false, reason: 'empty' })
  })
})
