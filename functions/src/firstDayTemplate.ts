// The default "First-Day Heavy Vehicle Inspection" template (37 items from the paper form), used until a company edits its flags.
// Texts never change (they are the form); an admin only flips `critical`, `allowNA` and `requiresEvidenceOnFail`, and edits
// the location and section lists and the settings. Sinhala text is copied from the paper form: re-check it against the original.
import { DEFAULT_FIRST_DAY_SETTINGS, type FirstDaySettings } from './firstDayLogic.js'

export interface TemplateItemDef {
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

export interface FirstDayTemplate {
  tenantId: string
  type: 'first_day'
  name: string
  /** Bumped on every save; each inspection stores the version it was done under. */
  version: number
  active: boolean
  items: TemplateItemDef[]
  locations: string[]
  sections: string[]
  settings: FirstDaySettings
  /** Milliseconds. */
  updatedAt: number
  updatedBy: string | null
}

export const FIRST_DAY_TEMPLATE_NAME = 'First-Day Heavy Vehicle Inspection'
export const DEFAULT_FIRST_DAY_LOCATIONS = ['PCW', 'RCW', 'QRY', 'PPE']

export const firstDayTemplateId = (tenantId: string): string => `${tenantId}_first_day`

// [si, en, category, passAnswer, allowNA, suggestedCritical]
type Row = [string, string, string, 'Y' | 'N', boolean, boolean]
const ROWS: Row[] = [
  ['යන්ත්‍ර ක්‍රියාකරු පුහුණුව ලබා තිබේද?', 'Operator has received training', 'Operator', 'Y', false, false],
  ['සාමාන්‍ය තත්ත්වය හොඳින් තිබේද ?', 'General condition is good', 'General', 'Y', true, false],
  ['සියලුම දොරවල් සහ අගුල් වල තත්ත්වය හොඳයි', 'All doors and locks in good condition', 'Cab', 'Y', true, false],
  ['ආසනයේ තත්ත්වය', 'Seat condition', 'Cab', 'Y', true, false],
  ['ආසන බඳ පටි හා අගුල් වල තත්ත්වය', 'Seat belts and buckles condition', 'Cab', 'Y', false, true],
  ['සුක්කානම් පද්ධතියේ තත්ත්වය', 'Steering system condition', 'Controls', 'Y', false, true],
  ['පාලක පුවරුවෙහි මීටර් වල පාඨාංක හා කියවීම්', 'Dashboard gauges and readings', 'Controls', 'Y', true, false],
  ['ඩැශ් කැමරාවක් තිබේද', 'Dash camera fitted', 'Safety equipment', 'Y', true, false],
  ['GPS පද්ධතිය තිබේද', 'GPS system fitted', 'Safety equipment', 'Y', true, false],
  ['ප්‍රථමාධාර පෙට්ටිය / වාහන ත්‍රිකෝණය තිබේද', 'First-aid box / warning triangle present', 'Safety equipment', 'Y', true, false],
  ['පවර් ස්ටියරින් තෙල් මට්ටම හොඳයි', 'Power steering oil level OK', 'Controls', 'Y', true, false],
  ['එන්ජිම සාමාන්‍ය පණ ගැන්වීම හා අමුතු ශබ්ද', 'Engine starts normally, no abnormal noise', 'Engine', 'Y', true, false],
  ['ප්‍රධාන ලාම්පු ( Head / Dim )', 'Head / dim lamps', 'Lighting', 'Y', true, false],
  ['සංඥා ලාම්පු ( LHS / RHS )', 'Signal (indicator) lamps LHS/RHS', 'Lighting', 'Y', true, false],
  ['නවතා තැබීමේ ලාම්පු (LHS/RHS)', 'Parking lamps LHS/RHS', 'Lighting', 'Y', true, false],
  ['තිරිංග ලාම්පු (LHS/RHS)', 'Brake lamps LHS/RHS', 'Lighting', 'Y', true, false],
  ['තිරිංග තිබේද ?', 'Brakes present and working', 'Brakes', 'Y', false, true],
  ['හැන්ඩ් බ්‍රේක් ක්‍රියා කරයි?', 'Handbrake works', 'Brakes', 'Y', false, true],
  ['නලාව / Reverse horn', 'Horn / reverse horn', 'Signals', 'Y', true, false],
  ['අවදානම් සංඥා ක්‍රියා කරයිද (Beacon Light)', 'Hazard signals / beacon light work', 'Signals', 'Y', true, false],
  ['වින්ඩ් ස්ක්‍රීන් වල තත්ත්වය හොඳයි', 'Windscreen condition', 'Visibility', 'Y', true, false],
  ['වයිපර් වල තත්ත්වය හා (Washer pump) වතුර මට්ටම', 'Wipers, washer pump and water level', 'Visibility', 'Y', true, false],
  ['පැති කණ්නාඩි වල තත්ත්වය හොඳයි', 'Side mirrors condition', 'Visibility', 'Y', true, false],
  ['ටයර් තත්ත්වය හොඳයි', 'Tyre condition', 'Tyres', 'Y', false, true],
  ['අමතර ටයරයේ තත්ත්වය', 'Spare tyre condition', 'Tyres', 'Y', true, false],
  ['ටයර්වල වායු පීඩන තත්ත්වය හොඳයි', 'Tyre air pressure OK', 'Tyres', 'Y', false, false],
  ['අඩ කොට තිබේද ( Wheel chocks )', 'Wheel chocks present', 'Safety equipment', 'Y', true, false],
  ['බැටරි සහ අග්‍ර ( terminals ) ආවරණය කර තිබේද', 'Battery and terminals covered', 'Electrical', 'Y', true, false],
  ['විදුලි පරිපථ වල තත්ත්වය ( Fuse / Wires )', 'Electrical circuits (fuses / wiring)', 'Electrical', 'Y', true, false],
  ['ඔයිල්, ජලය හෝ වායු කාන්දු වීම් නොතිබේද?', 'No oil, water or air leaks', 'Leaks', 'Y', true, false],
  ['වාහන බඳේ තත්ත්වය / චැසිය ( Chassis )', 'Body / chassis condition', 'General', 'Y', true, false],
  ['ගිනි නිවනය තිබේද', 'Fire extinguisher present', 'Safety equipment', 'Y', false, false],
  ['ආයුධ කට්ටලය තිබේද', 'Tool kit present', 'Safety equipment', 'Y', true, false],
  ['ටිපින් යන්ත්‍රයේ පින් හොඳින් තිබේද', 'Tipping mechanism pins in good order', 'Tipper', 'Y', true, false],
  ['පුද්ගල ආරක්ෂණ උපකරණ තිබේද', 'PPE present', 'Safety equipment', 'Y', true, false],
  ['වායු සමීකරණ පද්ධතිය (A/C)', 'Air-conditioning system', 'Cab', 'Y', true, false],
  // Inverted: "Has the vehicle been modified?" Yes is the failure.
  ['වාහනයේ වෙනස්කම් කර තිබේද ( modifications )', 'Vehicle has been modified', 'General', 'N', false, false],
]

/** `i01` … `i37`: stable ids, the order of the paper form. */
export const firstDayItemId = (order: number): string => `i${String(order).padStart(2, '0')}`

/** Suggested critical flags are NOT applied: the simple rule (any miss gives a correction period) is the default; the admin may flip them. */
export const DEFAULT_FIRST_DAY_ITEMS: TemplateItemDef[] = ROWS.map(([textSi, textEn, category, passAnswer, allowNA], i) => ({
  id: firstDayItemId(i + 1),
  order: i + 1,
  textSi,
  textEn,
  category,
  passAnswer,
  allowNA,
  critical: false,
  requiresEvidenceOnFail: true,
}))

/** The items the paper form suggests as critical (brakes, steering, tyres, seat belts), for the admin's settings screen. */
export const SUGGESTED_CRITICAL_ITEM_IDS: string[] = ROWS.flatMap((r, i) => (r[5] ? [firstDayItemId(i + 1)] : []))

export function defaultFirstDayTemplate(tenantId: string, nowMs: number): FirstDayTemplate {
  return {
    tenantId,
    type: 'first_day',
    name: FIRST_DAY_TEMPLATE_NAME,
    version: 1,
    active: true,
    items: DEFAULT_FIRST_DAY_ITEMS.map((i) => ({ ...i })),
    locations: [...DEFAULT_FIRST_DAY_LOCATIONS],
    sections: [],
    settings: { ...DEFAULT_FIRST_DAY_SETTINGS },
    updatedAt: nowMs,
    updatedBy: null,
  }
}
