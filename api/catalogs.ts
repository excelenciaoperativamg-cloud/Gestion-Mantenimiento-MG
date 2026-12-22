import type { IncomingMessage, ServerResponse } from 'http';
import { fetchAllCatalogsFromServer } from './_lib/googleSheetsServer.js';

type ApiResponse = ServerResponse & {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
};

function sendJson(res: ServerResponse, statusCode: number, body: unknown, cacheHeader?: string) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cacheHeader) {
    res.setHeader('Cache-Control', cacheHeader);
  }
  if (typeof (res as ApiResponse).json === 'function') {
    (res as ApiResponse).json(body);
  } else {
    res.end(JSON.stringify(body));
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Método no permitido.' }, 'no-store');
  }

  try {
    const payload = await fetchAllCatalogsFromServer();
    if (!payload.configured) {
      return sendJson(res, 503, payload, 'no-store');
    }
    // Cache at Vercel Edge briefly so refreshes stay fast and avoid Google quota spikes
    return sendJson(res, 200, payload, 's-maxage=60, stale-while-revalidate=300');
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'No se pudieron consultar los catálogos desde Google Sheets.';
    console.error('Error fetching catalogs:', detail);
    return sendJson(
      res,
      502,
      {
        configured: false,
        source: 'none',
        updatedAt: new Date().toISOString(),
        articulos: [],
        centrosCostos: [],
        procesos: [],
        equipos: [],
        dias: {},
        message: detail
      },
      'no-store'
    );
  }
}
