import type { IncomingMessage, ServerResponse } from 'http';
import {
  getAuthMode,
  getValidatedAppsScriptUrl,
  hasServerAuthConfig
} from './_lib/googleSheetsServer.js';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Método no permitido.' }));
    return;
  }

  const mode = getAuthMode();
  const hasAppsScriptEnv = Boolean((process.env.GOOGLE_APPS_SCRIPT_URL || '').trim());
  const appsScriptUrlValid = Boolean(getValidatedAppsScriptUrl());
  const hasAppsScriptSecret = Boolean((process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim());

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify({
      ok: true,
      catalogsConfigured: mode !== 'none',
      catalogsSource: mode,
      serverAuthConfigured: hasServerAuthConfig(),
      diagnostics: {
        hasAppsScriptEnv,
        appsScriptUrlValid,
        hasAppsScriptSecret,
        hasSpreadsheetId: Boolean((process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '').trim())
      },
      timestamp: new Date().toISOString()
    })
  );
}
