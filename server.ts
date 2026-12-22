import 'dotenv/config';
import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { handleApiRequest } from './server/apiCore.ts';

const app = express();
app.set('trust proxy', 1);

// Security headers (iframe-safe: intentionally omit X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

async function bridgeExpressToWebHandler(req: ExpressRequest, res: ExpressResponse): Promise<void> {
  try {
    const protocol = req.protocol || 'http';
    const host = req.get('host') || 'localhost:3000';
    const url = `${protocol}://${host}${req.originalUrl}`;

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v);
      } else {
        headers.set(key, value);
      }
    }
    if (!headers.has('x-forwarded-for') && req.ip) {
      headers.set('x-forwarded-for', req.ip);
    }

    const method = req.method.toUpperCase();
    const hasBody = method !== 'GET' && method !== 'HEAD';
    let body: BodyInit | undefined;
    if (hasBody) {
      if (Buffer.isBuffer(req.body) && req.body.length > 0) {
        body = new Uint8Array(req.body);
      } else if (typeof req.body === 'string' && req.body.length > 0) {
        body = req.body;
      }
    }

    const webRequest = new Request(url, {
      method,
      headers,
      body,
    });

    const webResponse = await handleApiRequest(webRequest);
    res.status(webResponse.status);
    webResponse.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'content-length') {
        res.setHeader(key, value);
      }
    });

    const responseText = await webResponse.text();
    res.send(responseText);
  } catch (err) {
    console.error('API bridge error:', err);
    res.status(500).json({ error: 'সার্ভারে অভ্যন্তরীণ ত্রুটি হয়েছে।' });
  }
}

app.all('/api/*', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  void bridgeExpressToWebHandler(req, res);
});

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AquaKey server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
