// One list of staff modules. The menu, the pages and the server's access checks all follow it.
export type StaffRole = 'admin' | 'reception' | 'doctor' | 'nurse' | 'pharmacist' | 'staff'
export interface Module { id: string; name: string; about: string; group: string }

/** Any module can be given to anyone. Prescribing, and treating ICU patients, still need the doctor or nurse role. */
export const MODULES: Module[] = [
  { id: 'overview', name: 'Hospital overview', about: 'Arrivals, ICU beds and sales at a glance', group: 'Hospital' },
  { id: 'today', name: 'My patients today', about: 'OPD queue. Only doctors can prescribe', group: 'Hospital' },
  { id: 'register', name: 'Register and wristband', about: 'New patients, bookings, wristbands and PINs', group: 'Hospital' },
  { id: 'patients', name: 'Patients', about: 'Search and open patient details', group: 'Hospital' },
  { id: 'queue', name: 'Department queues', about: 'Who is waiting in each department', group: 'Hospital' },
  { id: 'tracking', name: 'Live tracking', about: 'Patients on the map and wrong-area alerts', group: 'Patient tracking' },
  { id: 'log', name: 'Movement log', about: 'Entry time at every area', group: 'Patient tracking' },
  { id: 'simulator', name: 'RFID simulator', about: 'Stands in for the real gateways', group: 'Patient tracking' },
  { id: 'icu', name: 'Tele-ICU', about: 'Cameras and readings. Doctors and nurses can act', group: 'Tele-ICU' },
  { id: 'orders', name: 'Orders and tokens', about: 'Pack and hand over paid medicines', group: 'Pharmacy' },
  { id: 'stock', name: 'Stock', about: 'Medicines and batches in each pharmacy', group: 'Pharmacy' },
  { id: 'transfers', name: 'Transfers', about: 'Move stock between pharmacies', group: 'Pharmacy' },
  { id: 'summary', name: 'Pharmacy summary', about: 'Sales, low stock and spending by patient', group: 'Pharmacy' },
  { id: 'users', name: 'Users and modules', about: 'Can give anyone any access', group: 'Administration' },
  { id: 'audit', name: 'Audit trail', about: 'Who did what, and when', group: 'Administration' },
]
/** What each role starts with. The first one is the page that opens after signing in. */
export const STANDARD: Record<StaffRole, string[]> = {
  admin: ['overview', 'register', 'patients', 'tracking', 'log', 'simulator', 'icu', 'stock', 'transfers', 'summary', 'users', 'audit'],
  reception: ['register', 'patients', 'queue', 'tracking', 'log'],
  doctor: ['today', 'icu', 'patients'],
  nurse: ['icu', 'queue', 'patients'],
  pharmacist: ['orders', 'stock', 'transfers'],
  staff: [],
}
export const ROLE_NAMES: Record<StaffRole, string> = { admin: 'Administrator', reception: 'Reception', doctor: 'Doctor', nurse: 'Nurse', pharmacist: 'Pharmacist', staff: 'Staff' }
/** Roles the administrator names, such as Lab technician, are stored as 'staff' with a title. */
export const roleName = (u: { role: string; title?: string | null }) => u.title || ROLE_NAMES[u.role as StaffRole]
/** Pharmacy work happens in one pharmacy, or in all of them. */
export const usesPharmacy = (ids: string[]) => ['orders', 'stock', 'transfers', 'summary'].some(m => ids.includes(m))
/** In menu order, without unknown entries. */
export const tidy = (ids: string[]) => MODULES.filter(m => ids.includes(m.id)).map(m => m.id)
export const firstModule = (role: StaffRole, ids: string[]) => STANDARD[role].find(m => ids.includes(m)) ?? ids[0]
