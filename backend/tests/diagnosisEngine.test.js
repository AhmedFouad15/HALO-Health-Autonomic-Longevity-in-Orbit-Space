const assert = require('node:assert/strict');
const { seedDatabase } = require('../database/seed');
const { getBodyPartStatus } = require('../services/healthEngine');
const {
  matchConditions,
  runSymptomCheck,
  logActisTest,
} = require('../services/diagnosisEngine');

console.log('================================================================================');
console.log(' ASTRO-VITAL DIAGNOSIS ENGINE & ACTIS VTE PATHWAY TEST SUITE');
console.log('================================================================================\n');

// Reset and seed database
seedDatabase();

const matchesByAstro = {};
for (let astroId = 1; astroId <= 8; astroId++) {
  const matches = matchConditions(astroId);
  matchesByAstro[astroId] = matches;
  console.log(
    `Astronaut [${astroId}] Matched Conditions (${matches.length}):`,
    matches.length === 0
      ? 'NONE (Nominal)'
      : matches
          .map(
            (m) =>
              `${m.conditionId} [stage=${m.stage}, conf=${m.confidence}, evidenceLevel=${m.evidenceLevel}]`
          )
          .join(', ')
  );
}
console.log('');

// 1. Marcus (ID 2) matches behavioral_circadian_strain
assert.ok(
  matchesByAstro[2].some((m) => m.conditionId === 'behavioral_circadian_strain'),
  'Expected Marcus (ID 2) to match behavioral_circadian_strain'
);
console.log('  PASS [01/09]: Marcus (ID 2) matches behavioral_circadian_strain.');

// 2. Aria (ID 3) matches acute_radiation_spe
assert.ok(
  matchesByAstro[3].some((m) => m.conditionId === 'acute_radiation_spe'),
  'Expected Aria (ID 3) to match acute_radiation_spe'
);
console.log('  PASS [02/09]: Aria (ID 3) matches acute_radiation_spe.');

// 3. Kenji (ID 5) matches hypoxia AND venous_thromboembolism at stage 'possible_needs_ultrasound', with 'legs' red
const kenjiHypoxia = matchesByAstro[5].find((m) => m.conditionId === 'hypoxia');
const kenjiVte = matchesByAstro[5].find((m) => m.conditionId === 'venous_thromboembolism');
const kenjiBody = getBodyPartStatus(5);

assert.ok(kenjiHypoxia, 'Expected Kenji (ID 5) to match hypoxia');
assert.ok(kenjiVte, 'Expected Kenji (ID 5) to match venous_thromboembolism');
assert.equal(kenjiVte.stage, 'possible_needs_ultrasound');
assert.equal(kenjiVte.evidenceLevel, 'unsourced_pasted_document');
assert.ok(
  kenjiVte.evidenceMissing.includes('ultrasound confirmation'),
  'Expected ultrasound confirmation in evidenceMissing'
);
assert.equal(kenjiBody.legs.status, 'red', 'Expected Kenji legs status to be red');
console.log(
  `  PASS [03/09]: Kenji (ID 5) matches hypoxia & venous_thromboembolism (stage='${kenjiVte.stage}', evidenceLevel='${kenjiVte.evidenceLevel}'), and 'legs' is '${kenjiBody.legs.status}'.`
);

// 4. EVA astronaut (Eng. Sofia Al-Mansoor, ID 6) matches decompression_sickness
assert.ok(
  matchesByAstro[6].some((m) => m.conditionId === 'decompression_sickness'),
  'Expected EVA astronaut Sofia (ID 6) to match decompression_sickness'
);
console.log('  PASS [04/09]: EVA astronaut Sofia (ID 6) matches decompression_sickness.');

// 5. Low-exercise astronaut (Dr. Mateo Silva, ID 7) matches deconditioning
assert.ok(
  matchesByAstro[7].some((m) => m.conditionId === 'deconditioning'),
  'Expected low-exercise astronaut Mateo (ID 7) to match deconditioning'
);
console.log('  PASS [05/09]: Low-exercise astronaut Mateo (ID 7) matches deconditioning.');

// 6. All Spacecraft 2 astronauts (IDs 5, 6, 7, 8) match cabin_co2_hypercapnia (with evidenceLevel: 'unsourced_pasted_document')
for (const astroId of [5, 6, 7, 8]) {
  const co2Match = matchesByAstro[astroId].find(
    (m) => m.conditionId === 'cabin_co2_hypercapnia'
  );
  assert.ok(co2Match, `Expected Spacecraft 2 astronaut ID ${astroId} to match cabin_co2_hypercapnia`);
  assert.equal(co2Match.evidenceLevel, 'unsourced_pasted_document');
}
console.log(
  '  PASS [06/09]: All Spacecraft 2 astronauts (IDs 5, 6, 7, 8) match cabin_co2_hypercapnia (evidenceLevel=unsourced_pasted_document).'
);

// 7. Other healthy astronauts on Spacecraft 1 (Cmdr. Elena Vance ID 1 & Pilot Liam O'Connor ID 4) match nothing and get no ACTIS recommendation
for (const healthyId of [1, 4]) {
  assert.equal(
    matchesByAstro[healthyId].length,
    0,
    `Expected Spacecraft 1 healthy astronaut ID ${healthyId} to match nothing`
  );
}
console.log(
  '  PASS [07/09]: Healthy astronauts on Spacecraft 1 (IDs 1 & 4) match nothing and get no ACTIS recommendation.'
);

// 8. Verify every matched condition includes evidenceLevel and no VTE match is ever labelled confirmed
for (let astroId = 1; astroId <= 8; astroId++) {
  for (const m of matchesByAstro[astroId]) {
    assert.ok(
      m.evidenceLevel === 'general_nasa_hazard_page' ||
        m.evidenceLevel === 'unsourced_pasted_document',
      `Expected valid evidenceLevel on ${m.conditionId}, got ${m.evidenceLevel}`
    );
    if (m.conditionId === 'venous_thromboembolism') {
      assert.notEqual(m.stage, 'confirmed');
      assert.ok(m.evidenceMissing.includes('ultrasound confirmation'));
    }
  }
}
console.log('  PASS [08/09]: All matched conditions include evidenceLevel; no VTE match is ever labelled confirmed.');

// 9. Test logActisTest with normal D-dimer (< 500) and runSymptomCheck, then restore seed
const afterNormalActis = logActisTest(5, 310);
assert.ok(
  !afterNormalActis.some((m) => m.conditionId === 'venous_thromboembolism'),
  'Expected normal D-dimer (310 ng/mL) to lower VTE to no match'
);

const afterNausea = runSymptomCheck(4, 'nausea', 6, 'abdomen');
assert.ok(
  afterNausea.some((m) => m.conditionId === 'motion_sickness_or_dehydration'),
  'Expected runSymptomCheck(4, nausea) to trigger motion_sickness_or_dehydration'
);

seedDatabase();
console.log('  PASS [09/09]: logActisTest & runSymptomCheck verified and database re-seeded.');

console.log('\nAll 9/9 Diagnosis Engine assertions passed successfully!');
