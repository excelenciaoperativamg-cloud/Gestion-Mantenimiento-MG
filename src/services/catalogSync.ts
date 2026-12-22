import {
  ArticuloItem,
  EquipoMantenimiento,
  UserCredential
} from '../types';
import {
  saveArticulosCatalog,
  saveCentrosCostosList,
  saveProcesses,
  saveEquiposMt,
  saveEquiposDias,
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
  message?: string;
}

/**
 * Fetches Artículos, Centro Costos, PROCESOS, MANTENIMIENTOS and DIAS from /api/catalogs
 * without requiring any Google email login or OAuth popup.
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
      return {
        ok: false,
        source: 'none',
        notConfigured: true,
        articulosCount: 0,
        centrosCostosCount: 0,
        procesosCount: 0,
        equiposCount: 0,
        message: 'Endpoint /api/catalogs no disponible en este entorno.'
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
      equiposCount: data.equipos?.length || 0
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

export type ServerLoginResult =
  | { status: 'ok'; user: UserCredential }
  | { status: 'invalid'; errorReason: 'USER_NOT_FOUND' | 'INVALID_PASSWORD'; message: string }
  | { status: 'unavailable' };

/**
 * Validates credentials against the PASSWORD sheet on the server (/api/auth/login).
 * Falls back cleanly to 'unavailable' when offline or before Vercel Service Account is configured.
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
        }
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
