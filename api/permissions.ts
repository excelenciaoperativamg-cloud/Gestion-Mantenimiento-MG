import type { IncomingMessage, ServerResponse } from 'http';
import {
  hasAppsScriptConfig,
  fetchPermissionsViaAppsScript,
  savePermissionsViaAppsScript,
  verifySignedSessionToken,
  isSessionAdmin,
  type UserPermissionsMap
} from './_lib/googleSheetsServer.js';

const MAX_BODY_BYTES = 65536;
const MAX_PERMISSION_ENTRIES = 500;
const SAFE_KEY_REGEX = /^[a-zA-Z0-9_.\-@ ]{1,120}$/;

function sendJson(res: ServerResponse, statusCode: number, body: unknown, cacheHeader = 'no-store') {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheHeader);
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown | null> {
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed && typeof preParsed === 'object') {
    return preParsed;
  }
  if (typeof preParsed === 'string') {
    if (Buffer.byteLength(preParsed, 'utf8') > MAX_BODY_BYTES) return null;
    try {
      return JSON.parse(preParsed);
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
        resolve(text ? JSON.parse(text) : null);
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function validatePermissionsMap(input: unknown): UserPermissionsMap | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > MAX_PERMISSION_ENTRIES) {
    return null;
  }

  const sanitized: UserPermissionsMap = {};
  for (const [key, value] of entries) {
    const cleanKey = key.trim();
    if (!SAFE_KEY_REGEX.test(cleanKey)) return null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const obj = value as Record<string, unknown>;
    sanitized[cleanKey] = {
      tareas: obj.tareas !== false,
      salidas: obj.salidas === true
    };
  }
  return sanitized;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method === 'GET') {
    if (!hasAppsScriptConfig()) {
      return sendJson(res, 503, {
        ok: false,
        configured: false,
        error: 'GOOGLE_APPS_SCRIPT_URL no configurada en Vercel.'
      });
    }
    try {
      const result = await fetchPermissionsViaAppsScript();
      if (!result.ok) {
        return sendJson(res, 502, { ok: false, error: result.error });
      }
      return sendJson(res, 200, {
        ok: true,
        configured: true,
        permisos: result.permisos || {},
        usuarios: result.usuarios || [],
        updatedAt: result.updatedAt
      });
    } catch (err) {
      return sendJson(res, 502, {
        ok: false,
        error: err instanceof Error ? err.message : 'Error consultando permisos.'
      });
    }
  }

  if (req.method === 'POST') {
    if (!hasAppsScriptConfig()) {
      return sendJson(res, 503, {
        ok: false,
        configured: false,
        error: 'GOOGLE_APPS_SCRIPT_URL no configurada en Vercel.'
      });
    }

    const session = verifySignedSessionToken(req.headers.authorization);
    if (!session || !isSessionAdmin(session)) {
      return sendJson(res, 401, {
        ok: false,
        error: 'Sesión de administrador requerida para guardar permisos en la nube. Vuelve a iniciar sesión como Administrador.'
      });
    }

    const body = (await readJsonBody(req)) as { permisos?: unknown } | null;
    const validated = validatePermissionsMap(body?.permisos);
    if (!validated) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Formato de permisos inválido.'
      });
    }

    try {
      const saved = await savePermissionsViaAppsScript(validated);
      if (!saved.ok) {
        return sendJson(res, 502, { ok: false, error: saved.error });
      }
      return sendJson(res, 200, {
        ok: true,
        permisos: saved.permisos || validated,
        updatedAt: saved.updatedAt
      });
    } catch (err) {
      return sendJson(res, 502, {
        ok: false,
        error: err instanceof Error ? err.message : 'Error guardando permisos.'
      });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return sendJson(res, 405, { ok: false, error: 'Método no permitido.' });
}
