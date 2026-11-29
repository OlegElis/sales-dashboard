# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Пульс отдела продаж — ГК ОПОРА** is a single-file sales dashboard (`dashboard.html`) for a bankruptcy law firm's sales department (БФЛ — банкротство физических лиц). It is deployed via GitHub Pages at `olegelis.github.io`.

The dashboard uses static HTML, JavaScript and CSS. After changing the entry page or a site dependency, run `python3 tools/version_site.py --write`. Run `python3 tools/version_site.py` and `node tests/test_site_release.js` before committing to verify asset URLs, integrity hashes and the write guard.

## Development

To develop: open `dashboard.html` directly in a browser, or use a local HTTP server (required for Google OAuth and Sheets API):

```bash
python3 -m http.server 8137
# then open http://127.0.0.1:8137/dashboard.html?preview=local
```

Deploy only after Oleg explicitly requests a push. Check repository visibility and outgoing commits first; verify remote files afterwards.

## Architecture

### Single-file structure (`dashboard.html`)

All CSS, HTML, and JavaScript live in one file in this order:

1. **`<style>`** — CSS variables, layout (`.page-grid` 2×2 CSS Grid), component styles. Uses CSS custom properties (`--bg`, `--green`, `--amber`, `--red`, `--blue`, etc.) for theming.
2. **Google login** - `pulse-access.js`, Google OAuth drive.file + Picker and fail-closed direct Sheets loading. See `docs/GOOGLE_ACCESS_STEPS.md`.
3. **Config `<script>`** - Google Sheets constants (`SHEET_ID`, `SHEET_NAME`), plan defaults (`PLAN`, `PLAN_TOTAL`), read-only shared settings from Настройки_Пульса (local preview may use `opora_settings_v3`), salary calculation helpers.
4. **Main HTML** - statistics toolbar with segment filters, calendar, stats strip, manager rating table and charts.
5. **Main `<script>`** — all application logic (data loading, rendering, modals, charts).
6. **Modal HTML** — day modal, ZP (salary) modal, settings panel injected at the bottom of `<body>`.

### Data flow (approved release, 27.11.2026)

Local protected version: Google Auth -> Picker grant -> Sheets API -> per-user IndexedDB cache -> adaptPulseRows -> allRows -> render.
Revision and settings are read before cache use. Never show cached data on a fresh page without online permission.
Hire dates and legacy settings come from Настройки_Пульса. The owner can edit
sales plans and monthly payroll targets through the UI. See pulse-plan-store.js
for the two writable sheet names and the dated backup created on first save.
Published version still uses Google Sheets until an explicitly approved migration.
Oleg approved publishing this version on 27.11.2026. RawData_BFL remains intact.
Future pushes require a new explicit request.

The new typed feed is documented in DATA_SOURCE.md. `deal` rows carry accepted
sales, `meeting` rows carry conducted smart-process meetings, and `portfolio`
rows carry current sales stages independently. `meta` validates snapshot count
and version. Oleg approved full client names for deals and meetings in AD;
AC surnames remain for compatibility. No phones or contract numbers. AE contains
independent employee/day paid-invoice aggregates. AF contains deal payments;
AG links meetings to current contract agents, including unpaid contracts.
See DATA_SOURCE.md for unknown links and payment limitations.

The adapter preserves internal COL slots: datePaid only for sales, dateCreated
only for conducted meetings. Employee and source belong to each event; meeting
rows do not inherit them from the linked deal. #1=OFB, #2=AGB, #3=R, #4=OP.
Portfolio rows remain accepted for feed compatibility, but their separate section is removed.

Period and manager filters remain client-side. Manager choices include employees
with meetings only, so these meetings stay in denominators. Salary eligibility
remains limited to employees with sales in the selected period, as before.

### Salary calculation (`calcZP`)

Called only in single-month mode using that month's ZP_PARAMS. New months default
to 16 deals, 25% / 65% and 225,000 ₽. Historical payroll uses the archived values.
Components:
- **Оклад**: 30,000 ₽ prorated by working days
- **Надбавка за стаж**: 2,000 ₽/year prorated, based on `settings.startDates`
- **KPI (сделки)**: 72,000 ₽ base ± 5,000/deal above plan, −4,500/deal below
- **Конв. #1**: base 18,000 ₽, threshold 15%, plan 25%
- **Конв. #2–4**: base 18,000 ₽, threshold 45%, plan 65%
- **Средний чек**: base 12,000 ₽, threshold 150k, plan 225k

### Conversion calculation

Period flows: accepted sales / conducted meetings, with each event's own date,
source and employee. Conversion may exceed 100%. Single-month manager ranking
and salary use the existing current + two previous months window. Multi-month
selections use the selected period. Totals are ratios of sums.

Meetings are available from April 2025. Older periods show no data; salary is
not calculated when any month of its three-month denominator is unavailable.
Missing denominators display a dash. Salary coefficients and calcZP are unchanged.

### Views

Only **Статистика** remains, with `#page-grid` (2-column CSS grid).
The local cockpit branch places all eight segment filters in one header panel.
Selected values are removable chips inside the header. Years and months allow
multi-selection. Manager average checks show total / BFL / all other contracts inline;
the salary formula retains its original total average check.
Five tiles, manager ranking with the daily chart, and four compact lower cards
fit the November snapshot at 1440x900 and 1920x1080. At <=1100px the layout stacks.
The portfolio section and view switching were removed at Oleg's request.
The day strip retains its original cutoff behavior. See COCKPIT.md and
COST_RANKING_REDESIGN.md for acceptance. The latter includes the latest grouped
ranking, unmodified payroll breakdown, cost comparison and preliminary estimates.
A4 pagination of the latest version is not yet confirmed.

### Charts

Uses **Chart.js 4.4.1** (CDN). Two charts:
- `dynChart`: monthly dynamics in a dialog. Deals / sum / average / conversion /
  cost each have one Y scale with explicit units. `monthlyViewConfig` selects
  presentation from unchanged aggregates. Mode persists in `opora_dyn_mode_v1`;
  default deals, last 12 calendar months. Years allow multi-selection.
- `dailyChart`: daily counts and cumulative fact / forecast / plan. Clicking a
  bar opens the day modal. Agents are initially hidden, available in the legend.
The 14-month miniature uses HTML bars and opens the existing month list.

### Modals

- **Day modal** (`openDayModal`) — conducted meetings + accepted sales on a specific day
- **ZP modal** (`openZpModal`) — full salary breakdown + conversion detail tables (last 3 months of meetings/deals per manager)
- **Plans** (`openPlans`) - department allocations, manager templates and personal plans. Employees open the read-only view from Settings.
- **Goods** - separate contracts and included products by department or manager. The trustee deposit stays in the contract amount.
- **Settings panel** (`openSettings`) - shared sheet link and the owner's monthly payroll fields

## Current status

See HANDOFF.md. Automatic upload follows each verified local refresh.
No Firebase presence or settings writes exist in the new version.
Oleg accepted this copy and approved release on 27.11.2026. Verify all remote
files and the actual Pages response after pushing; automatic uploads are separate.

Validation:

```bash
node tests/test_pulse_source.js
node tests/test_google_sheets.js
node tests/test_google_regression.js
node tests/test_login_states.js
node tests/test_login_data.js
node tests/test_google_access_browser.js
git diff --check
```

Optionally set PULSE_FEED to the ignored output of b24-rawdata/legacy_export.py
and PULSE_CSV to the actual Google CSV to reconcile every month.

Fixed 27 November numeric tests need their matching historical input; do not rewrite their baselines to hide data drift. Google regression compares before/after on the same current feed and settings. Test data lives in ignored out/.

Fixed-date payroll and activity tests use the accepted private controls in `out/cockpit/staff-controls.json`. Set `PULSE_STAFF_CONTROLS` to use another copy of the same fixture.
