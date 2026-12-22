import {
  MaintenanceTask,
  UserCredential,
  INITIAL_OFFICIAL_USERS,
  DEFAULT_PROCESOS,
  DEFAULT_PASSWORD_AREAS,
  EquipoMantenimiento,
  DEFAULT_EQUIPOS_MT,
  DEFAULT_EQUIPOS_DIAS,
  SalidaMtto,
  ArticuloItem,
  DEFAULT_SUPERVISORES,
  UserModulePermissions,
  UserPermissionsMap,
  parseFechaToTimestamp
} from '../types';

const DB_NAME = 'MttoApp_DB';
const DB_VERSION = 3;

const STORES = {
  TASKS: 'tasks',
  CREDENTIALS: 'credentials',
  CONFIG: 'config',
  SALIDAS: 'salidas'
};

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      const oldVersion = event.oldVersion;

      if (!db.objectStoreNames.contains(STORES.TASKS)) {
        const taskStore = db.createObjectStore(STORES.TASKS, { keyPath: 'id' });
        taskStore.createIndex('syncStatus', 'syncStatus', { unique: false });
        taskStore.createIndex('fechaSolicitud', 'fechaSolicitud', { unique: false });
        taskStore.createIndex('estado', 'estado', { unique: false });
      }

      // Only rebuild credentials store when upgrading from v1 to v2
      if (oldVersion < 2 && db.objectStoreNames.contains(STORES.CREDENTIALS)) {
        db.deleteObjectStore(STORES.CREDENTIALS);
      }
      if (!db.objectStoreNames.contains(STORES.CREDENTIALS)) {
        const credStore = db.createObjectStore(STORES.CREDENTIALS, { keyPath: 'id' });
        credStore.createIndex('sede', 'sede', { unique: false });
        credStore.createIndex('username', 'username', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.CONFIG)) {
        db.createObjectStore(STORES.CONFIG, { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains(STORES.SALIDAS)) {
        const salidasStore = db.createObjectStore(STORES.SALIDAS, { keyPath: 'idSalidas' });
        salidasStore.createIndex('syncStatus', 'syncStatus', { unique: false });
        salidasStore.createIndex('fecha', 'fecha', { unique: false });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

// Ensure all official users from the PASSWORD sheet are seeded
export async function initDatabase(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORES.CREDENTIALS, 'readwrite');
    const store = tx.objectStore(STORES.CREDENTIALS);

    for (const user of INITIAL_OFFICIAL_USERS) {
      const compositeId = `${user.sede.toUpperCase()}_${user.username.toLowerCase()}`;
      store.put({
        ...user,
        id: compositeId
      });
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });

  // Ensure official equipos_mt_list is seeded
  const existingEquipos = await getConfig<EquipoMantenimiento[]>('equipos_mt_list', []);
  const isStale =
    !existingEquipos ||
    existingEquipos.length === 0 ||
    existingEquipos.some((item) => (item.equipo || '').toLowerCase().includes('caldera')) ||
    !existingEquipos.some((item) => (item.equipo || '').toUpperCase() === 'TUTORAJE');

  if (isStale) {
    await setConfig('equipos_mt_list', DEFAULT_EQUIPOS_MT);
  }
}

// Tasks Operations
export async function getAllTasks(): Promise<MaintenanceTask[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TASKS, 'readonly');
    const store = tx.objectStore(STORES.TASKS);
    const req = store.getAll();

    req.onsuccess = () => {
      // Sort tasks by fechaSolicitud ascending (oldest to newest)
      const list = (req.result || []) as MaintenanceTask[];
      list.sort((a, b) => {
        const timeA = parseFechaToTimestamp(a.fechaSolicitud);
        const timeB = parseFechaToTimestamp(b.fechaSolicitud);
        if (timeA !== timeB) {
          return timeA - timeB;
        }
        return (a.id || '').localeCompare(b.id || '');
      });
      resolve(list);
    };

    req.onerror = () => reject(req.error);
  });
}

export async function getTaskById(id: string): Promise<MaintenanceTask | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TASKS, 'readonly');
    const store = tx.objectStore(STORES.TASKS);
    const req = store.get(id);

    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveTask(task: MaintenanceTask): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TASKS, 'readwrite');
    const store = tx.objectStore(STORES.TASKS);
    const req = store.put(task);

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function saveTasksBatch(tasks: MaintenanceTask[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TASKS, 'readwrite');
    const store = tx.objectStore(STORES.TASKS);

    for (const t of tasks) {
      store.put(t);
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteTask(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TASKS, 'readwrite');
    const store = tx.objectStore(STORES.TASKS);
    const req = store.delete(id);

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getPendingSyncTasks(): Promise<MaintenanceTask[]> {
  const all = await getAllTasks();
  return all.filter((t) => t.syncStatus === 'pending_sync' || t.syncStatus === 'sync_error');
}

export async function markTaskSynced(id: string, sheetRowIndex?: number): Promise<void> {
  const task = await getTaskById(id);
  if (task) {
    task.syncStatus = 'synced';
    task.syncError = undefined;
    if (sheetRowIndex !== undefined) {
      task.sheetRowIndex = sheetRowIndex;
    }
    await saveTask(task);
  }
}

export async function markTaskSyncError(id: string, errorMessage: string): Promise<void> {
  const task = await getTaskById(id);
  if (task) {
    task.syncStatus = 'sync_error';
    task.syncError = errorMessage;
    await saveTask(task);
  }
}

// Credentials Operations (PASSWORD Sheet Cache)
export async function saveCredentials(users: UserCredential[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CREDENTIALS, 'readwrite');
    const store = tx.objectStore(STORES.CREDENTIALS);

    for (const u of users) {
      if (u.username) {
        const compositeId = `${(u.sede || 'MG').trim().toUpperCase()}_${u.username.trim().toLowerCase()}`;
        store.put({
          ...u,
          id: compositeId
        });
      }
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllCredentials(): Promise<UserCredential[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CREDENTIALS, 'readonly');
    const store = tx.objectStore(STORES.CREDENTIALS);
    const req = store.getAll();

    req.onsuccess = () => resolve((req.result || []) as UserCredential[]);
    req.onerror = () => reject(req.error);
  });
}

export async function getSedesFromCredentials(): Promise<string[]> {
  await initDatabase();
  const credentials = await getAllCredentials();
  const sedes = credentials
    .map((c) => (c.sede ? c.sede.trim().toUpperCase() : ''))
    .filter((s): s is string => Boolean(s && s.length > 0));

  const unique = Array.from(new Set(sedes));
  return unique.length > 0 ? unique : ['MG', 'HA'];
}

// Get the list of distinct areas from the PASSWORD sheet (cached in credentials store)
export async function getAreasFromPasswordSheet(): Promise<string[]> {
  await initDatabase();
  const credentials = await getAllCredentials();
  const areas = credentials
    .map((c) => (c.area ? c.area.trim() : ''))
    .filter((a): a is string => Boolean(a && a.length > 0));

  const unique = Array.from(new Set(areas)).sort((a, b) => a.localeCompare(b));
  return unique.length > 0 ? unique : DEFAULT_PASSWORD_AREAS;
}

export async function verifyUserLogin(
  username: string,
  password: string,
  selectedSede?: string
): Promise<{ user: UserCredential | null; errorReason?: 'NOT_FOUND' | 'INVALID_PASSWORD' | 'WRONG_SEDE' }> {
  await initDatabase();
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CREDENTIALS, 'readonly');
    const store = tx.objectStore(STORES.CREDENTIALS);
    const allReq = store.getAll();

    allReq.onsuccess = () => {
      const list = (allReq.result || []) as UserCredential[];
      const cleanUser = username.trim().toLowerCase();
      const cleanPass = password.trim();
      const cleanSede = (selectedSede || '').trim().toUpperCase();

      if (cleanSede) {
        // 1. Look for user in the selected Sede
        const foundInSede = list.find(
          (u) =>
            u.username.trim().toLowerCase() === cleanUser &&
            (u.sede || '').trim().toUpperCase() === cleanSede
        );

        if (foundInSede) {
          if (foundInSede.password.trim() === cleanPass) {
            resolve({ user: foundInSede });
          } else {
            resolve({ user: null, errorReason: 'INVALID_PASSWORD' });
          }
          return;
        }

        // 2. Check if user exists in another Sede
        const foundInOther = list.find(
          (u) => u.username.trim().toLowerCase() === cleanUser
        );

        if (foundInOther) {
          resolve({ user: null, errorReason: 'WRONG_SEDE' });
          return;
        }

        resolve({ user: null, errorReason: 'NOT_FOUND' });
        return;
      }

      // Authenticate directly without requiring Sede
      const matchesByUser = list.filter(
        (u) => u.username.trim().toLowerCase() === cleanUser
      );

      if (matchesByUser.length === 0) {
        resolve({ user: null, errorReason: 'NOT_FOUND' });
        return;
      }

      const exactMatch =
        matchesByUser.find(
          (u) => u.password.trim() === cleanPass && (u.sede || '').trim().toUpperCase() === 'MG'
        ) || matchesByUser.find((u) => u.password.trim() === cleanPass);

      if (exactMatch) {
        resolve({ user: exactMatch });
      } else {
        resolve({ user: null, errorReason: 'INVALID_PASSWORD' });
      }
    };
    allReq.onerror = () => reject(allReq.error);
  });
}

// App Configuration & Persistence
export async function getConfig<T>(key: string, defaultValue: T): Promise<T> {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction(STORES.CONFIG, 'readonly');
    const store = tx.objectStore(STORES.CONFIG);
    const req = store.get(key);

    req.onsuccess = () => {
      if (req.result && req.result.value !== undefined) {
        resolve(req.result.value as T);
      } else {
        resolve(defaultValue);
      }
    };
    req.onerror = () => resolve(defaultValue);
  });
}

export async function setConfig<T>(key: string, value: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CONFIG, 'readwrite');
    const store = tx.objectStore(STORES.CONFIG);
    const req = store.put({ key, value });

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// Processes list management (from PROCESOS sheet)
export async function saveProcesses(processes: string[]): Promise<void> {
  if (!processes || processes.length === 0) return;
  const clean = Array.from(new Set(processes.map((p) => (p || '').trim()).filter(Boolean)));
  if (clean.length > 0) {
    await setConfig('processes_list', clean);
  }
}

export async function getProcessesList(): Promise<string[]> {
  const list = await getConfig<string[]>('processes_list', []);
  if (list && list.length > 0) {
    return list;
  }
  return DEFAULT_PROCESOS;
}

// Equipos de Mantenimiento list management (from MANTENIMIENTOS sheet, filtered by Sede)
export async function saveEquiposMt(equipos: EquipoMantenimiento[]): Promise<void> {
  if (!equipos || equipos.length === 0) return;
  await setConfig('equipos_mt_list', equipos);
}

export async function getEquiposMtBySede(sede: string): Promise<string[]> {
  let all = await getConfig<EquipoMantenimiento[]>('equipos_mt_list', DEFAULT_EQUIPOS_MT);
  const targetSede = (sede || 'MG').trim().toUpperCase();

  // If stale, empty or containing old dummy data, reset to DEFAULT_EQUIPOS_MT
  const isStale =
    !all ||
    all.length === 0 ||
    all.some((item) => (item.equipo || '').toLowerCase().includes('caldera')) ||
    !all.some((item) => (item.equipo || '').toUpperCase() === 'TUTORAJE');

  if (isStale) {
    all = DEFAULT_EQUIPOS_MT;
    await setConfig('equipos_mt_list', DEFAULT_EQUIPOS_MT);
  }

  const listToSearch = all && all.length > 0 ? all : DEFAULT_EQUIPOS_MT;

  const filtered = listToSearch
    .filter((item) => (item.sede || '').trim().toUpperCase() === targetSede)
    .map((item) => (item.equipo || '').trim())
    .filter(Boolean);

  const unique = Array.from(new Set(filtered));
  if (unique.length > 0) return unique;

  const fallback = DEFAULT_EQUIPOS_MT
    .filter((item) => (item.sede || '').trim().toUpperCase() === targetSede)
    .map((item) => item.equipo);
  return fallback.length > 0 ? fallback : ['TUTORAJE'];
}

export async function getTecnicoForEquipo(sede: string, equipo: string): Promise<string> {
  if (!equipo) return '';
  const all = await getConfig<EquipoMantenimiento[]>('equipos_mt_list', DEFAULT_EQUIPOS_MT);
  const targetSede = (sede || 'MG').trim().toUpperCase();
  const targetEquipo = equipo.trim().toUpperCase();

  // 1. Direct match with sede and equipo
  const foundExact = all.find(
    (item) =>
      (item.sede || '').trim().toUpperCase() === targetSede &&
      (item.equipo || '').trim().toUpperCase() === targetEquipo &&
      item.tecinoR
  );
  if (foundExact?.tecinoR) return foundExact.tecinoR;

  // 2. Match with equipo across any sede
  const foundAny = all.find(
    (item) =>
      (item.equipo || '').trim().toUpperCase() === targetEquipo &&
      item.tecinoR
  );
  if (foundAny?.tecinoR) return foundAny.tecinoR;

  return '';
}

// Dias per equipo management (from DIAS sheet)
export async function saveEquiposDias(map: Record<string, number>): Promise<void> {
  if (!map || Object.keys(map).length === 0) return;
  await setConfig('equipos_dias_map', map);
}

export async function getEquiposDiasMap(): Promise<Record<string, number>> {
  const map = await getConfig<Record<string, number>>('equipos_dias_map', DEFAULT_EQUIPOS_DIAS);
  return { ...DEFAULT_EQUIPOS_DIAS, ...(map || {}) };
}

export async function getDiasForEquipo(equipoName: string): Promise<number> {
  if (!equipoName) return 15;
  const map = await getEquiposDiasMap();
  const cleanTarget = equipoName.trim().toUpperCase();

  // 1. Direct match
  if (map[cleanTarget] !== undefined && !isNaN(map[cleanTarget])) {
    return Number(map[cleanTarget]);
  }

  // 2. Case-insensitive key match
  for (const [key, val] of Object.entries(map)) {
    if (key.trim().toUpperCase() === cleanTarget && !isNaN(val)) {
      return Number(val);
    }
  }

  // 3. Substring match
  for (const [key, val] of Object.entries(map)) {
    const k = key.trim().toUpperCase();
    if ((cleanTarget.includes(k) || k.includes(cleanTarget)) && !isNaN(val)) {
      return Number(val);
    }
  }

  return DEFAULT_EQUIPOS_DIAS[cleanTarget] || 15;
}

// Replace tasks store atomically on full sheet sync so count matches Drive exactly
export async function replaceAllTasksFromSync(tasks: MaintenanceTask[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TASKS, 'readwrite');
    const store = tx.objectStore(STORES.TASKS);
    store.clear();
    for (const t of tasks) {
      store.put(t);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Salidas Mtto Operations
export async function getAllSalidas(): Promise<SalidaMtto[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SALIDAS, 'readonly');
    const store = tx.objectStore(STORES.SALIDAS);
    const req = store.getAll();

    req.onsuccess = () => {
      const list = (req.result || []) as SalidaMtto[];
      list.sort((a, b) => {
        const timeA = parseFechaToTimestamp(a.fecha);
        const timeB = parseFechaToTimestamp(b.fecha);
        if (timeA !== timeB && isFinite(timeA) && isFinite(timeB)) {
          return timeB - timeA; // newest first
        }
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
      resolve(list);
    };

    req.onerror = () => reject(req.error);
  });
}

export async function getSalidaById(idSalidas: string): Promise<SalidaMtto | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SALIDAS, 'readonly');
    const store = tx.objectStore(STORES.SALIDAS);
    const req = store.get(idSalidas);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSalida(salida: SalidaMtto): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SALIDAS, 'readwrite');
    const store = tx.objectStore(STORES.SALIDAS);
    const req = store.put(salida);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function replaceAllSalidasFromSync(salidas: SalidaMtto[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SALIDAS, 'readwrite');
    const store = tx.objectStore(STORES.SALIDAS);
    store.clear();
    for (const s of salidas) {
      store.put(s);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteSalida(idSalidas: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SALIDAS, 'readwrite');
    const store = tx.objectStore(STORES.SALIDAS);
    const req = store.delete(idSalidas);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function markSalidaSynced(idSalidas: string, sheetRowIndex?: number): Promise<void> {
  const item = await getSalidaById(idSalidas);
  if (item) {
    item.syncStatus = 'synced';
    item.syncError = undefined;
    if (sheetRowIndex !== undefined) {
      item.sheetRowIndex = sheetRowIndex;
    }
    await saveSalida(item);
  }
}

export async function markSalidaSyncError(idSalidas: string, errorMessage: string): Promise<void> {
  const item = await getSalidaById(idSalidas);
  if (item) {
    item.syncStatus = 'sync_error';
    item.syncError = errorMessage;
    await saveSalida(item);
  }
}

// Supervisores list management (with Add / Delete support)
export async function getSupervisoresList(): Promise<string[]> {
  const saved = await getConfig<string[] | null>('supervisores_list', null);
  if (saved && Array.isArray(saved)) {
    return saved;
  }
  await setConfig('supervisores_list', DEFAULT_SUPERVISORES);
  return [...DEFAULT_SUPERVISORES];
}

export async function saveSupervisoresList(list: string[]): Promise<string[]> {
  const cleaned = Array.from(new Set(list.map((s) => (s || '').trim()).filter(Boolean)));
  await setConfig('supervisores_list', cleaned);
  return cleaned;
}

export async function addSupervisor(name: string): Promise<string[]> {
  const cleanName = (name || '').trim();
  if (!cleanName) return await getSupervisoresList();
  const current = await getSupervisoresList();
  const exists = current.some((s) => s.toLowerCase() === cleanName.toLowerCase());
  if (exists) return current;
  return await saveSupervisoresList([...current, cleanName]);
}

export async function removeSupervisor(name: string): Promise<string[]> {
  const cleanName = (name || '').trim().toLowerCase();
  const current = await getSupervisoresList();
  return await saveSupervisoresList(current.filter((s) => s.toLowerCase() !== cleanName));
}

// Artículos catalog management (from hoja Artículos: Código + Descripción)
export async function saveArticulosCatalog(items: ArticuloItem[]): Promise<void> {
  const seen = new Set<string>();
  const clean: ArticuloItem[] = [];
  for (const item of items) {
    const codigo = (item.codigo || '').trim();
    const descripcion = (item.descripcion || '').trim();
    const key = (codigo || descripcion).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    clean.push({ codigo, descripcion });
  }
  clean.sort((a, b) =>
    (a.codigo || a.descripcion).localeCompare(b.codigo || b.descripcion, 'es', {
      sensitivity: 'base',
      numeric: true
    })
  );
  await setConfig('articulos_catalog', clean);
  // Keep plain descriptions list synced as well
  const descs = Array.from(new Set(clean.map((i) => i.descripcion).filter(Boolean)));
  await setConfig('articulos_list', descs);
}

export async function getArticulosCatalog(): Promise<ArticuloItem[]> {
  const list = await getConfig<ArticuloItem[]>('articulos_catalog', []);
  if (Array.isArray(list) && list.length > 0) {
    return list;
  }
  return [];
}

export async function saveArticulosList(items: string[]): Promise<void> {
  const clean = Array.from(new Set(items.map((a) => (a || '').trim()).filter(Boolean)));
  await setConfig('articulos_list', clean);
}

export async function getArticulosList(): Promise<string[]> {
  const list = await getConfig<string[]>('articulos_list', []);
  return Array.isArray(list) ? list : [];
}

// Centro Costos catalog management (from hoja Centro Costos)
export async function saveCentrosCostosList(items: string[]): Promise<void> {
  const clean = Array.from(new Set(items.map((c) => (c || '').trim()).filter(Boolean))).sort(
    (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true })
  );
  await setConfig('centros_costos_list', clean);
}

export async function getCentrosCostosList(): Promise<string[]> {
  const list = await getConfig<string[]>('centros_costos_list', []);
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) =>
    a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true })
  );
}

// User Module Permissions (Salidas Mtto only enabled for Administrators by default)
export function getUserPermissionKey(user: Pick<UserCredential, 'sede' | 'username'>): string {
  const sede = (user.sede || 'MG').trim().toUpperCase();
  const username = (user.username || '').trim().toLowerCase();
  return `${sede}_${username}`;
}

export function isUserAdmin(user: UserCredential | null | undefined): boolean {
  if (!user) return false;
  const u = (user.username || '').trim().toLowerCase();
  const r = (user.rol || '').trim().toLowerCase();
  return u === 'admin' || r === 'administrador' || r === 'admin';
}

export async function getPermissionsMap(): Promise<UserPermissionsMap> {
  const saved = await getConfig<UserPermissionsMap>('user_module_permissions', {});
  return saved && typeof saved === 'object' ? saved : {};
}

export async function savePermissionsMap(map: UserPermissionsMap): Promise<void> {
  await setConfig('user_module_permissions', map);
}

export function resolveEffectivePermissions(
  user: UserCredential | null | undefined,
  map: UserPermissionsMap
): UserModulePermissions {
  if (!user) {
    return { tareas: false, salidas: false };
  }
  if (isUserAdmin(user)) {
    return { tareas: true, salidas: true };
  }
  const key = getUserPermissionKey(user);
  const keyLower = key.toLowerCase();
  const usernameLower = (user.username || '').trim().toLowerCase();
  const entry =
    map[key] ||
    Object.entries(map).find(([k]) => k.trim().toLowerCase() === keyLower)?.[1] ||
    Object.entries(map).find(([k]) => k.trim().toLowerCase() === usernameLower)?.[1];
  if (entry) {
    return {
      tareas: entry.tareas !== false,
      salidas: entry.salidas === true
    };
  }
  // Default: non-admins only see Tareas Mtto; Salidas Mtto is Admin-only
  return { tareas: true, salidas: false };
}

export async function saveDirectoryUsers(users: Omit<UserCredential, 'password'>[]): Promise<void> {
  await setConfig('public_users_directory', users);
}

export async function getDirectoryUsers(): Promise<UserCredential[]> {
  const saved = await getConfig<Array<Omit<UserCredential, 'password'>>>('public_users_directory', []);
  if (!Array.isArray(saved)) return [];
  return saved.map((u) => ({ ...u, password: '' }));
}

export async function setUserModulePermission(
  userKey: string,
  module: keyof UserModulePermissions,
  allowed: boolean
): Promise<UserPermissionsMap> {
  const map = await getPermissionsMap();
  const current = map[userKey] || { tareas: true, salidas: false };
  const updated: UserPermissionsMap = {
    ...map,
    [userKey]: {
      ...current,
      [module]: allowed
    }
  };
  await savePermissionsMap(updated);
  return updated;
}

export async function resetPermissionsToDefault(): Promise<UserPermissionsMap> {
  await savePermissionsMap({});
  return {};
}

