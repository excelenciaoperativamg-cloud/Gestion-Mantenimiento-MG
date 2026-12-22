import type { IncomingMessage, ServerResponse } from 'http';
import {
  hasAppsScriptConfig,
  hasServiceAccountConfig,
  hasServerAuthConfig,
  verifyUserViaAppsScript,
  fetchPasswordSheetUsersServer,
  constantTimeEquals,
  createSignedSessionToken,
  type PublicUserRecord
} from '../_lib/googleSheetsServer.js';

const MAX_BODY_BYTES = 4096;

interface LoginRequestBody {
  username?: unknown;
  password?: unknown;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<LoginRequestBody | null> {
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed && typeof preParsed === 'object') {
    return preParsed as LoginRequestBody;
  }
  if (typeof preParsed === 'string') {
    if (Buffer.byteLength(preParsed, 'utf8') > MAX_BODY_BYTES) return null;
    try {
      return JSON.parse(preParsed) as LoginRequestBody;
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    let totalBytes = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? (JSON.parse(text) as LoginRequestBody) : null);
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  if (!hasServerAuthConfig()) {
    return sendJson(res, 503, {
      configured: false,
      error: 'Validación remota de PASSWORD no configurada en el servidor.'
    });
  }

  const body = await readJsonBody(req);
  if (!body || typeof body.username !== 'string' || typeof body.password !== 'string') {
    return sendJson(res, 400, { error: 'Usuario y contraseña requeridos.' });
  }

  const username = body.username.trim();
  const password = body.password.trim();
  if (!username || !password || username.length > 120 || password.length > 200) {
    return sendJson(res, 400, { error: 'Credenciales con formato inválido.' });
  }

  try {
    if (hasAppsScriptConfig()) {
      const result = await verifyUserViaAppsScript(username, password);
      if (result.ok) {
        const token = createSignedSessionToken(result.user);
        return sendJson(res, 200, { configured: true, user: result.user, token });
      }
      return sendJson(res, 401, {
        configured: true,
        errorReason: result.errorReason,
        error: result.error
      });
    }

    if (hasServiceAccountConfig()) {
      const users = await fetchPasswordSheetUsersServer();
      const targetLower = username.toLowerCase();
      const matches = users.filter((u) => u.username.trim().toLowerCase() === targetLower);

      if (matches.length === 0) {
        return sendJson(res, 401, {
          configured: true,
          errorReason: 'USER_NOT_FOUND',
          error: 'Usuario no encontrado en la hoja PASSWORD.'
        });
      }

      const matched = matches.find((u) => constantTimeEquals(u.password, password));
      if (!matched) {
        return sendJson(res, 401, {
          configured: true,
          errorReason: 'INVALID_PASSWORD',
          error: 'Contraseña incorrecta.'
        });
      }

      const publicUser: PublicUserRecord = {
        id: matched.id,
        username: matched.username,
        nombre: matched.nombre,
        rol: matched.rol,
        sede: matched.sede,
        area: matched.area
      };

      const token = createSignedSessionToken(publicUser);
      return sendJson(res, 200, { configured: true, user: publicUser, token });
    }

    return sendJson(res, 503, { configured: false, error: 'Autenticación remota no disponible.' });
  } catch (err) {
    console.error('Login verification error:', err instanceof Error ? err.message : 'unknown');
    return sendJson(res, 502, {
      configured: true,
      error: 'Error al verificar credenciales en el servidor.'
    });
  }
}
