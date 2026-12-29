import type { ALGApptStatus, ALGAppointment, ALGDb } from '../types/ALGTypes';
import { algGenId, algToday } from '../utils/ALGUtils';
import { algDigitsOnly, algNormalizeDigits } from '../utils/ALGSearch';
import { algIsValidDate, algIsValidTime } from '../utils/ALGValidate';

export const ALG_APPT_STATUS: { id: ALGApptStatus; label: string }[] = [
  { id: 'scheduled', label: 'Scheduled' }, { id: 'checked-in', label: 'Checked in' }, { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' }, { id: 'no-show', label: 'No show' },
];
export interface ALGApptInput { patientId: string; name: string; phone: string; date: string; time: string; purpose: string }

export function algValidateAppt(db: ALGDb, i: ALGApptInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (!i.patientId && !i.name.trim()) e.name = 'Choose a patient or type a name.';
  if (i.patientId && !db.patients.some(p => p.id === i.patientId)) e.name = 'Patient not found.';
  if (!i.date) e.date = 'Choose the date.';
  else if (!algIsValidDate(i.date)) e.date = 'Enter a real date.';
  if (!i.time) e.time = 'Enter the time.';
  else if (!algIsValidTime(i.time)) e.time = 'Enter a real time.';
  if (i.phone.trim() && (!/^[+\d][\d\s-]{6,}$/.test(algNormalizeDigits(i.phone).trim()) || algDigitsOnly(i.phone).length < 10)) e.phone = 'Enter a valid phone number (at least 10 digits).';
  return e;
}
export function algSaveAppt(db: ALGDb, i: ALGApptInput, editId?: string): ALGDb {
  const err = algValidateAppt(db, i); if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
  const p = db.patients.find(x => x.id === i.patientId);
  const prev = editId ? db.appointments.find(a => a.id === editId) : undefined;
  if (editId && !prev) throw new Error('This appointment no longer exists. It may have been deleted on another device.');
  const a: ALGAppointment = { id: prev?.id ?? algGenId('ap'), patientId: p?.id, name: p ? p.name : i.name.trim(), phone: p ? (i.phone.trim() || p.contact) : i.phone.trim(),
    date: i.date, time: i.time, purpose: i.purpose.trim(), status: prev?.status ?? 'scheduled', createdAt: prev?.createdAt ?? new Date().toISOString() };
  return { ...db, appointments: prev ? db.appointments.map(x => (x.id === a.id ? a : x)) : [...db.appointments, a] };
}
export function algSetApptStatus(db: ALGDb, id: string, status: ALGApptStatus): ALGDb {
  if (!db.appointments.some(a => a.id === id)) throw new Error('This appointment no longer exists.');
  return { ...db, appointments: db.appointments.map(a => (a.id === id ? { ...a, status } : a)) };
}
export const algDeleteAppt = (db: ALGDb, id: string): ALGDb => ({ ...db, appointments: db.appointments.filter(a => a.id !== id) });

/** Adds someone who just walked in straight to today's waiting list. */
export function algCheckInWalkIn(db: ALGDb, patientId: string, name = '', phone = ''): ALGDb {
  const now = new Date(); const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const withAppt = algSaveAppt(db, { patientId, name, phone, date: algToday(), time, purpose: 'Walk-in' });
  const added = withAppt.appointments[withAppt.appointments.length - 1];
  return algSetApptStatus(withAppt, added.id, 'checked-in');
}
export const algApptsOn = (db: ALGDb, date: string) => db.appointments.filter(a => a.date === date).sort((a, b) => a.time.localeCompare(b.time));
