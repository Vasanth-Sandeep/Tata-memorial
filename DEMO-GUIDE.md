# Presenter guide

All patients, staff, phone numbers and figures are fictional. RFID, cameras, vitals and payments are simulated. Please say so to the audience.

## Logins

Open http://localhost:4280 in a separate browser tab for each role. Each tab keeps its own login.

**Quickest way:** select a name under **Demo logins** on the sign-in page. No password is needed. The usernames and passwords below also work.

**Hospital staff** (password for all: `Actrec@2026`)

| Username | Who | Shows |
|---|---|---|
| `admin` | Vikram Desai | Overview, live tracking, log, simulator, pharmacy summary |
| `reception` | Pooja Nair | Registration, booking, wristbands |
| `doctor` | Dr. Meera Joshi | Her queue, prescriptions, Tele-ICU |
| `nurse` | Sister Anjali Thomas | Tele-ICU, queues |
| `pharmacist` | Rohan Patil | Central pharmacy |
| `pharmacist1`, `pharmacist2` | Sneha Kamat, Imran Qureshi | Satellite pharmacies 1 and 2 |

Also available: `doctor2` (Dr. Arjun Rao), `doctor3` (Dr. Farah Sheikh), `doctor4` (Dr. Nikhil Bose).

**Patients** (PIN for all: `246810`)

| Hospital ID | Who | Use for |
|---|---|---|
| `NSE-10001` | Ananya Kulkarni | The main story |
| `NSE-10010` | Ramesh Iyer | ICU bed 6, family view |

## Give a user their own modules

1. Sign in as `admin` and open **Users and modules**.
2. Select **Add user** and choose a role. For anything not listed, such as Lab technician or Billing, choose **Create a new role** and type its name.
3. Tick what they can open. Any module can be given to any role. Then select **Create login**.
4. That person signs in under **Hospital staff** and sees only those modules.

To change someone later, select their name, tick or untick, and select **Save**. If they are signed in, their menu changes at once. **Save for every pharmacist** (or doctor, nurse and so on) applies the same choice to everyone with that role.

Two things stay with the profession: only doctors can prescribe, and only doctors and nurses can act on ICU patients. **Users and modules** lets a person give anyone any access, so give it with care.

## 10 minutes before

1. Sign in as `admin` and open **RFID simulator**.
2. Select **Start again**, then **Delete and start again**. This clears rehearsals and sets all times around the current time.
3. Open tabs for the patient (`NSE-10001`), `pharmacist`, `doctor` and `reception`, and sign in to each.

Best between 9 am and 6 pm, when bookings and queues look most natural.

## The story (about 12 minutes)

1. **Hospital overview** (admin). Patients in the building, arrivals, three wrong-area alerts today, ICU beds, sales.
2. **Registration** (reception). Nandini Gupta is booked but has no wristband. In **Register and wristband** choose **Already registered**, select her, and enter `559204`.
3. **Wrong place** (admin, then patient). In **RFID simulator** choose Ananya Kulkarni. On the second floor select **IPD wards**. Her own tab turns red with the way back, and admin is told.
4. **Right place**. Select **Walk to OPD**. She gets a queue token, and the entry time is in **Movement log**.
5. **Directions** (patient). Open **Directions** to show the route and lifts.
6. **Doctor**. Call Ananya in, then **Prescribe**. Try Amoxicillin: her penicillin allergy blocks it until it is confirmed.
7. **Pay and token** (patient). In **Medicines**, review and pay for the prescription. A token appears for the patient and in the central pharmacy.
8. **Pickup** (pharmacist). Pack, mark ready, type the token, hand over.
9. **Stock** (admin). **Pharmacy summary** shows all three pharmacies. In **Transfers**, 500 Paracetamol is waiting to go from Central to Satellite 1. Approve it as `pharmacist` and receive it as `pharmacist1`.
10. **Tele-ICU** (doctor). Open bed 6, scroll to **Simulated readings** and select **Worsen**. Alerts start within a minute. Open `NSE-10010` to show what the family sees.

## If something goes wrong

- **Page does not open:** the app is not running. In the project folder run `npm run dev`.
- **"Too many wrong attempts":** wait 5 minutes, or use another login.
- **The story is in a mess:** use **Start again**. Everyone stays signed in.

Do not enter real patient details. **Start again** deletes every patient, booking and order added. Staff logins and their modules are kept.
