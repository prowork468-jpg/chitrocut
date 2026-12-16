import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  alignTimedWordsToScenes,
  parseTimestampedTranscriptToTimedWords,
} from './src/utils/speechAligner';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const aiBeta = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface AlignLineInput {
  index: number;
  text: string;
}

function parseRetryDelaySeconds(message: string): number | null {
  const retryInMatch = message.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (retryInMatch) {
    const secs = Math.ceil(Number(retryInMatch[1]));
    if (Number.isFinite(secs) && secs > 0) return Math.min(90, secs);
  }
  const retryDelayMatch = message.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (retryDelayMatch) {
    const secs = Number(retryDelayMatch[1]);
    if (Number.isFinite(secs) && secs > 0) return Math.min(90, secs);
  }
  return null;
}

function formatFriendlyApiError(rawMessage: string, retryAfterSec: number | null): string {
  if (rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return retryAfterSec
      ? `API rate limit reached. Retrying automatically in ${retryAfterSec}s.`
      : 'API rate limit reached. Please wait a moment and try again.';
  }
  if (rawMessage.includes('403') || rawMessage.includes('API_KEY_INVALID')) {
    return 'Gemini API key is invalid or lacks permission.';
  }
  if (rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')) {
    return 'Gemini service is temporarily busy. Please try again in a few seconds.';
  }
  return rawMessage.length > 260 ? `${rawMessage.slice(0, 260)}...` : rawMessage;
}

async function transcribeWithTimestamps(
  audioBase64: string,
  mimeType: string,
  chunkDurationSec: number
): Promise<string> {
  const audioPart = {
    inlineData: {
      mimeType,
      data: audioBase64,
    },
  };

  const prompt = [
    `Transcribe this entire spoken narration verbatim in its original language (Bengali or English) from 00:00 to the end (~${Math.round(chunkDurationSec)} seconds).`,
    `Put a [MM:SS] timestamp at the start of every single sentence or short spoken phrase (roughly every 4 to 8 seconds).`,
    `Output ONLY the timestamped transcript lines in the format "[MM:SS] spoken words...", with no commentary, translations, or markdown.`,
  ].join('\n');

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await aiBeta.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: {
          parts: [audioPart, { text: prompt }],
        },
      });
      return (response.text ?? '').trim();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Do NOT burn retries on 429 — return retryAfterSec immediately so client can show a live countdown
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        break;
      }
      const retryable = msg.includes('503') || msg.includes('UNAVAILABLE');
      if (!retryable || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Audio transcription request failed.');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/align-audio', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets or use Speech-Pace Sync.',
        });
        return;
      }

      const { audioBase64, mimeType, chunkDurationSec, lines } = req.body as {
        audioBase64?: unknown;
        mimeType?: unknown;
        chunkDurationSec?: unknown;
        lines?: unknown;
      };

      if (typeof audioBase64 !== 'string' || audioBase64.length < 32) {
        res.status(400).json({ error: 'Missing or invalid audioBase64 payload.' });
        return;
      }
      const safeMime =
        typeof mimeType === 'string' && mimeType.startsWith('audio/')
          ? mimeType
          : 'audio/wav';
      const safeDur =
        typeof chunkDurationSec === 'number' &&
        Number.isFinite(chunkDurationSec) &&
        chunkDurationSec > 0
          ? chunkDurationSec
          : 210;

      const cleanLines: AlignLineInput[] = Array.isArray(lines)
        ? lines
            .slice(0, 200)
            .filter(
              (l): l is AlignLineInput =>
                Boolean(l) &&
                typeof (l as AlignLineInput).index === 'number' &&
                typeof (l as AlignLineInput).text === 'string'
            )
            .map((l) => ({
              index: Math.floor(l.index),
              text: l.text.slice(0, 240),
            }))
        : [];

      const transcript = await transcribeWithTimestamps(audioBase64, safeMime, safeDur);
      const timedWords = parseTimestampedTranscriptToTimedWords(transcript, 0, safeDur);
      const matches =
        cleanLines.length > 0 ? alignTimedWordsToScenes(timedWords, cleanLines) : [];

      res.json({ transcript, matches });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'Unable to transcribe audio chunk.';
      const retryAfterSec = parseRetryDelaySeconds(rawMessage);
      const isQuota =
        rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED');
      const status = isQuota
        ? 429
        : rawMessage.includes('403') || rawMessage.includes('API_KEY_INVALID')
          ? 403
          : 500;
      res.status(status).json({
        error: formatFriendlyApiError(rawMessage, retryAfterSec),
        retryAfterSec,
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
    console.log(`ChitraCut Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
