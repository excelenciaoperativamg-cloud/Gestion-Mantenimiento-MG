import type { IncomingMessage, ServerResponse } from 'http';
import { getAuthMode, hasServerAuthConfig } from './_lib/googleSheetsServer';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Método no permitido.' }));
    return;
  }

  const mode = getAuthMode();
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify({
      ok: true,
      catalogsConfigured: mode !== 'none',
      catalogsSource: mode,
      serverAuthConfigured: hasServerAuthConfig(),
      timestamp: new Date().toISOString()
    })
  );
}
