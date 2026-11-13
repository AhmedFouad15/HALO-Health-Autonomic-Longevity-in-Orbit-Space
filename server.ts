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
    cabinO2Pct: number;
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
      `Oura Ring & Spacecraft Telemetry: HR ${body.telemetry.heartRateBpm} bpm, HRV ${body.telemetry.hrvMs} ms, RHR ${body.telemetry.restingHrBpm} bpm, Sleep Score ${body.telemetry.sleepScore}/100 (${body.telemetry.deepRemHours}h Deep+REM), Skin Temp Delta ${body.telemetry.skinTempDeltaC > 0 ? '+' : ''}${body.telemetry.skinTempDeltaC}°C, Radiation ${body.telemetry.radiationDailyMsv} mSv/day (${body.telemetry.radiationCumulativeMsv} mSv cumulative), Cabin O2 ${body.telemetry.cabinO2Pct}%, Cabin CO2 ${body.telemetry.cabinCo2MmHg} mmHg.`,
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
