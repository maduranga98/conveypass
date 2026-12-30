import { beforeEach, describe, expect, it } from 'vitest'
import {
  cancelInspection,
  deleteInspectionDraft,
  reactivateVehicle,
  enforceFirstDayDeadlines,
  extendCorrectionDeadline,
  getFirstDayTemplate,
  markItemsCorrected,
  saveInspectionDraft,
  submitInspection,
  updateFirstDayTemplate,
  verifyCorrections,
  firstDayFolder,
} from './firstDay.js'
import { evaluateInspection, firstDayGate, type TemplateItem } from './firstDayLogic.js'
import { planFirstDayChange } from './firstDayNotifications.js'
import { DEFAULT_FIRST_DAY_ITEMS, firstDayItemId } from './firstDayTemplate.js'
import { evaluateEligibility } from './checkEligibility.js'
import { admin, caller, drv1, makeWorld, rejects, sup1, sup2, type World } from './test-utils.js'
import { allPass, FD_ID, FD_ID2, FD_VEHICLE, form, makeFirstDayWorld, NOW_MS, type FirstDayWorld } from './firstday-test-utils.js'

const safe = () => caller('safe1', 'safety')
const officer = () => caller('officer', 'officer')
const I = firstDayItemId
const HOUR = 3_600_000

let w: World
let fw: FirstDayWorld
beforeEach(() => {
  w = makeWorld()
  fw = makeFirstDayWorld(w)
  w.vehicles.set(FD_VEHICLE, { tenantId: 'T1', contractorId: 'C1', plateNo: 'WP LJ-4821', plateKey: 'WPLJ4821', type: 'Tipper', assignedDriverIds: ['drv1'], status: 'active' })
})

const submit = (c = safe(), over: Record<string, unknown> = {}) => submitInspection(w.deps, fw.port, c, form(over))
const failAnswers = (...ids: string[]) => allPass(Object.fromEntries(ids.map((id) => [id, { answer: 'N', note: 'cracked' }])))

describe('evaluateInspection (the 37 items)', () => {
  const items: TemplateItem[] = DEFAULT_FIRST_DAY_ITEMS.map(({ id, order, passAnswer, allowNA, critical, requiresEvidenceOnFail }) => ({ id, order, passAnswer, allowNA, critical, requiresEvidenceOnFail }))
  it('has 37 items and item 37 is inverted', () => {
    expect(items).toHaveLength(37)
    expect(items.filter((i) => i.passAnswer === 'N').map((i) => i.id)).toEqual([I(37)])
  })
  it('all pass', () => {
    expect(evaluateInspection(items, allPass())).toEqual({ result: 'pass', failedItemIds: [], hasCriticalFailure: false, errors: [] })
  })
  it('one No fails; item 37 with Yes fails and No passes', () => {
    expect(evaluateInspection(items, failAnswers(I(4))).failedItemIds).toEqual([I(4)])
    expect(evaluateInspection(items, allPass({ [I(37)]: { answer: 'Y', note: 'bigger bucket' } })).failedItemIds).toEqual([I(37)])
    expect(evaluateInspection(items, allPass({ [I(37)]: { answer: 'N' } })).result).toBe('pass')
  })
  it('N/A is neutral where allowed and an error where not', () => {
    expect(evaluateInspection(items, allPass({ [I(2)]: { answer: 'NA' } })).result).toBe('pass')
    expect(evaluateInspection(items, allPass({ [I(1)]: { answer: 'NA' } })).errors).toEqual([{ itemId: I(1), code: 'NA_NOT_ALLOWED' }])
  })
  it('missing answers and a failure without a note or photo are errors', () => {
    const answers = allPass({ [I(3)]: { answer: 'N' } })
    delete answers[I(9)]
    expect(evaluateInspection(items, answers).errors).toEqual([
      { itemId: I(3), code: 'EVIDENCE_REQUIRED' },
      { itemId: I(9), code: 'MISSING' },
    ].sort((a, b) => a.itemId.localeCompare(b.itemId)))
    expect(evaluateInspection(items, allPass({ [I(3)]: { answer: 'N', photoPaths: ['p'] } })).errors).toEqual([])
  })
  it('flags a critical failure', () => {
    const critical = items.map((i) => (i.id === I(6) ? { ...i, critical: true } : i))
    expect(evaluateInspection(critical, failAnswers(I(6))).hasCriticalFailure).toBe(true)
    expect(evaluateInspection(critical, failAnswers(I(4))).hasCriticalFailure).toBe(false)
  })
})

describe('template', () => {
  it('stores the defaults on first read and lets only the admin edit flags', async () => {
    const t = await getFirstDayTemplate(w.deps, fw.port, safe())
    expect(t.items).toHaveLength(37)
    expect(w.firstDayTemplates.get('T1')?.version).toBe(1)
    const body = {
      expectedVersion: 1,
      items: t.items.map((i) => ({ id: i.id, critical: i.id === I(6), allowNA: i.allowNA, requiresEvidenceOnFail: true })),
      locations: ['PCW', 'RCW'],
      sections: ['Plant'],
      settings: { ...t.settings, requireFirstDayInspection: true },
    }
    await rejects(updateFirstDayTemplate(w.deps, fw.port, safe(), body), 'permission-denied')
    await expect(updateFirstDayTemplate(w.deps, fw.port, admin(), body)).resolves.toEqual({ version: 2 })
    expect(w.firstDayTemplates.get('T1')?.items.find((i) => i.id === I(6))?.critical).toBe(true)
    await rejects(updateFirstDayTemplate(w.deps, fw.port, admin(), body), 'failed-precondition', 'request-conflict')
  })
})

describe('submitInspection', () => {
  it('a clean form passes, numbers the reference and points the vehicle at it', async () => {
    const res = await submit()
    expect(res).toMatchObject({ inspectionId: FD_ID, status: 'passed', result: 'pass', failedItemIds: [], correctionDeadline: null, referenceNo: 'INS-2023-00001' })
    expect(w.vehicles.get(FD_VEHICLE)?.firstDayInspection).toMatchObject({ inspectionId: FD_ID, status: 'passed' })
    expect(w.firstDayInspections.get(FD_ID)).toMatchObject({ tenantId: 'T1', contractorId: 'C1', plate: 'WP LJ-4821', driverId: 'drv1', inspectorId: 'safe1', inspectionDate: '2023-11-15' })
    expect(w.audits.at(-1)).toMatchObject({ action: 'firstDay.submit', targetId: FD_ID })
  })

  it('a failed item gives a correction deadline instead of rejecting the vehicle', async () => {
    const res = await submit(safe(), { answers: failAnswers(I(4), I(9)), correctionHours: 72 })
    expect(res).toMatchObject({ status: 'failed_open', result: 'fail', failedItemIds: [I(4), I(9)], correctionDeadline: NOW_MS + 72 * HOUR, suspended: false })
    expect(w.vehicles.get(FD_VEHICLE)?.status).toBe('active')
    expect(w.firstDayInspections.get(FD_ID)?.corrections).toEqual({ [I(4)]: { status: 'open' }, [I(9)]: { status: 'open' } })
  })

  it('uses the company default and refuses a period beyond the maximum', async () => {
    await rejects(submit(safe(), { answers: failAnswers(I(4)), correctionHours: 337 }), 'invalid-argument', 'inspection-deadline-invalid')
    expect((await submit(safe(), { answers: failAnswers(I(4)) })).correctionDeadline).toBe(NOW_MS + 168 * HOUR)
  })

  it('the client cannot spoof status, result, failed items, contractor or date', async () => {
    const res = await submit(safe(), { answers: failAnswers(I(4)), status: 'passed', result: 'pass', failedItemIds: [], contractorId: 'C2', inspectionDate: '2020-01-01', inspectorId: 'x' })
    expect(res.status).toBe('failed_open')
    expect(w.firstDayInspections.get(FD_ID)).toMatchObject({ contractorId: 'C1', inspectionDate: '2023-11-15', inspectorId: 'safe1', failedItemIds: [I(4)] })
  })

  it('refuses an incomplete form and says which items', async () => {
    const answers = allPass()
    delete answers[I(5)]
    await expect(submit(safe(), { answers })).rejects.toMatchObject({ code: 'invalid-argument', details: { reason: 'inspection-incomplete', errorItems: `${I(5)}:MISSING` } })
    await rejects(submit(safe(), { answers: allPass({ [I(1)]: { answer: 'NA' } }) }), 'invalid-argument', 'inspection-incomplete')
    await rejects(submit(safe(), { answers: allPass({ [I(3)]: { answer: 'N' } }) }), 'invalid-argument', 'inspection-incomplete')
    expect(w.firstDayInspections.has(FD_ID)).toBe(false)
  })

  it('needs the contractor in-charge name typed', async () => {
    await rejects(submit(safe(), { contractorRepName: '' }), 'invalid-argument', 'inspection-name-required')
  })

  it('only accepts photos in the inspection folder', async () => {
    const ok = `${firstDayFolder('T1', FD_ID)}i04-1.jpg`
    for (const bad of [`tenants/T2/firstDay/${FD_ID}/x.jpg`, `${firstDayFolder('T1', FD_ID2)}x.jpg`, `${firstDayFolder('T1', FD_ID)}../x.jpg`, `${firstDayFolder('T1', FD_ID)}sub/x.jpg`]) {
      await rejects(submit(safe(), { answers: allPass({ [I(4)]: { answer: 'N', photoPaths: [bad] } }) }), 'invalid-argument', 'inspection-evidence-invalid')
    }
    await expect(submit(safe(), { answers: allPass({ [I(4)]: { answer: 'N', photoPaths: [ok] } }) })).resolves.toMatchObject({ status: 'failed_open' })
  })

  it('is idempotent: a retry returns the stored result and creates nothing twice', async () => {
    const first = await submit()
    const again = await submit()
    expect(again).toEqual(first)
    expect(fw.counters.get('T1_2023')).toBe(1)
    expect(w.audits.filter((a) => a.action === 'firstDay.submit')).toHaveLength(1)
    await rejects(submit(admin()), 'already-exists', 'request-conflict')
  })

  it('expired documents fail at once with no grace period and suspend the vehicle', async () => {
    w.vehicles.set(FD_VEHICLE, { ...(w.vehicles.get(FD_VEHICLE) as never), insuranceExpiry: '2023-11-01' })
    const res = await submit()
    expect(res).toMatchObject({ status: 'suspended_uncorrected', result: 'fail', correctionDeadline: null, suspended: true })
    expect(w.firstDayInspections.get(FD_ID)?.documentFailures).toEqual(['insurance'])
    expect(w.vehicles.get(FD_VEHICLE)).toMatchObject({ status: 'suspended', inspectionSuspension: { inspectionId: FD_ID } })
  })

  it('a document that expires today is still valid', async () => {
    w.vehicles.set(FD_VEHICLE, { ...(w.vehicles.get(FD_VEHICLE) as never), insuranceExpiry: '2023-11-15' })
    expect((await submit()).status).toBe('passed')
  })

  it('a critical item (when the company flags it) suspends at once', async () => {
    const t = await getFirstDayTemplate(w.deps, fw.port, admin())
    await updateFirstDayTemplate(w.deps, fw.port, admin(), {
      expectedVersion: 1,
      items: t.items.map((i) => ({ id: i.id, critical: i.id === I(17), allowNA: i.allowNA, requiresEvidenceOnFail: true })),
      locations: t.locations,
      sections: [],
      settings: t.settings,
    })
    expect(await submit(safe(), { answers: failAnswers(I(17)) })).toMatchObject({ status: 'suspended_uncorrected', suspended: true })
    expect(w.vehicles.get(FD_VEHICLE)?.status).toBe('suspended')
  })

  it('a vehicle an admin already suspended stays the admin\'s call', async () => {
    w.vehicles.set(FD_VEHICLE, { ...(w.vehicles.get(FD_VEHICLE) as never), status: 'suspended', insuranceExpiry: '2023-11-01' })
    await submit()
    expect(w.vehicles.get(FD_VEHICLE)?.inspectionSuspension).toBeUndefined()
    await submit(safe(), { inspectionId: FD_ID2, answers: allPass() })
    expect(w.vehicles.get(FD_VEHICLE)?.status).toBe('suspended')
  })

  it('one open inspection per vehicle', async () => {
    await submit(safe(), { answers: failAnswers(I(4)) })
    await rejects(submit(safe(), { inspectionId: FD_ID2 }), 'failed-precondition', 'inspection-open')
  })

  it('who may create: safety and admin only (a supervisor only reads); nobody else', async () => {
    await expect(submit(admin(), { inspectionId: FD_ID2 })).resolves.toMatchObject({ status: 'passed' })
    w.vehicles.set('veh_bbbbbbbbbb', { ...(w.vehicles.get(FD_VEHICLE) as never), plateNo: 'B', plateKey: 'B' })
    await rejects(submit(officer(), { vehicleId: 'veh_bbbbbbbbbb' }), 'permission-denied')
    await rejects(submit(drv1(), { vehicleId: 'veh_bbbbbbbbbb' }), 'permission-denied')
    await rejects(submit(sup2(), { vehicleId: 'veh_bbbbbbbbbb' }), 'permission-denied')
    await rejects(submit(sup1(), { vehicleId: 'veh_bbbbbbbbbb', inspectionId: 'fdi_cccccccccc' }), 'permission-denied')
    await rejects(submit(caller('safe1', 'safety', null, { tenantId: 'T2' }), { inspectionId: 'fdi_dddddddddd' }), 'permission-denied')
  })

  it('a new inspection of a suspended vehicle continues the one that suspended it and a pass lifts the suspension', async () => {
    w.vehicles.set(FD_VEHICLE, { ...(w.vehicles.get(FD_VEHICLE) as never), insuranceExpiry: '2023-11-01' })
    await submit()
    expect(w.vehicles.get(FD_VEHICLE)?.status).toBe('suspended')
    w.vehicles.set(FD_VEHICLE, { ...(w.vehicles.get(FD_VEHICLE) as never), insuranceExpiry: '2024-11-01' })
    await submit(safe(), { inspectionId: FD_ID2 })
    expect(w.firstDayInspections.get(FD_ID2)).toMatchObject({ status: 'passed', parentInspectionId: FD_ID })
    expect(w.vehicles.get(FD_VEHICLE)).toMatchObject({ status: 'active', firstDayInspection: { inspectionId: FD_ID2 } })
    expect(w.vehicles.get(FD_VEHICLE)?.inspectionSuspension).toBeUndefined()
  })
})

describe('saveInspectionDraft', () => {
  it('autosaves without a decision, keeps one reference number and never moves the vehicle', async () => {
    const a = await saveInspectionDraft(w.deps, fw.port, safe(), form({ answers: { [I(1)]: { answer: 'Y' } } }))
    const b = await saveInspectionDraft(w.deps, fw.port, safe(), form({ answers: { [I(1)]: { answer: 'Y' }, [I(2)]: { answer: 'N', note: 'x' } } }))
    expect(a.referenceNo).toBe('INS-2023-00001')
    expect(b.referenceNo).toBe(a.referenceNo)
    expect(w.firstDayInspections.get(FD_ID)).toMatchObject({ status: 'draft', result: null })
    expect(w.vehicles.get(FD_VEHICLE)?.firstDayInspection).toBeUndefined()
    expect(fw.events.filter((e) => e.type === 'draft_created')).toHaveLength(1)
  })
  it('only its author can change a draft, and a submitted inspection is no longer a draft', async () => {
    await saveInspectionDraft(w.deps, fw.port, safe(), form())
    await rejects(saveInspectionDraft(w.deps, fw.port, admin(), form()), 'already-exists', 'request-conflict')
    await submit()
    await rejects(saveInspectionDraft(w.deps, fw.port, safe(), form()), 'failed-precondition', 'inspection-not-draft')
  })
  it('the officer can submit a saved draft', async () => {
    await saveInspectionDraft(w.deps, fw.port, safe(), form({ answers: {} }))
    await expect(submit()).resolves.toMatchObject({ status: 'passed', referenceNo: 'INS-2023-00001' })
  })
})

describe('corrections', () => {
  beforeEach(async () => {
    await submit(safe(), { answers: failAnswers(I(4), I(9)), correctionHours: 72 })
  })
  const claim = (c = safe(), items = [{ itemId: I(4), fixNote: 'seat replaced' }, { itemId: I(9), fixNote: 'GPS fitted' }]) =>
    markItemsCorrected(w.deps, fw.port, c, { inspectionId: FD_ID, items })

  it('marking every failed item moves to correction_submitted; marking some keeps the clock running', async () => {
    await expect(claim(safe(), [{ itemId: I(4), fixNote: 'seat replaced' }])).resolves.toEqual({ status: 'failed_open' })
    await expect(claim(admin(), [{ itemId: I(9), fixNote: 'GPS fitted' }])).resolves.toEqual({ status: 'correction_submitted' })
    expect(w.firstDayInspections.get(FD_ID)).toMatchObject({ correctionRound: 1, corrections: { [I(4)]: { status: 'fixed_claimed' }, [I(9)]: { status: 'fixed_claimed' } } })
    expect(w.vehicles.get(FD_VEHICLE)?.firstDayInspection?.status).toBe('correction_submitted')
  })
  it('needs a note or a photo, a failed item, and the right people', async () => {
    await rejects(claim(safe(), [{ itemId: I(4), fixNote: '' }]), 'invalid-argument', 'notes-required')
    await rejects(claim(safe(), [{ itemId: I(5), fixNote: 'fixed it' }]), 'failed-precondition', 'inspection-wrong-status')
    await rejects(claim(sup1()), 'permission-denied')
    await rejects(claim(caller('off1', 'officer')), 'permission-denied')
    await rejects(claim(officer()), 'permission-denied')
  })
  it('an Officer, the Safety Officer or the admin confirm items directly, with no corrected claim first', async () => {
    await expect(verifyCorrections(w.deps, fw.port, officer(), { inspectionId: FD_ID, results: [{ itemId: I(4), verified: true }] })).resolves.toEqual({ status: 'failed_open' })
    await expect(verifyCorrections(w.deps, fw.port, admin(), { inspectionId: FD_ID, results: [{ itemId: I(9), verified: true }] })).resolves.toEqual({ status: 'passed_after_correction' })
    expect(w.vehicles.get(FD_VEHICLE)?.firstDayInspection?.status).toBe('passed_after_correction')
  })
  it('is refused after the deadline', async () => {
    w.firstDayInspections.set(FD_ID, { ...(w.firstDayInspections.get(FD_ID) as never), correctionDeadline: NOW_MS - 1 })
    await rejects(claim(), 'failed-precondition', 'inspection-deadline-passed')
  })

  describe('verification', () => {
    beforeEach(async () => {
      await claim()
    })
    const verify = (results: { itemId: string; verified: boolean; note?: string }[], c = safe()) => verifyCorrections(w.deps, fw.port, c, { inspectionId: FD_ID, results })

    it('all verified: passed_after_correction and the vehicle is cleared', async () => {
      await expect(verify([{ itemId: I(4), verified: true }, { itemId: I(9), verified: true }])).resolves.toEqual({ status: 'passed_after_correction' })
      expect(w.firstDayInspections.get(FD_ID)?.closedAt).toBe(NOW_MS)
      expect(w.vehicles.get(FD_VEHICLE)?.firstDayInspection?.status).toBe('passed_after_correction')
    })
    it('partial verification waits for the rest', async () => {
      await expect(verify([{ itemId: I(4), verified: true }])).resolves.toEqual({ status: 'correction_submitted' })
    })
    it('a failed re-check puts the inspection back on its deadline and needs a reason', async () => {
      await rejects(verify([{ itemId: I(9), verified: false }]), 'invalid-argument', 'notes-required')
      await expect(verify([{ itemId: I(4), verified: true }, { itemId: I(9), verified: false, note: 'still no signal' }])).resolves.toEqual({ status: 'failed_open' })
      expect(w.firstDayInspections.get(FD_ID)?.corrections[I(9)]).toMatchObject({ status: 'failed_again', verifyNote: 'still no signal' })
      // The contractor can claim it again.
      await expect(claim(safe(), [{ itemId: I(9), fixNote: 'antenna replaced' }])).resolves.toEqual({ status: 'correction_submitted' })
    })
    it('the supervisor and security cannot verify', async () => {
      await rejects(verify([{ itemId: I(4), verified: true }], sup1()), 'permission-denied')
      await rejects(verify([{ itemId: I(4), verified: true }], caller('sec1', 'security')), 'permission-denied')
    })
    it('a late verification is still accepted (the delay is the officer\'s)', async () => {
      w.firstDayInspections.set(FD_ID, { ...(w.firstDayInspections.get(FD_ID) as never), correctionDeadline: NOW_MS - HOUR })
      await expect(verify([{ itemId: I(4), verified: true }, { itemId: I(9), verified: true }])).resolves.toEqual({ status: 'passed_after_correction' })
    })
  })
})

describe('deleting a draft', () => {
  it('removes a draft for good; a submitted inspection cannot be deleted', async () => {
    await saveInspectionDraft(w.deps, fw.port, safe(), form())
    await rejects(deleteInspectionDraft(w.deps, fw.port, caller('sec1', 'security'), { inspectionId: FD_ID }), 'permission-denied')
    await expect(deleteInspectionDraft(w.deps, fw.port, safe(), { inspectionId: FD_ID })).resolves.toEqual({ ok: true })
    expect(w.firstDayInspections.has(FD_ID)).toBe(false)
    expect(w.audits.filter((a) => a.action === 'firstDay.deleteDraft')).toHaveLength(1)
    await rejects(deleteInspectionDraft(w.deps, fw.port, safe(), { inspectionId: FD_ID }), 'not-found')
    await submit()
    await rejects(deleteInspectionDraft(w.deps, fw.port, safe(), { inspectionId: FD_ID }), 'failed-precondition', 'inspection-wrong-status')
  })
})

describe('reactivating after an uncorrected suspension', () => {
  beforeEach(async () => {
    await submit(safe(), { answers: failAnswers(I(4)), correctionHours: 24 })
    w.firstDayInspections.set(FD_ID, { ...(w.firstDayInspections.get(FD_ID) as never), correctionDeadline: NOW_MS - 1000 })
    await enforceFirstDayDeadlines(fw.port, NOW_MS)
  })

  it('lifts only this inspection\'s suspension, with a note, for the admin or Safety Officer', async () => {
    await rejects(reactivateVehicle(w.deps, fw.port, sup1(), { inspectionId: FD_ID, note: 'Fixed on site' }), 'permission-denied')
    await rejects(reactivateVehicle(w.deps, fw.port, safe(), { inspectionId: FD_ID, note: 'x' }), 'invalid-argument')
    await expect(reactivateVehicle(w.deps, fw.port, safe(), { inspectionId: FD_ID, note: 'Fixed on site' })).resolves.toEqual({ ok: true })
    expect(w.vehicles.get(FD_VEHICLE)?.status).toBe('active')
    expect(w.vehicles.get(FD_VEHICLE)?.inspectionSuspension).toBeUndefined()
    expect(w.firstDayInspections.get(FD_ID)?.suspensionActive).toBe(false)
    await rejects(reactivateVehicle(w.deps, fw.port, admin(), { inspectionId: FD_ID, note: 'Again' }), 'failed-precondition', 'inspection-wrong-status')
  })

  it('releases a vehicle that still points at the inspection after its flags were edited by hand', async () => {
    const vehicle = w.vehicles.get(FD_VEHICLE) as NonNullable<ReturnType<typeof w.vehicles.get>>
    w.vehicles.set(FD_VEHICLE, { ...vehicle, status: 'active', inspectionSuspension: undefined })
    w.firstDayInspections.set(FD_ID, Object.assign({}, w.firstDayInspections.get(FD_ID), { suspensionActive: false }))

    await reactivateVehicle(w.deps, fw.port, admin(), { inspectionId: FD_ID, note: 'Fixed on site' })

    expect(w.vehicles.get(FD_VEHICLE)?.status).toBe('active')
    expect(w.vehicles.get(FD_VEHICLE)?.firstDayInspection).toBeUndefined()
  })
})

describe('deadline', () => {
  beforeEach(async () => {
    await submit(safe(), { answers: failAnswers(I(4)), correctionHours: 24 })
  })
  const past = (ms: number) => w.firstDayInspections.set(FD_ID, { ...(w.firstDayInspections.get(FD_ID) as never), correctionDeadline: ms })

  it('an overdue inspection suspends the vehicle once, even when the job runs twice', async () => {
    past(NOW_MS - 1000)
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS)).toMatchObject({ suspended: 1, reminded: 0 })
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS)).toMatchObject({ suspended: 0, reminded: 0 })
    expect(w.firstDayInspections.get(FD_ID)).toMatchObject({ status: 'suspended_uncorrected', suspensionActive: true, closedAt: NOW_MS })
    expect(w.vehicles.get(FD_VEHICLE)).toMatchObject({ status: 'suspended', inspectionSuspension: { inspectionId: FD_ID }, firstDayInspection: { status: 'suspended_uncorrected' } })
    expect(fw.events.filter((e) => e.type === 'auto_suspended')).toHaveLength(1)
    expect(w.audits.filter((a) => a.action === 'firstDay.autoSuspend')).toEqual([expect.objectContaining({ actorUid: 'system', actorRole: 'system', targetId: FD_ID })])
  })
  it('an extended deadline is not suspended', async () => {
    past(NOW_MS - 1000)
    await extendCorrectionDeadline(w.deps, fw.port, admin(), { inspectionId: FD_ID, hours: 24, reason: 'Parts delayed' })
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS)).toMatchObject({ suspended: 0 })
    expect(w.vehicles.get(FD_VEHICLE)?.status).toBe('active')
  })
  it('correction_submitted is never suspended', async () => {
    await markItemsCorrected(w.deps, fw.port, safe(), { inspectionId: FD_ID, items: [{ itemId: I(4), fixNote: 'replaced' }] })
    past(NOW_MS - 1000)
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS)).toMatchObject({ suspended: 0 })
    expect(w.firstDayInspections.get(FD_ID)?.status).toBe('correction_submitted')
  })
  it('a verified item that was fixed in time wins over a late job run', async () => {
    await markItemsCorrected(w.deps, fw.port, safe(), { inspectionId: FD_ID, items: [{ itemId: I(4), fixNote: 'replaced' }] })
    await verifyCorrections(w.deps, fw.port, safe(), { inspectionId: FD_ID, results: [{ itemId: I(4), verified: true }] })
    past(NOW_MS - 1000)
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS)).toMatchObject({ suspended: 0 })
    expect(w.vehicles.get(FD_VEHICLE)?.status).toBe('active')
  })
  it('reminds once inside the reminder window, again after an extension', async () => {
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS)).toMatchObject({ reminded: 1 }) // 24h deadline, 24h window
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS)).toMatchObject({ reminded: 0 })
    await extendCorrectionDeadline(w.deps, fw.port, admin(), { inspectionId: FD_ID, hours: 2, reason: 'More time' })
    expect(w.firstDayInspections.get(FD_ID)?.reminderSent).toBe(false)
    // Two hours on, the new deadline (26h out) is inside the 24h window and is reminded again.
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS + 2 * HOUR + 1)).toMatchObject({ reminded: 1 })
  })
  it('does not remind far from the deadline', async () => {
    past(NOW_MS + 100 * HOUR)
    expect(await enforceFirstDayDeadlines(fw.port, NOW_MS)).toMatchObject({ reminded: 0, suspended: 0 })
  })

  describe('extension', () => {
    const extend = (hours: number, c = admin()) => extendCorrectionDeadline(w.deps, fw.port, c, { inspectionId: FD_ID, hours, reason: 'Parts delayed' })
    it('moves the deadline from the current one, keeps a record and respects the maximum', async () => {
      await expect(extend(48)).resolves.toEqual({ correctionDeadline: NOW_MS + 72 * HOUR })
      expect(w.firstDayInspections.get(FD_ID)?.deadlineExtensions).toEqual([expect.objectContaining({ reason: 'Parts delayed', from: NOW_MS + 24 * HOUR, to: NOW_MS + 72 * HOUR, by: { uid: 'admin', name: 'Name' } })])
      await rejects(extend(300), 'invalid-argument', 'inspection-deadline-invalid')
    })
    it('is for admins only, with a reason', async () => {
      await rejects(extend(1, safe()), 'permission-denied')
      await rejects(extend(1, sup1()), 'permission-denied')
      await expect(extend(1, admin())).resolves.toBeTruthy()
      await rejects(extendCorrectionDeadline(w.deps, fw.port, admin(), { inspectionId: FD_ID, hours: 1, reason: 'x' }), 'invalid-argument')
    })
  })

  describe('cancel', () => {
    it('voids an open inspection with a reason; the vehicle then counts as not inspected', async () => {
      await rejects(cancelInspection(w.deps, fw.port, safe(), { inspectionId: FD_ID, reason: 'Wrong vehicle' }), 'permission-denied')
      await rejects(cancelInspection(w.deps, fw.port, sup1(), { inspectionId: FD_ID, reason: 'Wrong vehicle' }), 'permission-denied')
      await expect(cancelInspection(w.deps, fw.port, admin(), { inspectionId: FD_ID, reason: 'Wrong vehicle' })).resolves.toEqual({ status: 'cancelled' })
      expect(w.vehicles.get(FD_VEHICLE)?.firstDayInspection?.status).toBe('cancelled')
      await rejects(cancelInspection(w.deps, fw.port, admin(), { inspectionId: FD_ID, reason: 'Again' }), 'failed-precondition', 'inspection-wrong-status')
      expect(await enforceFirstDayDeadlines(fw.port, NOW_MS + 200 * HOUR)).toMatchObject({ suspended: 0 })
    })
  })
})

describe('eligibility (what the gate sees)', () => {
  const elig = () => evaluateEligibility(w.deps, 'T1', { vehicleId: FD_VEHICLE })
  const setTemplate = async (settings: Record<string, unknown>) => {
    const t = await getFirstDayTemplate(w.deps, fw.port, admin())
    w.firstDayTemplates.set('T1', { ...t, settings: { ...t.settings, ...settings } })
  }
  it('no inspection: fine by default, NOT_INSPECTED when the company requires one', async () => {
    expect((await elig()).firstDay).toMatchObject({ state: 'ok', allowed: true })
    await setTemplate({ requireFirstDayInspection: true })
    expect((await elig()).firstDay).toEqual({ state: 'not_inspected', allowed: false, message: 'First-day inspection required', deadline: null })
  })
  it('passed and passed_after_correction are OK', async () => {
    await submit()
    expect((await elig()).firstDay?.state).toBe('ok')
  })
  it('open issues within the deadline: a conditional entry, or blocked when the company says so', async () => {
    await submit(safe(), { answers: failAnswers(I(4)), correctionHours: 24 })
    expect((await elig()).firstDay).toMatchObject({ state: 'conditional', allowed: true, deadline: NOW_MS + 24 * HOUR })
    await setTemplate({ allowEntryDuringCorrection: false })
    const blocked = await elig()
    expect(blocked.firstDay).toMatchObject({ state: 'blocked', allowed: false })
    expect(blocked.eligible).toBe(false)
  })
  it('a suspension is blocked', async () => {
    w.vehicles.set(FD_VEHICLE, { ...(w.vehicles.get(FD_VEHICLE) as never), insuranceExpiry: '2023-11-01' })
    await submit()
    expect((await elig()).firstDay).toMatchObject({ state: 'suspended', allowed: false, message: 'Suspended: uncorrected inspection issues' })
  })
  it('a cancelled or draft inspection does not count', () => {
    for (const status of ['cancelled', 'draft'] as const) {
      expect(firstDayGate({ status, correctionDeadline: null }, { defaultCorrectionHours: 1, maxCorrectionHours: 2, allowEntryDuringCorrection: true, requireFirstDayInspection: true, reminderHoursBeforeDeadline: 1 }, 0).state).toBe('not_inspected')
    }
  })
  it('asks about a vehicle only', async () => {
    expect((await evaluateEligibility(w.deps, 'T1', { driverId: 'drv1' })).firstDay).toBeNull()
  })
})

describe('notifications (who is told)', () => {
  const label = (id: string) => DEFAULT_FIRST_DAY_ITEMS.find((i) => i.id === id)?.textEn ?? id
  const after = () => w.firstDayInspections.get(FD_ID) as NonNullable<ReturnType<typeof w.firstDayInspections.get>>
  const plan = (before: ReturnType<typeof after> | null, a = after()) => planFirstDayChange(FD_ID, before, a, label, 'Asia/Colombo')

  it('a failed inspection tells the contractor\'s supervisors and the driver, with items and deadline', async () => {
    await submit(safe(), { answers: failAnswers(I(4), I(9), I(10), I(11)), correctionHours: 24 })
    const [n] = plan(null)
    expect(n).toMatchObject({ type: 'inspection_failed', event: 'firstDayFailed', attempt: 0, to: [{ kind: 'supervisors', contractorId: 'C1' }, { kind: 'user', uid: 'drv1' }] })
    expect(n?.text.title).toBe('Vehicle WP LJ-4821 has an error')
    expect(n?.text.body).toBe('4 items failed (Seat condition, GPS system fitted, First-aid box / warning triangle present). Correction due 2023-11-16 03:43.')
    expect(n?.link('supervisor')).toBe(`/supervisor/first-day/${FD_ID}`)
  })
  it('a clean pass and a draft tell nobody', async () => {
    await submit()
    expect(plan(null)).toEqual([])
    expect(plan(null, { ...after(), status: 'draft' })).toEqual([])
  })
  it('suspensions, corrections, clearance and reminders', async () => {
    await submit(safe(), { answers: failAnswers(I(4)), correctionHours: 24 })
    const open = after()
    expect(plan(open, { ...open, status: 'suspended_uncorrected' }).map((n) => n.type)).toEqual(['inspection_auto_suspended'])
    expect(plan(open, { ...open, status: 'suspended_uncorrected' })[0]?.to.map((t) => t.kind)).toEqual(['supervisors', 'safety', 'admins', 'user'])
    const claimed = { ...open, status: 'correction_submitted' as const, correctionRound: 1 }
    expect(plan(open, claimed)).toMatchObject([{ type: 'inspection_correction_submitted', attempt: 1, to: [{ kind: 'user', uid: 'safe1', role: 'safety' }] }])
    expect(plan(claimed, { ...claimed, status: 'passed_after_correction' }).map((n) => n.type)).toEqual(['inspection_passed_after_correction'])
    expect(plan(open, { ...open, reminderSent: true }).map((n) => n.type)).toEqual(['inspection_reminder'])
    // An extension, or the reminder flag being reset, says nothing.
    expect(plan({ ...open, reminderSent: true }, { ...open, reminderSent: false })).toEqual([])
  })
  it('an immediate suspension is announced as such', async () => {
    w.vehicles.set(FD_VEHICLE, { ...(w.vehicles.get(FD_VEHICLE) as never), registrationExpiry: '2023-01-01' })
    await submit()
    const [n] = plan(null)
    expect(n).toMatchObject({ type: 'inspection_critical_failure' })
    expect(n?.text.body).toContain('Documents expired (Revenue licence)')
  })
})
