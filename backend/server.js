const express = require('express');
const cors = require('cors');
const astronautRoutes = require('./routes/astronautRoutes');
const directiveRoutes = require('./routes/directiveRoutes');
const fleetRoutes = require('./routes/fleetRoutes');
const ingestRoutes = require('./routes/ingestRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 3001;

// Allow our teammates' frontend app to talk to this backend API
app.use(cors());
// Allow the server to read JSON data sent in requests
app.use(express.json());

// Test link to confirm the server is working
app.get('/api/health-check', (req, res) => {
  res.json({ status: 'ok' });
});

// Mount API route modules
app.use('/api/astronaut', astronautRoutes);
app.use('/api/astronaut', directiveRoutes);
app.use('/api/ingest', ingestRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', fleetRoutes);

// Catch-all 404 handler for unknown API routes
app.use((req, res) => {
  res.status(404).json({ ok: false, error: `Endpoint not found: ${req.method} ${req.originalUrl}` });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server is running at http://localhost:${PORT}`);
    console.log(`Test it at: http://localhost:${PORT}/api/health-check`);
  });
}

module.exports = { app };
