import type { DriverImportResult } from '@/lib/api'
import type { DriverCsvRow, DriverCsvValue } from './csv'

/** `importDrivers` creates an Auth user and a PIN per row, so each call carries at most 50; 25 keeps a call well inside its timeout. */
export const DRIVER_IMPORT_CHUNK_SIZE = 25

export interface DriverRowOutcome {
  row: DriverCsvRow
  ok: boolean
  uid?: string
  /** One-time PIN: hold it in component state only. */
  pin?: string
  /** A server row error code, or the message of a whole-chunk failure. */
  error?: string
}

/** Sends valid rows in chunks and maps every per-row result back to its CSV line. A failed chunk only fails its own rows. */
export async function importDriversInChunks(
  valid: DriverCsvRow[],
  send: (rows: DriverCsvValue[]) => Promise<DriverImportResult[]>,
  options: { chunkSize?: number; describeError?: (e: unknown) => string; onProgress?: (done: number, total: number) => void } = {},
): Promise<DriverRowOutcome[]> {
  const size = options.chunkSize ?? DRIVER_IMPORT_CHUNK_SIZE
  const outcomes: DriverRowOutcome[] = []
  for (let start = 0; start < valid.length; start += size) {
    const chunk = valid.slice(start, start + size)
    try {
      const results = await send(chunk.map((r) => r.value as DriverCsvValue))
      const byRow = new Map(results.map((r) => [r.row, r]))
      chunk.forEach((row, i) => {
        const r = byRow.get(i + 1)
        outcomes.push(
          r?.ok && r.uid && r.pin
            ? { row, ok: true, uid: r.uid, pin: r.pin }
            : { row, ok: false, error: r?.error ?? 'internal' },
        )
      })
    } catch (e) {
      const message = options.describeError?.(e) ?? 'internal'
      for (const row of chunk) outcomes.push({ row, ok: false, error: message })
    }
    options.onProgress?.(Math.min(start + size, valid.length), valid.length)
  }
  return outcomes
}
