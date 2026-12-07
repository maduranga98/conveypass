import Papa from 'papaparse'
import { normalisePhone } from '@/lib/credentials'
import { isValidNic, normaliseNic } from '@/lib/nic'
import { strings } from '@/lib/strings'

export const MAX_DRIVER_CSV_ROWS = 500

const e = strings.drivers.import.rowErrors

export interface DriverCsvValue {
  name: string
  /** As typed: the server normalises it. */
  phone?: string
  nicNo?: string
  licenseNo?: string
}

export interface DriverCsvRow {
  /** Spreadsheet line number (the header is line 1). */
  line: number
  raw: { name: string; phone: string; nicNo: string; licenseNo: string }
  /** Present only when the row is valid. */
  value: DriverCsvValue | null
  error: string | null
}

export type DriverCsvParseResult =
  | { ok: true; rows: DriverCsvRow[]; truncated: boolean }
  | { ok: false; reason: 'header' | 'empty' }

const stripBom = (t: string): string => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t)

/** Header spellings people actually use, after lowercasing and dropping spaces, dashes and underscores. */
const ALIASES: Record<string, 'name' | 'phone' | 'nicNo' | 'licenseNo'> = {
  name: 'name',
  fullname: 'name',
  drivername: 'name',
  phone: 'phone',
  contact: 'phone',
  contactnumber: 'phone',
  mobile: 'phone',
  nic: 'nicNo',
  nicno: 'nicNo',
  nicnumber: 'nicNo',
  licenseno: 'licenseNo',
  licenceno: 'licenseNo',
  license: 'licenseNo',
  licence: 'licenseNo',
  licensenumber: 'licenseNo',
  licencenumber: 'licenseNo',
}

/** Parses and validates a driver CSV (`name,phone,nicNo,licenseNo`) with the same rules the server applies. */
export function parseDriverCsv(text: string): DriverCsvParseResult {
  const parsed = Papa.parse<string[]>(stripBom(text), { header: false, skipEmptyLines: 'greedy' })
  const [head, ...body] = parsed.data
  if (!head) return { ok: false, reason: 'empty' }
  const columns = head.map((h) => ALIASES[h.trim().toLowerCase().replace(/[\s_-]/g, '')])
  if (!columns.includes('name')) return { ok: false, reason: 'header' }
  if (body.length === 0) return { ok: false, reason: 'empty' }

  const truncated = body.length > MAX_DRIVER_CSV_ROWS
  const seen = new Set<string>()
  const rows = body.slice(0, MAX_DRIVER_CSV_ROWS).map((cells, i): DriverCsvRow => {
    const raw = { name: '', phone: '', nicNo: '', licenseNo: '' }
    columns.forEach((field, c) => {
      if (field) raw[field] = (cells[c] ?? '').trim()
    })
    const line = i + 2
    const invalid = (error: string): DriverCsvRow => ({ line, raw, value: null, error })

    if (raw.name === '' || raw.name.length > 100) return invalid(e['invalid-name'])
    if (raw.phone !== '' && !normalisePhone(raw.phone)) return invalid(e['invalid-phone'])
    if (raw.nicNo !== '' && !isValidNic(raw.nicNo)) return invalid(e['invalid-nic'])
    if (raw.licenseNo.length > 30) return invalid(e['invalid-license'])

    // The same NIC twice in one file is almost certainly one person listed twice.
    if (raw.nicNo !== '') {
      const nic = normaliseNic(raw.nicNo)
      if (seen.has(nic)) return invalid(e.duplicateInFile)
      seen.add(nic)
    }
    return {
      line,
      raw,
      value: {
        name: raw.name,
        ...(raw.phone ? { phone: raw.phone } : {}),
        ...(raw.nicNo ? { nicNo: raw.nicNo } : {}),
        ...(raw.licenseNo ? { licenseNo: raw.licenseNo } : {}),
      },
      error: null,
    }
  })
  return { ok: true, rows, truncated }
}

export const DRIVER_CSV_COLUMNS = ['name', 'phone', 'nicNo', 'licenseNo']

/** Template body. Written by hand: the example rows never contain anything a spreadsheet could read as a formula. */
export const DRIVER_TEMPLATE_CSV = 'name,phone,nicNo,licenseNo\r\nSunil Perera,0771234567,901234567V,B1234567\r\nNimal Silva,0712345678,,\r\n'
