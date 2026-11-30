# Naseem Ashraf Homeopathic Clinic — React app (work in progress)

Built from `legacy-original-clinic-7-1-6.html` (kept unchanged in this folder).

## Run
```
npm install
npm run dev        # opens on http://localhost:5173
npm test           # migration + medicine-code tests
npm run build      # type-check + production build into dist/
```
Needs Node 18+.

## Moving your old data (important)
Browser storage belongs to one address. The old HTML file and this app have different addresses,
so this app **cannot see** the old app's data by itself.
1. Open the old clinic HTML app, go to **Backup**, click export, keep the `.json` file.
2. Open this app, go to **Backup & restore**, choose that file, click **Restore this backup**.
The old data is never modified. A safety copy of whatever was here before is kept in the browser.

## Medicine codes
Single remedies get `NAH-101`, `NAH-102`, ...; combinations get `NAH-201`, ... Codes are stored on each record,
so they do not change when medicines are added, renamed or sorted. The old alphabetical numbers are not used.

## Folder map (all custom files start with ALG)
- `src/services` storage, migration, backup, medicine codes
- `src/types`, `src/utils`, `src/components`, `src/features`, `src/styles`, `src/tests`
- `public/ALGLogo.png` — replace this file to change the logo

## Status
Built and tested: data model v5, migration (count + money checks), stable medicine codes, backup/restore, dashboard, patients list + profile
(visits, diet charts, blood pressure, blood sugar, notes, follow-ups, billing/payments), New visit / prescription form (double-click safe),
Edit visit, Duplicate as new visit, Medicines page (single remedies + combinations, price variants), real A5 prescription PDF in the approved template (docs/ALGPrescriptionTemplate.reference.html), separate Print,
patient privacy (codes only), internal medicine reference chart PDF, Diet plans (English + Urdu templates, editable, assignable, PDF),
Blood pressure and Blood sugar monitoring with dynamic charts (all readings / by time of day / daily average, slot comparison bars, overall stats,
change versus the previous period, A4 PDF report), **Daily visit register** (date filter, search, CSV), **Finance** (by-day totals, payment methods,
ledger with running balance per patient, outstanding list, CSV and A4 PDF report).

**Phase 11:** Inventory (manual stock in/out with reason + date, reorder levels, low-stock warnings, "New items required" dashboard card, inventory overview donut — stock is never changed by dispensing), Settings toggle "Print diagnosis on prescription" (off by default), duplicate-patient warning on add (same name + phone), and a save-failure guard (a full browser store shows "Save failed — export a backup now" instead of crashing). Clinic defaults corrected to "Naseem Ashraf Homeopathic Clinic" and "Professor Dr Muhammad Nabeel Ashraf".

**Instacare-style app shell** (icon sidebar, top search by phone/name/ID, Shortcuts menu, mobile drawer), **dynamic Dashboard** (stat cards, today's appointments, waiting list with walk-ins, today's visits, reminder notes that auto-save, new patient list, patient growth, cash flow and expense charts, donuts for payment status / follow-ups / appointments / gender, year selector, show/hide widgets), **Appointments** (status workflow, check-in, start visit), **Expenses** (categories, CSV), **Settings page** (clinic name, doctor, degrees, registration no., phone, address, footer lines and logo are all editable and saved; nothing is hard-coded in the layout).

**Phase 12:** Offline-first cloud sync (Supabase) + login. The app works fully offline — data is saved in the browser first and syncs to the clinic's Supabase project ("Clinic", ap-south-1) whenever the internet is available: auto-sync on sign-in, when the device comes back online, and a few seconds after each save, plus a manual "Sync now" in the top bar with a Synced / Offline / Syncing / N pending / Sync failed indicator. Merge is last-write-wins per record, deletes propagate as tombstones, and counters always take the maximum so NHC-/RX- numbers never repeat across devices. A first login with an empty cloud pushes all local data up; a fresh device with cloud data downloads it; when both sides have data, both are merged and neither side is wiped. Sign-in is Supabase Auth (email + password); the session stays saved in the browser, so after the first sign-in the app opens offline too.

Not built yet: automatic backups. SMS, insurance and dental-lab features seen in Instacare are not planned.

## Cloud sync setup (once, by the clinic owner)
1. In the Supabase dashboard, open the "Clinic" project → **SQL Editor** → paste `../supabase-schema-phase12.sql` (kept next to this project) and Run. This creates the 15 `clinic_*` tables with Row Level Security (only logged-in users can read or write).
2. In the dashboard, **Authentication → Add user** — create the clinic login (email + password). There is no sign-up inside the app.
3. Open the app, sign in once while online. The first sync uploads the local data (or downloads the cloud data on a fresh device). After that the app works offline and syncs whenever it is back online.
4. The app's Supabase URL and publishable key are in `src/services/ALGSupabase.ts` (public client credentials — safe to ship in the app; Row Level Security does the protecting). To use another project, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` when building. Never put a service_role (secret) key in the app.

## Urdu font
Urdu uses Jameel Noori Nastaleeq (`src/assets/fonts/ALGJameelNoori.woff2`, trimmed to Urdu letters; the font is distributed free for Urdu use).
To use another Urdu font, replace that file or edit the `@font-face` in `src/styles/ALGDiet.css`.
Diet charts are drawn page by page by the browser and saved into an A4 PDF, so Urdu letters join correctly; the text in these PDFs is an image.
The prescription PDF is drawn by the browser with the approved template, so an Urdu patient name also prints. Like the diet charts, its text is an image.
A prescription with many medicines continues on a second A5 page (same header, "Page 1 of 2"); rows are never cut.

## Blood pressure / sugar
Colour labels are reference bands only (BP: normal below 120/80, high from 140/90; sugar by when it was taken). The doctor interprets them.
Sugar time slots can be added, renamed and removed from the Blood sugar tab; old readings keep their slot name.


## Printing
Print is a separate button from Download and only runs when you click it. The prescription and diet charts are printed as real pages
(A5 and A4), not as a PDF inside a frame, so it works in desktop browsers and in Chrome on Android (choose your printer or "Save as PDF").
If a phone browser blocks the print dialog, use Download PDF and print the file. BP, sugar and finance reports open the PDF in a new tab
(print from the viewer); if the browser blocks the tab, the file is saved instead.

## Medicine search
In New visit, the medicine box is one searchable dropdown: tap it to see the whole list, type a name or code (e.g. "nux" or "142") to narrow it down.

## Phone and "Desktop site" mode
Forms, tables and cards fit from 360 px wide up to desktop; wide tables scroll inside the page instead of pushing the page sideways.
