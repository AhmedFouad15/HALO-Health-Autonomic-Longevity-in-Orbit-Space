# ASTRO-VITAL // Backend API Reference (`docs/API.md`)

All endpoints return JSON using a single envelope format:
- **Success (`200 OK`):** `{ "ok": true, "data": { ... } }`
- **Error (`400 Bad Request` / `404 Not Found`):** `{ "ok": false, "error": "Human-readable message" }`

*(Only `GET /api/health-check` returns `{ "status": "ok" }` for backward compatibility.)*

---

## 1. `GET /api/health-check`
**Purpose:** Quick server heartbeat check.
- **Request:** `GET http://localhost:3000/api/health-check`
- **Response:**
```json
{
  "status": "ok"
}
```

---

## 2. `GET /api/astronaut/:id/status`
**Purpose:** View 1 header, quick stats (heart, sleep, radiation, cabin CO2), Blueprint health optimization score, mission clock, and today's check-in status.
- **Example Request:** `GET http://localhost:3000/api/astronaut/5/status`
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "astronaut": {
      "id": 5,
      "name": "Cmdr. Kenji Takahashi",
      "ringId": "OURA-GEN4-201",
      "spacecraftId": 2,
      "spacecraftName": "Orion Deep Space Transit"
    },
    "mission": {
      "missionStartDate": "2026-08-01",
      "missionDay": 105,
      "elapsedTime": "104d 21h 40m",
      "currentUtcDate": "2026-11-13T21:40:00.000Z"
    },
    "vitals": {
      "resting_heart_rate": {
        "value": 105.52,
        "unit": "bpm",
        "color": "red",
        "reason": "Critical: resting_heart_rate is too high at 105.52 bpm (critical above 100 bpm). Measures how many times the heart beats per minute while at rest; microgravity fluid shifts and stress can push it too high or too low."
      },
      "hrv": {
        "value": 42.78,
        "unit": "ms",
        "color": "yellow",
        "reason": "Warning: hrv is low at 42.78 ms (normal starts at 45 ms). Heart Rate Variability tracks recovery and nervous system balance; a drop means high stress, poor recovery, or illness."
      },
      "spo2": {
        "value": 91.12,
        "unit": "%",
        "color": "red",
        "reason": "Critical: spo2 is too low at 91.12 % (critical below 92 %). Percentage of oxygen carried by red blood cells; drops can signal lung issues or low cabin oxygen levels."
      },
      "body_temperature": { "value": 36.79, "unit": "°C", "color": "green", "reason": null },
      "sleep_duration": { "value": 7.28, "unit": "hours", "color": "green", "reason": null },
      "deep_sleep_pct": { "value": 19.3, "unit": "%", "color": "green", "reason": null },
      "rem_sleep_pct": { "value": 19.3, "unit": "%", "color": "yellow", "reason": "Warning: rem_sleep_pct is low at 19.3 % (normal starts at 20 %)." },
      "sleep_efficiency": { "value": 89.6, "unit": "%", "color": "green", "reason": null },
      "daily_radiation_dose_rate": { "value": 0.53, "unit": "mSv/day", "color": "green", "reason": null },
      "cumulative_radiation_dose": { "value": 112.05, "unit": "mSv", "color": "green", "reason": null },
      "cabin_co2": { "value": 4.35, "unit": "mmHg", "color": "yellow", "reason": "Warning: cabin_co2 is elevated at 4.35 mmHg (normal up to 4 mmHg)." },
      "d_dimer": { "value": 820, "unit": "ng/mL", "color": "yellow", "reason": "Warning: d_dimer is elevated at 820 ng/mL (normal up to 500 ng/mL)." }
    },
    "healthScore": {
      "score": 53.6,
      "uncappedScore": 53.6,
      "confidence": 1,
      "diagnosisPenalty": 15,
      "capApplied": null
    },
    "checklistDoneToday": true,
    "todayChecklist": {
      "id": 135,
      "astronaut_id": 5,
      "date": "2026-11-13",
      "mood": 5,
      "fatigue": 8,
      "stress": 7,
      "exercise_minutes": 72,
      "fluid_intake_l": 1.2
    },
    "activeAlertsCount": 8
  }
}
```

---

## 3. `GET /api/astronaut/:id/body-parts`
**Purpose:** Returns all 16 clickable 3D hologram body parts (`green`, `yellow`, `red`), reasons, `primaryAdvice`, and ranked `conditions[]`.
- **Example Request:** `GET http://localhost:3000/api/astronaut/5/body-parts`
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "astronautId": 5,
    "bodyParts": [
      {
        "id": "heart",
        "label": "Heart & Cardiovascular System",
        "status": "red",
        "reasons": [
          "Critical: resting_heart_rate is too high at 105.52 bpm (critical above 100 bpm).",
          "Matched condition: Arterial Hypoxia / Cabin Partial-Pressure O2 Drop (critical_hypoxia, RED)",
          "Matched condition: Spaceflight Venous Thromboembolism (VTE) Screening Pathway (possible_needs_ultrasound, YELLOW)"
        ],
        "primaryAdvice": "Don portable emergency breathing mask (100% O2 supply) and cease physical exertion immediately. Cross-check spacecraft ECLSS cabin O2 and total pressure sensors to rule out habitat leak or scrubber fault. Perform seated pulse-oximetry re-verification after warming fingers to rule out sensor perfusion artifact.",
        "conditions": [
          {
            "conditionId": "hypoxia",
            "name": "Arterial Hypoxia / Cabin Partial-Pressure O2 Drop",
            "severity": "red",
            "stage": "critical_hypoxia",
            "confidence": "high",
            "evidenceLevel": "general_nasa_hazard_page",
            "evidenceUsed": ["spo2 91.12% (< warningLow 96%)", "spo2 critical (< 92%)", "resting_heart_rate 105.52 bpm (> warningHigh 85 bpm)", "symptom_log 'dizzy' (7/10)"],
            "evidenceMissing": []
          },
          {
            "conditionId": "venous_thromboembolism",
            "name": "Spaceflight Venous Thromboembolism (VTE) Screening Pathway",
            "severity": "red",
            "stage": "possible_needs_ultrasound",
            "confidence": "high",
            "evidenceLevel": "unsourced_pasted_document",
            "evidenceUsed": ["resting_heart_rate 105.52 bpm (> 85 bpm)", "fluid_intake_l 1.2 L (< 1.5 L)", "ACTIS d_dimer 820 ng/mL (>= warningHigh 500 ng/mL)"],
            "evidenceMissing": ["ultrasound confirmation"]
          }
        ]
      }
    ]
  }
}
```

---

## 4. `GET /api/astronaut/:id/reports?limit=50`
**Purpose:** Returns the narrative `report_log` feed, newest first.
- **Example Request:** `GET http://localhost:3000/api/astronaut/2/reports?limit=3`
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "astronautId": 2,
    "count": 3,
    "reports": [
      {
        "id": 28,
        "astronaut_id": 2,
        "timestamp": "2026-11-13T20:00:00.000Z",
        "type": "note",
        "message": "Logged symptom burned_out (8/10) and lower_back soreness (5/10)."
      },
      {
        "id": 27,
        "astronaut_id": 2,
        "timestamp": "2026-11-13T08:00:00.000Z",
        "type": "checklist_complete",
        "message": "Dr. Marcus Chen completed daily check-in (Mood: 4/10, Fatigue: 8/10, Stress: 7/10, Exercise: 75m, Fluid: 2.66L)."
      }
    ]
  }
}
```

---

## 5. `GET /api/astronaut/:id/mirror`
**Purpose:** Command Center (View 2) single-request mirroring payload containing `status`, `bodyParts`, latest 20 `reports`, and `checklistProgress`.
- **Example Request:** `GET http://localhost:3000/api/astronaut/1/mirror`
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "status": { "...": "same as GET /api/astronaut/1/status" },
    "bodyParts": [ "...16 body parts..." ],
    "reports": [ "...latest 20 report_log rows..." ],
    "checklistProgress": {
      "completedToday": true,
      "todayEntry": { "date": "2026-11-13", "mood": 8, "fatigue": 4, "stress": 2, "exercise_minutes": 86, "fluid_intake_l": 2.48 },
      "last7DaysCount": 7,
      "recentEntries": [ "..." ]
    }
  }
}
```

---

## 6. `POST /api/astronaut/:id/checklist`
**Purpose:** Upserts today's manual subjective checklist (one row per day), logs `checklist_complete`, and re-evaluates the astronaut.
- **Example Request:** `POST http://localhost:3000/api/astronaut/4/checklist`
```json
{
  "mood": 8,
  "fatigue": 3,
  "stress": 2,
  "exercise_minutes": 75,
  "fluid_intake_l": 2.5
}
```
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "loggedInToday": true,
    "checklist": {
      "id": 216,
      "astronaut_id": 4,
      "date": "2026-11-13",
      "mood": 8,
      "fatigue": 3,
      "stress": 2,
      "exercise_minutes": 75,
      "fluid_intake_l": 2.5
    },
    "healthScore": {
      "astronautId": 4,
      "score": 100,
      "uncappedScore": 100,
      "diagnosisPenalty": 0,
      "capApplied": null,
      "confidence": 1
    }
  }
}
```

---

## 7. `POST /api/astronaut/:id/body-part-report`
**Purpose:** Logs manual soreness/pain (`0–10`) when an astronaut clicks a 3D hologram body part, re-evaluates alerts/scores, and immediately returns that body part's updated color and advice.
- **Example Request:** `POST http://localhost:3000/api/astronaut/1/body-part-report`
```json
{
  "body_part_id": "left_knee",
  "soreness_level": 7,
  "note": "Sharp patellar pain after treadmill harness load"
}
```
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "astronautId": 1,
    "bodyPart": {
      "id": "left_knee",
      "label": "Left Knee & Lower Leg",
      "status": "red",
      "reasons": [
        "Critical: manual soreness is 7 pain (0-10) (threshold >= 7). Note: \"Sharp patellar pain after treadmill harness load\""
      ],
      "advice": "[PLACEHOLDER - awaiting config/countermeasures.js] RED advisory for left_knee: Follow NASA HRP countermeasure protocol for Lower-limb muscle atrophy, cartilage thinning in weightlessness, and treadmill harness loading.",
      "primaryAdvice": "[PLACEHOLDER - awaiting config/countermeasures.js] RED advisory for left_knee: Follow NASA HRP countermeasure protocol for Lower-limb muscle atrophy, cartilage thinning in weightlessness, and treadmill harness loading.",
      "conditions": []
    },
    "healthScore": {
      "astronautId": 1,
      "score": 75,
      "uncappedScore": 100,
      "diagnosisPenalty": 0,
      "capApplied": "Capped at 75 (1 red body part(s): left_knee; uncapped was 100)",
      "confidence": 1
    }
  }
}
```

---

## 8. `POST /api/astronaut/:id/symptoms`
**Purpose:** Logs a clinical symptom (`symptom_key`, `severity` `1–10`, optional `body_part_id`), runs `runSymptomCheck`, re-evaluates alerts/scores, and returns matched conditions.
- **Example Request:** `POST http://localhost:3000/api/astronaut/4/symptoms`
```json
{
  "symptom_key": "nausea",
  "severity": 6,
  "body_part_id": "abdomen"
}
```
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "astronautId": 4,
    "symptomLogged": { "symptom_key": "nausea", "severity": 6, "body_part_id": "abdomen" },
    "matchedConditions": [
      {
        "conditionId": "motion_sickness_or_dehydration",
        "name": "Space Adaptation Motion Sickness (SMS) or Hypovolemic Dehydration",
        "severity": "yellow",
        "stage": "active_advisory",
        "confidence": "medium",
        "evidenceLevel": "unsourced_pasted_document"
      }
    ],
    "healthScore": { "score": 96, "diagnosisPenalty": 4 }
  }
}
```

---

## 9. `POST /api/astronaut/:id/actis`
**Purpose:** Logs a point-of-care ACTIS D-dimer blood test (`d_dimer_ng_ml`), runs `logActisTest`, re-evaluates VTE status and body parts, and returns updated matches.
- **Example Request:** `POST http://localhost:3000/api/astronaut/5/actis`
```json
{
  "d_dimer_ng_ml": 850
}
```
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "astronautId": 5,
    "d_dimer_ng_ml": 850,
    "matchedConditions": [
      {
        "conditionId": "venous_thromboembolism",
        "stage": "possible_needs_ultrasound",
        "evidenceMissing": ["ultrasound confirmation"]
      }
    ],
    "legsStatus": { "id": "legs", "status": "red" },
    "healthScore": { "score": 53.6, "diagnosisPenalty": 15 }
  }
}
```

---

## 10. `POST /api/astronaut/:id/eva`
**Purpose:** Logs an Extravehicular Activity (spacewalk) window (`start_time`, `end_time`) and re-evaluates post-EVA decompression sickness rules.
- **Example Request:** `POST http://localhost:3000/api/astronaut/6/eva`
```json
{
  "start_time": "2026-11-13T06:00:00.000Z",
  "end_time": "2026-11-13T12:00:00.000Z"
}
```
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "astronautId": 6,
    "eva": {
      "start_time": "2026-11-13T06:00:00.000Z",
      "end_time": "2026-11-13T12:00:00.000Z"
    },
    "healthScore": { "score": 75, "diagnosisPenalty": 12 }
  }
}
```

---

## 11. `POST /api/ingest`
**Purpose:** Batch-ingests automated sensor readings from Oura Rings (`ring`), spacecraft radiation sensors (`spacecraft_sensor`), or habitat environmental sensors (`habitat_sensor`). Rejects unknown metric names with `400 Bad Request`.
- **Example Request:** `POST http://localhost:3000/api/ingest`
```json
{
  "astronaut_id": 1,
  "source": "ring",
  "readings": [
    { "timestamp": "2026-11-13T22:30:00Z", "metric": "resting_heart_rate", "value": 60.2 },
    { "timestamp": "2026-11-13T22:30:00Z", "metric": "spo2", "value": 98.6 }
  ]
}
```
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "astronautId": 1,
    "ingestedCount": 2,
    "alertSummary": { "opened": 0, "updated": 0, "resolved": 0, "unchanged": 0 },
    "healthScore": { "score": 100, "diagnosisPenalty": 0, "capApplied": null }
  }
}
```

---

## 12. `GET /api/crew?spacecraftId=`
**Purpose:** View 1 Crew Sidebar list showing who has logged in today, their circular health bar score, and their worst body-part status.
- **Example Request:** `GET http://localhost:3000/api/crew?spacecraftId=1`
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "count": 4,
    "crew": [
      { "id": 1, "name": "Cmdr. Elena Vance", "ringId": "OURA-GEN4-101", "spacecraftId": 1, "loggedInToday": true, "score": 100, "worstBodyPartStatus": "green" },
      { "id": 2, "name": "Dr. Marcus Chen", "ringId": "OURA-GEN4-102", "spacecraftId": 1, "loggedInToday": true, "score": 67.7, "worstBodyPartStatus": "yellow" },
      { "id": 3, "name": "Spec. Aria Rostova", "ringId": "OURA-GEN4-103", "spacecraftId": 1, "loggedInToday": true, "score": 65, "worstBodyPartStatus": "red" },
      { "id": 4, "name": "Pilot Liam O’Connor", "ringId": "OURA-GEN4-104", "spacecraftId": 1, "loggedInToday": false, "score": 100, "worstBodyPartStatus": "green" }
    ]
  }
}
```

---

## 13. `GET /api/fleet`
**Purpose:** View 2 Command Center Fleet Dashboard overview across all spacecraft, including spacecraft-wide environmental conditions (matched for every crew member on that spacecraft, such as `cabin_co2_hypercapnia`).
- **Example Request:** `GET http://localhost:3000/api/fleet`
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "totalSpacecraft": 2,
    "totalCrew": 8,
    "totalLoggedInToday": 6,
    "fleetAverageScore": 81.2,
    "spacecraft": [
      {
        "id": 1,
        "name": "Artemis IV Lunar Gateway",
        "missionStartDate": "2026-06-15",
        "crewCount": 4,
        "loggedInToday": 3,
        "averageScore": 83.2,
        "activeAlertCounts": { "yellow": 10, "red": 5, "total": 15 },
        "spacecraftConditions": []
      },
      {
        "id": 2,
        "name": "Orion Deep Space Transit",
        "missionStartDate": "2026-08-01",
        "crewCount": 4,
        "loggedInToday": 3,
        "averageScore": 79.2,
        "activeAlertCounts": { "yellow": 22, "red": 6, "total": 28 },
        "spacecraftConditions": [
          {
            "conditionId": "cabin_co2_hypercapnia",
            "name": "Cabin CO2 Elevation / Mild Hypercapnia Exposure",
            "severity": "yellow",
            "stage": "elevated_cabin_co2",
            "evidenceLevel": "unsourced_pasted_document"
          }
        ]
      }
    ]
  }
}
```

---

## 14. `GET /api/spacecraft/:id`
**Purpose:** View 2 Spacecraft Drill-Down returning the spacecraft summary plus its full `crewRoster`.
- **Example Request:** `GET http://localhost:3000/api/spacecraft/2`
- **Example Response:**
```json
{
  "ok": true,
  "data": {
    "id": 2,
    "name": "Orion Deep Space Transit",
    "missionStartDate": "2026-08-01",
    "crewCount": 4,
    "loggedInToday": 3,
    "averageScore": 79.2,
    "activeAlertCounts": { "yellow": 22, "red": 6, "total": 28 },
    "spacecraftConditions": [
      {
        "conditionId": "cabin_co2_hypercapnia",
        "name": "Cabin CO2 Elevation / Mild Hypercapnia Exposure",
        "severity": "yellow",
        "stage": "elevated_cabin_co2",
        "evidenceLevel": "unsourced_pasted_document"
      }
    ],
    "crewRoster": [
      { "id": 5, "name": "Cmdr. Kenji Takahashi", "ringId": "OURA-GEN4-201", "spacecraftId": 2, "loggedInToday": true, "score": 53.6, "worstBodyPartStatus": "red" },
      { "id": 6, "name": "Eng. Sofia Al-Mansoor", "ringId": "OURA-GEN4-202", "spacecraftId": 2, "loggedInToday": true, "score": 75, "worstBodyPartStatus": "red" },
      { "id": 7, "name": "Dr. Mateo Silva", "ringId": "OURA-GEN4-203", "spacecraftId": 2, "loggedInToday": true, "score": 92, "worstBodyPartStatus": "yellow" },
      { "id": 8, "name": "Spec. Chloe Dubois", "ringId": "OURA-GEN4-204", "spacecraftId": 2, "loggedInToday": false, "score": 96, "worstBodyPartStatus": "yellow" }
    ]
  }
}
```
