import type { IncomingMessage, ServerResponse } from 'http';
import {
  hasAppsScriptConfig,
  fetchSalidasViaAppsScript,
  saveSalidasViaAppsScript,
  verifySignedSessionToken,
  isSessionAdmin
} from './_lib/googleSheetsServer.js';

const MAX_BODY_BYTES = 262144;
const MAX_ITEMS = 200;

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

function clampStr(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : String(value ?? '').trim().slice(0, maxLen);
}

function validateSalidas(input: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(input) || input.length > MAX_ITEMS) return null;
  const out: Record<string, unknown>[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    const idSalidas = clampStr(item.idSalidas, 80);
    if (!idSalidas) return null;
    const qty = Number(item.cantidad);
    out.push({
      idSalidas,
      fecha: clampStr(item.fecha, 40),
      fechaEntrega: clampStr(item.fechaEntrega, 40),
      supervisor: clampStr(item.supervisor, 120),
      codigo: clampStr(item.codigo, 80),
      descripcion: clampStr(item.descripcion, 300),
      cantidad: Number.isFinite(qty) ? qty : 0,
      centroCostos: clampStr(item.centroCostos, 120),
      observacion: clampStr(item.observacion, 500),
      estado: clampStr(item.estado, 40) || 'En proceso'
    });
  }
  return out;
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
      const result = await fetchSalidasViaAppsScript();
      if (!result.ok) {
        return sendJson(res, 502, {
          ok: false,
          configured: true,
          outdated: result.outdated,
          error: result.error
        });
      }
      return sendJson(res, 200, {
        ok: true,
        configured: true,
        salidas: result.data.salidas || [],
        updatedAt: result.data.updatedAt || new Date().toISOString()
      });
    } catch (err) {
      return sendJson(res, 502, {
        ok: false,
        configured: true,
        error: err instanceof Error ? err.message : 'Error consultando Salidas.'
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
    if (!session) {
      return sendJson(res, 401, {
        ok: false,
        configured: true,
        error: 'Tu sesión expiró. Cierra sesión y vuelve a ingresar para sincronizar con Drive.'
      });
    }

    const body = (await readJsonBody(req)) as { salidas?: unknown } | null;
    const validated = validateSalidas(body?.salidas);
    if (!validated) {
      return sendJson(res, 400, {
        ok: false,
        configured: true,
        error: 'Formato de salidas inválido.'
      });
    }

    try {
      let payloadToSave = validated;
      if (!isSessionAdmin(session)) {
        const existingRes = await fetchSalidasViaAppsScript();
        const existingEstadoById = new Map<string, string>();
        if (existingRes.ok && Array.isArray(existingRes.data.salidas)) {
          for (const row of existingRes.data.salidas) {
            const key = String(row.idSalidas || '').trim().toLowerCase();
            if (key) {
              existingEstadoById.set(key, String(row.estado || 'En proceso').trim() || 'En proceso');
            }
          }
        }
        payloadToSave = validated.map((item) => {
          const key = String(item.idSalidas || '').trim().toLowerCase();
          const currentEstado = existingEstadoById.get(key);
          return {
            ...item,
            estado: currentEstado || 'En proceso'
          };
        });
      }

      const result = await saveSalidasViaAppsScript(payloadToSave);
      if (!result.ok) {
        return sendJson(res, 502, {
          ok: false,
          configured: true,
          outdated: result.outdated,
          error: result.error
        });
      }
      return sendJson(res, 200, {
        ok: true,
        configured: true,
        savedCount: result.data.savedCount || 0,
        updatedCount: result.data.updatedCount || 0,
        salidas: result.data.salidas || [],
        updatedAt: result.data.updatedAt || new Date().toISOString()
      });
    } catch (err) {
      return sendJson(res, 502, {
        ok: false,
        configured: true,
        error: err instanceof Error ? err.message : 'Error guardando Salidas.'
      });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return sendJson(res, 405, { ok: false, error: 'Método no permitido.' });
}
