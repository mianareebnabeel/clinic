import { useEffect, useMemo, useRef, useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import { algSupabase } from '../services/ALGSupabase';
import {
  ALG_ASSISTANT_MAIN_THREAD_ID, ALG_ASSISTANT_MAX_HISTORY, ALG_ASSISTANT_OFFLINE_MESSAGE, algApplyAssistantActions,
  algAssistantContext, algAssistantFileError, algAssistantThreadIdForPatient, algAssistantThreadPreview,
  algAssistantThreadTime, algDeleteAssistantThread, algDuplicateConfirmation, algEnsureAssistantThread, algInvokeAssistant,
  algInvokeParhezSearch, algLoadAssistantThreads, algReadAssistantFile, algResolveAssistantAction,
  algSaveAssistantThreads, algTouchAssistantThread,
  type ALGAssistantAction, type ALGAssistantChatEntry, type ALGAssistantChatMessage, type ALGAssistantFile,
  type ALGAssistantPreview, type ALGAssistantReport, type ALGAssistantThread, type ALGAssistantThreadsState,
} from '../services/ALGAssistantService';
import {
  algApplyPatientFill, algApplyVisitFillToDraft, algInvokeSmartFill, algSavePendingPatientFill,
  algVisitFillLabel, type ALGVisitFillContext,
} from '../services/ALGSmartFillService';
import ALGIcon from '../components/ALGIcons';
import '../styles/ALGAssistant.css';

/**
 * Aria (v2.2.35, Phase 1; v2.2.36 adds report reading
 * and chat persistence; v2.2.37 adds visit smart-fill from the chat;
 * v2.2.38 renames her Aria and gives her an avatar; v2.2.39 rebuilds
 * the page as a full-screen chat like the Muse chat — no global top
 * bar, own header, centred empty state, input pinned at the bottom —
 * and swaps the avatar for a plain chat icon, because the portrait "didn't
 * look right" on his phone; v2.2.41 adds THREADS — Main chat + one
 * chat per patient, like the Muse app's sidebar; v2.2.42 adds the
 * ungrounded parhez fallback (the parhez still arrives when every
 * model is busy, marked clearly) and the duplicate-patient guard (a
 * similar name asks first instead of creating a second patient)): a chat page that can
 * read a document — a medicine list or a medical report — add a
 * medicine, change a price, add a patient, and answer questions about
 * the clinic's data. She talks to the Supabase Edge Function (the
 * Gemini key lives there, never in the app), so she needs internet —
 * the rest of the app keeps working offline.
 *
 * THE CONFIRM RULE: Aria never writes data itself. Every action it
 * proposes is resolved against the live database, shown in a preview
 * dialog, and only saved when the user taps "Save changes". An action
 * the app cannot resolve (a medicine it cannot find, a missing price)
 * is shown with its error and never runs.
 *
 * REPORTS (v2.2.36, item 4; v2.2.39 splits lab from imaging): a LAB
 * report's values are compared against the report's OWN printed
 * reference range and only the abnormal ones are listed — a value
 * with no printed range is never flagged. An IMAGING report
 * (ultrasound, X-ray, CT, MRI — narrative findings, no ranges) has
 * EVERY finding extracted WITH its measurements (sizes, locations,
 * counts) into the report's `notes` — the "no reference range"
 * answer is never given for imaging. Either way Aria never invents
 * values, never diagnoses and never suggests treatment. The doctor
 * decides.
 *
 * DOCUMENT FOLLOW-UPS (v2.2.39): the most recent attached document
 * rides along with later questions — "ab Urdu mein batao" after a
 * photo still sees the photo. A new attachment replaces it; clearing
 * the chat drops it. The downscaled data is reused, never
 * re-downscaled. (v2.2.41: the carried document is PER THREAD.)
 *
 * VISIT FILL (v2.2.37): opened from a visit form via the floating
 * button, the chat carries that visit as context (the "Filling visit
 * RX-00003" chip) and every message is parsed as a patient condition
 * — Roman Urdu, Urdu or English — and filled into the visit's draft
 * through the same parse-visit mode and the same rules as the v2.2.36
 * inline box: only stated fields fill, age/gender go onto the patient
 * only into EMPTY fields, nothing is saved until the visit itself is
 * saved. The chip's × leaves fill mode (general chat again); the
 * "Back to visit" button returns to the filled form. (v2.2.41: the
 * fill belongs to ONE thread — the visit's patient thread, or Main
 * chat for a new visit with no patient picked yet. Switching away
 * pauses it, switching back resumes it.)
 *
 * THREADS (v2.2.41): Main chat + one chat per patient. Every thread
 * keeps its OWN message history (localStorage on this device only,
 * cap 50 each, never synced), its OWN carried document, and its own
 * fill context; switching threads preserves each thread's state
 * exactly. The FAB opens the last-used thread. A patient thread's
 * snapshot is scoped to that patient (their visits, Rx history,
 * readings), so "is ki baqi chezen fill kro" works with their data
 * in context. The pre-2.2.41 single chat migrates into Main chat on
 * first load — history preserved, never wiped.
 */

const SUGGESTIONS = [
  'Add a medicine',
  'Change a price',
  'Add a patient',
  'How many patients visited today?',
];

const READ_DOCUMENT_PROMPT = 'Read this document and add what it lists.';

/**
 * Bidi-safe message text (v2.2.46, unslop S22 / rtl.md): a message that
 * contains Urdu (Arabic script) renders in an RTL block with lang="ur",
 * and every Latin/digit run inside it (KUB, VUJ, mg/dL, 140/90, RX-00007,
 * Rs 4,250, "12%+") is isolated in its own <bdi dir="ltr">, so the bidi
 * algorithm cannot reorder the digits or the units. A message with no
 * Urdu renders exactly as before — one plain segment, no wrapper.
 * Pure (no DOM), unit-tested.
 */
export function algAssistantMessageIsUrdu(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}
const ALG_ASSISTANT_LATIN_RUN = /[A-Za-z0-9][A-Za-z0-9.,:;/%+\-–—()]*/g;
export function algAssistantMessageSegments(text: string): { text: string; latin: boolean }[] {
  if (!algAssistantMessageIsUrdu(text)) return [{ text, latin: false }];
  const parts: { text: string; latin: boolean }[] = [];
  let last = 0;
  const re = new RegExp(ALG_ASSISTANT_LATIN_RUN);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), latin: false });
    parts.push({ text: m[0], latin: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), latin: false });
  return parts.length > 0 ? parts : [{ text, latin: false }];
}

/** One chat message's text, with the bidi isolation above. */
function ALGAssistantMessageText({ text }: { text: string }) {
  const urdu = algAssistantMessageIsUrdu(text);
  return (
    <div className="alg-assistant-msg-text" dir={urdu ? 'rtl' : undefined} lang={urdu ? 'ur' : undefined}>
      {algAssistantMessageSegments(text).map((s, i) => (s.latin ? <bdi key={i} dir="ltr">{s.text}</bdi> : s.text))}
    </div>
  );
}

type AssistantView = 'chat' | 'list' | 'picker';

export default function ALGAssistant({ db, onChange, visitContext, patientThreadId, onBackToVisit, onBack, canGoBack }: {
  db: ALGDb; onChange: (db: ALGDb) => void;
  /** The visit the chat is filling (v2.2.37) — set only when opened from a visit form via the floating button. */
  visitContext?: ALGVisitFillContext | null;
  /** The patient whose thread to open (v2.2.41) — set only from "Chat with Aria" on a patient profile. */
  patientThreadId?: string | null;
  /** Returns to the filled visit form (v2.2.37). */
  onBackToVisit?: () => void;
  /** The shell's back navigation (v2.2.39) — the chat has its own header now that the global top bar is hidden on this page. */
  onBack?: () => void;
  /** Whether the back arrow shows (the shell's stack depth). */
  canGoBack?: boolean;
}) {
  // ---- Threads (v2.2.41) ------------------------------------------------
  // ONE initializer: the threads record AND the thread to show, so the
  // two can never disagree (useState initializers cannot read other
  // state). Mount selection, in order: (1) the fill's patient thread
  // — the FAB came from a visit form, so the fill chip must be visible;
  // (2) the profile entry's patient thread; (3) Main chat, when there
  // is a fill with no patient yet (a new visit's fill lives there);
  // (4) the last-used thread — so the FAB reopens where he left off.
  const [chat, setChat] = useState(() => {
    let state = algLoadAssistantThreads(localStorage);
    const targetPatient = visitContext?.patientId ?? patientThreadId ?? null;
    let activeId = state.lastUsedId;
    if (targetPatient) {
      const ensured = algEnsureAssistantThread(state, targetPatient);
      state = ensured.state;
      activeId = ensured.thread.id;
    } else if (visitContext) {
      activeId = ALG_ASSISTANT_MAIN_THREAD_ID;
    }
    return { state, activeId };
  });
  const threadsState: ALGAssistantThreadsState = chat.state;
  const activeId = chat.activeId;
  const activeThread: ALGAssistantThread = threadsState.threads.find(t => t.id === activeId) ?? threadsState.threads[0];
  const messages = activeThread.messages;
  const lastFile = activeThread.lastFile;
  const activePatient = activeThread.patientId ? db.patients.find(p => p.id === activeThread.patientId) : undefined;
  useEffect(() => { algSaveAssistantThreads(localStorage, threadsState); }, [threadsState]);

  /** Appends or replaces one thread's messages (capped at 50 by the service) and marks it last-used. */
  const updateThreadMessages = (id: string, updater: (prev: ALGAssistantChatEntry[]) => ALGAssistantChatEntry[]) => {
    setChat(prev => {
      const thread = prev.state.threads.find(t => t.id === id);
      if (!thread) return prev;
      return { ...prev, state: algTouchAssistantThread(prev.state, id, { messages: updater(thread.messages) }) };
    });
  };
  const setThreadFile = (id: string, file: ALGAssistantFile | null) => {
    setChat(prev => ({ ...prev, state: algTouchAssistantThread(prev.state, id, { lastFile: file }) }));
  };
  const switchThread = (id: string) => {
    setFile(null); // a file picked in one thread never sends in another
    setChat(prev => ({ activeId: id, state: { ...prev.state, lastUsedId: id } }));
    setView('chat');
  };
  const openPatientThread = (patientId: string) => {
    setFile(null);
    setChat(prev => {
      const ensured = algEnsureAssistantThread(prev.state, patientId);
      return { activeId: ensured.thread.id, state: { ...ensured.state, lastUsedId: ensured.thread.id } };
    });
    setPickerQuery('');
    setView('chat');
  };
  const deleteThread = (id: string) => {
    const thread = threadsState.threads.find(t => t.id === id);
    if (!thread || thread.id === ALG_ASSISTANT_MAIN_THREAD_ID) return;
    const patient = thread.patientId ? db.patients.find(p => p.id === thread.patientId) : undefined;
    const name = patient ? `${patient.name} (${patient.patientCode})` : 'this patient';
    if (!window.confirm(`Delete the chat with ${name}? This deletes the messages in this chat only — your clinic data is not touched.`)) return;
    setChat(prev => {
      const next = algDeleteAssistantThread(prev.state, id);
      return { state: next, activeId: prev.activeId === id ? ALG_ASSISTANT_MAIN_THREAD_ID : prev.activeId };
    });
    setPendingDuplicate(prev => (prev && prev.threadId === id ? null : prev));
    setView('list');
  };
  /** Clears the ACTIVE thread's messages + carried file (per-thread since v2.2.41). */
  const clearChat = () => {
    if (window.confirm('Clear this chat? This deletes the messages in this chat only — your clinic data is not touched.')) {
      setChat(prev => ({ ...prev, state: algTouchAssistantThread(prev.state, prev.activeId, { messages: [], lastFile: null }) }));
      setPendingDuplicate(prev => (prev && prev.threadId === activeId ? null : prev));
    }
  };

  const sortedThreads = useMemo(() => {
    const main = threadsState.threads.find(t => t.id === ALG_ASSISTANT_MAIN_THREAD_ID);
    const rest = threadsState.threads.filter(t => t.id !== ALG_ASSISTANT_MAIN_THREAD_ID).sort((a, b) => b.updatedAt - a.updatedAt);
    return main ? [main, ...rest] : rest;
  }, [threadsState]);
  const threadPatient = (thread: ALGAssistantThread) => thread.patientId ? db.patients.find(p => p.id === thread.patientId) : undefined;
  const threadName = (thread: ALGAssistantThread) => {
    if (thread.id === ALG_ASSISTANT_MAIN_THREAD_ID) return 'Main chat';
    const p = threadPatient(thread);
    return p ? `${p.name} — ${p.patientCode}` : 'Unknown patient';
  };
  const threadInitial = (thread: ALGAssistantThread) => {
    if (thread.id === ALG_ASSISTANT_MAIN_THREAD_ID) return '';
    return (threadPatient(thread)?.name ?? '?').trim().charAt(0).toUpperCase() || '?';
  };

  // ---- View + picker -----------------------------------------------------
  const [view, setView] = useState<AssistantView>('chat');
  const [pickerQuery, setPickerQuery] = useState('');
  const pickerPatients = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const all = [...db.patients].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return all;
    return all.filter(p => p.name.toLowerCase().includes(q) || p.patientCode.toLowerCase().includes(q) || (p.contact || '').includes(q));
  }, [db.patients, pickerQuery]);

  // ---- Chat state (unchanged from v2.2.39) -------------------------------
  const [input, setInput] = useState('');
  // The file picked but not yet sent — component state, NOT per-thread
  // (switching threads drops it, so it can never send in the wrong one).
  const [file, setFile] = useState<ALGAssistantFile | null>(null);
  const [sending, setSending] = useState(false);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [previews, setPreviews] = useState<ALGAssistantPreview[] | null>(null);
  // v2.2.42 — a duplicate-blocked add_patient, waiting on the doctor's
  // answer ("yehi wala hai, ya naya patient hai?"). Session state, not
  // chat history: the question itself lives in the thread's messages,
  // this only remembers which action to re-run when he says "naya
  // patient hai". Per-thread (the threadId), cleared when answered,
  // when the chat is cleared, or when the thread is deleted.
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    threadId: string;
    action: Extract<ALGAssistantAction, { type: 'add_patient' }>;
    existingName: string;
    existingCode: string;
  } | null>(null);
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  // v2.2.37: fill mode is ON when the chat opened with a visit context
  // (the page remounts on every navigation, so the initializer is fresh
  // each time). The chip's × turns it off for this visit to the page;
  // the visit itself is untouched by that — only the chat's mode changes.
  const [fillMode, setFillMode] = useState(!!visitContext);
  // A fill has landed this visit to the page — the "Back to visit"
  // button appears (it is session state, not chat history: a button
  // stored in the history would go dead on the next visit).
  const [fillDone, setFillDone] = useState(false);
  // v2.2.41: the thread the fill belongs to — the visit's patient thread,
  // or Main chat for a new visit with no patient picked yet. The chip
  // shows and messages route to the fill ONLY in that thread; switching
  // away pauses the fill, switching back resumes it.
  const [fillThreadId] = useState<string | null>(() =>
    visitContext ? (visitContext.patientId ? algAssistantThreadIdForPatient(visitContext.patientId) : ALG_ASSISTANT_MAIN_THREAD_ID) : null);
  const inFillThread = fillMode && activeId === fillThreadId;
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  // Keep the newest message in view (a thread switch scrolls too — the
  // messages array changes, so this effect re-runs).
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [messages, sending, activeId]);

  /**
   * Visit smart-fill from the chat (v2.2.37): the message is the
   * patient's condition, parsed by the Edge Function's parse-visit
   * mode and applied to the open visit's draft — the same rules as the
   * v2.2.36 inline box (only stated fields fill; age/gender onto the
   * patient only into EMPTY fields, held for the register form when no
   * patient is selected yet). Nothing saves until the visit saves —
   * the draft is the review step, and the chat confirms what filled.
   */
  const sendFill = async (text: string) => {
    const trimmed = text.trim();
    if (sending) return;
    if (!online) {
      updateThreadMessages(activeId, m => [...m, { role: 'assistant', text: ALG_ASSISTANT_OFFLINE_MESSAGE, error: true }]);
      return;
    }
    if (!trimmed) {
      updateThreadMessages(activeId, m => [...m, { role: 'assistant', text: 'Type the patient\u2019s condition first.', error: true }]);
      return;
    }
    if (!visitContext) return; // fill mode without a visit cannot happen — the chip guards it
    const threadId = activeId;
    updateThreadMessages(threadId, m => [...m, { role: 'user', text: trimmed }]);
    setInput('');
    setSending(true);
    try {
      const fill = await algInvokeSmartFill(algSupabase, trimmed);
      const { filled, patientId } = algApplyVisitFillToDraft(localStorage, db, visitContext, fill);
      const parts = [...filled];
      if (fill.age !== undefined || fill.gender !== undefined) {
        if (patientId) {
          const r = algApplyPatientFill(db, patientId, fill);
          if (r.applied.length > 0) onChange(r.db);
          parts.push(...r.applied);
          for (const s of r.skipped) parts.push(`${s} — not changed`);
        } else {
          algSavePendingPatientFill(localStorage, { patientId: '', editRxId: visitContext.editRxId ?? '', age: fill.age, gender: fill.gender });
          parts.push('Age/Gender held for the new patient form');
        }
      }
      if (parts.length === 0) {
        updateThreadMessages(threadId, m => [...m, { role: 'assistant', text: 'Nothing to fill — Aria could not find any visit details in that text. Add more detail and try again.' }]);
      } else {
        updateThreadMessages(threadId, m => [...m, { role: 'assistant', text: `Done — the visit form is filled (${parts.join(', ')}). Check it before saving.` }]);
        setFillDone(true);
      }
    } catch (e) {
      updateThreadMessages(threadId, m => [...m, { role: 'assistant', text: (e as Error).message || 'Aria could not answer. Please try again.', error: true }]);
    } finally {
      setSending(false);
    }
  };

  const send = async (text: string) => {
    // In the fill thread every message is a patient condition, not a chat question.
    if (inFillThread) { await sendFill(text); return; }
    const trimmed = text.trim();
    if (sending) return;
    if (!online) {
      updateThreadMessages(activeId, m => [...m, { role: 'assistant', text: ALG_ASSISTANT_OFFLINE_MESSAGE, error: true }]);
      return;
    }
    if (!trimmed && !file) return;
    const userText = trimmed || READ_DOCUMENT_PROMPT;
    // v2.2.39: a newly attached file wins; otherwise the most recent
    // document rides along, so a follow-up ("ab Urdu mein batao")
    // still sees the report. The carried data is already downscaled —
    // it is reused as-is, never re-downscaled.
    const attached = file ?? lastFile;
    const history: ALGAssistantChatMessage[] = [...messages, { role: 'user' as const, text: userText }]
      .slice(-ALG_ASSISTANT_MAX_HISTORY)
      .map(m => ({ role: m.role, text: m.text }));
    // The reply belongs to the thread the question was asked in, even
    // if the doctor switches threads while Aria is thinking.
    const threadId = activeId;
    const threadPatientId = activeThread.patientId;
    updateThreadMessages(threadId, m => [...m, { role: 'user', text: userText, fileName: attached?.name }]);
    setInput('');
    setFile(null);
    // The newly attached file becomes the carried document from now on.
    if (file) setThreadFile(threadId, file);
    setSending(true);
    try {
      // v2.2.42 — a duplicate question is waiting in this thread
      // ("yehi wala hai, ya naya patient hai?"): the doctor's answer
      // decides, not another model call. "Naya patient hai" re-runs
      // the blocked add with the override and shows the normal
      // confirm dialog; "yehi wala hai" (or anything unclear) clears
      // the question and the model handles the message with the
      // question in its history.
      if (pendingDuplicate && pendingDuplicate.threadId === threadId) {
        const answer = algDuplicateConfirmation(trimmed);
        setPendingDuplicate(null);
        if (answer === 'new') {
          setPreviews([algResolveAssistantAction(db, pendingDuplicate.action, { allowDuplicatePatient: true })]);
          return;
        }
      }
      const envelope = await algInvokeAssistant(algSupabase, {
        messages: history,
        context: algAssistantContext(db, userText, threadPatientId),
        ...(attached ? { file: attached } : {}),
      });
      updateThreadMessages(threadId, m => [...m, { role: 'assistant', text: envelope.reply, ...(envelope.report ? { report: envelope.report } : {}) }]);
      // v2.2.40 — a parhez web search: NOT a data write, so no confirm
      // dialog. The grounded result is shown as a chat message for the
      // doctor to VERIFY; the document is only built when he says so
      // ("document bna dy" → create_diet_plan action, confirmed as usual).
      if (envelope.search) {
        try {
          const parhez = await algInvokeParhezSearch(algSupabase, userText, envelope.search.query);
          updateThreadMessages(threadId, m => [...m, { role: 'assistant', text: `${parhez}\n\nCheck karo — theek hai to "document bna dy" kaho, ya jo badalna hai bata do.` }]);
        } catch (e) {
          updateThreadMessages(threadId, m => [...m, { role: 'assistant', text: (e as Error).message || 'Aria could not find the parhez. Please try again.', error: true }]);
        }
      }
      if (envelope.actions.length > 0) {
        // Resolved against the LIVE db at this moment — never against a
        // stale copy, and never written until the user confirms.
        const resolved = envelope.actions.map(a => algResolveAssistantAction(db, a));
        // v2.2.42 — a duplicate-blocked add_patient is NOT a dialog
        // error: the question goes into the chat as Aria's reply, and
        // the action waits for the doctor's answer (see the intercept
        // above). Other actions still show the dialog as usual.
        const dupes = resolved.filter(p => p.duplicate);
        const rest = resolved.filter(p => !p.duplicate);
        for (const d of dupes) {
          const question = d.error;
          if (question) updateThreadMessages(threadId, m => [...m, { role: 'assistant', text: question }]);
        }
        const firstDupe = dupes[0]?.duplicate;
        if (firstDupe) {
          setPendingDuplicate({ threadId, action: firstDupe.action, existingName: firstDupe.existingName, existingCode: firstDupe.existingCode });
        }
        if (rest.length > 0) setPreviews(rest);
      }
    } catch (e) {
      updateThreadMessages(threadId, m => [...m, { role: 'assistant', text: (e as Error).message || 'Aria could not answer. Please try again.', error: true }]);
    } finally {
      setSending(false);
    }
  };

  const onPickFile = async (f: File | undefined) => {
    if (!f) return;
    const err = algAssistantFileError(f);
    if (err) {
      updateThreadMessages(activeId, m => [...m, { role: 'assistant', text: err, error: true }]);
      return;
    }
    // Photos are downscaled before sending (v2.2.38) — the cap above
    // was checked on the ORIGINAL file; the downscaled data is what
    // travels. Send stays disabled until the photo is ready.
    setPreparingPhoto(true);
    try {
      setFile(await algReadAssistantFile(f));
    } finally {
      setPreparingPhoto(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const confirmChanges = () => {
    if (!previews) return;
    const valid = previews.filter(p => p.valid);
    if (valid.length === 0) { setPreviews(null); return; }
    const { db: next, results } = algApplyAssistantActions(db, valid);
    setPreviews(null);
    onChange(next);
    updateThreadMessages(activeId, m => [...m, { role: 'assistant', text: results.length > 0 ? `Done:\n${results.map(r => `• ${r}`).join('\n')}` : 'Nothing was changed.' }]);
  };

  const validCount = previews?.filter(p => p.valid).length ?? 0;

  const threadTitle = activeThread.id === ALG_ASSISTANT_MAIN_THREAD_ID ? 'Aria' : (activePatient ? activePatient.name : 'Unknown patient');
  const threadSubtitle = activeThread.id === ALG_ASSISTANT_MAIN_THREAD_ID ? undefined : (activePatient ? activePatient.patientCode : undefined);

  return (
    <section className="alg-assistant">
      {view === 'list' ? (
        <>
          {/* v2.2.41: the thread list — Main chat on top, then one
              entry per patient chat (name + code, last-message
              preview + time), like the Muse app's sidebar. */}
          <div className="alg-aria-header">
            {canGoBack && onBack && (
              <button className="alg-aria-back" onClick={onBack} aria-label="Back" title="Back"><ALGIcon name="back" size={26} /></button>
            )}
            <h1>Chats</h1>
            <button className="alg-btn alg-aria-newchat" onClick={() => { setView('picker'); setPickerQuery(''); }}>New chat</button>
          </div>
          <div className="alg-assistant-chat alg-threads-list">
            {sortedThreads.map(thread => (
              <div
                key={thread.id}
                className="alg-thread-row"
                role="button"
                tabIndex={0}
                aria-label={threadName(thread)}
                onClick={() => switchThread(thread.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); switchThread(thread.id); } }}
              >
                {thread.id === ALG_ASSISTANT_MAIN_THREAD_ID
                  ? <span className="alg-thread-icon alg-thread-main" aria-hidden="true"><ALGIcon name="assistant" size={20} /></span>
                  : <span className="alg-thread-icon alg-thread-initial" aria-hidden="true">{threadInitial(thread)}</span>}
                <div className="alg-thread-body">
                  <div className="alg-thread-top">
                    <strong>{threadName(thread)}</strong>
                    <span className="alg-thread-time">{algAssistantThreadTime(thread.updatedAt)}</span>
                  </div>
                  <div className="alg-thread-preview">{algAssistantThreadPreview(thread)}</div>
                </div>
                {thread.id !== ALG_ASSISTANT_MAIN_THREAD_ID && (
                  <button
                    className="alg-thread-delete"
                    aria-label={`Delete chat with ${threadName(thread)}`}
                    title="Delete this chat"
                    onClick={e => { e.stopPropagation(); deleteThread(thread.id); }}
                  >
                    <ALGIcon name="delete" size={20} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      ) : view === 'picker' ? (
        <>
          {/* v2.2.41: pick a patient for a new chat — tap one and their
              thread opens (or is created, if it is their first chat). */}
          <div className="alg-aria-header">
            <button className="alg-aria-back" onClick={() => setView('list')} aria-label="Back to chats" title="Back to chats"><ALGIcon name="back" size={26} /></button>
            <h1>New chat</h1>
          </div>
          <div className="alg-thread-picker-search">
            <input
              value={pickerQuery}
              onChange={e => setPickerQuery(e.target.value)}
              placeholder="Search patients…"
              aria-label="Search patients"
              autoFocus
            />
          </div>
          <div className="alg-assistant-chat alg-threads-list">
            {pickerPatients.map(p => (
              <button key={p.id} className="alg-thread-row" onClick={() => openPatientThread(p.id)}>
                <span className="alg-thread-icon alg-thread-initial" aria-hidden="true">{(p.name || '?').trim().charAt(0).toUpperCase()}</span>
                <div className="alg-thread-body">
                  <div className="alg-thread-top">
                    <strong>{p.name}</strong>
                    <span className="alg-thread-time">{p.patientCode}</span>
                  </div>
                  <div className="alg-thread-preview">{[p.age, p.gender, p.contact].filter(Boolean).join(' · ') || 'No details'}</div>
                </div>
              </button>
            ))}
            {pickerPatients.length === 0 && <p className="alg-thread-empty">No patients match.</p>}
          </div>
        </>
      ) : (
        <>
          {/* v2.2.39: Aria's own chat header — the global top bar is hidden
              on this page (see ALGLayout), so the chat carries its own:
              back arrow (the shell's navigation, only when there is
              somewhere to go back to), the chat icon in a dark-green
              circle (the v2.2.38 portrait is gone — it "didn't look
              right"), her name, and Clear chat on the right. v2.2.41:
              the header names the THREAD (a patient thread shows the
              patient's name + code), and the Chats button opens the
              thread list. */}
          <div className="alg-aria-header">
            {canGoBack && onBack && (
              <button className="alg-aria-back" onClick={onBack} aria-label="Back" title="Back"><ALGIcon name="back" size={26} /></button>
            )}
            <span className="alg-aria-icon" aria-hidden="true"><ALGIcon name="assistant" size={24} /></span>
            <div className="alg-aria-title">
              <h1>{threadTitle}</h1>
              {threadSubtitle && <span>{threadSubtitle}</span>}
            </div>
            <button className="alg-aria-chats" onClick={() => setView('list')} aria-label="Chats" title="Chats"><ALGIcon name="assistant" size={20} /> <span>Chats</span></button>
            {messages.length > 0 && (
              <button className="alg-link alg-aria-clear" onClick={clearChat}>Clear chat</button>
            )}
          </div>
          {/* v2.2.37: the fill chip — the visit this chat is filling. The ×
              leaves fill mode (general chat again); the visit is untouched.
              v2.2.41: it shows only in the fill's thread. */}
          {inFillThread && visitContext && (
            <div className="alg-assistant-fillchip">
              <ALGIcon name="assistant" size={16} />
              <span>{algVisitFillLabel(visitContext)}</span>
              <button className="alg-assistant-fillchip-x" onClick={() => setFillMode(false)} aria-label="Leave fill mode" title="Leave fill mode">×</button>
            </div>
          )}
          {/* v2.2.38: no intro paragraph under the name — the icon and
              the name say who Aria is; the empty state below shows what
              to ask. The fill-mode hint stays (once messages exist) as a
              reminder, because with an empty chat the fill-mode empty
              state below already says it with the example. */}
          {inFillThread && messages.length > 0 && (
            <p className="alg-hint">Type the patient&apos;s condition below — in Roman Urdu, Urdu or English — and I&apos;ll fill the visit form in English. Nothing is saved until you save the visit.</p>
          )}
          {!online && (
            <div className="alg-assistant-offline" role="alert">
              <b>You are offline.</b> Aria needs internet — connect and try again. The rest of the app works offline.
            </div>
          )}
          <div className="alg-assistant-chat" ref={listRef} aria-live="polite">
            {messages.length === 0 && !sending && inFillThread && (
              <div className="alg-assistant-empty">
                <span className="alg-assistant-empty-icon" aria-hidden="true"><ALGIcon name="assistant" size={36} /></span>
                <p><b>Type the patient&apos;s condition</b> — in Roman Urdu, Urdu or English — and I&apos;ll fill the visit form.</p>
                <p className="alg-hint">E.g. &ldquo;45 saal ka aadmi, pait mein dard, BP 140/90&rdquo;. Nothing is saved until you save the visit.</p>
              </div>
            )}
            {messages.length === 0 && !sending && !inFillThread && activeThread.patientId && (
              <div className="alg-assistant-empty">
                <span className="alg-assistant-empty-icon" aria-hidden="true"><ALGIcon name="assistant" size={36} /></span>
                <p><b>{activePatient ? activePatient.name : 'This patient'}</b></p>
                <p className="alg-hint">Ask anything about this patient — their visits, medicines, readings — or tell me what to do for them. Attach a report to read it.</p>
              </div>
            )}
            {messages.length === 0 && !sending && !inFillThread && !activeThread.patientId && (
              <div className="alg-assistant-empty">
                <span className="alg-assistant-empty-icon" aria-hidden="true"><ALGIcon name="assistant" size={36} /></span>
                <p><b>Try asking:</b></p>
                <div className="alg-assistant-suggestions">
                  {SUGGESTIONS.map(s => (
                    <button key={s} className="alg-assistant-chip" onClick={() => void send(s)} disabled={!online || sending}>{s}</button>
                  ))}
                </div>
                <p className="alg-hint">Or attach a photo or PDF (a price list, a medicine list, or a lab report) and I will read it.</p>
              </div>
            )}
            {messages.map((m, i) => m.role === 'assistant' ? (
              <div key={i} className="alg-assistant-row">
                <span className="alg-assistant-msg-icon" aria-hidden="true"><ALGIcon name="assistant" size={18} /></span>
                <div className={`alg-assistant-msg is-assistant${m.error ? ' is-error' : ''}`}>
                  {m.fileName && <div className="alg-assistant-attach-name">📎 {m.fileName}</div>}
                  <ALGAssistantMessageText text={m.text} />
                  {m.report && <ALGAssistantReportView report={m.report} />}
                </div>
              </div>
            ) : (
              <div key={i} className="alg-assistant-msg is-user">
                {m.fileName && <div className="alg-assistant-attach-name">📎 {m.fileName}</div>}
                <ALGAssistantMessageText text={m.text} />
              </div>
            ))}
            {sending && (
              <div className="alg-assistant-row">
                <span className="alg-assistant-msg-icon" aria-hidden="true"><ALGIcon name="assistant" size={18} /></span>
                <div className="alg-assistant-msg is-assistant is-thinking" aria-label="Aria is thinking">
                  <span className="alg-assistant-dot" /><span className="alg-assistant-dot" /><span className="alg-assistant-dot" />
                </div>
              </div>
            )}
          </div>
          {/* v2.2.37: after a fill, the way back to the filled form.
              v2.2.41: only in the fill's thread. */}
          {inFillThread && fillDone && onBackToVisit && (
            <div className="alg-assistant-back">
              <button className="alg-btn" onClick={onBackToVisit}>Back to visit</button>
              <span className="alg-hint">The form is filled — check it, then save the visit.</span>
            </div>
          )}
          {file && (
            <div className="alg-assistant-attached">
              <span>📎 {file.name}</span>
              <button className="alg-link" onClick={() => setFile(null)} aria-label="Remove attached file">Remove</button>
            </div>
          )}
          {/* v2.2.39: the carried document — Aria still has the last report
              or list, and it rides along with the next question. Remove
              drops it (the chat history keeps the file name on the message
              that sent it). Hidden in fill mode (parse-visit carries no
              file) and while a new file is picked (that one wins).
              v2.2.41: the carried document is per-thread. */}
          {!file && lastFile && !inFillThread && (
            <div className="alg-assistant-attached is-carried">
              <span>📎 {lastFile.name} <span className="alg-hint">— still attached</span></span>
              <button className="alg-link" onClick={() => setThreadFile(activeId, null)} aria-label="Detach the previous document">Remove</button>
            </div>
          )}
          <div className="alg-assistant-input">
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="alg-assistant-fileinput" aria-label="Attach a photo or PDF"
              onChange={e => onPickFile(e.target.files?.[0])} />
            {/* Fill mode takes typed conditions only — the parse-visit call
                carries no file, so the attach button stays out of the way. */}
            {!inFillThread && (
              <button className="alg-assistant-iconbtn" onClick={() => fileRef.current?.click()} aria-label="Attach a photo or PDF" title="Attach a photo or PDF" disabled={sending || preparingPhoto}>
                <ALGIcon name="attach" size={22} />
              </button>
            )}
            <input className="alg-assistant-text" value={input} onChange={e => setInput(e.target.value)} placeholder={preparingPhoto ? 'Preparing photo…' : inFillThread ? 'Type the patient\u2019s condition…' : online ? 'Ask Aria…' : 'Offline — Aria unavailable'}
              aria-label={inFillThread ? 'Patient condition' : 'Message Aria'} disabled={sending}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input); } }} />
            <button className="alg-assistant-send" onClick={() => void send(input)} disabled={sending || preparingPhoto || (!input.trim() && !file)} aria-label="Send message" title="Send message">
              <ALGIcon name="send" size={22} />
            </button>
          </div>
          {/* The confirm dialog (the existing .alg-dialog pattern): nothing
              Aria proposed is saved until the user taps Save changes. */}
          {previews && (
            <div className="alg-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="alg-assistant-confirm-title">
              <div className="alg-dialog alg-assistant-dialog">
                <h2 id="alg-assistant-confirm-title">Save these changes?</h2>
                <p>Check everything before saving — this is what Aria will add or change.</p>
                <ul className="alg-assistant-preview">
                  {previews.map((p, i) => (
                    <li key={i} className={p.valid ? 'is-valid' : 'is-invalid'}>
                      <b>{p.title}</b>
                      {p.lines.map((l, j) => <div key={j}>{l}</div>)}
                      {p.warning && <div className="alg-assistant-warn">{p.warning}</div>}
                      {!p.valid && p.error && <div className="alg-assistant-err">{p.error}</div>}
                    </li>
                  ))}
                </ul>
                <div className="alg-row">
                  <button className="alg-btn alg-ghost" onClick={() => setPreviews(null)}>Cancel</button>
                  {validCount > 0 ? (
                    <button className="alg-btn" onClick={confirmChanges}>Save {validCount === 1 ? 'change' : `${validCount} changes`}</button>
                  ) : (
                    <button className="alg-btn" onClick={() => setPreviews(null)}>Close</button>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * A medical report's findings (v2.2.36, item 4; v2.2.39 adds imaging
 * `notes`): abnormal lab values against their printed ranges, and —
 * for an ultrasound/X-ray — every narrative finding WITH its
 * measurements. Aria identifies the issues; she never diagnoses and
 * never suggests treatment, and neither does this view.
 */
function ALGAssistantReportView({ report }: { report: ALGAssistantReport }) {
  return (
    <div className="alg-assistant-report">
      <div className="alg-assistant-report-title">{report.title ? `Report: ${report.title}` : 'Report'}</div>
      {report.unreadable ? (
        <div>Could not read this photo clearly — take a clearer, well-lit photo of the report and try again.</div>
      ) : (
        <>
          {report.findings.length > 0 && (
            <ul className="alg-assistant-report-list">
              {report.findings.map((f, j) => (
                <li key={j}>
                  <b>{f.test}</b>: {f.value}{' '}
                  <span className={`alg-assistant-flag is-${f.flag}`}>{f.flag === 'high' ? 'HIGH' : 'LOW'}</span>{' '}
                  <span className="alg-hint">(printed range {f.range})</span>
                </li>
              ))}
            </ul>
          )}
          {report.notes.length > 0 && (
            <ul className="alg-assistant-report-list">
              {report.notes.map((n, j) => (
                <li key={j}>{n}</li>
              ))}
            </ul>
          )}
          {report.findings.length === 0 && report.allNormal && (
            <div>All values are within their printed ranges.</div>
          )}
          {report.noRange.length > 0 && (
            <div className="alg-hint">No printed range for: {report.noRange.join(', ')} — so these could not be checked.</div>
          )}
          {report.impression && (
            <div><b>Report says:</b> {report.impression}</div>
          )}
        </>
      )}
    </div>
  );
}
