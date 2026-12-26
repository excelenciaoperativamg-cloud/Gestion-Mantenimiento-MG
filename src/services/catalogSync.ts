import {
  ArticuloItem,
  EquipoMantenimiento,
  MaintenanceTask,
  SalidaMtto,
  UserCredential,
  UserPermissionsMap
} from '../types';
import {
  saveArticulosCatalog,
  saveCentrosCostosList,
  saveProcesses,
  saveEquiposMt,
  saveEquiposDias,
  savePermissionsMap,
  saveDirectoryUsers,
  getAllSalidas,
  replaceAllSalidasFromSync,
  getAllTasks,
  replaceAllTasksFromSync,
  setConfig
} from './db';

export interface CatalogSyncResult {
  ok: boolean;
  source: 'apps_script' | 'service_account' | 'api_key' | 'public_csv' | 'google_token' | 'none';
  updatedAt?: string;
  articulosCount: number;
  centrosCostosCount: number;
  procesosCount: number;
  equiposCount: number;
  permisos?: UserPermissionsMap;
  usuariosCount?: number;
  notConfigured?: boolean;
  message?: string;
}

interface CatalogApiResponse {
  configured: boolean;
  source: 'apps_script' | 'service_account' | 'api_key' | 'public_csv' | 'none';
  updatedAt: string;
  articulos: ArticuloItem[];
  centrosCostos: string[];
  procesos: string[];
  equipos: EquipoMantenimiento[];
  dias: Record<string, number>;
  permisos?: UserPermissionsMap;
  usuarios?: Array<Omit<UserCredential, 'password'>>;
  message?: string;
}

/**
 * Fetches Artículos, Centro Costos, PROCESOS, MANTENIMIENTOS, DIAS, PERMISOS and public user directory
 * from /api/catalogs without requiring any Google email login or OAuth popup.
 */
export async function syncCatalogsFromServerApi(): Promise<CatalogSyncResult> {
  try {
    const res = await fetch('/api/catalogs', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const statusDetail =
        res.status >= 500
          ? `Error del servidor en /api/catalogs (HTTP ${res.status}). Revisa los logs del despliegue en Vercel.`
          : res.status === 404
          ? 'Endpoint /api/catalogs no encontrado (HTTP 404). Verifica el despliegue en Vercel.'
          : 'Endpoint /api/catalogs no disponible en este entorno.';
      return {
        ok: false,
        source: 'none',
        notConfigured: true,
        articulosCount: 0,
        centrosCostosCount: 0,
        procesosCount: 0,
        equiposCount: 0,
        message: statusDetail
      };
    }

    const data = (await res.json()) as CatalogApiResponse;

    if (!res.ok || !data.configured) {
      const apiError = (data as unknown as { error?: string }).error;
      return {
        ok: false,
        source: data.source || 'none',
        notConfigured: true,
        articulosCount: 0,
        centrosCostosCount: 0,
        procesosCount: 0,
        equiposCount: 0,
        message:
          data.message ||
          apiError ||
          'Configura GOOGLE_APPS_SCRIPT_URL en Vercel (Settings -> Environment Variables) y realiza Redeploy para actualizar catálogos automáticamente.'
      };
    }

    const writes: Promise<unknown>[] = [];
    if (Array.isArray(data.articulos) && data.articulos.length > 0) {
      writes.push(saveArticulosCatalog(data.articulos));
    }
    if (Array.isArray(data.centrosCostos) && data.centrosCostos.length > 0) {
      const sortedCc = [...data.centrosCostos].sort((a, b) =>
        a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true })
      );
      writes.push(saveCentrosCostosList(sortedCc));
    }
    if (Array.isArray(data.procesos) && data.procesos.length > 0) {
      writes.push(saveProcesses(data.procesos));
    }
    if (Array.isArray(data.equipos) && data.equipos.length > 0) {
      writes.push(saveEquiposMt(data.equipos));
    }
    if (data.dias && Object.keys(data.dias).length > 0) {
      writes.push(saveEquiposDias(data.dias));
    }
    if (data.permisos && typeof data.permisos === 'object') {
      writes.push(savePermissionsMap(data.permisos));
    }
    if (Array.isArray(data.usuarios) && data.usuarios.length > 0) {
      writes.push(saveDirectoryUsers(data.usuarios));
    }

    const updatedAt = data.updatedAt || new Date().toISOString();
    writes.push(setConfig('last_catalog_sync_timestamp', updatedAt));
    await Promise.all(writes);

    return {
      ok: true,
      source: data.source,
      updatedAt,
      articulosCount: data.articulos?.length || 0,
      centrosCostosCount: data.centrosCostos?.length || 0,
      procesosCount: data.procesos?.length || 0,
      equiposCount: data.equipos?.length || 0,
      permisos: data.permisos,
      usuariosCount: data.usuarios?.length || 0
    };
  } catch (err) {
    return {
      ok: false,
      source: 'none',
      articulosCount: 0,
      centrosCostosCount: 0,
      procesosCount: 0,
      equiposCount: 0,
      message: err instanceof Error ? err.message : 'Error de red al consultar catálogos.'
    };
  }
}

export async function fetchPermissionsFromServer(): Promise<{
  ok: boolean;
  permisos?: UserPermissionsMap;
  error?: string;
}> {
  try {
    const res = await fetch('/api/permissions', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false };
    }
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error };
    }
    const writes: Promise<unknown>[] = [];
    if (data.permisos && typeof data.permisos === 'object') {
      writes.push(savePermissionsMap(data.permisos));
    }
    if (Array.isArray(data.usuarios) && data.usuarios.length > 0) {
      writes.push(saveDirectoryUsers(data.usuarios));
    }
    await Promise.all(writes);
    return { ok: true, permisos: data.permisos || {} };
  } catch {
    return { ok: false };
  }
}

export async function savePermissionsToServer(
  permisos: UserPermissionsMap,
  sessionToken: string | null
): Promise<{ ok: boolean; synced: boolean; message?: string }> {
  if (!sessionToken) {
    return {
      ok: false,
      synced: false,
      message: 'Guardado localmente. Para sincronizar en la nube, cierra y vuelve a iniciar sesión como Administrador.'
    };
  }
  try {
    const res = await fetch('/api/permissions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${sessionToken}`
      },
      body: JSON.stringify({ permisos })
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        synced: false,
        message: 'Guardado localmente (endpoint /api/permissions no disponible en este entorno).'
      };
    }
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        synced: false,
        message: data?.error || 'Guardado localmente. No se pudo sincronizar con Google Sheets.'
      };
    }
    if (data.permisos && typeof data.permisos === 'object') {
      await savePermissionsMap(data.permisos);
    }
    return { ok: true, synced: true };
  } catch {
    return {
      ok: false,
      synced: false,
      message: 'Guardado localmente. Sin conexión para sincronizar con la nube.'
    };
  }
}

export type ServerLoginResult =
  | { status: 'ok'; user: UserCredential; token: string | null }
  | { status: 'invalid'; errorReason: 'USER_NOT_FOUND' | 'INVALID_PASSWORD'; message: string }
  | { status: 'unavailable' };

/**
 * Validates credentials against the PASSWORD sheet on the server (/api/auth/login).
 * Falls back cleanly to 'unavailable' when offline or before Vercel env vars are configured.
 */
export async function tryServerLogin(
  username: string,
  password: string
): Promise<ServerLoginResult> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ username, password })
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { status: 'unavailable' };
    }

    if (res.status === 503 || res.status === 404) {
      return { status: 'unavailable' };
    }

    const data = await res.json();

    if (res.status === 200 && data?.user) {
      return {
        status: 'ok',
        user: {
          ...data.user,
          password: ''
        },
        token: typeof data.token === 'string' ? data.token : null
      };
    }

    if (res.status === 401) {
      return {
        status: 'invalid',
        errorReason:
          data?.errorReason === 'INVALID_PASSWORD' ? 'INVALID_PASSWORD' : 'USER_NOT_FOUND',
        message: data?.error || 'Credenciales inválidas.'
      };
    }

    return { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

export interface ServerEntitySyncResult {
  ok: boolean;
  configured: boolean;
  outdated?: boolean;
  needsRelogin?: boolean;
  pushedCount: number;
  pulledCount: number;
  error?: string;
}

async function mergeSalidasFromServer(serverSalidas: SalidaMtto[], pushedIds: Set<string>) {
  const local = await getAllSalidas();
  const pushedKeys = new Set(Array.from(pushedIds, (id) => (id || '').trim().toLowerCase()));
  const pendingLocalByKey = new Map<string, SalidaMtto>();

  for (const loc of local) {
    const key = (loc.idSalidas || '').trim().toLowerCase();
    if (!key) continue;
    if (!pushedKeys.has(key) && loc.syncStatus !== 'synced') {
      pendingLocalByKey.set(key, loc);
    }
  }

  const seen = new Set<string>();
  const merged: SalidaMtto[] = [];

  for (const s of serverSalidas) {
    const key = (s.idSalidas || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const pendingOverride = pendingLocalByKey.get(key);
    merged.push(pendingOverride ? pendingOverride : { ...s, syncStatus: 'synced' });
  }

  // Keep any unsent local items that are not yet on the server
  for (const [key, loc] of pendingLocalByKey.entries()) {
    if (!seen.has(key)) {
      merged.push(loc);
      seen.add(key);
    }
  }

  await replaceAllSalidasFromSync(merged);
}

async function mergeTasksFromServer(serverTasks: MaintenanceTask[], pushedIds: Set<string>) {
  const local = await getAllTasks();
  const pushedKeys = new Set(Array.from(pushedIds, (id) => (id || '').trim().toLowerCase()));
  const pendingLocalByKey = new Map<string, MaintenanceTask>();

  for (const loc of local) {
    const key = (loc.id || '').trim().toLowerCase();
    if (!key) continue;
    if (!pushedKeys.has(key) && loc.syncStatus !== 'synced') {
      pendingLocalByKey.set(key, loc);
    }
  }

  const seen = new Set<string>();
  const merged: MaintenanceTask[] = [];

  for (const t of serverTasks) {
    const key = (t.id || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const pendingOverride = pendingLocalByKey.get(key);
    merged.push(pendingOverride ? pendingOverride : { ...t, syncStatus: 'synced' });
  }

  for (const [key, loc] of pendingLocalByKey.entries()) {
    if (!seen.has(key)) {
      merged.push(loc);
      seen.add(key);
    }
  }

  await replaceAllTasksFromSync(merged);
}

export async function syncSalidasWithServerApi(
  pendingSalidas: SalidaMtto[],
  sessionToken: string | null
): Promise<ServerEntitySyncResult> {
  try {
    if (pendingSalidas.length > 0 && !sessionToken) {
      // Still pull fresh rows from sheet without dropping local pending items
      const getRes = await fetch('/api/salidas', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      const ct = getRes.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const getData = await getRes.json();
        if (getRes.ok && getData?.ok && Array.isArray(getData.salidas)) {
          await mergeSalidasFromServer(getData.salidas as SalidaMtto[], new Set());
        } else if (getData?.configured === false) {
          return { ok: false, configured: false, pushedCount: 0, pulledCount: 0 };
        } else if (getData?.outdated) {
          return {
            ok: false,
            configured: true,
            outdated: true,
            pushedCount: 0,
            pulledCount: 0,
            error: getData.error
          };
        }
      }
      return {
        ok: false,
        configured: true,
        needsRelogin: true,
        pushedCount: 0,
        pulledCount: 0,
        error: 'Cierra sesión y vuelve a ingresar para subir tus salidas pendientes a Drive.'
      };
    }

    const isPush = pendingSalidas.length > 0;
    const res = await fetch('/api/salidas', {
      method: isPush ? 'POST' : 'GET',
      headers: isPush
        ? {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${sessionToken}`
          }
        : { Accept: 'application/json' },
      cache: 'no-store',
      body: isPush ? JSON.stringify({ salidas: pendingSalidas }) : undefined
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        configured: false,
        pushedCount: 0,
        pulledCount: 0,
        error: `Endpoint /api/salidas no devolvió JSON (HTTP ${res.status}).`
      };
    }

    const data = await res.json();
    if (data?.configured === false) {
      return { ok: false, configured: false, pushedCount: 0, pulledCount: 0, error: data.error };
    }
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        configured: true,
        outdated: Boolean(data?.outdated),
        needsRelogin: res.status === 401,
        pushedCount: 0,
        pulledCount: 0,
        error: data?.error || 'No se pudieron sincronizar las salidas con Drive.'
      };
    }

    const serverSalidas = Array.isArray(data.salidas) ? (data.salidas as SalidaMtto[]) : [];
    await mergeSalidasFromServer(
      serverSalidas,
      new Set(isPush ? pendingSalidas.map((s) => s.idSalidas) : [])
    );
    return {
      ok: true,
      configured: true,
      pushedCount: isPush ? (data.savedCount || 0) + (data.updatedCount || 0) || pendingSalidas.length : 0,
      pulledCount: serverSalidas.length
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      pushedCount: 0,
      pulledCount: 0,
      error: err instanceof Error ? err.message : 'Error de red al sincronizar salidas.'
    };
  }
}

export async function syncTasksWithServerApi(
  pendingTasks: MaintenanceTask[],
  sessionToken: string | null
): Promise<ServerEntitySyncResult> {
  try {
    if (pendingTasks.length > 0 && !sessionToken) {
      const getRes = await fetch('/api/tasks', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      const ct = getRes.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const getData = await getRes.json();
        if (getRes.ok && getData?.ok && Array.isArray(getData.tasks)) {
          await mergeTasksFromServer(getData.tasks as MaintenanceTask[], new Set());
        } else if (getData?.configured === false) {
          return { ok: false, configured: false, pushedCount: 0, pulledCount: 0 };
        }
      }
      return {
        ok: false,
        configured: true,
        needsRelogin: true,
        pushedCount: 0,
        pulledCount: 0,
        error: 'Cierra sesión y vuelve a ingresar para subir tus tareas pendientes a Drive.'
      };
    }

    const isPush = pendingTasks.length > 0;
    const res = await fetch('/api/tasks', {
      method: isPush ? 'POST' : 'GET',
      headers: isPush
        ? {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${sessionToken}`
          }
        : { Accept: 'application/json' },
      cache: 'no-store',
      body: isPush ? JSON.stringify({ tasks: pendingTasks }) : undefined
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        configured: false,
        pushedCount: 0,
        pulledCount: 0,
        error: `Endpoint /api/tasks no devolvió JSON (HTTP ${res.status}).`
      };
    }

    const data = await res.json();
    if (data?.configured === false) {
      return { ok: false, configured: false, pushedCount: 0, pulledCount: 0, error: data.error };
    }
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        configured: true,
        outdated: Boolean(data?.outdated),
        needsRelogin: res.status === 401,
        pushedCount: 0,
        pulledCount: 0,
        error: data?.error || 'No se pudieron sincronizar las tareas con Drive.'
      };
    }

    const serverTasks = Array.isArray(data.tasks) ? (data.tasks as MaintenanceTask[]) : [];
    await mergeTasksFromServer(
      serverTasks,
      new Set(isPush ? pendingTasks.map((t) => t.id) : [])
    );
    return {
      ok: true,
      configured: true,
      pushedCount: isPush ? (data.savedCount || 0) + (data.updatedCount || 0) || pendingTasks.length : 0,
      pulledCount: serverTasks.length
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      pushedCount: 0,
      pulledCount: 0,
      error: err instanceof Error ? err.message : 'Error de red al sincronizar tareas.'
    };
  }
}
