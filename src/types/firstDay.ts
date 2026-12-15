import type { Answer, CorrectionStatus, DocumentFailure, FirstDaySettings, FirstDayStatus } from '@/lib/firstDayLogic'

/** One checklist item of the template (the wording follows the paper form). */
export interface TemplateItem {
  id: string
  order: number
  textSi: string
  textEn: string
  category: string
  passAnswer: 'Y' | 'N'
  allowNA: boolean
  critical: boolean
  requiresEvidenceOnFail: boolean
}

/** What the `getFirstDayTemplate` callable returns. */
export interface FirstDayTemplate {
  tenantId: string
  name: string
  version: number
  items: TemplateItem[]
  locations: string[]
  sections: string[]
  settings: FirstDaySettings
}

export interface FirstDayAnswer {
  answer: Answer
  note?: string
  photoPaths?: string[]
}

export interface FirstDayCorrection {
  status: CorrectionStatus
  fixNote?: string
  fixPhotoPaths?: string[]
  fixedBy?: { uid: string; name: string }
  fixedAt?: number
  verifiedBy?: { uid: string; name: string }
  verifiedAt?: number
  verifyNote?: string
}

/** `firstDayInspections/{fdi_…}`: function-written, clients only read. Times are milliseconds. */
export interface FirstDayInspection {
  tenantId: string
  referenceNo: string
  inspectionDate: string
  vehicleId: string
  contractorId: string
  driverId: string | null
  equipmentNo: string
  plate: string
  location: string
  section: string
  capacity: string
  fitnessCertNo: string
  fitnessCertPhotoPath: string | null
  revenueLicenceExpiry: string | null
  insuranceExpiry: string | null
  driverLicenceNo: string | null
  driverLicenceExpiry: string | null
  answers: Record<string, FirstDayAnswer>
  failedItemIds: string[]
  corrections: Record<string, FirstDayCorrection>
  result: 'pass' | 'fail' | null
  status: FirstDayStatus
  hasCriticalFailure: boolean
  documentFailures: DocumentFailure[]
  correctionDeadline: number | null
  deadlineExtensions: { by: { uid: string; name: string }; reason: string; from: number; to: number; at: number }[]
  suspensionActive: boolean
  suspensionLiftedAt?: number
  parentInspectionId: string | null
  inspectorId: string
  inspectorName: string
  inspectorDesignation: string
  inspectorSignaturePath: string | null
  contractorRepName: string
  contractorRepDesignation: string
  contractorRepSignaturePath: string | null
  cancelReason?: string
  createdAt: number
  submittedAt: number | null
  closedAt: number | null
  updatedAt: number
}

export interface FirstDayEvent {
  type: string
  actorId: string
  payload: Record<string, unknown>
  at: number
}

/** The body of `saveInspectionDraft` / `submitInspection`. */
export interface FirstDayFormPayload {
  inspectionId: string
  vehicleId: string
  driverId?: string
  location: string
  section: string
  referenceNo?: string
  capacity: string
  fitnessCertNo: string
  fitnessCertPhotoPath?: string
  inspectorDesignation: string
  inspectorSignaturePath?: string
  contractorRepName: string
  contractorRepDesignation: string
  contractorRepSignaturePath?: string
  answers: Record<string, FirstDayAnswer>
  correctionHours?: number
}

export interface FirstDaySubmitResult {
  inspectionId: string
  referenceNo: string
  status: FirstDayStatus
  result: 'pass' | 'fail'
  failedItemIds: string[]
  correctionDeadline: number | null
  suspended: boolean
}

export interface UpdateFirstDayTemplatePayload {
  expectedVersion: number
  items: { id: string; critical: boolean; allowNA: boolean; requiresEvidenceOnFail: boolean }[]
  locations: string[]
  sections: string[]
  settings: FirstDaySettings
}
