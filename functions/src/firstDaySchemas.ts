import { z } from 'zod'
import { FIRST_DAY_ID_PATTERN } from './ids.js'
import {
  FIRST_DAY_LIST_ENTRY_MAX,
  FIRST_DAY_NOTE_MAX,
  MAX_CORRECTION_HOURS_LIMIT,
  MAX_FIRST_DAY_LOCATIONS,
  MAX_FIRST_DAY_PHOTOS,
  MAX_FIRST_DAY_SECTIONS,
  MAX_REMINDER_HOURS,
  MIN_CORRECTION_HOURS,
} from './firstDayLogic.js'

const recordId = z.string().trim().min(1).max(128)
const itemId = z.string().regex(/^[a-z0-9_]{2,20}$/)
const inspectionId = z.string().regex(FIRST_DAY_ID_PATTERN)
const path = z.string().min(1).max(200)
const short = (max: number) => z.string().trim().max(max).default('')

const answerSchema = z.object({
  answer: z.enum(['Y', 'N', 'NA']),
  note: z.string().trim().max(FIRST_DAY_NOTE_MAX).optional(),
  photoPaths: z.array(path).max(MAX_FIRST_DAY_PHOTOS).optional(),
})

/** The form of an inspection, as typed. Equipment number, plate, capacity source, expiries, date and contractor come from the server's own records. */
export const draftSchema = z.object({
  /** `fdi_` + 10 chars, chosen by the browser: it uploads photos to that folder first, and a retry is idempotent. */
  inspectionId,
  vehicleId: recordId,
  driverId: recordId.optional(),
  location: short(40),
  section: short(60),
  referenceNo: z.string().trim().max(30).optional(),
  capacity: short(40),
  fitnessCertNo: short(40),
  fitnessCertPhotoPath: path.optional(),
  inspectorDesignation: short(60),
  inspectorSignaturePath: path.optional(),
  contractorRepName: short(100),
  contractorRepDesignation: short(60),
  contractorRepSignaturePath: path.optional(),
  answers: z.record(itemId, answerSchema),
})
export type DraftInput = z.infer<typeof draftSchema>

export const submitSchema = draftSchema.extend({
  /** Hours to correct failed items (a preset or custom); the company default when absent; never beyond the company maximum. */
  correctionHours: z.number().int().min(MIN_CORRECTION_HOURS).max(MAX_CORRECTION_HOURS_LIMIT).optional(),
})

export const markCorrectedSchema = z.object({
  inspectionId,
  items: z
    .array(z.object({ itemId, fixNote: z.string().trim().max(FIRST_DAY_NOTE_MAX).default(''), fixPhotoPaths: z.array(path).max(MAX_FIRST_DAY_PHOTOS).default([]) }))
    .min(1)
    .max(40)
    .refine((a) => new Set(a.map((i) => i.itemId)).size === a.length),
})

export const verifyCorrectionsSchema = z.object({
  inspectionId,
  results: z
    .array(z.object({ itemId, verified: z.boolean(), note: z.string().trim().max(FIRST_DAY_NOTE_MAX).default('') }))
    .min(1)
    .max(40)
    .refine((a) => new Set(a.map((i) => i.itemId)).size === a.length),
})

export const extendDeadlineSchema = z.object({
  inspectionId,
  /** Hours added to the current deadline (or to now when it already passed). */
  hours: z.number().int().min(MIN_CORRECTION_HOURS).max(MAX_CORRECTION_HOURS_LIMIT),
  reason: z.string().trim().min(3).max(FIRST_DAY_NOTE_MAX),
})

export const reactivateVehicleSchema = z.object({ inspectionId, note: z.string().trim().min(3).max(FIRST_DAY_NOTE_MAX) })
export const deleteDraftSchema = z.object({ inspectionId })
export const cancelInspectionSchema = z.object({ inspectionId, reason: z.string().trim().min(3).max(FIRST_DAY_NOTE_MAX) })

const listEntry = z.string().trim().min(1).max(FIRST_DAY_LIST_ENTRY_MAX)

export const updateTemplateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  items: z.array(z.object({ id: itemId, critical: z.boolean(), allowNA: z.boolean(), requiresEvidenceOnFail: z.boolean() })).min(1).max(60),
  locations: z.array(listEntry).min(1).max(MAX_FIRST_DAY_LOCATIONS),
  sections: z.array(listEntry).max(MAX_FIRST_DAY_SECTIONS),
  settings: z.object({
    defaultCorrectionHours: z.number().int().min(MIN_CORRECTION_HOURS).max(MAX_CORRECTION_HOURS_LIMIT),
    maxCorrectionHours: z.number().int().min(MIN_CORRECTION_HOURS).max(MAX_CORRECTION_HOURS_LIMIT),
    allowEntryDuringCorrection: z.boolean(),
    requireFirstDayInspection: z.boolean(),
    reminderHoursBeforeDeadline: z.number().int().min(1).max(MAX_REMINDER_HOURS),
  }),
})
