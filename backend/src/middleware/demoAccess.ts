import crypto from 'crypto';
import express, {
  Request,
  Response,
  NextFunction,
  Router,
} from 'express';
import rateLimit from 'express-rate-limit';

const COOKIE_NAME = 'fogmode_demo_access';
const SESSION_SECONDS = 8 * 60 * 60;

const loginPage = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FOG MODE - Demo Access</title>
</head>
<body>
<main>
<h1>FOG MODE</h1>
<h2>Protected Railway Connection Demo</h2>
<p>Enter the demonstration access password provided by the project team.</p>
<form method="POST" action="/demo-access">
<label for="password">Access password</label>
<input id="password" name="password" type="password"
 autocomplete="current-password" maxlength="256" required>
<button type="submit">Open FOG MODE</button>
</form>
<p>Demonstration only. Do not enter real mobile numbers,
PNRs, personal information or passenger locations.</p>
<p>Railway telemetry and SMS delivery are simulated.</p>
</main>
</body>
</html>`;

function safeEqual(a: string, b: string): boolean {
  const first = crypto.createHash('sha256').update(a).digest();
  const second = crypto.createHash('sha256').update(b).digest();

  return crypto.timingSafeEqual(first, second);
}

export function createDemoAccessRouter(): Router {
  const router = Router();

  if (process.env.DEMO_ACCESS_ENABLED !== 'true') {
    return router;
  }

  const password = process.env.DEMO_ACCESS_PASSWORD || '';
  const secret = process.env.DEMO_ACCESS_SECRET || '';

  if (password.length < 16 || secret.length < 64) {
    throw new Error(
      'Demo access requires a strong password and session secret.'
    );
  }

  function signature(value: string): string {
    return crypto
      .createHmac('sha256', secret)
      .update(value)
      .digest('hex');
  }

  function validSession(req: Request): boolean {
    const cookie = (req.headers.cookie || '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(COOKIE_NAME + '='));

    if (!cookie) return false;

    const token = cookie.slice(COOKIE_NAME.length + 1);

    const parts = token.split('.');

    if (parts.length !== 2) return false;

    const [expires, signed] = parts;

    if (!/^\d{10}$/.test(expires)) return false;
    if (!/^[a-f0-9]{64}$/.test(signed)) return false;

    const now = Math.floor(Date.now() / 1000);
    const expiry = Number(expires);

    if (expiry <= now || expiry > now + SESSION_SECONDS) {
      return false;
    }

    return safeEqual(signed, signature(expires));
  }

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: 'Too many access attempts. Try again later.',
  });

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Reject cross-site browser requests before authentication
  // and before any state-changing application routes.
  router.use((req: Request, res: Response, next: NextFunction) => {
    const method = req.method.toUpperCase();

    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      next();
      return;
    }

    const reject = () => {
      res.status(403).json({
        success: false,
        code: 'DEMO_CROSS_SITE_REQUEST_BLOCKED',
        message: 'Cross-site requests are not allowed.',
      });
    };

    const fetchSite = req.get('Sec-Fetch-Site');

    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      reject();
      return;
    }

    const origin = req.get('Origin');

    if (origin !== undefined) {
      const host = req.get('Host');

      if (!host || origin === 'null') {
        reject();
        return;
      }

      try {
        const parsed = new URL(origin);

        const localHost =
          host.toLowerCase() === '127.0.0.1:4000' ||
          host.toLowerCase() === 'localhost:4000';

        const expectedOrigin =
          `${localHost ? 'http' : 'https'}://${host.toLowerCase()}`;

        if (
          parsed.origin !== expectedOrigin ||
          origin !== parsed.origin
        ) {
          reject();
          return;
        }
      } catch {
        reject();
        return;
      }
    }

    next();
  });

  // Public hackathon mode bypasses only the outer password gate.
  // Demo runtime, privacy, authorization and cross-site protections
  // remain enabled through DEMO_ACCESS_ENABLED.
  if (process.env.DEMO_PUBLIC_ACCESS === 'true') {
    router.get('/demo-access', (_req, res) => {
      res.redirect(303, '/');
    });

    router.post('/demo-access', (_req, res) => {
      res.status(404).json({
        success: false,
        code: 'DEMO_PASSWORD_GATE_DISABLED',
        message: 'The public demonstration does not require an access password.',
      });
    });

    return router;
  }

  router.get('/demo-access', (_req, res) => {
    res.status(200).type('html').send(loginPage);
  });

  router.post(
    '/demo-access',
    loginLimiter,
    express.urlencoded({
      extended: false,
      limit: '2kb',
      parameterLimit: 2,
    }),
    (req: Request, res: Response) => {
      const supplied = req.body?.password;

      if (
        typeof supplied !== 'string' ||
        supplied.length > 256 ||
        !safeEqual(supplied, password)
      ) {
        res.status(401).type('html').send(loginPage);
        return;
      }

      const expires = String(
        Math.floor(Date.now() / 1000) + SESSION_SECONDS
      );

      const token = `${expires}.${signature(expires)}`;

      res.cookie(COOKIE_NAME, token, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: SESSION_SECONDS * 1000,
        path: '/',
      });

      res.redirect(303, '/');
    }
  );

  router.use(
    (req: Request, res: Response, next: NextFunction) => {
      if (validSession(req)) {
        next();
        return;
      }

      if (req.path === '/api' || req.path.startsWith('/api/')) {
        res.status(401).json({
          success: false,
          message: 'Demo access authentication required.',
          code: 'DEMO_ACCESS_REQUIRED',
        });

        return;
      }

      res.redirect(303, '/demo-access');
    }
  );

  return router;
}