const P: Record<string, string> = {
  dashboard: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  patients: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  visit: 'M12 5v14M5 12h14',
  register: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  medicines: 'M10.5 20.5a4.95 4.95 0 0 1-7-7l7-7a4.95 4.95 0 1 1 7 7l-7 7zM8.5 8.5l7 7',
  diet: 'M11 20A7 7 0 0 1 4 13c0-4 3-8 8-9 4-.8 8 0 8 0s.8 4 0 8c-1 5-5 8-9 8zM4 21c4-6 8-9 12-11',
  finance: 'M21 12V7H5a2 2 0 0 1 0-4h14v4M3 5v14a2 2 0 0 0 2 2h16v-5M18 12a2 2 0 0 0 0 4h4v-4z',
  expense: 'M12 3v18M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 1-2-1V5h-4v2l-2 1-2-1-2 4 2 1v2l-2 1 2 4 2-1 2 1v2h4v-2l2-1 2 1 2-4-2-1z',
  backup: 'M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10zM9 11.5l2 2 4-4',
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
  assistant: 'M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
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
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M9.9 4.2A9.5 9.5 0 0 1 12 4c6.5 0 10 8 10 8a13.2 13.2 0 0 1-2.2 3M6.6 6.6A13.3 13.3 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6M3 3l18 18M9.9 9.9a3 3 0 1 0 4.2 4.2',
  chevronRight: 'M9 6l6 6-6 6',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronDown: 'M6 9l6 6 6-6',
  chevronUp: 'M6 15l6-6 6 6',
  shield: 'M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10zM9 11.5l2 2 4-4',
  user: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  mail: 'M4 5h16v14H4zM4 7l8 6 8-6',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v2',
  moreVertical: 'M12 5h.01M12 12h.01M12 19h.01',
  moreHorizontal: 'M5 12h.01M12 12h.01M19 12h.01',
  whatsapp: 'M21 12a9 9 0 1 1-16.6 4.6L3 21l4.5-1.3A9 9 0 0 1 21 12zM9 9.5c.5 2.5 3 5 5.5 5.5l1-1.5 2.5 1c-.3 1.5-1.5 2.5-3 2.5C10 16.5 7.5 14 7.5 9c0-1.5 1-2.7 2.5-3l1 2.5L9.5 10z',
};
/**
 * `filled` renders the path solid (no stroke) — for icons that must
 * read as a solid shape, like the FAB sparkle. The default stays the
 * app's outline style.
 */
export default function ALGIcon({ name, size = 20, filled = false }: { name: string; size?: number; filled?: boolean }) {
  // D26: an unknown icon name is a bug — say so in development instead of
  // silently drawing the dashboard grid.
  if (!P[name] && import.meta.env?.DEV) console.warn(`Unknown icon: ${name}`);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? P.dashboard} />
    </svg>
  );
}
