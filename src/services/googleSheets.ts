import {
  MaintenanceTask,
  UserCredential,
  SHEET_TASK_COLUMNS,
  SHEET_SALIDAS_COLUMNS,
  DEFAULT_PROCESOS,
  EquipoMantenimiento,
  DEFAULT_EQUIPOS_MT,
  DEFAULT_EQUIPOS_DIAS,
  SalidaMtto,
  ArticuloItem
} from '../types';
import {
  getAllTasks,
  replaceAllTasksFromSync,
  markTaskSynced,
  markTaskSyncError,
  saveCredentials,
  saveProcesses,
  getProcessesList,
  saveEquiposMt,
  saveEquiposDias,
  getAllSalidas,
  replaceAllSalidasFromSync,
  markSalidaSynced,
  markSalidaSyncError,
  saveArticulosCatalog,
  getArticulosCatalog,
  getArticulosList,
  saveCentrosCostosList,
  getCentrosCostosList,
  getConfig,
  setConfig
} from './db';

const SPREADSHEET_NAME = 'BD Tareas Mtto V2';
const TASKS_SHEET_NAME = 'BD Tareas Mtto';
const PASSWORD_SHEET_NAME = 'PASSWORD';
export const PROCESSES_SHEET_NAME = 'PROCESOS';
export const MANTENIMIENTOS_SHEET_NAME = 'MANTENIMIENTOS';
export const DIAS_SHEET_NAME = 'DIAS';
export const SALIDAS_SHEET_NAME = 'Salidas';
export const ARTICULOS_SHEET_NAME = 'Artículos';
export const CENTRO_COSTOS_SHEET_NAME = 'Centro Costos';

function normalizeKey(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

async function resolveSheetTitle(
  spreadsheetId: string,
  accessToken: string,
  matchers: string[],
  fallbackTitle: string
): Promise<string> {
  try {
    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!metaRes.ok) return fallbackTitle;
    const metaData = await metaRes.json();
    const titles: string[] = (metaData.sheets || []).map((s: any) => s.properties?.title || '');

    // 1. Exact normalized match
    for (const matcher of matchers) {
      const m = normalizeKey(matcher);
      const exact = titles.find((t) => normalizeKey(t) === m);
      if (exact) return exact;
    }
    // 2. Partial normalized match
    for (const matcher of matchers) {
      const m = normalizeKey(matcher);
      const partial = titles.find((t) => normalizeKey(t).includes(m));
      if (partial) return partial;
    }
  } catch {
    // ignore and use fallback
  }
  return fallbackTitle;
}

export interface SpreadsheetSearchResult {
  found: boolean;
  spreadsheetId?: string;
  spreadsheetName?: string;
  webViewLink?: string;
  error?: string;
}

// 1. Search for the file in Google Drive
export async function findMaintenanceSpreadsheet(accessToken: string): Promise<SpreadsheetSearchResult> {
  // Check if we have a manually or previously saved spreadsheet ID
  const savedId = await getConfig<string>('spreadsheet_id', '');
  if (savedId) {
    try {
      const verifyRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${savedId}?fields=properties.title,sheets.properties.title`,
        {
          headers: { Authorization: `Bearer ${accessToken}` }
        }
      );
      if (verifyRes.ok) {
        const data = await verifyRes.json();
        return {
          found: true,
          spreadsheetId: savedId,
          spreadsheetName: data.properties?.title || SPREADSHEET_NAME,
          webViewLink: `https://docs.google.com/spreadsheets/d/${savedId}`
        };
      }
    } catch {
      // fallback to Drive search
    }
  }

  try {
    const query = encodeURIComponent(`name = '${SPREADSHEET_NAME}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`);
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,webViewLink,modifiedTime)&orderBy=modifiedTime desc`,
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error?.message || `Error al buscar archivo en Drive (${res.status})`);
    }

    const data = await res.json();
    if (data.files && data.files.length > 0) {
      const file = data.files[0];
      await setConfig('spreadsheet_id', file.id);
      await ensureRequiredSheets(file.id, accessToken);
      return {
        found: true,
        spreadsheetId: file.id,
        spreadsheetName: file.name,
        webViewLink: file.webViewLink || `https://docs.google.com/spreadsheets/d/${file.id}`
      };
    }

    // If not found, automatically create the spreadsheet with required sheets
    console.log('No se encontró el archivo, creándolo automáticamente en Google Drive...');
    const autoCreated = await createMaintenanceSpreadsheet(accessToken);
    return autoCreated;
  } catch (err: any) {
    console.error('Error finding or creating spreadsheet in Drive:', err);
    return { found: false, error: err.message };
  }
}

// 2. Create the spreadsheet if it does not exist in Drive
export async function createMaintenanceSpreadsheet(accessToken: string): Promise<SpreadsheetSearchResult> {
  try {
    const payload = {
      properties: {
        title: SPREADSHEET_NAME
      },
      sheets: [
        {
          properties: {
            title: TASKS_SHEET_NAME,
            gridProperties: { rowCount: 1000, columnCount: 22 }
          }
        },
        {
          properties: {
            title: PASSWORD_SHEET_NAME,
            gridProperties: { rowCount: 100, columnCount: 10 }
          }
        },
        {
          properties: {
            title: PROCESSES_SHEET_NAME,
            gridProperties: { rowCount: 100, columnCount: 5 }
          }
        }
      ]
    };

    const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error?.message || 'Error al crear la hoja de cálculo');
    }

    const created = await res.json();
    const spreadsheetId = created.spreadsheetId;

    // Add headers to "BD Tareas Mtto"
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(TASKS_SHEET_NAME)}!A1:T1?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          range: `${TASKS_SHEET_NAME}!A1:T1`,
          majorDimension: 'ROWS',
          values: [Array.from(SHEET_TASK_COLUMNS)]
        })
      }
    );

    // Add headers and initial default users to "PASSWORD"
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(PASSWORD_SHEET_NAME)}!A1:F5?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          range: `${PASSWORD_SHEET_NAME}!A1:F5`,
          majorDimension: 'ROWS',
          values: [
            ['Usuario', 'Contraseña', 'Nombre', 'Rol', 'Sede', 'Area'],
            ['admin', 'password123', 'Administrador Principal', 'Administrador', 'MG', 'Mantenimiento General'],
            ['tecnico1', 'password123', 'Carlos Ramírez', 'Técnico', 'MG', 'Mantenimiento General'],
            ['tecnico2', 'password123', 'Andrés López', 'Técnico', 'HA', 'Mantenimiento General'],
            ['supervisor', 'password123', 'Marta Gómez', 'Supervisor', 'HA', 'Operaciones']
          ]
        })
      }
    );

    // Add headers and initial processes to "PROCESOS" (field NOMBRE PROCESO)
    const procRows = [['NOMBRE PROCESO'], ...DEFAULT_PROCESOS.map((p) => [p])];
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(PROCESSES_SHEET_NAME)}!A1:A${procRows.length}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          range: `${PROCESSES_SHEET_NAME}!A1:A${procRows.length}`,
          majorDimension: 'ROWS',
          values: procRows
        })
      }
    );

    await setConfig('spreadsheet_id', spreadsheetId);

    return {
      found: true,
      spreadsheetId,
      spreadsheetName: SPREADSHEET_NAME,
      webViewLink: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`
    };
  } catch (err: any) {
    console.error('Error creating spreadsheet:', err);
    throw err;
  }
}

// 3. Ensure required sheets exist in an existing spreadsheet
export async function ensureRequiredSheets(spreadsheetId: string, accessToken: string): Promise<void> {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (!metaRes.ok) return;

  const metaData = await metaRes.json();
  const existingSheetTitles: string[] = (metaData.sheets || []).map((s: any) => s.properties?.title);

  const requests: any[] = [];
  if (!existingSheetTitles.includes(TASKS_SHEET_NAME)) {
    requests.push({
      addSheet: {
        properties: { title: TASKS_SHEET_NAME }
      }
    });
  }
  if (!existingSheetTitles.includes(PASSWORD_SHEET_NAME)) {
    requests.push({
      addSheet: {
        properties: { title: PASSWORD_SHEET_NAME }
      }
    });
  }
  if (!existingSheetTitles.includes(PROCESSES_SHEET_NAME)) {
    requests.push({
      addSheet: {
        properties: { title: PROCESSES_SHEET_NAME }
      }
    });
  }
  if (!existingSheetTitles.includes(MANTENIMIENTOS_SHEET_NAME)) {
    requests.push({
      addSheet: {
        properties: { title: MANTENIMIENTOS_SHEET_NAME }
      }
    });
  }
  if (!existingSheetTitles.includes(DIAS_SHEET_NAME)) {
    requests.push({
      addSheet: {
        properties: { title: DIAS_SHEET_NAME }
      }
    });
  }
  const hasSalidas = existingSheetTitles.some((t) => normalizeKey(t) === 'salidas');
  if (!hasSalidas) {
    requests.push({
      addSheet: {
        properties: { title: SALIDAS_SHEET_NAME }
      }
    });
  }

  if (requests.length > 0) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests })
    });
  }

  // Ensure tasks header
  const taskHeaderRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(TASKS_SHEET_NAME)}!A1:T1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (taskHeaderRes.ok) {
    const hData = await taskHeaderRes.json();
    if (!hData.values || hData.values.length === 0 || hData.values[0].length === 0) {
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(TASKS_SHEET_NAME)}!A1:T1?valueInputOption=USER_ENTERED`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            values: [Array.from(SHEET_TASK_COLUMNS)]
          })
        }
      );
    }
  }

  // Ensure password header
  const pwdHeaderRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(PASSWORD_SHEET_NAME)}!A1:F1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (pwdHeaderRes.ok) {
    const pData = await pwdHeaderRes.json();
    if (!pData.values || pData.values.length === 0 || pData.values[0].length === 0) {
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(PASSWORD_SHEET_NAME)}!A1:F5?valueInputOption=USER_ENTERED`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            values: [
              ['Usuario', 'Contraseña', 'Nombre', 'Rol', 'Sede', 'Area'],
              ['admin', 'password123', 'Administrador Principal', 'Administrador', 'MG', 'Mantenimiento General'],
              ['tecnico1', 'password123', 'Carlos Ramírez', 'Técnico', 'MG', 'Mantenimiento General'],
              ['tecnico2', 'password123', 'Andrés López', 'Técnico', 'HA', 'Mantenimiento General']
            ]
          })
        }
      );
    }
  }

  // Ensure procesos header (NOMBRE PROCESO)
  try {
    const procHeaderRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(PROCESSES_SHEET_NAME)}!A1:B1`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (procHeaderRes.ok) {
      const prData = await procHeaderRes.json();
      if (!prData.values || prData.values.length === 0 || prData.values[0].length === 0) {
        const procRows = [['NOMBRE PROCESO'], ...DEFAULT_PROCESOS.map((p) => [p])];
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(PROCESSES_SHEET_NAME)}!A1:A${procRows.length}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              values: procRows
            })
          }
        );
      }
    }
  } catch (e) {
    console.warn('Could not ensure PROCESOS header:', e);
  }

  // Ensure mantenimientos header (SEDE_MT, EQUIPO_MT)
  try {
    const mtHeaderRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(MANTENIMIENTOS_SHEET_NAME)}!A1:B1`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (mtHeaderRes.ok) {
      const mtData = await mtHeaderRes.json();
      if (!mtData.values || mtData.values.length === 0 || mtData.values[0].length === 0) {
        const mtRows = [
          ['SEDE_MT', 'EQUIPO_MT'],
          ...DEFAULT_EQUIPOS_MT.map((eq) => [eq.sede, eq.equipo])
        ];
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(MANTENIMIENTOS_SHEET_NAME)}!A1:B${mtRows.length}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              values: mtRows
            })
          }
        );
      }
    }
  } catch (e) {
    console.warn('Could not ensure MANTENIMIENTOS header:', e);
  }

  // Ensure DIAS header (EQUIPO, DIAS)
  try {
    const diasHeaderRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(DIAS_SHEET_NAME)}!A1:B1`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (diasHeaderRes.ok) {
      const dData = await diasHeaderRes.json();
      if (!dData.values || dData.values.length === 0 || dData.values[0].length === 0) {
        const diasRows = [
          ['EQUIPO', 'DIAS'],
          ...Object.entries(DEFAULT_EQUIPOS_DIAS).map(([eq, days]) => [eq, days])
        ];
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(DIAS_SHEET_NAME)}!A1:B${diasRows.length}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              values: diasRows
            })
          }
        );
      }
    }
  } catch (e) {
    console.warn('Could not ensure DIAS header:', e);
  }

  // Ensure Salidas header
  try {
    const salidasTitle = await resolveSheetTitle(
      spreadsheetId,
      accessToken,
      ['salidas'],
      SALIDAS_SHEET_NAME
    );
    const salHeaderRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(salidasTitle)}!A1:J1`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (salHeaderRes.ok) {
      const sData = await salHeaderRes.json();
      if (!sData.values || sData.values.length === 0 || sData.values[0].length === 0) {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(salidasTitle)}!A1:J1?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              values: [Array.from(SHEET_SALIDAS_COLUMNS)]
            })
          }
        );
      }
    }
  } catch (e) {
    console.warn('Could not ensure Salidas header:', e);
  }
}

// Read days per equipo from "DIAS" sheet and cache locally
export async function syncDiasFromSheet(
  spreadsheetId: string,
  accessToken: string
): Promise<Record<string, number>> {
  try {
    let sheetTitle = DIAS_SHEET_NAME;
    try {
      const metaRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (metaRes.ok) {
        const metaData = await metaRes.json();
        const found = (metaData.sheets || []).find((s: any) => {
          const t = (s.properties?.title || '').trim().toLowerCase();
          return t === 'dias' || t === 'días' || t.includes('dia') || t.includes('frecuencia');
        });
        if (found?.properties?.title) {
          sheetTitle = found.properties.title;
        }
      }
    } catch {}

    const range = `${encodeURIComponent(sheetTitle)}!A1:Z500`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );

    if (!res.ok) {
      return DEFAULT_EQUIPOS_DIAS;
    }

    const data = await res.json();
    const rows: string[][] = data.values || [];
    if (rows.length < 2) {
      return DEFAULT_EQUIPOS_DIAS;
    }

    const firstRow = rows[0].map((h) => (h || '').trim().toLowerCase());
    let equipoColIdx = firstRow.findIndex(
      (h) => h === 'equipo' || h.includes('equipo') || h.includes('maquina') || h.includes('máquina')
    );
    let diasColIdx = firstRow.findIndex(
      (h) => h === 'dias' || h === 'días' || h.includes('dia') || h.includes('cantidad') || h.includes('frecuencia')
    );

    if (equipoColIdx === -1) equipoColIdx = 0;
    if (diasColIdx === -1) diasColIdx = 1;

    const map: Record<string, number> = { ...DEFAULT_EQUIPOS_DIAS };

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length === 0) continue;

      const rawEquipo = (row[equipoColIdx] || '').trim().toUpperCase();
      const rawDias = parseInt((row[diasColIdx] || '').trim(), 10);

      if (rawEquipo && !isNaN(rawDias) && rawDias > 0) {
        map[rawEquipo] = rawDias;
      }
    }

    await saveEquiposDias(map);
    return map;
  } catch (err) {
    console.warn('Error reading DIAS sheet:', err);
    return DEFAULT_EQUIPOS_DIAS;
  }
}

// Read equipos from "MANTENIMIENTOS" sheet (fields SEDE_MT and EQUIPO_MT) and cache locally
export async function syncEquiposFromSheet(
  spreadsheetId: string,
  accessToken: string
): Promise<EquipoMantenimiento[]> {
  try {
    // Dynamically find sheet title for MANTENIMIENTOS if exists
    let sheetTitle = MANTENIMIENTOS_SHEET_NAME;
    try {
      const metaRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (metaRes.ok) {
        const metaData = await metaRes.json();
        const found = (metaData.sheets || []).find((s: any) => {
          const t = (s.properties?.title || '').trim().toLowerCase();
          return t === 'mantenimientos' || t.includes('mantenimiento') || t.includes('equipo');
        });
        if (found?.properties?.title) {
          sheetTitle = found.properties.title;
        }
      }
    } catch {}

    const range = `${encodeURIComponent(sheetTitle)}!A1:Z500`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );

    if (!res.ok) {
      return DEFAULT_EQUIPOS_MT;
    }

    const data = await res.json();
    const rows: string[][] = data.values || [];
    if (rows.length < 2) {
      return DEFAULT_EQUIPOS_MT;
    }

    const firstRow = rows[0].map((h) => (h || '').trim().toLowerCase());
    let sedeColIdx = firstRow.findIndex(
      (h) => h === 'sede_mt' || h === 'sede' || h.includes('sede') || h.includes('planta')
    );
    let equipoColIdx = firstRow.findIndex(
      (h) => h === 'equipo_mt' || h === 'equipo' || h.includes('equipo') || h.includes('maquina') || h.includes('máquina')
    );
    let tecinoColIdx = firstRow.findIndex(
      (h) =>
        h === 'tecino_r' ||
        h === 'tecnico_r' ||
        h.includes('tecino') ||
        h.includes('tecnico') ||
        h.includes('técnico')
    );

    if (equipoColIdx === -1) equipoColIdx = 1;
    if (sedeColIdx === -1) sedeColIdx = 0;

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

    if (list.length > 0) {
      await saveEquiposMt(list);
      return list;
    }
    return DEFAULT_EQUIPOS_MT;
  } catch (err) {
    console.warn('Error reading MANTENIMIENTOS sheet:', err);
    return DEFAULT_EQUIPOS_MT;
  }
}

// 4. Read processes from "PROCESOS" sheet (field NOMBRE PROCESO) and cache locally
export async function syncProcessesFromSheet(
  spreadsheetId: string,
  accessToken: string
): Promise<string[]> {
  try {
    const range = `${encodeURIComponent(PROCESSES_SHEET_NAME)}!A1:Z300`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );

    if (!res.ok) {
      return await getProcessesList();
    }

    const data = await res.json();
    const rows: string[][] = data.values || [];
    if (rows.length === 0) {
      return await getProcessesList();
    }

    // Find the column index for "NOMBRE PROCESO"
    const firstRow = rows[0].map((h) => (h || '').trim());
    let processColIdx = firstRow.findIndex((h) => {
      const lower = h.toLowerCase();
      return lower.includes('nombre proceso') || lower.includes('nombre_proceso') || lower === 'proceso' || lower.includes('proceso');
    });

    if (processColIdx === -1) {
      processColIdx = 0;
    }

    const isFirstRowHeader = firstRow[processColIdx].toLowerCase().includes('proceso') || firstRow[processColIdx].toLowerCase().includes('nombre');
    const startIndex = isFirstRowHeader ? 1 : 0;
    const processList: string[] = [];

    for (let i = startIndex; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      const val = (row[processColIdx] || '').trim();
      if (val && !processList.includes(val)) {
        processList.push(val);
      }
    }

    if (processList.length > 0) {
      await saveProcesses(processList);
      return processList;
    }
    return await getProcessesList();
  } catch (err) {
    console.warn('Error reading PROCESOS sheet:', err);
    return await getProcessesList();
  }
}

// 4. Read credentials from "PASSWORD" sheet and update local cache for offline use
export async function syncCredentialsFromSheet(
  spreadsheetId: string,
  accessToken: string
): Promise<UserCredential[]> {
  const range = `${encodeURIComponent(PASSWORD_SHEET_NAME)}!A1:Z200`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );

  if (!res.ok) {
    throw new Error(`No se pudo leer la hoja ${PASSWORD_SHEET_NAME}`);
  }

  const data = await res.json();
  const rows: string[][] = data.values || [];
  if (rows.length < 2) {
    return [];
  }

  // Identify column headers or determine if row 0 is already data
  const firstRow = rows[0].map((h) => (h || '').trim());
  const isFirstRowData = ['HA', 'MG'].includes(firstRow[0]?.toUpperCase());

  const headerRow = !isFirstRowData ? firstRow.map((h) => h.toLowerCase()) : [];
  let sedeColIdx = headerRow.findIndex((h) => h.includes('sede') || h.includes('planta') || h.includes('sucursal'));
  let userColIdx = headerRow.findIndex((h) => h.includes('usuario') || h.includes('user') || h.includes('login'));
  let passColIdx = headerRow.findIndex((h) => h.includes('contras') || h.includes('pass') || h.includes('clave'));
  const nameColIdx = headerRow.findIndex((h) => h.includes('nombre') || h.includes('name'));
  const roleColIdx = headerRow.findIndex((h) => h.includes('rol') || h.includes('role') || h.includes('cargo'));
  const areaColIdx = headerRow.findIndex((h) => h.includes('area') || h.includes('área') || h.includes('departamento'));

  // Default fallback column positions based on sheet format: Col A: Sede, Col B: Usuario, Col C: Contraseña
  if (sedeColIdx === -1) sedeColIdx = 0;
  if (userColIdx === -1) userColIdx = 1;
  if (passColIdx === -1) passColIdx = 2;

  const startIndex = isFirstRowData ? 0 : 1;
  const users: UserCredential[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    const rawSede = (row[sedeColIdx] || row[0])?.trim().toUpperCase();
    const cleanSede = rawSede === 'HA' || rawSede === 'MG' ? rawSede : (rawSede?.includes('HA') ? 'HA' : 'MG');
    const rawUsername = (row[userColIdx] || row[1])?.trim();
    const rawPassword = (row[passColIdx] || row[2])?.trim();

    if (rawUsername && rawPassword) {
      const compositeId = `${cleanSede}_${rawUsername.toLowerCase()}`;
      users.push({
        id: compositeId,
        username: rawUsername,
        password: rawPassword,
        nombre: (nameColIdx >= 0 && row[nameColIdx] ? row[nameColIdx].trim() : rawUsername),
        rol: (roleColIdx >= 0 && row[roleColIdx] ? row[roleColIdx].trim() : (rawUsername.toLowerCase().includes('admin') ? 'Administrador' : 'Técnico')),
        sede: cleanSede,
        area: (areaColIdx >= 0 && row[areaColIdx] ? row[areaColIdx].trim() : 'Mantenimiento')
      });
    }
  }

  if (users.length > 0) {
    await saveCredentials(users);
  }

  return users;
}

// 5. Read all tasks from "BD Tareas Mtto" sheet and sync accurately with local database
export async function syncTasksFromSheet(
  spreadsheetId: string,
  accessToken: string
): Promise<MaintenanceTask[]> {
  const sheetTitle = await resolveSheetTitle(
    spreadsheetId,
    accessToken,
    [TASKS_SHEET_NAME, 'tareas'],
    TASKS_SHEET_NAME
  );

  // Open range A1:Z so no records are truncated (handles 4,460+ and any future growth)
  const range = `${encodeURIComponent(sheetTitle)}!A1:Z`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );

  if (!res.ok) {
    throw new Error(`No se pudo leer la hoja ${sheetTitle}`);
  }

  const data = await res.json();
  const rows: string[][] = data.values || [];
  if (rows.length < 2) {
    return [];
  }

  // Normalized header indexing (accent & case insensitive)
  const headers = rows[0].map((h) => normalizeKey(h || ''));
  const colIndex = (candidates: string[]) => {
    for (const c of candidates) {
      const target = normalizeKey(c);
      const exact = headers.findIndex((h) => h === target);
      if (exact >= 0) return exact;
    }
    for (const c of candidates) {
      const target = normalizeKey(c);
      const partial = headers.findIndex((h) => h.includes(target));
      if (partial >= 0) return partial;
    }
    return -1;
  };

  const idxID = colIndex(['ID']);
  const idxFechaSol = colIndex(['Fecha solicitud', 'fecha_solicitud']);
  const idxSedeCrea = colIndex(['Sede_Crea', 'sede crea', 'sede']);
  const idxAreaCrea = colIndex(['Area_Creación', 'area creacion']);
  const idxAreaSol = colIndex(['Area_Solicitud', 'area solicitud']);
  const idxQuienSol = colIndex(['Quien_Solicita', 'quien solicita']);
  const idxEtapa = colIndex(['Etapa']);
  const idxTecnico = colIndex(['Técnico', 'tecnico']);
  const idxEquipo = colIndex(['Equipo']);
  const idxMtto = colIndex(['Mantenimiento']);
  const idxTiposMtto = colIndex(['Tipos de mantenimiento', 'tipo de mantenimiento']);
  const idxFechaProg = colIndex(['Fecha Programada', 'fecha_programada']);
  const idxPrioridad = colIndex(['Prioridad']);
  const idxDesc = colIndex(['Descripción', 'descripcion']);
  const idxFoto = colIndex(['Foto']);
  const idxFechaEjec = colIndex(['Fecha Ejecución', 'fecha ejecucion']);
  const idxEstado = colIndex(['Estado']);
  const idxEvidencia = colIndex(['Evidencia Fotografica', 'evidencia']);
  const idxDuracion = colIndex(['Duración de la actividad', 'duracion']);
  const idxObs = colIndex(['Observación', 'observacion']);

  // Existing local tasks indexed for fast lookup
  const localTasks = await getAllTasks();
  const localTasksMap = new Map(localTasks.map((t) => [t.id, t]));

  const sheetTasks: MaintenanceTask[] = [];
  const seenIds = new Set<string>();
  const nowIso = new Date().toISOString();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    // Skip completely empty rows
    if (!row || row.every((cell) => !cell || !String(cell).trim())) {
      continue;
    }

    const sheetRowIndex = i + 1; // 1-based row number in Google Sheets
    const rawId = (idxID >= 0 ? row[idxID] : row[0])?.toString().trim() || '';
    let id = rawId || `MTTO-ROW-${sheetRowIndex}`;

    // Preserve rows with duplicate IDs instead of silently overwriting them in IndexedDB
    if (seenIds.has(id)) {
      id = `${id}-R${sheetRowIndex}`;
    }
    seenIds.add(id);

    // If local version is pending sync, retain local version so offline edits aren't lost
    const local = localTasksMap.get(id);
    if (local && (local.syncStatus === 'pending_sync' || local.syncStatus === 'sync_error')) {
      sheetTasks.push({ ...local, sheetRowIndex });
      continue;
    }

    const task: MaintenanceTask = {
      id,
      fechaSolicitud: (idxFechaSol >= 0 ? row[idxFechaSol] : '') || '',
      sedeCrea: (idxSedeCrea >= 0 ? row[idxSedeCrea] : '') || '',
      areaCreacion: (idxAreaCrea >= 0 ? row[idxAreaCrea] : '') || '',
      areaSolicitud: (idxAreaSol >= 0 ? row[idxAreaSol] : '') || '',
      quienSolicita: (idxQuienSol >= 0 ? row[idxQuienSol] : '') || '',
      etapa: (idxEtapa >= 0 ? row[idxEtapa] : '') || 'Solicitud',
      tecnico: (idxTecnico >= 0 ? row[idxTecnico] : '') || '',
      equipo: (idxEquipo >= 0 ? row[idxEquipo] : '') || '',
      mantenimiento: (idxMtto >= 0 ? row[idxMtto] : '') || 'Correctivo',
      tiposMantenimiento: (idxTiposMtto >= 0 ? row[idxTiposMtto] : '') || 'Mecánico',
      fechaProgramada: (idxFechaProg >= 0 ? row[idxFechaProg] : '') || '',
      prioridad: (idxPrioridad >= 0 ? row[idxPrioridad] : '') || 'Media',
      descripcion: (idxDesc >= 0 ? row[idxDesc] : '') || '',
      foto: (idxFoto >= 0 ? row[idxFoto] : '') || '',
      fechaEjecucion: (idxFechaEjec >= 0 ? row[idxFechaEjec] : '') || '',
      estado: (idxEstado >= 0 ? row[idxEstado] : '') || 'Pendiente',
      evidenciaFotografica: (idxEvidencia >= 0 ? row[idxEvidencia] : '') || '',
      duracionActividad: (idxDuracion >= 0 ? row[idxDuracion] : '') || '',
      observacion: (idxObs >= 0 ? row[idxObs] : '') || '',
      syncStatus: 'synced',
      updatedAt: nowIso,
      sheetRowIndex
    };

    sheetTasks.push(task);
  }

  // Keep only local pending/error tasks that haven't made it to the sheet yet
  for (const local of localTasks) {
    if (
      !seenIds.has(local.id) &&
      (local.syncStatus === 'pending_sync' || local.syncStatus === 'sync_error')
    ) {
      sheetTasks.push(local);
      seenIds.add(local.id);
    }
  }

  await replaceAllTasksFromSync(sheetTasks);
  await setConfig('last_sync_timestamp', nowIso);
  return sheetTasks;
}

// Convert a task to a Google Sheets row array corresponding to SHEET_TASK_COLUMNS
function taskToRow(task: MaintenanceTask): (string | number)[] {
  return [
    task.id || '',
    task.fechaSolicitud || '',
    task.sedeCrea || '',
    task.areaCreacion || '',
    task.areaSolicitud || '',
    task.quienSolicita || '',
    task.etapa || '',
    task.tecnico || '',
    task.equipo || '',
    task.mantenimiento || '',
    task.tiposMantenimiento || '',
    task.fechaProgramada || '',
    task.prioridad || '',
    task.descripcion || '',
    task.foto || '',
    task.fechaEjecucion || '',
    task.estado || '',
    task.evidenciaFotografica || '',
    task.duracionActividad || '',
    task.observacion || ''
  ];
}

// 6. Push a single task to Google Sheets (append if new, update if has row index)
export async function pushTaskToSheet(
  spreadsheetId: string,
  task: MaintenanceTask,
  accessToken: string
): Promise<number> {
  const rowValues = taskToRow(task);

  if (task.sheetRowIndex && task.sheetRowIndex > 1) {
    // Update existing row
    const range = `${encodeURIComponent(TASKS_SHEET_NAME)}!A${task.sheetRowIndex}:T${task.sheetRowIndex}?valueInputOption=USER_ENTERED`;
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        values: [rowValues]
      })
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || `Error actualizando fila ${task.sheetRowIndex}`);
    }

    return task.sheetRowIndex;
  } else {
    // Append new row
    const range = `${encodeURIComponent(TASKS_SHEET_NAME)}!A1:T1:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        values: [rowValues]
      })
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || 'Error agregando tarea a la hoja de cálculo');
    }

    const appendData = await res.json();
    // Parse updated row from updatedRange (e.g., 'BD Tareas Mtto'!A25:T25)
    let updatedRow = 0;
    if (appendData.updates?.updatedRange) {
      const match = appendData.updates.updatedRange.match(/!A(\d+)/);
      if (match) {
        updatedRow = parseInt(match[1], 10);
      }
    }

    return updatedRow;
  }
}

// Sync Artículos list from "Artículos" sheet
// Sync Artículos catalog (Código + Descripción) from "Artículos" sheet
export async function syncArticulosFromSheet(
  spreadsheetId: string,
  accessToken: string
): Promise<ArticuloItem[]> {
  try {
    const sheetTitle = await resolveSheetTitle(
      spreadsheetId,
      accessToken,
      ['articulos', 'articulo', 'items', 'repuestos'],
      ARTICULOS_SHEET_NAME
    );

    const range = `${encodeURIComponent(sheetTitle)}!A1:Z`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return await getArticulosCatalog();

    const data = await res.json();
    const rows: string[][] = data.values || [];
    if (rows.length === 0) return await getArticulosCatalog();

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

    // Fallback positional detection when headers are ambiguous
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

    if (catalog.length > 0) {
      await saveArticulosCatalog(catalog);
      return catalog;
    }
    return await getArticulosCatalog();
  } catch (err) {
    console.warn('Error reading Artículos sheet:', err);
    return await getArticulosCatalog();
  }
}

// Sync Centro Costos list from "Centro Costos" sheet
export async function syncCentrosCostosFromSheet(
  spreadsheetId: string,
  accessToken: string
): Promise<string[]> {
  try {
    const sheetTitle = await resolveSheetTitle(
      spreadsheetId,
      accessToken,
      ['centro costos', 'centro de costos', 'centros costos', 'ccos', 'centrocosto'],
      CENTRO_COSTOS_SHEET_NAME
    );

    const range = `${encodeURIComponent(sheetTitle)}!A1:Z`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return await getCentrosCostosList();

    const data = await res.json();
    const rows: string[][] = data.values || [];
    if (rows.length === 0) return await getCentrosCostosList();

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

    if (items.length > 0) {
      await saveCentrosCostosList(items);
      return items;
    }
    return await getCentrosCostosList();
  } catch (err) {
    console.warn('Error reading Centro Costos sheet:', err);
    return await getCentrosCostosList();
  }
}

// Read Salidas from "Salidas" sheet
export async function syncSalidasFromSheet(
  spreadsheetId: string,
  accessToken: string
): Promise<SalidaMtto[]> {
  try {
    const sheetTitle = await resolveSheetTitle(
      spreadsheetId,
      accessToken,
      ['salidas'],
      SALIDAS_SHEET_NAME
    );

    const range = `${encodeURIComponent(sheetTitle)}!A1:Z`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return await getAllSalidas();

    const data = await res.json();
    const rows: string[][] = data.values || [];
    if (rows.length < 2) return await getAllSalidas();

    const headers = rows[0].map((h) => normalizeKey(h || ''));
    const findIdx = (candidates: string[], fallback: number) => {
      for (const c of candidates) {
        const n = normalizeKey(c);
        const exact = headers.findIndex((h) => h === n);
        if (exact >= 0) return exact;
      }
      for (const c of candidates) {
        const n = normalizeKey(c);
        const partial = headers.findIndex((h) => h.includes(n));
        if (partial >= 0) return partial;
      }
      return fallback;
    };

    const idxId = findIdx(['idsalidas', 'id salidas', 'id'], 0);
    const idxFecha = findIdx(['fecha'], 1);
    const idxSup = findIdx(['supervisor'], 2);
    const hasCodigoHeader = headers.some((h) => h.includes('codigo') || h === 'cod');
    const idxCodigo = hasCodigoHeader ? findIdx(['codigo', 'cod'], -1) : -1;
    const idxDesc = findIdx(['descripcion', 'articulo'], hasCodigoHeader ? 4 : 3);
    const idxCant = findIdx(['cantidad', 'cant'], hasCodigoHeader ? 5 : 4);
    const idxCC = findIdx(['centro costos', 'centro de costos', 'centro'], hasCodigoHeader ? 6 : 5);
    const idxObs = findIdx(['observacion', 'obs'], hasCodigoHeader ? 7 : 6);
    const hasFechaEntregaHeader = headers.some((h) => h.includes('entrega'));
    const idxFechaEntrega = hasFechaEntregaHeader ? findIdx(['fecha entrega', 'entrega'], -1) : -1;
    const hasEstadoHeader = headers.some((h) => h.includes('estado'));
    const idxEstado = hasEstadoHeader ? findIdx(['estado'], -1) : -1;

    const localSalidas = await getAllSalidas();
    const localMap = new Map(localSalidas.map((s) => [s.idSalidas, s]));
    const syncedList: SalidaMtto[] = [];
    const seenIds = new Set<string>();
    const nowIso = new Date().toISOString();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.every((c) => !c || !String(c).trim())) continue;

      const sheetRowIndex = i + 1;
      let idSalidas = (row[idxId] || '').toString().trim() || `SAL-ROW-${sheetRowIndex}`;
      if (seenIds.has(idSalidas)) {
        idSalidas = `${idSalidas}-R${sheetRowIndex}`;
      }
      seenIds.add(idSalidas);

      const local = localMap.get(idSalidas);
      if (local && (local.syncStatus === 'pending_sync' || local.syncStatus === 'sync_error')) {
        syncedList.push({ ...local, sheetRowIndex });
        continue;
      }

      const rawQty = parseFloat((row[idxCant] || '0').toString().replace(',', '.'));
      const rawEstado = idxEstado >= 0 ? (row[idxEstado] || '').toString().trim() : '';
      syncedList.push({
        idSalidas,
        fecha: (row[idxFecha] || '').toString().trim(),
        fechaEntrega: idxFechaEntrega >= 0 ? (row[idxFechaEntrega] || '').toString().trim() : '',
        supervisor: (row[idxSup] || '').toString().trim(),
        codigo: idxCodigo >= 0 ? (row[idxCodigo] || '').toString().trim() : '',
        descripcion: (row[idxDesc] || '').toString().trim(),
        cantidad: isNaN(rawQty) ? 0 : rawQty,
        centroCostos: (row[idxCC] || '').toString().trim(),
        observacion: (row[idxObs] || '').toString().trim(),
        estado: rawEstado || 'En proceso',
        syncStatus: 'synced',
        updatedAt: nowIso,
        sheetRowIndex
      });
    }

    for (const local of localSalidas) {
      if (
        !seenIds.has(local.idSalidas) &&
        (local.syncStatus === 'pending_sync' || local.syncStatus === 'sync_error')
      ) {
        syncedList.push(local);
        seenIds.add(local.idSalidas);
      }
    }

    await replaceAllSalidasFromSync(syncedList);
    return syncedList;
  } catch (err) {
    console.warn('Error syncing Salidas from sheet:', err);
    return await getAllSalidas();
  }
}

function salidaToRow(s: SalidaMtto): (string | number)[] {
  return [
    s.idSalidas || '',
    s.fecha || '',
    s.fechaEntrega || '',
    s.supervisor || '',
    s.codigo || '',
    s.descripcion || '',
    s.cantidad ?? '',
    s.centroCostos || '',
    s.observacion || '',
    s.estado || 'En proceso'
  ];
}

function getColumnLetter(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || 'A';
}

function buildSalidaRowForHeaders(s: SalidaMtto, headers: string[]): (string | number)[] {
  if (!headers || headers.length === 0) return salidaToRow(s);
  return headers.map((rawHeader) => {
    const h = normalizeKey(rawHeader || '');
    if (h === 'idsalidas' || h === 'id salidas' || h === 'id') return s.idSalidas || '';
    if (h.includes('entrega')) return s.fechaEntrega || '';
    if (h.includes('fecha')) return s.fecha || '';
    if (h.includes('supervisor')) return s.supervisor || '';
    if (h.includes('codigo') || h === 'cod') return s.codigo || '';
    if (h.includes('descripcion') || h.includes('articulo')) return s.descripcion || '';
    if (h.includes('cantidad') || h === 'cant') return s.cantidad ?? '';
    if (h.includes('centro') || h.includes('costo')) return s.centroCostos || '';
    if (h.includes('observacion') || h.includes('obs')) return s.observacion || '';
    if (h.includes('estado')) return s.estado || 'En proceso';
    return '';
  });
}

// Push a single SalidaMtto row to Google Sheets "Salidas"
export async function pushSalidaToSheet(
  spreadsheetId: string,
  salida: SalidaMtto,
  accessToken: string
): Promise<number> {
  const sheetTitle = await resolveSheetTitle(
    spreadsheetId,
    accessToken,
    ['salidas'],
    SALIDAS_SHEET_NAME
  );

  // Read live header row so values always land in the right columns
  let headers: string[] = [];
  try {
    const headerRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetTitle)}!A1:Z1`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (headerRes.ok) {
      const headerData = await headerRes.json();
      const firstRow = headerData.values?.[0];
      if (Array.isArray(firstRow) && firstRow.length > 0) {
        headers = firstRow.map((c: unknown) => String(c || '').trim());
      }
    }
  } catch {
    headers = [];
  }

  const rowValues = buildSalidaRowForHeaders(salida, headers);
  const endCol = getColumnLetter(Math.max(rowValues.length - 1, 9));

  if (salida.sheetRowIndex && salida.sheetRowIndex > 1) {
    const range = `${encodeURIComponent(sheetTitle)}!A${salida.sheetRowIndex}:${endCol}${salida.sheetRowIndex}?valueInputOption=USER_ENTERED`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ values: [rowValues] })
      }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || `Error actualizando salida en fila ${salida.sheetRowIndex}`);
    }
    return salida.sheetRowIndex;
  } else {
    const range = `${encodeURIComponent(sheetTitle)}!A1:${endCol}1:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ values: [rowValues] })
      }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || 'Error agregando salida a la hoja Salidas');
    }
    const appendData = await res.json();
    let updatedRow = 0;
    if (appendData.updates?.updatedRange) {
      const match = appendData.updates.updatedRange.match(/!A(\d+)/);
      if (match) updatedRow = parseInt(match[1], 10);
    }
    return updatedRow;
  }
}

// 7. Full sync: push all pending tasks & salidas and pull fresh updates from all sheets
export async function syncAllPendingTasks(
  spreadsheetId: string,
  accessToken: string,
  onProgress?: (current: number, total: number, message: string) => void
): Promise<{ successCount: number; errorCount: number; errors: string[] }> {
  // Ensure the sheets exist and are ready
  await ensureRequiredSheets(spreadsheetId, accessToken);

  // Sync reference catalogs in parallel where safe
  await Promise.allSettled([
    syncCredentialsFromSheet(spreadsheetId, accessToken),
    syncProcessesFromSheet(spreadsheetId, accessToken),
    syncEquiposFromSheet(spreadsheetId, accessToken),
    syncDiasFromSheet(spreadsheetId, accessToken),
    syncArticulosFromSheet(spreadsheetId, accessToken),
    syncCentrosCostosFromSheet(spreadsheetId, accessToken)
  ]);

  // Get pending tasks and salidas
  const [allTasks, allSalidas] = await Promise.all([getAllTasks(), getAllSalidas()]);
  const pendingTasks = allTasks.filter((t) => t.syncStatus === 'pending_sync' || t.syncStatus === 'sync_error');
  const pendingSalidas = allSalidas.filter((s) => s.syncStatus === 'pending_sync' || s.syncStatus === 'sync_error');

  let successCount = 0;
  let errorCount = 0;
  const errors: string[] = [];

  const total = pendingTasks.length + pendingSalidas.length;
  let processed = 0;

  for (const task of pendingTasks) {
    processed++;
    if (onProgress) {
      onProgress(processed, total, `Sincronizando tarea ${task.id}...`);
    }
    try {
      const rowIndex = await pushTaskToSheet(spreadsheetId, task, accessToken);
      await markTaskSynced(task.id, rowIndex || undefined);
      successCount++;
    } catch (err: any) {
      console.error(`Error syncing task ${task.id}:`, err);
      errorCount++;
      const msg = err.message || 'Error desconocido';
      errors.push(`${task.id}: ${msg}`);
      await markTaskSyncError(task.id, msg);
    }
  }

  for (const salida of pendingSalidas) {
    processed++;
    if (onProgress) {
      onProgress(processed, total, `Sincronizando salida ${salida.idSalidas}...`);
    }
    try {
      const rowIndex = await pushSalidaToSheet(spreadsheetId, salida, accessToken);
      await markSalidaSynced(salida.idSalidas, rowIndex || undefined);
      successCount++;
    } catch (err: any) {
      console.error(`Error syncing salida ${salida.idSalidas}:`, err);
      errorCount++;
      const msg = err.message || 'Error desconocido';
      errors.push(`${salida.idSalidas}: ${msg}`);
      await markSalidaSyncError(salida.idSalidas, msg);
    }
  }

  // Pull fresh tasks and salidas so counts match Drive accurately
  try {
    await syncTasksFromSheet(spreadsheetId, accessToken);
  } catch (err: any) {
    console.warn('Error pulling fresh tasks after push:', err);
  }
  try {
    await syncSalidasFromSheet(spreadsheetId, accessToken);
  } catch (err: any) {
    console.warn('Error pulling fresh salidas after push:', err);
  }

  await setConfig('last_sync_timestamp', new Date().toISOString());

  return { successCount, errorCount, errors };
}
