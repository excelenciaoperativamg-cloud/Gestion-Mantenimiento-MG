import type { IncomingMessage, ServerResponse } from 'http';
import {
  hasAppsScriptConfig,
  fetchTasksViaAppsScript,
  saveTasksViaAppsScript,
  verifySignedSessionToken
} from './_lib/googleSheetsServer.js';

const MAX_BODY_BYTES = 524288;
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

function validateTasks(input: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(input) || input.length > MAX_ITEMS) return null;
  const out: Record<string, unknown>[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const t = raw as Record<string, unknown>;
    const id = clampStr(t.id, 80);
    if (!id) return null;
    out.push({
      id,
      fechaSolicitud: clampStr(t.fechaSolicitud, 40),
      sedeCrea: clampStr(t.sedeCrea, 20),
      areaCreacion: clampStr(t.areaCreacion, 120),
      areaSolicitud: clampStr(t.areaSolicitud, 120),
      quienSolicita: clampStr(t.quienSolicita, 120),
      etapa: clampStr(t.etapa, 60) || 'Solicitud',
      tecnico: clampStr(t.tecnico, 120),
      equipo: clampStr(t.equipo, 180),
      mantenimiento: clampStr(t.mantenimiento, 80),
      tiposMantenimiento: clampStr(t.tiposMantenimiento, 180),
      fechaProgramada: clampStr(t.fechaProgramada, 40),
      prioridad: clampStr(t.prioridad, 40) || 'Media',
      descripcion: clampStr(t.descripcion, 1000),
      foto: clampStr(t.foto, 100000),
      fechaEjecucion: clampStr(t.fechaEjecucion, 40),
      estado: clampStr(t.estado, 40) || 'Pendiente',
      evidenciaFotografica: clampStr(t.evidenciaFotografica, 100000),
      duracionActividad: clampStr(t.duracionActividad, 80),
      observacion: clampStr(t.observacion, 1000)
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
      const result = await fetchTasksViaAppsScript();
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
        tasks: result.data.tasks || [],
        updatedAt: result.data.updatedAt || new Date().toISOString()
      });
    } catch (err) {
      return sendJson(res, 502, {
        ok: false,
        configured: true,
        error: err instanceof Error ? err.message : 'Error consultando Tareas.'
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

    const body = (await readJsonBody(req)) as { tasks?: unknown } | null;
    const validated = validateTasks(body?.tasks);
    if (!validated) {
      return sendJson(res, 400, {
        ok: false,
        configured: true,
        error: 'Formato de tareas inválido.'
      });
    }

    try {
      const result = await saveTasksViaAppsScript(validated);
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
        tasks: result.data.tasks || [],
        updatedAt: result.data.updatedAt || new Date().toISOString()
      });
    } catch (err) {
      return sendJson(res, 502, {
        ok: false,
        configured: true,
        error: err instanceof Error ? err.message : 'Error guardando Tareas.'
      });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return sendJson(res, 405, { ok: false, error: 'Método no permitido.' });
}
