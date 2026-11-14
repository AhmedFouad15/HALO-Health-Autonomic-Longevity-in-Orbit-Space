# HALO — Health & Autonomic Longevity in Orbit (NASA Space Apps Challenge)

**HALO (ASTRO-VITAL)** is an integrated astronaut health monitoring and clinical decision-support workstation built for the **NASA Space Apps Challenge** (*"Health Monitoring Software for Astronauts"*). It combines a **Node.js + Express + SQLite clinical backend** (16-body-part health engine, 11-condition spaceflight diagnosis engine, and ACTIS VTE screening pathway) with an **interactive React + TypeScript + Three.js 3D anatomical hologram frontend** featuring both an **Astronaut Workstation View** and an **Earth Command Center View**.

---

## 1. Quick Start — How to Run in One Command

### Prerequisites
- **Node.js** `v18+` (tested on `v20` / `v22`)
- **npm** `v9+`

### Install & Start (Single Command)
From the project root (`HALO-Health-Autonomic-Longevity-in-Orbit-Space`):

```bash
# 1. Install root (frontend) and backend dependencies (first time only)
npm install --legacy-peer-deps
cd backend && npm install && cd ..

# 2. Start BOTH the SQLite Backend (port 3001) and Vite Frontend (port 3000) in DEMO_MODE=true
npm run dev
```

*(Alias: `npm run start:all` runs the exact same unified launcher `scripts/start-all.mjs`.)*

### Ports & Environment Modes
- **Frontend UI (`http://localhost:3000`)**: React 19 + Three.js + Tailwind CSS workstation. Proxies all `/api/*` requests (except `/api/medical-guidance`) directly to the SQLite backend on `http://127.0.0.1:3001`.
- **Backend REST API (`http://localhost:3001`)**: Express + `better-sqlite3` server (`backend/server.js`) backed by `backend/database/space_health.db`.
- **`DEMO_MODE=true` (Default in `.env.example` and `npm run dev`)**:
  - Skips Google/Firebase authentication and disables all Firestore reads/writes.
  - Connects both the **Astronaut View** and **Command Center View** to the live SQLite backend via 5-second polling (`src/services/backendAdapter.ts`).
  - Enables the **Restore Nominal / Reset Demo** button (`POST /api/admin/reset-demo`), which re-seeds all 8 astronauts with fresh timestamps anchored to today (`UTC`) and re-evaluates all scores, body parts, and alerts.
- **`DEMO_MODE=false`**:
  - Restores the original Google login (`AuthGate`) and Firebase Firestore flow untouched, while returning `403 Forbidden` on `POST /api/admin/reset-demo`.

### Running the Test Suites
```bash
# Run all 5 backend test suites (thresholds, db, healthEngine, diagnosisEngine, api)
npm run test:backend

# Run frontend adapter unit tests + live backend end-to-end verification suite
npm run test:frontend

# Run TypeScript typechecking
npm run lint
```

---

## 2. Step-by-Step Judge Demo Script

Before starting a live demonstration, click **"Restore Nominal (Reset Demo)"** in the Astronaut View (*Quick Telemetry Simulation*) or Command Center header, or run:
```bash
curl -X POST http://localhost:3001/api/admin/reset-demo
```

### Part A — Astronaut Workstation View (`Astronaut View` tab)
Use the **Crew Roster** selector in the top-right panel to inspect the 8 seeded astronauts across 2 spacecraft:

1. **`[1] Cmdr. Elena Vance` (Spacecraft 1 — Nominal Baseline)**:
   - **Score**: `100%` (Penalty `-0`, Cap `None`).
   - **3D Hologram & 16 Body Parts**: All 7 anatomical 3D zones and all 16 backend body parts are **green (`nominal`)**.
   - **Interactive Soreness Test**: Click Elena's **Lower Limbs** on the 3D body -> click **"It Hurts / Sore"** -> select **`Left Knee`** (`left_knee`) from the 16-body-part dropdown -> slide soreness to **`7/10 (Acute)`** -> Submit. Watch her `left_knee` turn **red**, the `lower_limbs` 3D zone turn **critical**, and her health score cap at **`75%`** (*"Capped at 75 (1 red body part(s): left_knee; uncapped was 100)"*). Click **"Mark Resolved (Clear Soreness 0/10)"** to log `0/10` and restore her to `100%`.

2. **`[2] Dr. Marcus Chen` (Spacecraft 1 — Sleep Deprivation & Circadian Strain)**:
   - **Score**: `65.3%` (Penalty `-4`, Cap `None` because uncapped score is already `<= 75`).
   - **Telemetry & Diagnosis**: Averaging `5.2 hours` of sleep (`< 5.5h` critical cutoff), low HRV (`~36 ms`), high fatigue (`7/10`), and logged symptom `burned_out`.
   - **3D Hologram**: `brain` is **red** (`cranial_ocular` critical), matched to **`behavioral_circadian_strain`** (*Behavioral & Circadian Desynchrony Strain*, `stage: active_advisory`, `confidence: high`, `evidenceLevel: general_nasa_hazard_page`).

3. **`[3] Spec. Aria Rostova` (Spacecraft 1 — Solar Particle Event Radiation Spike)**:
   - **Score**: `65%` (Penalty `-8`, **Capped at 65** because 5 body parts are red: `head`, `brain`, `eyes`, `heart`, `abdomen`; uncapped was `79.3%`).
   - **Diagnosis**: Matched to **`acute_radiation_spe`** (`stage: storm_shelter_advisory`, daily radiation `> 2.0 mSv/day`), advising immediate relocation to the polyethylene-shielded storm bay.

4. **`[4] Pilot Liam O’Connor` & `[8] Spec. Chloe Dubois` (Pending Today's Check-In)**:
   - Both show **`loggedInToday: false`** (*Pending Check-In*).
   - Select **Liam (`ID 4`)**, fill out his **Daily Blueprint Check-In** (Mood, Fatigue, Stress, Exercise Minutes, Fluid Intake L) and click **"Submit Daily Check-In + Vitals"**. Liam immediately switches to **`loggedInToday: true`** and earns daily vitals streak points (stored in `localStorage` keyed by astronaut and date).

5. **`[5] Cmdr. Kenji Takahashi` (Spacecraft 2 — Hypoxia + Possible VTE Clot Screening)**:
   - **Score**: `53.6%` (Diagnosis Penalty capped at `-15`).
   - **3D Hologram & Body Parts**: `heart`, `lungs`, `chest`, `brain`, and `legs` are **red**.
   - **ACTIS VTE Pathway**: Click Kenji's **Lower Limbs** (`legs`). He has an ACTIS D-dimer of `820 ng/mL` (`>= 500 ng/mL`). The diagnosis engine matches **`venous_thromboembolism`** at **`stage: possible_needs_ultrasound`** (`confidence: high`), explicitly listing **`evidenceMissing: ["ultrasound confirmation"]`** and badged as **`Protocol reference, pending verification`** (`unsourced_pasted_document`). **VTE is never labeled "confirmed" from D-dimer alone.**
   - Open the **Clinical Logs (Symptom / ACTIS / EVA)** accordion on the left panel -> enter a normal follow-up ACTIS D-dimer of `210 ng/mL` (`< 500`) -> Submit to see VTE ruled out live.

6. **`[6] Eng. Sofia Al-Mansoor` (Spacecraft 2 — Post-EVA Decompression Sickness)**:
   - **Score**: `75%` (Penalty `-12`, **Capped at 75** due to 1 red body part: `left_shoulder`; uncapped was `88%`).
   - **Diagnosis**: Completed an EVA within the last 24 hours and logged `joint_bends_pain` (`7/10`) on `left_shoulder`. Matches **`decompression_sickness`** (`stage: post_eva_dcs_alert`), coloring her named joint (`left_shoulder`) **red** and secondary joints (`right_shoulder`, `left_knee`, `right_knee`, `lungs`, `brain`) **yellow**.

7. **`[7] Dr. Mateo Silva` (Spacecraft 2 — Exercise Countermeasure Deficit)**:
   - **Score**: `92%` (Penalty `-8`).
   - **Diagnosis**: Averaging `< 45 min/day` of ARED/cardio exercise over the last 3 days. Matches **`deconditioning`** (`stage: countermeasure_deficit`, `confidence: medium`) and **`cabin_co2_hypercapnia`**, lighting up only primary body parts (`legs: yellow`, `heart: yellow`, `head: yellow` — 3 non-green parts total).

### Part B — Earth Command Center View (`Command Center` tab)
1. **Fleet Overview (`GET /api/fleet`)**:
   - Displays the **2 real spacecraft**:
     - **Spacecraft #1 (`Artemis IV Lunar Gateway`)**: 4 Crew, 3/4 Logged In Today, Average Score, Active Alerts by color, and **`0` spacecraft-wide conditions** (*Nominal Habitat Environment*).
     - **Spacecraft #2 (`Orion Deep-Space Transit`)**: 4 Crew, 3/4 Logged In Today, Average Score, Active Alerts by color, and the spacecraft-wide condition **`cabin_co2_hypercapnia`** (*Cabin CO2 Elevation / Mild Hypercapnia Exposure*, `> 4.0 mmHg` across all 4 crew).
   - Any spacecraft metadata not tracked in SQLite (`Orbit`, `Shielding`) honestly displays **`N/A`**.
2. **Spacecraft Drill-Down (`GET /api/spacecraft/:id`)**:
   - Click **"Drill Down Crew Roster"** on either spacecraft card to inspect the crew table (Numeric ID `#1..#8`, Name, Ring ID `OURA-GEN4-0X`, Logged In Today, Health Score, Worst Body Part Status).
3. **Live Read-Only 3D Astronaut Mirror (`GET /api/astronaut/:id/mirror`)**:
   - Click **"Open Live 3D Mirror & Report"** on **Cmdr. Kenji Takahashi (`#5`)**.
   - Shows the exact same 3D body colors, 16 body parts, honest quick stats (`Cabin O2: N/A`, `SpO2`, `Resting HR`, `Sleep Efficiency`, `Exercise Goal`, `Body Temp`), checklist progress, and report log as Kenji's own workstation, refreshed every 5 seconds.
   - **Send Earth Ground Directive (`POST /api/astronaut/:id/directive`)**: Enter a title and instructions in the left panel and click **"Transmit to Crew"**. It immediately saves to SQLite and appears in the astronaut's report log as `Earth directive: ...`.
   - **Mark Resolved Rule**: Click a sensor-driven red zone (e.g., Kenji's `cardiopulmonary`) and click **"Mark Resolved"** -> displays: *"Sensor-driven alert: resolves automatically when telemetry readings return to green."* Click **"Mark Resolved"** on a manual-soreness zone -> posts `soreness_level: 0` and clears the soreness alert.

---

## 3. System Architecture & Real Sensor Ingestion

```mermaid
flowchart LR
  subgraph Sensors["Wearable & Habitat Telemetry"]
    Ring["Oura Ring Gen 4\n(RHR, HRV, SpO2, Temp, Sleep)"]
    Hab["Spacecraft & Habitat Sensors\n(Radiation mSv/d, Cabin CO2 mmHg)"]
    Crew["Crew & Flight Surgeon Inputs\n(Checklists, Soreness, Symptoms, ACTIS, EVA)"]
  end

  subgraph Backend["Node.js + Express + SQLite Backend (Port 3001)"]
    Ingest["POST /api/ingest\n& Crew POST Routes"]
    DB[("SQLite Database\nspace_health.db")]
    Thresholds["config/thresholds.js\n& config/conditions.js"]
    HE["services/healthEngine.js\n16 Body Parts + Score + Caps"]
    DE["services/diagnosisEngine.js\n11 Conditions + ACTIS VTE"]
    API["REST API (/api/*)\n{ ok: true, data }"]
  end

  subgraph Frontend["React + TypeScript + Three.js Frontend (Port 3000)"]
    Adapter["backendApi.ts & backendAdapter.ts\n5-Second Poller + 16->7 Zone Merge"]
    AstroView["Astronaut Workstation View\n3D Hologram + Diagnostics + Check-In"]
    CmdView["Earth Command Center View\nFleet Overview + Roster + Live 3D Mirror"]
  end

  Ring --> Ingest
  Hab --> Ingest
  Crew --> Ingest
  Ingest --> DB
  DB --> HE
  DB --> DE
  Thresholds --> HE
  Thresholds --> DE
  DE --> HE
  HE --> API
  DE --> API
  API --> Adapter
  Adapter --> AstroView
  Adapter --> CmdView
```

### Simulated Data vs. Real Hardware Ingestion
- **All current crew data in `space_health.db` is simulated** (generated deterministically by `backend/database/seed.js` for 8 astronauts over 7 days, or injected via the UI's 24-hour simulation buttons with `source: 'simulation'`).
- **How Real Oura Ring & Spacecraft Sensor Data Enters**:
  Real wearable or habitat telemetry is ingested via `POST /api/ingest` (`backend/routes/ingestRoutes.js`), which accepts batches of timestamped readings from `source: 'ring' | 'spacecraft_sensor' | 'habitat_sensor'`, validates each metric against `METRIC_THRESHOLDS`, inserts them into `ring_readings` in a single SQLite transaction, and triggers `evaluateAstronaut()` to recompute 24-hour rolling averages, 16 body-part statuses, matched conditions, alerts, and health scores:
  ```json
  POST /api/ingest
  {
    "astronaut_id": 1,
    "source": "ring",
    "readings": [
      { "timestamp": "2026-11-14T12:00:00Z", "metric": "resting_heart_rate", "value": 61.5 },
      { "timestamp": "2026-11-14T12:00:00Z", "metric": "hrv", "value": 68.0 },
      { "timestamp": "2026-11-14T12:00:00Z", "metric": "spo2", "value": 98.2 },
      { "timestamp": "2026-11-14T12:00:00Z", "metric": "body_temperature", "value": 36.8 }
    ]
  }
  ```

---

## 4. Honesty, Evidence Transparency & Clinical Disclaimer

> **IMPORTANT CLINICAL DISCLAIMER**
> This application is an educational and hackathon decision-support prototype built for the NASA Space Apps Challenge. **It is NOT a certified medical device** and must not be used for real-world clinical diagnosis or treatment. All medication names and clinical pathways are protocol reference notes only. **A qualified Flight Surgeon is always the final authority on astronaut health and medical interventions.**

### A. Sourced Concepts vs. Team Engineering Decisions
| Component | Sourced from Official NASA HRP / CSA Pages | Team Engineering Decision (Hackathon Model) |
| :--- | :--- | :--- |
| **Spaceflight Hazard Framework** | NASA HRP 5 Hazards (**H-S-I-D-G**: Hostile/Closed Environment, Space Radiation, Isolation & Confinement, Distance from Earth, Altered Gravity) and CSA radiation dosimetry concepts. | Mapping the 5 hazards onto 16 discrete body parts (`backend/config/thresholds.js`) and merging those 16 parts into 7 3D hologram zones (`src/services/backendAdapter.ts`). |
| **Health Score Formula (`0–100`)** | Multi-system physiological monitoring (sleep, cardiovascular/autonomic, radiation, behavioral/subjective, musculoskeletal). | Exact component weights: **`30%` Sleep + `25%` Heart/Autonomic + `15%` Radiation + `15%` Subjective Check-In + `15%` Soreness**, plus missing-data weight redistribution. |
| **Red Body-Part Caps & Diagnosis Penalties** | Clinical principle that an acute localized crisis overrides a high average wellness score. | Exact caps and penalties: **`1–2` red body parts cap score at `75`**, **`>= 3` red body parts cap score at `65`**; matched conditions subtract **`-4` (yellow)** or **`-8` (red)** up to a maximum penalty of **`-15`**. |
| **Metric Numeric Cutoffs** | General clinical/aerospace physiology concepts (elevated CO2 headaches, sleep deficiency in orbit, SPE radiation sheltering, VTE awareness). | Exact numeric cutoffs in `thresholds.js` & `conditions.js`: Sleep duration `< 6.5h` (yellow) / `< 5.5h` (red); Resting HR `50–85 bpm` (green) / `> 100 bpm` (red); HRV `< 45 ms` (yellow) / `< 30 ms` (red); SpO2 `< 95%` (yellow) / `< 92%` (red); Daily Radiation `> 0.8 mSv/d` (yellow) / `> 2.0 mSv/d` (red); Cabin CO2 `> 4.0 mmHg` (yellow) / `> 4.5 mmHg` (red); ACTIS D-dimer `>= 500 ng/mL` (yellow) / `>= 1000 ng/mL` (red). |

### B. Conditions with `evidenceLevel: 'unsourced_pasted_document'`
In `backend/config/conditions.js`, every condition carries an explicit `evidenceLevel` field. The following **6 conditions** (and all specific medication lists in `flightSurgeonReference`) come from unverified team/competition reference notes (`evidenceLevel: 'unsourced_pasted_document'`) and are explicitly badged in the UI as **`"Protocol reference, pending verification"`**:
1. **`kidney_stone_or_trauma`** — *Suspected Nephrolithiasis (Kidney Stone) or Abdominal Trauma* (`verify: true`)
2. **`motion_sickness_or_dehydration`** — *Space Motion Sickness or Dehydration* (`verify: true`)
3. **`deconditioning`** — *Microgravity Musculoskeletal & Cardiovascular Deconditioning* (`verify: true`)
4. **`decompression_sickness`** — *Possible Post-EVA Decompression Sickness (DCS)* (`verify: true`)
5. **`cabin_co2_hypercapnia`** — *Cabin CO2 Elevation / Mild Hypercapnia Exposure* (`verify: true`)
6. **`venous_thromboembolism`** — *Spaceflight Venous Thromboembolism (VTE) Screening Pathway* (`verify: true`)
   - *Note:* All medication names in `flightSurgeonReference` across `conditions.js` (e.g., *ketorolac, tamsulosin, promethazine, ondansetron, ibuprofen, acetaminophen, loratadine, hydrocortisone, valacyclovir, enoxaparin, apixaban*) are also marked `unsourced_pasted_document` for Flight Surgeon reference only.

The remaining **5 conditions** (`behavioral_circadian_strain`, `acute_radiation_spe`, `hypoxia`, `viral_reactivation_dermatitis`, and `sans`) carry `evidenceLevel: 'general_nasa_hazard_page'` for their high-level hazard description while still flagging specific numeric triggers and medications for clinical verification.

### C. Known Limitations
1. **SANS (`sans`, Tier 2) Is Not Auto-Detected from Ring Telemetry**: Spaceflight Associated Neuro-ocular Syndrome requires onboard Optical Coherence Tomography (OCT), ocular ultrasound, or fundoscopy hardware; a wearable ring cannot detect optic disc edema.
2. **No Onboard Ultrasound Hardware Connected**: The ACTIS D-dimer pathway (`venous_thromboembolism`) is a screening trigger only. Even when D-dimer is elevated (`>= 500 ng/mL`), the engine caps the stage at `possible_needs_ultrasound` (or `test_recommended`) and always reports `evidenceMissing: ["ultrasound confirmation"]`.
3. **Cabin O2 Is Not Measured in the Backend**: Because the backend database tracks `cabin_co2` (`mmHg`) and blood `spo2` (`%`) but not ambient cabin `O2 %`, the UI honestly displays **`Cabin O2: N/A`** rather than substituting blood oxygen saturation.
4. **Simulated Crew Dataset**: All 8 crew profiles and 7-day telemetry histories in `backend/database/seed.js` are synthetic scenarios designed to exercise every threshold, score cap, and diagnostic rule.

---

## 5. Official Resources & References

- **NASA Human Research Program (HRP) — 5 Hazards of Human Spaceflight**:
  [https://www.nasa.gov/hrp/hazards/](https://www.nasa.gov/hrp/hazards/)
- **NASA Human Research Program (HRP) — Risks in Space**:
  [https://www.nasa.gov/hrp/risks/](https://www.nasa.gov/hrp/risks/)
- **Canadian Space Agency (CSA) — Monitoring Radiation to Protect Astronaut Health (Feb 26, 2026)**:
  [https://www.asc-csa.gc.ca/eng/news/articles/2026/2026-02-26-monitoring-radiation-astronaut-health.asp](https://www.asc-csa.gc.ca/eng/news/articles/2026/2026-02-26-monitoring-radiation-astronaut-health.asp)
- **Backend REST API Documentation**:
  [`backend/docs/API.md`](./backend/docs/API.md)
