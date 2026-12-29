import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ALGDb, ALGMigrationReport } from '../types/ALGTypes';
import ALGIcon from '../components/ALGIcons';
import ALGDonutChart from '../components/ALGDonutChart';
import ALGMonthChart from '../components/ALGMonthChart';
import {
  ALG_WIDGETS, ALG_YEAR_WIDGETS, algApptSlices, algDashStats, algFollowupSlices, algFollowupsDue, algGenderSlices, algInventorySlices,
  algLoadDashboardShown, algLocalStorage, algMonthlyCollected, algMonthlyExpenses, algMonthlyNewPatients, algPaymentSlices,
  algRecentPatients, algSaveDashboardShown, algSaveNote, algToggleShown, algTodayAppts, algTodayVisits, algWaiting, algWeeklyCollection, algYears, ALG_MONTHS,
  type ALGFollowupDue,
} from '../services/ALGDashboardService';
import { ALG_APPT_STATUS, algCheckInWalkIn, algSetApptStatus } from '../services/ALGAppointmentService';
import { algDailySummary } from '../services/ALGReportService';
import { algCompleteFollowup, algPatientMatchesQuery } from '../services/ALGPatientService';
import { algFollowupReminderMessage, algWaMeLink } from '../services/ALGWhatsApp';
import { algMoney, algToday } from '../utils/ALGUtils';
import type { ALGPageId } from '../components/ALGLayout';
import { algToast } from '../components/ALGLayout';
const algFmtDate = (iso?: string) => { if (!iso) return '—'; const d = new Date(`${iso}T12:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
import { algUndoOf } from '../utils/ALGUndo';
import { useDirtyForm } from '../utils/ALGBusyGuard';
import { algRegisterSystemBackCloser } from '../utils/ALGSystemBack';
import '../styles/ALGDashboard.css';

interface Props { db: ALGDb; onChange: (d: ALGDb) => void; migration?: ALGMigrationReport; onOpenPatient: (id: string) => void; onStartVisit: (patientId: string) => void; onNavigate: (p: ALGPageId) => void }

function Widget({ title, action, children, wide, id, className }: { title: string; icon?: string; action?: ReactNode; children: ReactNode; wide?: boolean; id?: string; className?: string }) {
  return (
    <section className={`${wide ? 'alg-w alg-w-wide' : 'alg-w'}${className ? ` ${className}` : ''}`} id={id}>
      <header><h2>{title}</h2>{action}</header>
      <div className="alg-w-body">{children}</div>
    </section>
  );
}

/* Lists never dump in full (v2.2.52): first few rows, then See more. */
function SeeMore({ total, shown, onMore, onLess }: { total: number; shown: number; onMore: () => void; onLess: () => void }) {
  if (total <= 5) return null;
  return (
    <div className="alg-seemore">
      <span className="alg-hint">Showing {Math.min(shown, total)} of {total}</span>
      {shown < total
        ? <button className="alg-link" onClick={onMore}>See more</button>
        : <button className="alg-link" onClick={onLess}>Show less</button>}
    </div>
  );
}
function useSeeMore(total: number, step = 5) {
  const [count, setCount] = useState(step);
  useEffect(() => { setCount(step); }, [total, step]);
  return { count, more: () => setCount(c => c + step), less: () => setCount(step) };
}

/* KPI number count-up (Motion Dev pattern, CSS/JS only). Respects
   prefers-reduced-motion: the final value shows immediately. */
function KpiValue({ value, money }: { value: number; money?: boolean }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(value); return; }
    let raf = 0; const start = performance.now(); const dur = 650;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur);
      setShown(Math.round(value * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <b>{money ? algMoney(shown) : shown.toLocaleString('en-US')}</b>;
}
const pill = (s: string) => <span className={`alg-pill alg-st-${s}`}>{ALG_APPT_STATUS.find(x => x.id === s)?.label ?? s}</span>;


/* Live-audit Area A: the Customize checklist is grouped, with a plain
   explanation under each feature so it is clear what ticking it adds. */
const CUSTOM_GROUPS: { label: string; items: [string, string][] }[] = [
  { label: 'Today at the clinic', items: [
    ['appointments', 'Appointments booked for today, with check-in.'],
    ['waiting', 'Patients waiting now, plus adding a walk-in.'],
    ['today', 'Visits already recorded today.'],
    ['dailySummary', 'Money billed, collected and still unpaid today.'],
    ['notes', 'A short reminder note you can edit.'],
  ] },
  { label: 'Patients and follow-ups', items: [
    ['followupList', 'Patients whose follow-up is due, with WhatsApp reminders.'],
    ['newpatients', 'The most recently added patients.'],
    ['followups', 'A chart of follow-ups done, pending and overdue.'],
    ['gender', 'A chart of patients by gender.'],
  ] },
  { label: 'Money and stock', items: [
    ['collection', 'Money collected each day this week.'],
    ['lowStock', 'A card counting items that need reordering.'],
    ['payments', 'A chart of visits paid, part-paid and unpaid.'],
    ['inventory', 'A chart of stock levels.'],
    ['cashflow', 'Money collected month by month.'],
    ['expenses', 'Expenses month by month, with the net for the year.'],
  ] },
  { label: 'Charts and trends', items: [
    ['apptOverview', 'A chart of appointment outcomes this year.'],
    ['growth', 'New patients added month by month.'],
  ] },
];

export default function ALGDashboard({ db, onChange, migration, onOpenPatient, onStartVisit, onNavigate }: Props) {
  const today = algToday(); const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [custom, setCustom] = useState(false);
  const customRef = useRef<HTMLDivElement>(null);
  // A19: Customize closes on Escape, outside tap and hardware back.
  useEffect(() => {
    if (!custom) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCustom(false); };
    const onDown = (e: MouseEvent) => {
      if (customRef.current && !customRef.current.contains(e.target as Node)) setCustom(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    const unregister = algRegisterSystemBackCloser(50, () => { setCustom(false); return true; });
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); unregister(); };
  }, [custom]);
  /* v2.2.52: simple dashboard by default. The checklist stores which
     features are shown, per device; everything else stays hidden. */
  const [shown, setShown] = useState<string[]>(() => algLoadDashboardShown(algLocalStorage()));
  const show = (id: string) => shown.includes(id);
  const toggleWidget = (id: string) => setShown(s => { const next = algToggleShown(s, id); algSaveDashboardShown(algLocalStorage(), next); return next; });
  const goFollowups = () => {
    setShown(s => { if (s.includes('followupList')) return s; const next = [...s, 'followupList']; algSaveDashboardShown(algLocalStorage(), next); return next; });
    window.setTimeout(() => document.getElementById('alg-followups-widget')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  };
  /* Menus ask for Follow-ups through this event (and a short-lived
     timestamp when the dashboard had to mount first). */
  useEffect(() => {
    const open = () => goFollowups();
    window.addEventListener('alg-open-followups', open);
    try {
      const at = Number(sessionStorage.getItem('algOpenFollowupsAt') ?? 0);
      if (at && Date.now() - at < 5000) { sessionStorage.removeItem('algOpenFollowupsAt'); goFollowups(); }
    } catch { /* private mode */ }
    return () => window.removeEventListener('alg-open-followups', open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => algDashStats(db, today), [db, today]);
  const visitsToday = useMemo(() => algTodayVisits(db, today), [db, today]);
  const appts = useMemo(() => algTodayAppts(db, today), [db, today]);
  const waiting = useMemo(() => algWaiting(db, today), [db, today]);
  const followups = useMemo(() => algFollowupsDue(db, today), [db, today]);
  const summaryToday = useMemo(() => algDailySummary(db, today), [db, today]);
  const week = useMemo(() => algWeeklyCollection(db, today), [db, today]);
  const years = useMemo(() => algYears(db, thisYear), [db, thisYear]);
  const growth = useMemo(() => algMonthlyNewPatients(db, year), [db, year]);
  const cash = useMemo(() => algMonthlyCollected(db, year), [db, year]);
  const spend = useMemo(() => algMonthlyExpenses(db, year), [db, year]);
  const recent = useMemo(() => algRecentPatients(db), [db]);

  const apptList = useSeeMore(appts.length);
  const visitList = useSeeMore(visitsToday.length);
  const waitList = useSeeMore(waiting.length);
  const recentList = useSeeMore(recent.length);

  const cards: [string, number, string, () => void, boolean?][] = [
    ['patients', stats.patients, 'Total patients', () => onNavigate('patients')],
    ['visits', stats.visits, 'Patient visits', () => onNavigate('register')],
    ['clock', stats.followUpsDue, 'Follow-ups due', goFollowups],
    ['finance', stats.receivables, 'Amount receivable', () => onNavigate('finance'), true],
    ...(show('lowStock') ? [['inventory', stats.lowStock, 'New items required', () => onNavigate('inventory')] as [string, number, string, () => void]] : []),
  ];
  const dateLine = new Date(`${today}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const yearNeeded = ALG_YEAR_WIDGETS.some(id => show(id));

  return (
    <section>
      <div className="alg-dash-head">
        <div>
          <h1>Dashboard</h1>
          <p className="alg-page-sub">{dateLine} · {appts.length} appointment{appts.length === 1 ? '' : 's'} today</p>
          <div className="alg-gold-rule" aria-hidden="true" />
        </div>
        <div className="alg-dash-tools">
          {yearNeeded && (
            <label>Year <select value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y}>{y}</option>)}</select></label>)}
          <button className="alg-btn alg-sm alg-ghost" onClick={() => setCustom(!custom)} aria-expanded={custom}>{custom ? 'Done' : 'Customize'}</button>
          <button className="alg-btn" onClick={() => onNavigate('newvisit')}>+ New visit</button>
        </div>
      </div>
      {migration && (<p className={migration.ok ? 'alg-ok' : 'alg-bad'}>{migration.ok
        ? `Your previous clinic data was copied into this version. ${migration.after.patients} patients, ${migration.after.prescriptions} prescriptions and all money totals matched.`
        : `Migration check failed: ${migration.problems.join('; ')}. Your old data is untouched.`}</p>)}
      {custom && (
        <div className="alg-card alg-custom" ref={customRef}>
          <div className="alg-custom-head">
            <b>Show on dashboard</b>
            <span className="alg-hint">Tick a feature to add it. Untick to hide it. Saved on this device.</span>
          </div>
          <div className="alg-custom-groups">
            {CUSTOM_GROUPS.map(g => (
              <div key={g.label} className="alg-custom-group">
                <h3>{g.label}</h3>
                <div className="alg-custom-list">
                  {g.items.map(([id, why]) => {
                    const w = ALG_WIDGETS.find(x => x.id === id);
                    if (!w) return null;
                    return (
                      <label key={id}>
                        <input type="checkbox" checked={show(id)} onChange={() => toggleWidget(id)} />
                        <span><b>{w.label}</b><small>{why}</small></span>
                      </label>);
                  })}
                </div>
              </div>))}
          </div>
        </div>)}

      <div className={`alg-kpis${cards.length > 4 ? ' alg-kpis-5' : ''}`}>
        {cards.map(([icon, v, label, go, money]) => (
          <button key={label} className={money ? 'alg-kpi alg-kpi-money' : 'alg-kpi'} onClick={go}
            aria-label={`${label}: ${money ? algMoney(v) : v.toLocaleString('en-US')}`}>
            <span className="alg-kpi-chip" aria-hidden="true"><ALGIcon name={icon} size={20} /></span>
            <span aria-hidden="true"><KpiValue value={v} money={money} /></span>
            <span className="alg-kpi-label" aria-hidden="true">{label}</span>
          </button>))}
      </div>

      <div className="alg-widgets">
        {show('appointments') && (
          <Widget title="Today's appointments" className="alg-w-appts" action={<button className="alg-pillbtn" onClick={() => onNavigate('appointments')}>Open calendar</button>}>
            {appts.length === 0 ? <p className="alg-empty">You don't have any appointment today.</p> : (
              <>
                <table className="alg-mini-t alg-cardrows"><thead><tr><th>Time</th><th>Patient</th><th>Purpose</th><th>Status</th><th /></tr></thead>
                  <tbody>{appts.slice(0, apptList.count).map(a => (
                    <tr key={a.id}><td data-label="Time" className="alg-cell-strong">{a.time}</td><td data-label="Patient"><b>{a.name}</b></td><td data-label="Purpose" className="alg-cell-soft">{a.purpose || '—'}</td><td data-label="Status">{pill(a.status)}</td>
                      <td className="alg-nowrap alg-cell-act">
                        {a.status === 'scheduled' && <button className="alg-link" onClick={() => { const before = db; const after = algSetApptStatus(db, a.id, 'checked-in'); onChange(after); algToast(`${a.name} checked in.`, 'Undo', algUndoOf(before, after, onChange)); }}>Check in</button>}
                        {a.patientId && (a.status === 'scheduled' || a.status === 'checked-in') && <button className="alg-btn alg-btn-teal alg-sm" onClick={() => onStartVisit(a.patientId!)}>Start visit</button>}</td></tr>))}</tbody></table>
                <SeeMore total={appts.length} shown={apptList.count} onMore={apptList.more} onLess={apptList.less} />
              </>)}
          </Widget>)}

        {show('collection') && <CollectionWidget week={week} />}

        {show('notes') && <NotesWidget db={db} onChange={onChange} />}

        {show('waiting') && (
          <Widget title="Patient waiting list" action={<span className="alg-hint">Waiting: {waiting.length}</span>}>
            <WalkIn db={db} onChange={onChange} />
            {waiting.length === 0 ? <div className="alg-queue-empty"><b>No queue found</b><p>Nobody is waiting right now.</p></div> : (
              <>
                <ol className="alg-queue">{waiting.slice(0, waitList.count).map(a => (
                  <li key={a.id}><span>{a.name}<small>{a.purpose}</small></span>
                    <span className="alg-nowrap">{a.patientId && <button className="alg-link" onClick={() => onStartVisit(a.patientId!)}>Start visit</button>}
                      <button className="alg-link" onClick={() => { const before = db; const after = algSetApptStatus(db, a.id, 'completed'); onChange(after); algToast(`${a.name} marked done.`, 'Undo', algUndoOf(before, after, onChange)); }}>Done</button></span></li>))}</ol>
                <SeeMore total={waiting.length} shown={waitList.count} onMore={waitList.more} onLess={waitList.less} />
              </>)}
          </Widget>)}

        {show('today') && (
          <Widget title="Today's visits" action={<button className="alg-pillbtn" onClick={() => onNavigate('register')}>Full register</button>}>
            {visitsToday.length === 0 ? <p className="alg-empty">No visits recorded today.</p> : (
              <>
                <table className="alg-mini-t alg-cardrows"><thead><tr><th>Patient</th><th>Rx</th><th>Billed</th><th>Due</th></tr></thead>
                  <tbody>{visitsToday.slice(0, visitList.count).map(r => (
                    <tr key={r.visitId} className="alg-click" onClick={() => onOpenPatient(r.patientId)}><td data-label="Patient">{r.patientName}</td><td data-label="Rx">{r.rxNumber}</td><td data-label="Billed">{algMoney(r.billed)}</td>
                      <td data-label="Due" className={r.due > 0 ? 'alg-bad' : ''}>{r.due > 0 ? algMoney(r.due) : '—'}</td></tr>))}</tbody></table>
                <SeeMore total={visitsToday.length} shown={visitList.count} onMore={visitList.more} onLess={visitList.less} />
              </>)}
          </Widget>)}

        {show('followupList') && (
          <Widget title="Follow-ups due" wide id="alg-followups-widget">
            <FollowupList db={db} groups={followups} onChange={onChange} onOpenPatient={onOpenPatient} />
          </Widget>)}

        {show('dailySummary') && (
          <Widget title="Today's summary" action={<button className="alg-pillbtn" onClick={() => onNavigate('finance')}>Full report</button>}>
            <div className="alg-cards alg-summary-strip">
              <div><span>Patients seen</span><b>{summaryToday.patients}</b></div>
              <div><span>Visits</span><b>{summaryToday.visits}</b></div>
              <div><span>Billed</span><b>{algMoney(summaryToday.billed)}</b></div>
              <div><span>Collected</span><b>{algMoney(summaryToday.collected)}</b><small>payments received today</small></div>
              <div><span>Paid for today's visits</span><b>{algMoney(summaryToday.paidForVisits)}</b><small>payments for today's visits</small></div>
              <div><span>Outstanding</span><b>{algMoney(summaryToday.outstanding)}</b><small>unpaid from today's visits</small></div>
              <div><span>Discounts given</span><b>{algMoney(summaryToday.discounts)}</b><small>on today's visits</small></div>
              <div><span>Fees waived</span><b>{algMoney(summaryToday.waived)}</b><small>on today's visits</small></div>
            </div>
            {summaryToday.topMedicines.length > 0 && (
              <p className="alg-hint">Most used today: {summaryToday.topMedicines.slice(0, 3).map(m => `${m.name} (${m.count}x)`).join(', ')}</p>)}
          </Widget>)}

        {show('newpatients') && (
          <Widget title="New patient list" action={<button className="alg-pillbtn" onClick={() => onNavigate('patients')}>All patients</button>}>
            {recent.length === 0 ? <p className="alg-empty">No new patient added.</p> : (
              <>
                <table className="alg-mini-t"><thead><tr><th>Name</th><th>Phone</th><th>Date</th></tr></thead>
                  <tbody>{recent.slice(0, recentList.count).map(({ p, date }) => <tr key={p.id} className="alg-click" onClick={() => onOpenPatient(p.id)}><td>{p.name}</td><td>{p.contact || '—'}</td><td>{date}</td></tr>)}</tbody></table>
                <SeeMore total={recent.length} shown={recentList.count} onMore={recentList.more} onLess={recentList.less} />
              </>)}
          </Widget>)}

        {show('payments') && <Widget title={`Payment status ${year}`}><ALGDonutChart slices={algPaymentSlices(db, year)} center="Visits" ariaLabel="Payment status of visits" /></Widget>}
        {show('followups') && <Widget title="Follow-up overview"><ALGDonutChart slices={algFollowupSlices(db, today)} center="Follow-ups" ariaLabel="Follow-up status" /></Widget>}
        {show('apptOverview') && <Widget title={`Appointment overview ${year}`} action={<button className="alg-pillbtn" onClick={() => onNavigate('appointments')}>Open</button>}><ALGDonutChart slices={algApptSlices(db, year)} center="Appointments" ariaLabel="Appointment status" /></Widget>}
        {show('gender') && <Widget title="Patients by gender"><ALGDonutChart slices={algGenderSlices(db)} center="Patients" ariaLabel="Patients by gender" /></Widget>}
        {show('inventory') && <Widget title="Inventory overview" action={<button className="alg-pillbtn" onClick={() => onNavigate('inventory')}>Open inventory</button>}><ALGDonutChart slices={algInventorySlices(db)} center="Items" ariaLabel="Inventory stock levels" /></Widget>}
        {show('growth') && <Widget title={`Patient growth chart ${year}`}><ALGMonthChart values={growth} kind="line" color="var(--alg-c-forest)" ariaLabel="New patients per month" /></Widget>}
        {show('cashflow') && (
          <Widget title={`Cash flow chart ${year}`} action={<button className="alg-pillbtn" onClick={() => onNavigate('finance')}>Full report</button>}>
            <ALGMonthChart values={cash} kind="bar" color="var(--alg-c-green)" unit="Rs " ariaLabel="Money collected per month" /><MonthList values={cash} /></Widget>)}
        {show('expenses') && (
          <Widget title={`Expense chart ${year}`} action={<button className="alg-pillbtn" onClick={() => onNavigate('expenses')}>Full report</button>}>
            <ALGMonthChart values={spend} kind="bar" color="var(--alg-c-red)" unit="Rs " ariaLabel="Expenses per month" /><MonthList values={spend} />
            <p className="alg-hint">Net for {year}: <b>{algMoney(cash.reduce((a, b) => a + b, 0) - spend.reduce((a, b) => a + b, 0))}</b> (collected minus expenses)</p></Widget>)}
      </div>
    </section>
  );
}

function CollectionWidget({ week }: { week: ReturnType<typeof algWeeklyCollection> }) {
  /* Only days that have arrived are drawn: no future grey bars. */
  const days = week.days.slice(0, week.elapsedDays);
  const max = Math.max(...days.map(d => d.amount), 1);
  return (
    <Widget title="Collection this week">
      <div className="alg-weekbars" role="img" aria-label={`Collected ${algMoney(week.total)} so far this week`}>
        {days.map(d => (
          <div key={d.date} className="alg-weekbar" title={`${d.date}: ${algMoney(d.amount)}`}>
            <small className="alg-weekbar-amt">{d.amount > 0 ? algMoney(d.amount).replace('Rs ', '') : ''}</small>
            <span className={`alg-weekbar-fill${d.amount === max && d.amount > 0 && !d.isToday ? ' is-max' : ''}${d.isToday ? ' is-today' : ''}`}
              style={{ height: `${Math.max(6, Math.round((d.amount / max) * 100))}%` }} />
            <small>{d.label}</small>
          </div>))}
      </div>
      <p className="alg-hint alg-week-total">{algMoney(week.total)} collected
        {week.changePct !== null && <> · {Math.abs(week.changePct)}% {week.changePct >= 0 ? 'more' : 'less'} than the same days last week</>}</p>
    </Widget>
  );
}

function FollowupList({ db, groups, onChange, onOpenPatient }: { db: ALGDb; groups: ReturnType<typeof algFollowupsDue>; onChange: (d: ALGDb) => void; onOpenPatient: (id: string) => void }) {
  const total = groups.overdue.length + groups.today.length + groups.upcoming.length;
  if (total === 0) return <p className="alg-empty">No follow-ups due.</p>;
  return (
    <div>
      <FollowupSection title="Overdue" list={groups.overdue} db={db} onChange={onChange} onOpenPatient={onOpenPatient} />
      <FollowupSection title="Today" list={groups.today} db={db} onChange={onChange} onOpenPatient={onOpenPatient} />
      <FollowupSection title="Upcoming (next 7 days)" list={groups.upcoming} db={db} onChange={onChange} onOpenPatient={onOpenPatient} />
      <p className="alg-hint">Nothing is sent automatically — tap WhatsApp to open the reminder, then send it yourself.</p>
    </div>
  );
}

function FollowupSection({ title, list, db, onChange, onOpenPatient }: { title: string; list: ALGFollowupDue[]; db: ALGDb; onChange: (d: ALGDb) => void; onOpenPatient: (id: string) => void }) {
  const see = useSeeMore(list.length);
  if (list.length === 0) return null;
  return (
    <>
      <h3 className={title === 'Overdue' ? 'alg-sub alg-overdue-title' : 'alg-sub'}>{title} ({list.length})</h3>
      <table className="alg-mini-t alg-cardrows alg-record-table"><thead><tr><th>Patient</th><th>Follow-up</th><th>From visit</th><th /></tr></thead>
        <tbody>{list.slice(0, see.count).map(r => {
          const wa = algWaMeLink(r.contact, algFollowupReminderMessage(r.patientName, r.followup));
          return (
            <tr key={r.rxId} className={title === 'Overdue' ? 'alg-followup-overdue' : undefined}><td data-label="Patient"><button className="alg-link" onClick={() => onOpenPatient(r.patientId)}>{r.patientCode} · {r.patientName}</button>{title === 'Overdue' && <span className="alg-overdue-badge">Overdue</span>}</td>
              <td data-label="Follow-up" className={title === 'Overdue' ? 'alg-bad' : ''}>{algFmtDate(r.followup)}</td>
              <td data-label="From visit">{algFmtDate(r.visitDate)} · {r.rxNumber}</td>
              <td className="alg-nowrap">
                {wa ? <a className="alg-link" href={wa} target="_blank" rel="noreferrer">WhatsApp</a> : <span className="alg-hint">No phone number</span>}{' '}
                <button className="alg-btn alg-sm" onClick={() => { const before = db; const after = algCompleteFollowup(db, r.rxId); onChange(after); algToast(`Follow-up for ${r.patientName} marked done.`, 'Undo', algUndoOf(before, after, onChange)); }}>Mark done</button>
              </td></tr>);
        })}</tbody></table>
      <SeeMore total={list.length} shown={see.count} onMore={see.more} onLess={see.less} />
    </>
  );
}

function MonthList({ values }: { values: number[] }) {
  const items = values.map((v, i) => [ALG_MONTHS[i], v] as const).filter(([, v]) => v > 0);
  return items.length ? <ul className="alg-monthlist">{items.map(([m, v]) => <li key={m}>{m} <b>{algMoney(v)}</b></li>)}</ul> : <p className="alg-empty">Nothing recorded this year.</p>;
}

/* Simple notes card like the preview; editing opens only on Edit. */
function NotesWidget({ db, onChange }: { db: ALGDb; onChange: (d: ALGDb) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(db.dashNote?.text ?? '');
  const latest = useRef(db); latest.current = db;
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => { if (!editing) setText(db.dashNote?.text ?? ''); }, [db.dashNote?.text, editing]);
  const [unsaved, setUnsaved] = useState(false);
  useDirtyForm('reminder', editing && unsaved);
  function edit(v: string) {
    setText(v); setUnsaved(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { onChange(algSaveNote(latest.current, v)); setUnsaved(false); }, 600);
  }
  return (
    <Widget title="Reminder and notes" action={<button className="alg-pillbtn" onClick={() => { if (editing) { window.clearTimeout(timer.current); onChange(algSaveNote(latest.current, text)); setUnsaved(false); algToast('Reminder note saved.'); } setEditing(!editing); }}>{editing ? 'Done' : 'Edit'}</button>}>
      {editing
        ? <textarea className="alg-notes" rows={4} placeholder="Write notes here…" value={text} onChange={e => edit(e.target.value)} aria-label="Reminder notes" autoFocus />
        : text.trim()
          ? <p className="alg-notes-text">{text}</p>
          : <p className="alg-empty alg-notes-empty">No reminder written. Tap Edit to add one.</p>}
    </Widget>
  );
}

/* Walk-in picker searches instead of listing every patient. */
function WalkIn({ db, onChange }: { db: ALGDb; onChange: (d: ALGDb) => void }) {
  const [q, setQ] = useState('');
  const hits = q.trim() ? db.patients.filter(p => algPatientMatchesQuery(p, q)).slice(0, 5) : [];
  return (
    <div className="alg-walkin-wrap">
      <input className="alg-search alg-walkin-search" placeholder="Add walk-in: search patient name, phone or code"
        value={q} onChange={e => setQ(e.target.value)} aria-label="Search walk-in patient" />
      {q.trim() && (
        hits.length === 0
          ? <p className="alg-hint">No patient matches this search.</p>
          : <div className="alg-walkin-hits">{hits.map(p => (
              <button key={p.id} className="alg-rowbtn" onClick={() => { const before = db; const after = algCheckInWalkIn(db, p.id); onChange(after); setQ(''); algToast(`${p.name} added to the waiting list.`, 'Undo', algUndoOf(before, after, onChange)); }}>
                {p.patientCode} · {p.name}{p.contact ? ` · ${p.contact}` : ''}</button>))}</div>)}
    </div>
  );
}
