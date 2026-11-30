const P: Record<string, string> = {
  dashboard: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z',
  patients: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21c0-4 3.6-6 8-6s8 2 8 6',
  visit: 'M12 5v14M5 12h14',
  register: 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  medicines: 'M10.5 20.5l-7-7a4.9 4.9 0 0 1 7-7l7 7a4.9 4.9 0 0 1-7 7zM8 8l8 8',
  diet: 'M12 21c-5 0-8-3-8-8 0-4 3-8 8-9 5 1 8 5 8 9 0 5-3 8-8 8zM12 4v6',
  finance: 'M3 7h18v12H3zM3 11h18M7 15h3',
  expense: 'M12 3v18M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 1-2-1V5h-4v2l-2 1-2-1-2 4 2 1v2l-2 1 2 4 2-1 2 1v2h4v-2l2-1 2 1 2-4-2-1z',
  backup: 'M12 3v12M7 10l5 5 5-5M4 19h16',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  menu: 'M4 6h16M4 12h16M4 18h16',
  back: 'M19 12H5M11 6l-6 6 6 6',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  note: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3',
  inventory: 'M12 3L3 8l9 5 9-5-9-5zM3 13l9 5 9-5M3 8v5l9 5 9-5V8',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  visits: 'M3 12h4l3-8 4 16 3-8h4',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 13.5A8.5 8.5 0 0 1 10.5 4 7 7 0 1 0 20 13.5z',
  logout: 'M15 3h4v18h-4M10 17l5-5-5-5M15 12H3',
  // v2.2.35: the AI assistant (chat bubble with a spark), the attach
  // paperclip and the send arrow for the assistant's chat input.
  assistant: 'M4 6h16v9H9l-5 4V6zM12 9.5l.9 1.8 1.8.9-1.8.9-.9 1.8-.9-1.8-1.8-.9 1.8-.9z',
  attach: 'M8 12.5l7-7a3.5 3.5 0 0 1 5 5l-8.5 8.5a5 5 0 0 1-7-7l7.5-7.5',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z',
  // v2.2.37: the floating assistant button's sparkle — a four-point
  // star with a small companion star, drawn FILLED (the `filled` prop
  // below) so it reads as a solid white sparkle on the dark-green FAB,
  // like the AI buttons in other apps.
  sparkle: 'M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2zM19 3l.7 2.3 2.3.7-2.3.7L19 9l-.7-2.3-2.3-.7 2.3-.7z',
  // v2.2.41: delete (trash) and close (X) for the Aria thread list.
  delete: 'M4 7h16M9 7V5h6v2M6 7l1 14h10l1-14M10 11v6M14 11v6',
  close: 'M6 6l12 12M18 6L6 18',
};
/**
 * `filled` renders the path solid (no stroke) — for icons that must
 * read as a solid shape, like the FAB sparkle. The default stays the
 * app's outline style.
 */
export default function ALGIcon({ name, size = 20, filled = false }: { name: string; size?: number; filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? P.dashboard} />
    </svg>
  );
}
