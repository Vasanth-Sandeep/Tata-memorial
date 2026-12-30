# DvAIc hospital platform, ACTREC NSE Hospital

Patient tracking and navigation, Tele-ICU and multi-store pharmacy. Everything runs inside this system. RFID gateways, ICU cameras, vitals and payments are simulated.

## Run it

1. Install [Node.js](https://nodejs.org) 22.18 or newer, and [Git](https://git-scm.com).
2. Open a terminal and run these one at a time:

       git clone https://github.com/Vasanth-Sandeep/Tata-memorial.git
       cd Tata-memorial
       npm install
       npm run dev

3. Open http://localhost:4280 and choose a name under **Demo logins**.

The website, the backend and the database all start with that one command. There is no database to install and no settings file to fill in. The first start creates `data/hospital.db` with sample patients. Each computer has its own database, so changes made on one do not appear on another. Press Ctrl+C to stop.

If PowerShell says that running scripts is disabled, type `npm.cmd` instead of `npm`. If port 4280 is in use, choose another in PowerShell with `$env:PORT=4300` before `npm run dev`.

Logins and a presentation script are in [DEMO-GUIDE.md](DEMO-GUIDE.md). Open each role in its own browser tab: every tab keeps its own login.

| Command | What it does |
|---|---|
| `npm run dev` | Start for development |
| `npm run build`, then `npm start` | Start the optimised version |
| `npm test` | Run the automated tests |
| `npm run typecheck` | Check types |
| `npm run reset-demo` | Start with fresh sample data; the old database moves to `data/backups` (stop the app first) |

## Where things are

| Path | Contents |
|---|---|
| `shared/map.ts` | Building plan, rooms, gateways and route finding. Replace with the real floor plan. |
| `shared/modules.ts` | Staff modules, and what each built-in role starts with. Menus and access checks follow this list. |
| `server/tracking.ts` | Wristbands, RFID reads, wrong-area logic, bookings, queues |
| `server/pharmacy.ts` | Stock, transfers, prescriptions, payment, tokens |
| `server/icu.ts` | Simulated vitals, alerts, limits |
| `server/seed.ts` | Services, medicines, staff logins |
| `server/demo.ts` | Sample patients and two weeks of activity |
| `src/pages/` | One file per portal |
| `data/hospital.db` | The database (created on first start) |

## Before real use

- Start with `DEMO=off` and `ADMIN_PASSWORD` set, using a new database. This leaves out the sample staff and patients and removes the one-click demo logins. Delete `DEMO-GUIDE.md` too.
- Set `RFID_KEY`. Real gateways then post `{ "tag": "482915", "reader": "GW-003" }` to `/api/gateway/read` with an `X-Gateway-Key` header.
- Put HTTPS in front, set up backups, and replace the simulated payment, camera and vitals.
- Alarm limits, medicine prices and the allergy check are samples. Clinicians and pharmacists must confirm them.
