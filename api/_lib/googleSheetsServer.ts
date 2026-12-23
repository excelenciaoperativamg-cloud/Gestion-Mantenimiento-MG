import crypto from 'crypto';

export interface ArticuloItem {
  codigo: string;
  descripcion: string;
}

export interface EquipoMantenimiento {
  sede: string;
  equipo: string;
  tecinoR?: string;
}

export interface UserModulePermissions {
  tareas: boolean;
  salidas: boolean;
}

export type UserPermissionsMap = Record<string, UserModulePermissions>;

export interface CatalogPayload {
  configured: boolean;
  source: 'apps_script' | 'service_account' | 'api_key' | 'public_csv' | 'none';
  updatedAt: string;
  articulos: ArticuloItem[];
  centrosCostos: string[];
  procesos: string[];
  equipos: EquipoMantenimiento[];
  dias: Record<string, number>;
  permisos?: UserPermissionsMap;
  usuarios?: PublicUserRecord[];
  message?: string;
}

export interface ServerUserRecord {
  id: string;
  username: string;
  password: string;
  nombre: string;
  rol: string;
  sede: string;
  area: string;
}

export type PublicUserRecord = Omit<ServerUserRecord, 'password'>;

export interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

let cachedServiceToken: CachedToken | null = null;

export function normalizeKey(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function getValidatedSpreadsheetId(): string | null {
  const raw = (process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '').trim();
  if (!raw) return null;
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(raw)) {
    return null;
  }
  return raw;
}

export function getValidatedAppsScriptUrl(): string | null {
  let raw = (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();
  if (!raw) return null;
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (
      parsed.hostname !== 'script.google.com' &&
      parsed.hostname !== 'script.googleusercontent.com'
    ) {
      return null;
    }
    const isStandardPath = parsed.pathname.startsWith('/macros/s/');
    const isWorkspacePath = parsed.pathname.startsWith('/a/macros/');
    if (!isStandardPath && !isWorkspacePath) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function hasAppsScriptConfig(): boolean {
  return Boolean(getValidatedAppsScriptUrl());
}

export function hasServiceAccountConfig(): boolean {
  const email = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const key = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').trim();
  return Boolean(email && key && getValidatedSpreadsheetId());
}

export function hasServerAuthConfig(): boolean {
  return hasAppsScriptConfig() || hasServiceAccountConfig();
}

export function getAuthMode(): 'apps_script' | 'service_account' | 'api_key' | 'public_csv' | 'none' {
  if (hasAppsScriptConfig()) return 'apps_script';
  if (!getValidatedSpreadsheetId()) return 'none';
  if (hasServiceAccountConfig()) return 'service_account';
  if ((process.env.GOOGLE_SHEETS_API_KEY || '').trim()) return 'api_key';
  return 'public_csv';
}

function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n');
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export async function getServiceAccountAccessToken(): Promise<string> {
  if (cachedServiceToken && cachedServiceToken.expiresAt > Date.now() + 120_000) {
    return cachedServiceToken.accessToken;
  }

  const email = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const rawKey = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').trim();
  if (!email || !rawKey) {
    throw new Error('Service Account no configurada en el servidor.');
  }

  const privateKey = normalizePrivateKey(rawKey);
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600
  };

  const unsignedJwt = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claim))}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const signature = signer.sign(privateKey);
  const assertion = `${unsignedJwt}.${base64UrlEncode(signature)}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  });

  if (!res.ok) {
    throw new Error('No se pudo autenticar la cuenta de servicio de Google.');
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('Google OAuth no devolvió un token de acceso válido.');
  }

  const expiresInMs = ((data.expires_in || 3600) - 60) * 1000;
  cachedServiceToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + expiresInMs
  };
  return data.access_token;
}

function findMatchingSheetTitle(
  titles: string[],
  matchers: string[]
): string | null {
  for (const matcher of matchers) {
    const m = normalizeKey(matcher);
    const exact = titles.find((t) => normalizeKey(t) === m);
    if (exact) return exact;
  }
  for (const matcher of matchers) {
    const m = normalizeKey(matcher);
    const partial = titles.find((t) => normalizeKey(t).includes(m));
    if (partial) return partial;
  }
  return null;
}

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csv[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (csv[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

async function fetchPublicCsvRows(spreadsheetId: string, sheetName: string): Promise<string[][]> {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
  const res = await fetch(url, { headers: { Accept: 'text/csv' } });
  if (!res.ok) return [];
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) return [];
  const text = await res.text();
  if (!text || text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
    return [];
  }
  return parseCsvRows(text);
}

export function parseArticulosRows(rows: string[][]): ArticuloItem[] {
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => normalizeKey(h || ''));
  let codigoIdx = headers.findIndex(
    (h) =>
      h === 'codigo' ||
      h === 'cod' ||
      h.includes('codigo') ||
      h.includes('referencia') ||
      h === 'ref' ||
      h === 'id'
  );
  let descIdx = headers.findIndex(
    (h) =>
      h.includes('descripcion') ||
      h.includes('articulo') ||
      h.includes('nombre') ||
      h.includes('producto') ||
      h.includes('item')
  );

  const hasMultipleCols = rows[0].length > 1;
  if (codigoIdx === -1 && descIdx === -1) {
    codigoIdx = 0;
    descIdx = hasMultipleCols ? 1 : 0;
  } else if (codigoIdx === -1) {
    codigoIdx = hasMultipleCols ? (descIdx === 0 ? 1 : 0) : descIdx;
  } else if (descIdx === -1) {
    descIdx = hasMultipleCols ? (codigoIdx === 0 ? 1 : 0) : codigoIdx;
  }

  const headerCheck = `${headers[codigoIdx] || ''} ${headers[descIdx] || ''}`;
  const firstIsHeader =
    headerCheck.includes('codigo') ||
    headerCheck.includes('cod') ||
    headerCheck.includes('descripcion') ||
    headerCheck.includes('articulo') ||
    headerCheck.includes('nombre') ||
    headerCheck.includes('producto') ||
    headerCheck.includes('item') ||
    headerCheck.includes('referencia');

  const startIdx = firstIsHeader ? 1 : 0;
  const catalog: ArticuloItem[] = [];
  const seen = new Set<string>();

  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const codigo = (row[codigoIdx] || '').toString().trim();
    const descripcion = (row[descIdx] || '').toString().trim();
    const key = (codigo || descripcion).toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      catalog.push({
        codigo: codigo || descripcion,
        descripcion: descripcion || codigo
      });
    }
  }
  return catalog;
}

export function parseCentrosCostosRows(rows: string[][]): string[] {
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => normalizeKey(h || ''));
  let colIdx = headers.findIndex(
    (h) =>
      h.includes('centro') ||
      h.includes('costo') ||
      h.includes('nombre') ||
      h.includes('descripcion')
  );
  if (colIdx === -1) colIdx = 0;

  const firstIsHeader =
    headers[colIdx].includes('centro') ||
    headers[colIdx].includes('costo') ||
    headers[colIdx].includes('nombre') ||
    headers[colIdx].includes('descripcion') ||
    headers[colIdx].includes('codigo');
  const startIdx = firstIsHeader ? 1 : 0;

  const items: string[] = [];
  const seen = new Set<string>();
  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const val = (row[colIdx] || '').toString().trim();
    const key = val.toLowerCase();
    if (val && !seen.has(key)) {
      seen.add(key);
      items.push(val);
    }
  }

  return items.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true }));
}

export function parseProcesosRows(rows: string[][]): string[] {
  if (rows.length === 0) return [];
  const firstRow = rows[0].map((h) => (h || '').trim());
  let processColIdx = firstRow.findIndex((h) => {
    const lower = normalizeKey(h);
    return lower.includes('nombre proceso') || lower.includes('nombre_proceso') || lower.includes('proceso');
  });
  if (processColIdx === -1) processColIdx = 0;

  const headerNorm = normalizeKey(firstRow[processColIdx] || '');
  const isHeader = headerNorm.includes('proceso') || headerNorm.includes('nombre');
  const startIdx = isHeader ? 1 : 0;
  const list: string[] = [];

  for (let i = startIdx; i < rows.length; i++) {
    const val = (rows[i]?.[processColIdx] || '').trim();
    if (val && !list.includes(val)) {
      list.push(val);
    }
  }
  return list;
}

export function parseEquiposRows(rows: string[][]): EquipoMantenimiento[] {
  if (rows.length < 2) return [];
  const firstRow = rows[0].map((h) => normalizeKey(h || ''));
  let sedeColIdx = firstRow.findIndex(
    (h) => h === 'sede_mt' || h === 'sede' || h.includes('sede') || h.includes('planta')
  );
  let equipoColIdx = firstRow.findIndex(
    (h) => h === 'equipo_mt' || h === 'equipo' || h.includes('equipo') || h.includes('maquina')
  );
  const tecinoColIdx = firstRow.findIndex(
    (h) => h === 'tecino_r' || h === 'tecnico_r' || h.includes('tecino') || h.includes('tecnico')
  );

  if (sedeColIdx === -1) sedeColIdx = 0;
  if (equipoColIdx === -1) equipoColIdx = 1;

  const list: EquipoMantenimiento[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const rawSede = (row[sedeColIdx] || '').trim().toUpperCase();
    const rawEquipo = (row[equipoColIdx] || '').trim();
    const rawTecino = tecinoColIdx >= 0 ? (row[tecinoColIdx] || '').trim() : '';
    if (rawEquipo) {
      list.push({
        sede: rawSede === 'HA' ? 'HA' : 'MG',
        equipo: rawEquipo,
        tecinoR: rawTecino
      });
    }
  }
  return list;
}

export function parseDiasRows(rows: string[][]): Record<string, number> {
  if (rows.length < 2) return {};
  const firstRow = rows[0].map((h) => normalizeKey(h || ''));
  let equipoColIdx = firstRow.findIndex(
    (h) => h === 'equipo' || h.includes('equipo') || h.includes('maquina')
  );
  let diasColIdx = firstRow.findIndex(
    (h) => h === 'dias' || h.includes('dia') || h.includes('cantidad') || h.includes('frecuencia')
  );
  if (equipoColIdx === -1) equipoColIdx = 0;
  if (diasColIdx === -1) diasColIdx = 1;

  const map: Record<string, number> = {};
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const rawEquipo = (row[equipoColIdx] || '').trim().toUpperCase();
    const rawDias = parseInt((row[diasColIdx] || '').trim(), 10);
    if (rawEquipo && !isNaN(rawDias) && rawDias > 0) {
      map[rawEquipo] = rawDias;
    }
  }
  return map;
}

async function fetchSheetsViaApi(
  spreadsheetId: string,
  authHeaders: Record<string, string>,
  apiKeyParam: string
): Promise<Omit<CatalogPayload, 'configured' | 'source' | 'updatedAt'>> {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title${apiKeyParam}`;
  const metaRes = await fetch(metaUrl, { headers: authHeaders });
  if (!metaRes.ok) {
    throw new Error(`Google Sheets metadata error (${metaRes.status})`);
  }
  const metaData = (await metaRes.json()) as {
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  const titles = (metaData.sheets || [])
    .map((s) => s.properties?.title || '')
    .filter(Boolean);

  const articulosTitle = findMatchingSheetTitle(titles, ['articulos', 'articulo', 'items', 'repuestos']);
  const ccTitle = findMatchingSheetTitle(titles, [
    'centro costos',
    'centro de costos',
    'centros costos',
    'ccos',
    'centrocosto'
  ]);
  const procesosTitle = findMatchingSheetTitle(titles, ['procesos', 'proceso']);
  const equiposTitle = findMatchingSheetTitle(titles, ['mantenimientos', 'mantenimiento', 'equipos']);
  const diasTitle = findMatchingSheetTitle(titles, ['dias', 'dia', 'frecuencia']);

  const rangeSpecs: Array<{ key: string; range: string }> = [];
  if (articulosTitle) rangeSpecs.push({ key: 'articulos', range: `${articulosTitle}!A1:Z` });
  if (ccTitle) rangeSpecs.push({ key: 'cc', range: `${ccTitle}!A1:Z` });
  if (procesosTitle) rangeSpecs.push({ key: 'procesos', range: `${procesosTitle}!A1:Z300` });
  if (equiposTitle) rangeSpecs.push({ key: 'equipos', range: `${equiposTitle}!A1:Z500` });
  if (diasTitle) rangeSpecs.push({ key: 'dias', range: `${diasTitle}!A1:Z500` });

  if (rangeSpecs.length === 0) {
    return {
      articulos: [],
      centrosCostos: [],
      procesos: [],
      equipos: [],
      dias: {}
    };
  }

  const queryRanges = rangeSpecs
    .map((s) => `ranges=${encodeURIComponent(s.range)}`)
    .join('&');
  const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${queryRanges}${apiKeyParam}`;
  const batchRes = await fetch(batchUrl, { headers: authHeaders });
  if (!batchRes.ok) {
    throw new Error(`Google Sheets batchGet error (${batchRes.status})`);
  }

  const batchData = (await batchRes.json()) as {
    valueRanges?: Array<{ values?: string[][] }>;
  };
  const resultsByKey = new Map<string, string[][]>();
  rangeSpecs.forEach((spec, idx) => {
    resultsByKey.set(spec.key, batchData.valueRanges?.[idx]?.values || []);
  });

  return {
    articulos: parseArticulosRows(resultsByKey.get('articulos') || []),
    centrosCostos: parseCentrosCostosRows(resultsByKey.get('cc') || []),
    procesos: parseProcesosRows(resultsByKey.get('procesos') || []),
    equipos: parseEquiposRows(resultsByKey.get('equipos') || []),
    dias: parseDiasRows(resultsByKey.get('dias') || [])
  };
}

export async function fetchAllCatalogsFromServer(): Promise<CatalogPayload> {
  const mode = getAuthMode();
  const updatedAt = new Date().toISOString();

  if (mode === 'apps_script') {
    const scriptUrl = getValidatedAppsScriptUrl();
    if (!scriptUrl) {
      throw new Error('URL de Google Apps Script inválida.');
    }
    const secret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();

    const parseScriptResponse = async (res: Response) => {
      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      if (!res.ok) {
        throw new Error(`Apps Script respondió con estado ${res.status}.`);
      }
      const trimmed = rawText.trim();
      if (
        contentType.includes('text/html') ||
        trimmed.startsWith('<!DOCTYPE') ||
        trimmed.startsWith('<html')
      ) {
        throw new Error(
          'El Apps Script devolvió HTML en lugar de JSON. Verifica que en Google Sheets esté implementado con "Quién tiene acceso: Cualquier persona" y usa la URL terminada en /exec.'
        );
      }
      try {
        return JSON.parse(trimmed) as {
          ok?: boolean;
          error?: string;
          updatedAt?: string;
          articulos?: ArticuloItem[];
          centrosCostos?: string[];
          procesos?: string[];
          equipos?: EquipoMantenimiento[];
          dias?: Record<string, number>;
          permisos?: UserPermissionsMap;
          usuarios?: PublicUserRecord[];
        };
      } catch {
        throw new Error('El Apps Script no devolvió una respuesta JSON válida.');
      }
    };

    let data: Awaited<ReturnType<typeof parseScriptResponse>>;
    try {
      const postRes = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' },
        body: JSON.stringify({
          action: 'catalogs',
          ...(secret ? { token: secret } : {})
        }),
        redirect: 'follow'
      });
      data = await parseScriptResponse(postRes);
    } catch (postErr) {
      // Fallback to GET only when no secret is configured (so tokens never enter URLs)
      if (secret) throw postErr;
      const getUrl = new URL(scriptUrl);
      getUrl.searchParams.set('action', 'catalogs');
      const getRes = await fetch(getUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'follow'
      });
      data = await parseScriptResponse(getRes);
    }

    if (!data.ok) {
      throw new Error(data.error || 'Google Apps Script no autorizó la consulta de catálogos.');
    }
    return {
      configured: true,
      source: 'apps_script',
      updatedAt: data.updatedAt || updatedAt,
      articulos: Array.isArray(data.articulos) ? data.articulos : [],
      centrosCostos: Array.isArray(data.centrosCostos) ? data.centrosCostos : [],
      procesos: Array.isArray(data.procesos) ? data.procesos : [],
      equipos: Array.isArray(data.equipos) ? data.equipos : [],
      dias: data.dias && typeof data.dias === 'object' ? data.dias : {},
      permisos: data.permisos && typeof data.permisos === 'object' ? data.permisos : undefined,
      usuarios: Array.isArray(data.usuarios) ? data.usuarios : undefined
    };
  }

  const rawScriptEnv = (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();
  const spreadsheetId = getValidatedSpreadsheetId();
  if (!spreadsheetId || mode === 'none') {
    const message = rawScriptEnv
      ? 'La variable GOOGLE_APPS_SCRIPT_URL no tiene un formato válido. Debe empezar por https://script.google.com/macros/s/ (o /a/macros/) y terminar en /exec.'
      : 'Falta configurar GOOGLE_APPS_SCRIPT_URL en Vercel (Settings -> Environment Variables) y hacer Redeploy.';
    return {
      configured: false,
      source: 'none',
      updatedAt,
      articulos: [],
      centrosCostos: [],
      procesos: [],
      equipos: [],
      dias: {},
      message
    };
  }

  if (mode === 'service_account') {
    const token = await getServiceAccountAccessToken();
    const data = await fetchSheetsViaApi(spreadsheetId, { Authorization: `Bearer ${token}` }, '');
    return {
      configured: true,
      source: 'service_account',
      updatedAt,
      ...data
    };
  }

  if (mode === 'api_key') {
    const apiKey = (process.env.GOOGLE_SHEETS_API_KEY || '').trim();
    const data = await fetchSheetsViaApi(spreadsheetId, {}, `&key=${encodeURIComponent(apiKey)}`);
    return {
      configured: true,
      source: 'api_key',
      updatedAt,
      ...data
    };
  }

  // Fallback: public CSV export (works when the spreadsheet is shared as link-viewable)
  const [artRows, ccRows, procRows, eqRows, diasRows] = await Promise.all([
    fetchPublicCsvRows(spreadsheetId, 'Artículos'),
    fetchPublicCsvRows(spreadsheetId, 'Centro Costos'),
    fetchPublicCsvRows(spreadsheetId, 'PROCESOS'),
    fetchPublicCsvRows(spreadsheetId, 'MANTENIMIENTOS'),
    fetchPublicCsvRows(spreadsheetId, 'DIAS')
  ]);

  const articulos = parseArticulosRows(artRows);
  const centrosCostos = parseCentrosCostosRows(ccRows);
  const procesos = parseProcesosRows(procRows);
  const equipos = parseEquiposRows(eqRows);
  const dias = parseDiasRows(diasRows);

  const gotAny =
    articulos.length > 0 ||
    centrosCostos.length > 0 ||
    procesos.length > 0 ||
    equipos.length > 0 ||
    Object.keys(dias).length > 0;

  return {
    configured: gotAny,
    source: 'public_csv',
    updatedAt,
    articulos,
    centrosCostos,
    procesos,
    equipos,
    dias,
    message: gotAny
      ? undefined
      : 'No se pudieron leer las hojas públicamente. Configura GOOGLE_SERVICE_ACCOUNT_EMAIL y GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY en Vercel o comparte la hoja como lectura pública.'
  };
}

export async function fetchPasswordSheetUsersServer(): Promise<ServerUserRecord[]> {
  const spreadsheetId = getValidatedSpreadsheetId();
  if (!spreadsheetId || !hasServiceAccountConfig()) {
    throw new Error('AUTH_NOT_CONFIGURED');
  }

  const token = await getServiceAccountAccessToken();
  const range = encodeURIComponent('PASSWORD!A1:Z200');
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) {
    throw new Error('No se pudo leer la hoja PASSWORD.');
  }

  const data = (await res.json()) as { values?: string[][] };
  const rows = data.values || [];
  if (rows.length < 2) return [];

  const firstRow = rows[0].map((h) => (h || '').trim());
  const isFirstRowData = ['HA', 'MG'].includes((firstRow[0] || '').toUpperCase());
  const headerRow = !isFirstRowData ? firstRow.map((h) => normalizeKey(h)) : [];

  let sedeColIdx = headerRow.findIndex(
    (h) => h.includes('sede') || h.includes('planta') || h.includes('sucursal')
  );
  let userColIdx = headerRow.findIndex(
    (h) => h.includes('usuario') || h.includes('user') || h.includes('login')
  );
  let passColIdx = headerRow.findIndex(
    (h) => h.includes('contras') || h.includes('pass') || h.includes('clave')
  );
  const nameColIdx = headerRow.findIndex((h) => h.includes('nombre') || h.includes('name'));
  const roleColIdx = headerRow.findIndex(
    (h) => h.includes('rol') || h.includes('role') || h.includes('cargo')
  );
  const areaColIdx = headerRow.findIndex(
    (h) => h.includes('area') || h.includes('departamento')
  );

  if (sedeColIdx === -1) sedeColIdx = 0;
  if (userColIdx === -1) userColIdx = 1;
  if (passColIdx === -1) passColIdx = 2;

  const startIndex = isFirstRowData ? 0 : 1;
  const users: ServerUserRecord[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    const rawSede = (row[sedeColIdx] || row[0] || '').trim().toUpperCase();
    const cleanSede = rawSede === 'HA' || rawSede === 'MG' ? rawSede : rawSede.includes('HA') ? 'HA' : 'MG';
    const rawUsername = (row[userColIdx] || row[1] || '').trim();
    const rawPassword = (row[passColIdx] || row[2] || '').trim();

    if (rawUsername && rawPassword) {
      users.push({
        id: `${cleanSede}_${rawUsername.toLowerCase()}`,
        username: rawUsername,
        password: rawPassword,
        nombre: nameColIdx >= 0 && row[nameColIdx] ? row[nameColIdx].trim() : rawUsername,
        rol:
          roleColIdx >= 0 && row[roleColIdx]
            ? row[roleColIdx].trim()
            : rawUsername.toLowerCase().includes('admin')
            ? 'Administrador'
            : 'Técnico',
        sede: cleanSede,
        area: areaColIdx >= 0 && row[areaColIdx] ? row[areaColIdx].trim() : 'Mantenimiento'
      });
    }
  }

  return users;
}

export async function verifyUserViaAppsScript(
  username: string,
  password: string
): Promise<
  | { ok: true; user: PublicUserRecord }
  | { ok: false; errorReason: 'USER_NOT_FOUND' | 'INVALID_PASSWORD'; error: string }
> {
  const scriptUrl = getValidatedAppsScriptUrl();
  if (!scriptUrl) {
    throw new Error('AUTH_NOT_CONFIGURED');
  }
  const secret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
  const res = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' },
    body: JSON.stringify({
      action: 'login',
      username,
      password,
      ...(secret ? { token: secret } : {})
    }),
    redirect: 'follow'
  });
  if (!res.ok) {
    throw new Error(`Apps Script login error (${res.status})`);
  }
  const data = (await res.json()) as {
    ok?: boolean;
    user?: PublicUserRecord;
    errorReason?: string;
    error?: string;
  };
  if (data.ok && data.user) {
    return {
      ok: true,
      user: {
        id: String(data.user.id || ''),
        username: String(data.user.username || username),
        nombre: String(data.user.nombre || username),
        rol: String(data.user.rol || 'Técnico'),
        sede: String(data.user.sede || 'MG'),
        area: String(data.user.area || 'Mantenimiento')
      }
    };
  }
  return {
    ok: false,
    errorReason:
      data.errorReason === 'INVALID_PASSWORD' ? 'INVALID_PASSWORD' : 'USER_NOT_FOUND',
    error: data.error || 'Credenciales inválidas.'
  };
}

export async function savePermissionsViaAppsScript(
  permisos: UserPermissionsMap
): Promise<{ ok: boolean; updatedAt?: string; permisos?: UserPermissionsMap; error?: string }> {
  const scriptUrl = getValidatedAppsScriptUrl();
  if (!scriptUrl) {
    return { ok: false, error: 'GOOGLE_APPS_SCRIPT_URL no configurada en Vercel.' };
  }
  const secret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
  const res = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' },
    body: JSON.stringify({
      action: 'save_permissions',
      permisos,
      ...(secret ? { token: secret } : {})
    }),
    redirect: 'follow'
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, error: `Apps Script respondió con estado ${res.status}.` };
  }
  try {
    const data = JSON.parse(text.trim()) as {
      ok?: boolean;
      updatedAt?: string;
      permisos?: UserPermissionsMap;
      error?: string;
    };
    if (!data.ok) {
      const isOutdated =
        typeof data.error === 'string' &&
        data.error.toLowerCase().includes('no soportada');
      return {
        ok: false,
        error: isOutdated
          ? 'Tu Google Apps Script (Code.gs) está desactualizado. Pega el nuevo scripts/Code.gs y crea una "Nueva versión" en Implementar → Gestionar implementaciones.'
          : data.error ||
            'Actualiza tu script Code.gs en Google Apps Script para guardar la pestaña PERMISOS.'
      };
    }
    return {
      ok: true,
      updatedAt: data.updatedAt || new Date().toISOString(),
      permisos: data.permisos
    };
  } catch {
    return {
      ok: false,
      error: 'El Apps Script no devolvió JSON válido. Verifica la última implementación.'
    };
  }
}

export async function fetchPermissionsViaAppsScript(): Promise<{
  ok: boolean;
  permisos?: UserPermissionsMap;
  usuarios?: PublicUserRecord[];
  updatedAt?: string;
  error?: string;
}> {
  const scriptUrl = getValidatedAppsScriptUrl();
  if (!scriptUrl) {
    return { ok: false, error: 'GOOGLE_APPS_SCRIPT_URL no configurada en Vercel.' };
  }
  const secret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
  const res = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' },
    body: JSON.stringify({
      action: 'permissions',
      ...(secret ? { token: secret } : {})
    }),
    redirect: 'follow'
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, error: `Apps Script respondió con estado ${res.status}.` };
  }
  try {
    const data = JSON.parse(text.trim()) as {
      ok?: boolean;
      permisos?: UserPermissionsMap;
      usuarios?: PublicUserRecord[];
      updatedAt?: string;
      error?: string;
    };
    if (!data.ok) {
      const isOutdated =
        typeof data.error === 'string' &&
        data.error.toLowerCase().includes('no soportada');
      return {
        ok: false,
        error: isOutdated
          ? 'Tu Google Apps Script (Code.gs) está desactualizado y no envía la lista completa de usuarios de PASSWORD ni PERMISOS. Pega el nuevo scripts/Code.gs y crea una "Nueva versión" en Gestionar implementaciones.'
          : data.error || 'No se pudieron leer permisos desde Apps Script.'
      };
    }
    return {
      ok: true,
      permisos: data.permisos || {},
      usuarios: Array.isArray(data.usuarios) ? data.usuarios : [],
      updatedAt: data.updatedAt || new Date().toISOString()
    };
  } catch {
    return { ok: false, error: 'El Apps Script no devolvió JSON válido.' };
  }
}

async function callAppsScriptAction<T>(
  payload: Record<string, unknown>,
  outdatedMessage: string
): Promise<{ ok: true; data: T } | { ok: false; outdated?: boolean; error: string }> {
  const scriptUrl = getValidatedAppsScriptUrl();
  if (!scriptUrl) {
    return { ok: false, error: 'GOOGLE_APPS_SCRIPT_URL no configurada en Vercel.' };
  }
  const secret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
  const res = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' },
    body: JSON.stringify({
      ...payload,
      ...(secret ? { token: secret } : {})
    }),
    redirect: 'follow'
  });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, error: `Apps Script respondió con estado ${res.status}.` };
  }
  try {
    const data = JSON.parse(text.trim()) as { ok?: boolean; error?: string } & T;
    if (!data.ok) {
      const isOutdated =
        typeof data.error === 'string' &&
        data.error.toLowerCase().includes('no soportada');
      return {
        ok: false,
        outdated: isOutdated,
        error: isOutdated ? outdatedMessage : data.error || 'Apps Script rechazó la solicitud.'
      };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'El Apps Script no devolvió JSON válido. Verifica la última implementación.' };
  }
}

export async function fetchSalidasViaAppsScript() {
  return callAppsScriptAction<{ salidas?: Record<string, unknown>[]; updatedAt?: string }>(
    { action: 'salidas' },
    'Tu Google Apps Script (Code.gs) está desactualizado y no incluye sincronización de Salidas. Pega la versión más reciente de scripts/Code.gs y crea una "Nueva versión" en Gestionar implementaciones.'
  );
}

export async function saveSalidasViaAppsScript(salidas: Record<string, unknown>[]) {
  return callAppsScriptAction<{
    salidas?: Record<string, unknown>[];
    savedCount?: number;
    updatedCount?: number;
    updatedAt?: string;
  }>(
    { action: 'save_salidas', salidas },
    'Tu Google Apps Script (Code.gs) está desactualizado y no permite guardar Salidas. Pega la versión más reciente de scripts/Code.gs y crea una "Nueva versión" en Gestionar implementaciones.'
  );
}

export async function fetchTasksViaAppsScript() {
  return callAppsScriptAction<{ tasks?: Record<string, unknown>[]; updatedAt?: string }>(
    { action: 'tasks' },
    'Tu Google Apps Script (Code.gs) está desactualizado y no incluye sincronización de Tareas. Pega la versión más reciente de scripts/Code.gs y crea una "Nueva versión" en Gestionar implementaciones.'
  );
}

export async function saveTasksViaAppsScript(tasks: Record<string, unknown>[]) {
  return callAppsScriptAction<{
    tasks?: Record<string, unknown>[];
    savedCount?: number;
    updatedCount?: number;
    updatedAt?: string;
  }>(
    { action: 'save_tasks', tasks },
    'Tu Google Apps Script (Code.gs) está desactualizado y no permite guardar Tareas. Pega la versión más reciente de scripts/Code.gs y crea una "Nueva versión" en Gestionar implementaciones.'
  );
}

let ephemeralSessionKey: string | null = null;
function getSessionSigningKey(): string {
  const envKey = (
    process.env.SESSION_SECRET ||
    process.env.GOOGLE_APPS_SCRIPT_SECRET ||
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY ||
    process.env.GOOGLE_APPS_SCRIPT_URL ||
    ''
  ).trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest('hex');
  }
  if (!ephemeralSessionKey) {
    ephemeralSessionKey = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralSessionKey;
}

export interface SessionTokenPayload {
  username: string;
  rol: string;
  sede: string;
  exp: number;
}

export function createSignedSessionToken(user: PublicUserRecord): string {
  const payload: SessionTokenPayload = {
    username: user.username,
    rol: user.rol,
    sede: user.sede,
    exp: Date.now() + 12 * 60 * 60 * 1000
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(encoded)
    .digest();
  return `${encoded}.${base64UrlEncode(sig)}`;
}

export function verifySignedSessionToken(authHeader?: string): SessionTokenPayload | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sigPart] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getSessionSigningKey()).update(encoded).digest()
  );
  if (!constantTimeEquals(sigPart, expectedSig)) return null;
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(
      Buffer.from(padded, 'base64').toString('utf8')
    ) as SessionTokenPayload;
    if (!decoded || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function isSessionAdmin(session: SessionTokenPayload | null): boolean {
  if (!session) return false;
  const u = (session.username || '').trim().toLowerCase();
  const r = (session.rol || '').trim().toLowerCase();
  return u === 'admin' || r === 'administrador' || r === 'admin';
}

export function constantTimeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
