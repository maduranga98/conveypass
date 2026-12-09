import { compressPenaltyPhoto } from '@/features/penalties/photo'
import { uploadInspectionFile } from '@/lib/storage'
import { inspectionFolder } from './model'

const stamp = (): string => Math.random().toString(36).slice(2, 8)

/** Compresses a photo and stores it in the inspection's folder; returns the path to send with the form. */
export async function uploadInspectionPhoto(tenantId: string, inspectionId: string, kind: string, file: File): Promise<string> {
  const blob = await compressPenaltyPhoto(file)
  const path = `${inspectionFolder(tenantId, inspectionId)}${kind}-${stamp()}.jpg`
  await uploadInspectionFile(path, blob)
  return path
}

/** A drawn signature (PNG). */
export async function uploadSignature(tenantId: string, inspectionId: string, who: 'inspector' | 'contractor', png: Blob): Promise<string> {
  const path = `${inspectionFolder(tenantId, inspectionId)}sig-${who}-${stamp()}.png`
  await uploadInspectionFile(path, png)
  return path
}
