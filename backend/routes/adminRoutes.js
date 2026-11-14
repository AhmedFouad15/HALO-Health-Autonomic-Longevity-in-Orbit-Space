const express = require('express');
const { seedDatabase } = require('../database/seed');
const { evaluateAll } = require('../services/healthEngine');

const router = express.Router();

// ============================================================================
// POST /api/admin/reset-demo
// Only allowed when DEMO_MODE=true. Re-seeds the database and re-evaluates all 8 crew.
// ============================================================================

router.post('/reset-demo', (req, res) => {
  try {
    if (String(process.env.DEMO_MODE).toLowerCase() !== 'true') {
      return res.status(403).json({
        ok: false,
        error: 'Forbidden: /api/admin/reset-demo is only available when DEMO_MODE=true.',
      });
    }

    seedDatabase();
    const evaluated = evaluateAll();

    return res.json({
      ok: true,
      data: {
        reset: true,
        astronautsReset: evaluated.length,
        crew: evaluated,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
