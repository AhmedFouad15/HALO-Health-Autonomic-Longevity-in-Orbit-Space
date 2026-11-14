import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.NODE_ENV === 'production' ? Number(process.env.PORT || 3000) : 3000;
const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

const BACKEND_API_PREFIXES = [
  '/api/astronaut',
  '/api/fleet',
  '/api/spacecraft',
  '/api/crew',
  '/api/ingest',
  '/api/admin',
  '/api/health-check',
];

function shouldProxyToBackend(urlPath: string): boolean {
  const cleanPath = urlPath.split('?')[0];
  return BACKEND_API_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
}

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

interface GuidanceRequestBody {
  astronautName: string;
  spacecraftName: string;
  zoneId: string;
  zoneLabel: string;
  zoneStatus: 'nominal' | 'caution' | 'critical';
  issueSummary: string;
  reportedSoreness?: string;
  mood: string;
  fatigue: number;
  stress: number;
  checklistCompletionPct: number;
  telemetry: {
    heartRateBpm: number;
    hrvMs: number;
    restingHrBpm: number;
    sleepScore: number;
    deepRemHours: number;
    radiationDailyMsv: number;
    radiationCumulativeMsv: number;
    cabinO2Pct: number | null;
    cabinCo2MmHg: number;
    skinTempDeltaC: number;
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'halo-orbital-medical-api' });
  });

  // Forward only the approved backend API paths to the SQLite backend on port 3001
  app.use(async (req, res, next) => {
    if (!shouldProxyToBackend(req.originalUrl)) {
      next();
      return;
    }

    try {
      const targetUrl = `${BACKEND_URL}${req.originalUrl}`;
      const isBodyMethod = req.method !== 'GET' && req.method !== 'HEAD';
      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers: {
          'Content-Type': 'application/json',
        },
        body: isBodyMethod && req.body ? JSON.stringify(req.body) : undefined,
      });

      const text = await upstream.text();
      res.status(upstream.status);
      const contentType = upstream.headers.get('content-type');
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }
      res.send(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Backend API unreachable';
      res.status(502).json({
        ok: false,
        error: `Failed to reach ASTRO-VITAL backend at ${BACKEND_URL}: ${message}`,
      });
    }
  });

  app.post('/api/medical-guidance', async (req, res) => {
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as GuidanceRequestBody;
    if (!body || !body.zoneLabel || !body.telemetry) {
      res.status(400).json({ error: 'Missing required telemetry or anatomical zone context.' });
      return;
    }

    const prompt = [
      `You are HALO Flight Surgeon AI supporting NASA Spaceflight Medical Operations and Bryan Johnson's Blueprint longevity protocol.`,
      `Astronaut: ${body.astronautName} aboard ${body.spacecraftName}.`,
      `Selected Anatomical Zone: ${body.zoneLabel} (${body.zoneId}) — Current Status: ${body.zoneStatus.toUpperCase()}.`,
      `Sensor/System Context: ${body.issueSummary}`,
      body.reportedSoreness ? `Astronaut Self-Reported Soreness/Pain: ${body.reportedSoreness}` : '',
      `Oura Ring & Spacecraft Telemetry: Resting HR ${body.telemetry.restingHrBpm} bpm, HRV ${body.telemetry.hrvMs} ms, Sleep Efficiency ${body.telemetry.sleepScore}% (${body.telemetry.deepRemHours}h Deep+REM), Body Temp ${body.telemetry.skinTempDeltaC}°C, Radiation ${body.telemetry.radiationDailyMsv} mSv/day (${body.telemetry.radiationCumulativeMsv} mSv cumulative), Cabin O2 ${body.telemetry.cabinO2Pct ?? 'N/A'}, Cabin CO2 ${body.telemetry.cabinCo2MmHg} mmHg.`,
      `Subjective & Blueprint State: Mood=${body.mood}, Fatigue=${body.fatigue}/10, Stress=${body.stress}/10, Daily Blueprint Protocol Compliance=${body.checklistCompletionPct}%.`,
      `Provide concise, medically grounded NASA spaceflight countermeasure guidance integrated with Blueprint longevity actions (sleep/HRV recovery, targeted supplementation, ARED load adjustment, or radiation mitigation). Keep every field direct, clinical, and actionable.`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Respond strictly with structured clinical aerospace medicine and Blueprint longevity guidance in valid JSON. Never include markdown wrappers.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              diagnosisSummary: {
                type: Type.STRING,
                description: '1-2 sentence clinical summary of what is occurring in this anatomical region.',
              },
              physiologicalCause: {
                type: Type.STRING,
                description: 'Microgravity, radiation, or autonomic driver behind the status or soreness.',
              },
              nasaCountermeasures: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 concrete NASA operational or medical countermeasure steps to execute immediately.',
              },
              blueprintLongevityAction: {
                type: Type.STRING,
                description: 'Specific Bryan Johnson Blueprint anti-aging protocol adjustment (supplements, fasting window, ARED, or sleep wind-down).',
              },
              escalationLevel: {
                type: Type.STRING,
                description: 'One of: Routine Monitoring, Flight Surgeon Review, Immediate Storm/Medical Action.',
              },
            },
            required: [
              'diagnosisSummary',
              'physiologicalCause',
              'nasaCountermeasures',
              'blueprintLongevityAction',
              'escalationLevel',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      res.json({
        diagnosisSummary:
          typeof parsed.diagnosisSummary === 'string' ? parsed.diagnosisSummary : '',
        physiologicalCause:
          typeof parsed.physiologicalCause === 'string' ? parsed.physiologicalCause : '',
        nasaCountermeasures: Array.isArray(parsed.nasaCountermeasures)
          ? parsed.nasaCountermeasures.map((s) => String(s))
          : [],
        blueprintLongevityAction:
          typeof parsed.blueprintLongevityAction === 'string'
            ? parsed.blueprintLongevityAction
            : '',
        escalationLevel:
          typeof parsed.escalationLevel === 'string'
            ? parsed.escalationLevel
            : 'Routine Monitoring',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate medical guidance';
      console.error('Gemini medical guidance error:', err);
      res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HALO mission server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HALO server:', err);
  process.exit(1);
});
