import {
  ArticuloItem,
  EquipoMantenimiento,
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
