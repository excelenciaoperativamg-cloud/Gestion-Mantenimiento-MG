import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Wrench,
  RefreshCw,
  Plus,
  CloudUpload,
  CheckCircle2,
  Clock,
  Layers,
  AlertCircle,
  X
} from 'lucide-react';
import {
  MaintenanceTask,
  SalidaMtto,
  UserCredential,
  GoogleSheetFileInfo,
  AppModuleId,
  DEFAULT_SEDES,
  UserModulePermissions,
  UserPermissionsMap
} from './types';
import {
  initDatabase,
  getAllTasks,
  saveTask,
  deleteTask,
  getAllSalidas,
  saveSalida,
  deleteSalida,
  getSedesFromCredentials,
  getPermissionsMap,
  resolveEffectivePermissions,
  setUserModulePermission,
  resetPermissionsToDefault,
  getConfig,
  setConfig
} from './services/db';
import { initAuth, googleSignIn, getAccessToken, logoutGoogle } from './services/firebaseAuth';
import {
  findMaintenanceSpreadsheet,
  createMaintenanceSpreadsheet,
  syncAllPendingTasks,
  syncTasksFromSheet,
  syncCredentialsFromSheet,
  syncProcessesFromSheet,
  syncEquiposFromSheet,
  syncDiasFromSheet,
  syncArticulosFromSheet,
  syncCentrosCostosFromSheet,
  syncSalidasFromSheet,
  pushTaskToSheet,
  pushSalidaToSheet
} from './services/googleSheets';
import {
  syncCatalogsFromServerApi,
  fetchPermissionsFromServer,
  savePermissionsToServer,
  syncSalidasWithServerApi,
  syncTasksWithServerApi
} from './services/catalogSync';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { LoginScreen } from './components/LoginScreen';
import { TaskFormModal } from './components/TaskFormModal';
import { TaskDetailModal } from './components/TaskDetailModal';
import { SalidasMttoView } from './components/SalidasMttoView';
import { PermisosView } from './components/PermisosView';
import { SyncDrawer } from './components/SyncDrawer';
import { OfflineIndicator } from './components/OfflineIndicator';

function checkIsAdmin(user: UserCredential | null): boolean {
  if (!user) return false;
  const u = (user.username || '').trim().toLowerCase();
  const r = (user.rol || '').trim().toLowerCase();
  return u === 'admin' || r === 'administrador' || r === 'admin';
}

function taskBelongsToUser(task: MaintenanceTask, user: UserCredential): boolean {
  const userSede = (user.sede || '').trim().toUpperCase();
  const username = (user.username || '').trim().toLowerCase();
  const nombre = (user.nombre || '').trim().toLowerCase();
  const areaCrea = (task.areaCreacion || '').trim().toLowerCase();
  const quienSol = (task.quienSolicita || '').trim().toLowerCase();
  const tecnico = (task.tecnico || '').trim().toLowerCase();
  const expectedConcat = `${userSede.toLowerCase()} - ${username}`;
  const expectedConcatAlt = `${userSede.toLowerCase()}-${username}`;

  const sedeMatch = !task.sedeCrea || task.sedeCrea.trim().toUpperCase() === userSede;
  if (!sedeMatch) return false;

  if (areaCrea === expectedConcat || areaCrea === expectedConcatAlt) return true;
  if (username && (areaCrea.endsWith(` ${username}`) || areaCrea.endsWith(`-${username}`))) return true;
  if (username && (quienSol === username || tecnico === username)) return true;
  if (nombre && (quienSol === nombre || tecnico === nombre)) return true;

  return false;
}

export default function App() {
  const isOnline = useOnlineStatus();

  // User Session & Navigation State
  const [currentUser, setCurrentUser] = useState<UserCredential | null>(null);
  const [hasGoogleToken, setHasGoogleToken] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [activeModule, setActiveModule] = useState<AppModuleId>('tareas');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [availableSedes, setAvailableSedes] = useState<string[]>(DEFAULT_SEDES);
  const [selectedSedeFilter, setSelectedSedeFilter] = useState<string>('MG');

  // Tasks & Salidas State
  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [salidas, setSalidas] = useState<SalidaMtto[]>([]);
  const [editingTask, setEditingTask] = useState<MaintenanceTask | null>(null);
  const [selectedTask, setSelectedTask] = useState<MaintenanceTask | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Sync State
  const [isSyncDrawerOpen, setIsSyncDrawerOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const isSyncingRef = useRef(false);
  const [syncProgressMessage, setSyncProgressMessage] = useState<string>('');
  const [lastSyncTime, setLastSyncTime] = useState<string>('');
  const [spreadsheetInfo, setSpreadsheetInfo] = useState<GoogleSheetFileInfo | null>(null);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [permissionsMap, setPermissionsMap] = useState<UserPermissionsMap>({});
  const [catalogVersion, setCatalogVersion] = useState(0);
  const isRefreshingCatalogsRef = useRef(false);
  const lastCatalogFetchRef = useRef(0);
  // Kept strictly in React memory (never persisted to localStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  const isAdmin = useMemo(() => checkIsAdmin(currentUser), [currentUser]);
  const effectivePermissions = useMemo(
    () => resolveEffectivePermissions(currentUser, permissionsMap),
    [currentUser, permissionsMap]
  );

  // Guard activeModule against unauthorized access
  useEffect(() => {
    if (!currentUser || isAdmin) return;
    if (activeModule === 'permisos') {
      if (effectivePermissions.tareas) setActiveModule('tareas');
      else if (effectivePermissions.salidas) setActiveModule('salidas');
    } else if (activeModule === 'tareas' && !effectivePermissions.tareas) {
      if (effectivePermissions.salidas) setActiveModule('salidas');
    } else if (activeModule === 'salidas' && !effectivePermissions.salidas) {
      if (effectivePermissions.tareas) setActiveModule('tareas');
    }
  }, [currentUser, isAdmin, activeModule, effectivePermissions.salidas, effectivePermissions.tareas]);

  const handleTogglePermission = useCallback(
    async (
      userKey: string,
      module: keyof UserModulePermissions,
      allowed: boolean
    ): Promise<{ synced: boolean; message?: string }> => {
      const updated = await setUserModulePermission(userKey, module, allowed);
      setPermissionsMap(updated);
      const res = await savePermissionsToServer(updated, sessionToken);
      return { synced: res.synced, message: res.message };
    },
    [sessionToken]
  );

  const handleResetPermissions = useCallback(async (): Promise<{
    synced: boolean;
    message?: string;
  }> => {
    const cleared = await resetPermissionsToDefault();
    setPermissionsMap(cleared);
    const res = await savePermissionsToServer(cleared, sessionToken);
    return { synced: res.synced, message: res.message };
  }, [sessionToken]);

  // Refresh local IndexedDB state
  const reloadLocalTasks = useCallback(async () => {
    const list = await getAllTasks();
    setTasks(list);
  }, []);

  const reloadLocalSalidas = useCallback(async () => {
    const list = await getAllSalidas();
    setSalidas(list);
  }, []);

  // Load Initial Session & Data
  useEffect(() => {
    async function setupApp() {
      try {
        await initDatabase();

        const [
          savedUser,
          savedLastSync,
          localTasks,
          localSalidas,
          sedesList,
          savedPermissions
        ] = await Promise.all([
          getConfig<UserCredential | null>('session_user', null),
          getConfig<string>('last_sync_timestamp', ''),
          getAllTasks(),
          getAllSalidas(),
          getSedesFromCredentials(),
          getPermissionsMap()
        ]);

        setPermissionsMap(savedPermissions);

        if (sedesList.length > 0) {
          setAvailableSedes(sedesList);
        }

        if (savedUser) {
          setCurrentUser(savedUser);
          setSelectedSedeFilter((savedUser.sede || 'MG').toUpperCase());
        }

        if (savedLastSync) {
          setLastSyncTime(savedLastSync);
        }

        setTasks(localTasks);
        setSalidas(localSalidas);

        const token = await getAccessToken();
        if (token) {
          setHasGoogleToken(true);
          const savedSheetId = await getConfig<string>('spreadsheet_id', '');
          if (savedSheetId) {
            setSpreadsheetInfo({
              id: savedSheetId,
              name: 'BD Tareas Mtto V2',
              url: `https://docs.google.com/spreadsheets/d/${savedSheetId}`,
              sheetNames: ['BD Tareas Mtto', 'PASSWORD', 'Salidas', 'Artículos', 'Centro Costos']
            });
          }
        }
      } catch (err) {
        console.error('Initialization error:', err);
      } finally {
        setIsInitializing(false);
      }
    }

    setupApp();

    const unsubscribe = initAuth(
      async (_user, token) => {
        setHasGoogleToken(true);
        try {
          const search = await findMaintenanceSpreadsheet(token);
          if (search.found && search.spreadsheetId) {
            setSpreadsheetInfo({
              id: search.spreadsheetId,
              name: search.spreadsheetName || 'BD Tareas Mtto V2',
              url: search.webViewLink || `https://docs.google.com/spreadsheets/d/${search.spreadsheetId}`,
              sheetNames: ['BD Tareas Mtto', 'PASSWORD', 'Salidas', 'Artículos', 'Centro Costos']
            });

            await Promise.allSettled([
              syncTasksFromSheet(search.spreadsheetId, token),
              syncCredentialsFromSheet(search.spreadsheetId, token),
              syncProcessesFromSheet(search.spreadsheetId, token),
              syncEquiposFromSheet(search.spreadsheetId, token),
              syncDiasFromSheet(search.spreadsheetId, token),
              syncArticulosFromSheet(search.spreadsheetId, token),
              syncCentrosCostosFromSheet(search.spreadsheetId, token),
              syncSalidasFromSheet(search.spreadsheetId, token)
            ]);

            const [freshTasks, freshSalidas, freshSedes] = await Promise.all([
              getAllTasks(),
              getAllSalidas(),
              getSedesFromCredentials()
            ]);
            setTasks(freshTasks);
            setSalidas(freshSalidas);
            if (freshSedes.length > 0) setAvailableSedes(freshSedes);
          }
        } catch (e) {
          console.warn('Auto search spreadsheet error:', e);
        }
      },
      () => {
        getAccessToken().then((stored) => {
          if (!stored) setHasGoogleToken(false);
        });
      }
    );

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  // Pending sync queues
  const pendingTasks = useMemo(
    () => tasks.filter((t) => t.syncStatus === 'pending_sync' || t.syncStatus === 'sync_error'),
    [tasks]
  );
  const pendingSalidas = useMemo(
    () => salidas.filter((s) => s.syncStatus === 'pending_sync' || s.syncStatus === 'sync_error'),
    [salidas]
  );
  const totalPendingCount = pendingTasks.length + pendingSalidas.length;

  // Automatic, email-free catalog refresh (Artículos, Centro Costos, Procesos, Equipos, Días)
  const handleRefreshCatalogs = useCallback(
    async (interactive: boolean = false) => {
      if (!isOnline) {
        if (interactive) {
          setToastMessage('Sin conexión a internet. Usando catálogos guardados localmente.');
        }
        return;
      }

      if (isRefreshingCatalogsRef.current) return;
      if (!interactive && Date.now() - lastCatalogFetchRef.current < 30 * 1000) return;

      isRefreshingCatalogsRef.current = true;
      lastCatalogFetchRef.current = Date.now();
      try {
        // 1. Primary path: server-side /api/catalogs (no Google email / OAuth popup)
        const serverResult = await syncCatalogsFromServerApi();
        if (serverResult.ok) {
          if (serverResult.permisos && typeof serverResult.permisos === 'object') {
            setPermissionsMap(serverResult.permisos);
          } else {
            const permRes = await fetchPermissionsFromServer();
            if (permRes.ok && permRes.permisos) {
              setPermissionsMap(permRes.permisos);
            }
          }
          setCatalogVersion((v) => v + 1);
          if (serverResult.updatedAt) {
            setLastSyncTime((prev) => prev || serverResult.updatedAt!);
          }
          if (interactive) {
            setToastMessage(
              `Catálogos actualizados automáticamente (${serverResult.articulosCount} artículos, ${serverResult.centrosCostosCount} centros de costos).`
            );
          }
          return;
        }

        // 2. Optional silent fallback: if an OAuth token ALREADY exists (never triggers popup)
        const existingToken = await getAccessToken();
        if (existingToken && spreadsheetInfo?.id) {
          await Promise.allSettled([
            syncArticulosFromSheet(spreadsheetInfo.id, existingToken),
            syncCentrosCostosFromSheet(spreadsheetInfo.id, existingToken),
            syncProcessesFromSheet(spreadsheetInfo.id, existingToken),
            syncEquiposFromSheet(spreadsheetInfo.id, existingToken),
            syncDiasFromSheet(spreadsheetInfo.id, existingToken)
          ]);
          setCatalogVersion((v) => v + 1);
          if (interactive) {
            setToastMessage('Catálogos actualizados desde Google Sheets.');
          }
          return;
        }

        if (interactive) {
          setToastMessage(
            serverResult.message ||
              'Catálogos cargados desde caché local. Configura las variables de Google Sheets en Vercel para actualización automática sin correo.'
          );
        }
      } finally {
        isRefreshingCatalogsRef.current = false;
      }
    },
    [isOnline, spreadsheetInfo?.id]
  );

  // Auto-refresh catalogs & artículos on startup, reconnect, visibility return, and every 2 minutes
  useEffect(() => {
    if (!isOnline) return;
    handleRefreshCatalogs(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        handleRefreshCatalogs(false);
      }
    }, 2 * 60 * 1000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleRefreshCatalogs(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isOnline, handleRefreshCatalogs]);

  // Ensure artículos & catalogs refresh automatically when entering Salidas Mtto
  useEffect(() => {
    if (currentUser && isOnline && activeModule === 'salidas') {
      handleRefreshCatalogs(false);
    }
  }, [currentUser, isOnline, activeModule, handleRefreshCatalogs]);

  // Execute Full Sync with Google Sheets (prefers Vercel serverless /api/* -> Apps Script, zero popup)
  const handleFullSync = useCallback(
    async (interactive: boolean = false) => {
      if (!isOnline) {
        if (interactive) {
          setToastMessage('Sin conexión a internet. Los cambios se sincronizarán cuando vuelva la red.');
        }
        return;
      }

      if (isSyncingRef.current) return;
      isSyncingRef.current = true;
      setIsSyncing(true);
      setSyncProgressMessage('Sincronizando con BD Tareas Mtto V2...');

      try {
        // 1. Primary path: direct server sync via /api/salidas & /api/tasks (works on Vercel without Google login popup)
        const [salRes, taskRes] = await Promise.all([
          syncSalidasWithServerApi(pendingSalidas, sessionToken),
          syncTasksWithServerApi(pendingTasks, sessionToken)
        ]);

        const serverConfigured = salRes.configured || taskRes.configured;
        if (serverConfigured) {
          await Promise.all([reloadLocalTasks(), reloadLocalSalidas()]);

          if (salRes.ok || taskRes.ok) {
            const nowIso = new Date().toISOString();
            setLastSyncTime(nowIso);
            await setConfig('last_sync_timestamp', nowIso);
          }

          const pushed = salRes.pushedCount + taskRes.pushedCount;
          const issues: string[] = [];
          if (!salRes.ok && salRes.error) issues.push(salRes.error);
          if (!taskRes.ok && taskRes.error) issues.push(taskRes.error);

          if (issues.length === 0) {
            const msg =
              pushed > 0
                ? `Sincronización con Drive completada (${pushed} enviados, ${salRes.pulledCount} salidas y ${taskRes.pulledCount} tareas al día).`
                : `Sincronización con Drive completada (${salRes.pulledCount} salidas y ${taskRes.pulledCount} tareas al día).`;
            setSyncProgressMessage(msg);
            if (interactive) setToastMessage(msg);
          } else {
            const firstErr = issues[0];
            setSyncProgressMessage(firstErr);
            if (interactive) setToastMessage(firstErr);
          }
          return;
        }

        // 2. Fallback path: client-side Firebase Google OAuth (only when /api/* is not configured)
        let token = await getAccessToken();
        if (!token && interactive) {
          try {
            const authRes = await googleSignIn();
            token = authRes?.accessToken || null;
            if (token) setHasGoogleToken(true);
          } catch (e: any) {
            const msg =
              e?.code === 'auth/unauthorized-domain'
                ? 'Dominio no autorizado en Firebase Auth. Configura GOOGLE_APPS_SCRIPT_URL y actualiza scripts/Code.gs.'
                : e?.message || 'No se pudo conectar con Google Drive.';
            setSyncProgressMessage(msg);
            setToastMessage(msg);
            return;
          }
        }

        if (!token) {
          if (interactive) {
            const msg = 'No se completó la conexión con Google Drive.';
            setSyncProgressMessage(msg);
            setToastMessage(msg);
          }
          return;
        }

        setSyncProgressMessage('Verificando archivo BD Tareas Mtto V2...');
        let sheetId = spreadsheetInfo?.id;
        if (!sheetId) {
          const search = await findMaintenanceSpreadsheet(token);
          if (search.found && search.spreadsheetId) {
            sheetId = search.spreadsheetId;
            setSpreadsheetInfo({
              id: search.spreadsheetId,
              name: search.spreadsheetName || 'BD Tareas Mtto V2',
              url: search.webViewLink || `https://docs.google.com/spreadsheets/d/${search.spreadsheetId}`,
              sheetNames: ['BD Tareas Mtto', 'PASSWORD', 'Salidas', 'Artículos', 'Centro Costos']
            });
          } else {
            setSyncProgressMessage('Creando archivo "BD Tareas Mtto V2" en Google Drive...');
            const created = await createMaintenanceSpreadsheet(token);
            sheetId = created.spreadsheetId;
            setSpreadsheetInfo({
              id: created.spreadsheetId!,
              name: created.spreadsheetName || 'BD Tareas Mtto V2',
              url: created.webViewLink || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`,
              sheetNames: ['BD Tareas Mtto', 'PASSWORD', 'Salidas', 'Artículos', 'Centro Costos']
            });
          }
        }

        if (!sheetId) {
          throw new Error('No se pudo obtener el ID del archivo de Google Sheets.');
        }

        setSyncProgressMessage('Sincronizando tareas, salidas y catálogos...');
        const res = await syncAllPendingTasks(sheetId, token, (cur, tot, msg) => {
          setSyncProgressMessage(`${msg} (${cur}/${tot})`);
        });

        const nowIso = new Date().toISOString();
        setLastSyncTime(nowIso);
        await setConfig('last_sync_timestamp', nowIso);
        await Promise.all([reloadLocalTasks(), reloadLocalSalidas()]);
        const freshSedes = await getSedesFromCredentials();
        if (freshSedes.length > 0) setAvailableSedes(freshSedes);

        const summaryMsg =
          res.errorCount === 0
            ? `Sincronización con Drive completada (${res.successCount} enviados).`
            : `Sincronizado con advertencias: ${res.successCount} exitosas, ${res.errorCount} fallidas.`;
        setSyncProgressMessage(summaryMsg);
        if (interactive) {
          setToastMessage(summaryMsg);
        }
      } catch (err: any) {
        console.error('Sync failed:', err);
        const errMsg = `Error de sincronización: ${err.message || 'Error de red'}`;
        setSyncProgressMessage(errMsg);
        if (interactive) {
          setToastMessage(errMsg);
        }
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [isOnline, spreadsheetInfo, pendingSalidas, pendingTasks, sessionToken, reloadLocalTasks, reloadLocalSalidas]
  );

  const handleFullSyncRef = useRef(handleFullSync);
  useEffect(() => {
    handleFullSyncRef.current = handleFullSync;
  }, [handleFullSync]);

  // Automatic background sync: on login/online, when tab becomes visible, and every 2 minutes
  useEffect(() => {
    if (!currentUser || !isOnline) return;

    handleFullSyncRef.current(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        handleFullSyncRef.current(false);
      }
    }, 2 * 60 * 1000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleFullSyncRef.current(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [currentUser, isOnline]);

  // Immediate auto-push when pending items exist and session becomes ready
  useEffect(() => {
    if (isOnline && totalPendingCount > 0 && (hasGoogleToken || sessionToken) && !isSyncingRef.current) {
      handleFullSyncRef.current(false);
    }
  }, [isOnline, totalPendingCount, hasGoogleToken, sessionToken]);

  // Connect Google account manually
  const handleConnectGoogle = async () => {
    if (isConnectingGoogle) return;
    setIsConnectingGoogle(true);
    try {
      const res = await googleSignIn();
      if (res?.accessToken) {
        setHasGoogleToken(true);
        const search = await findMaintenanceSpreadsheet(res.accessToken);
        if (search.found && search.spreadsheetId) {
          setSpreadsheetInfo({
            id: search.spreadsheetId,
            name: search.spreadsheetName || 'BD Tareas Mtto V2',
            url: search.webViewLink || `https://docs.google.com/spreadsheets/d/${search.spreadsheetId}`,
            sheetNames: ['BD Tareas Mtto', 'PASSWORD', 'Salidas', 'Artículos', 'Centro Costos']
          });
        }
        await handleFullSync(false);
      }
    } catch (err: any) {
      if (err?.code === 'auth/unauthorized-domain') {
        const msg =
          'Dominio no autorizado en Firebase Auth. Para conectar con Google Popup en Vercel, agrega este dominio en Firebase Console → Authentication → Authorized domains (la sincronización automática vía Apps Script no lo necesita).';
        setSyncProgressMessage(msg);
        setToastMessage(msg);
      } else if (
        err?.code !== 'auth/cancelled-popup-request' &&
        err?.code !== 'auth/popup-closed-by-user'
      ) {
        console.warn('Google connect error:', err);
      }
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  // Create Spreadsheet manually
  const handleCreateSpreadsheet = async () => {
    const token = await getAccessToken();
    if (!token) throw new Error('Se requiere iniciar sesión con Google');
    const created = await createMaintenanceSpreadsheet(token);
    setSpreadsheetInfo({
      id: created.spreadsheetId!,
      name: created.spreadsheetName || 'BD Tareas Mtto V2',
      url: created.webViewLink || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`,
      sheetNames: ['BD Tareas Mtto', 'PASSWORD', 'Salidas', 'Artículos', 'Centro Costos']
    });
    await handleFullSync(false);
  };

  // Save Task
  const handleSaveTask = async (task: MaintenanceTask) => {
    await saveTask(task);
    await reloadLocalTasks();

    if (isOnline && sessionToken) {
      const serverRes = await syncTasksWithServerApi([task], sessionToken);
      if (serverRes.ok) {
        await reloadLocalTasks();
        setEditingTask(null);
        setToastMessage(`Tarea ${task.id} (${task.equipo}) guardada y sincronizada.`);
        return;
      }
    }

    if (isOnline && spreadsheetInfo?.id) {
      const token = await getAccessToken();
      if (token) {
        try {
          const rowIndex = await pushTaskToSheet(spreadsheetInfo.id, task, token);
          task.syncStatus = 'synced';
          task.sheetRowIndex = rowIndex;
          await saveTask(task);
          await reloadLocalTasks();
        } catch (err) {
          console.warn('Background instant push failed, kept in offline queue:', err);
        }
      }
    }

    setEditingTask(null);
    setToastMessage(`Tarea ${task.id} (${task.equipo}) guardada exitosamente.`);
  };

  // Delete Task
  const handleDeleteTask = async (id: string) => {
    await deleteTask(id);
    await reloadLocalTasks();
    if (selectedTask?.id === id) setSelectedTask(null);
  };

  // Quick Status Change
  const handleQuickStatusChange = async (task: MaintenanceTask, newStatus: string) => {
    const updated: MaintenanceTask = {
      ...task,
      estado: newStatus,
      fechaEjecucion:
        newStatus === 'Completada' && !task.fechaEjecucion
          ? new Date().toISOString().slice(0, 16)
          : task.fechaEjecucion,
      etapa: newStatus === 'Completada' ? 'Finalizada' : task.etapa,
      syncStatus: 'pending_sync',
      updatedAt: new Date().toISOString()
    };
    await saveTask(updated);
    if (selectedTask?.id === task.id) setSelectedTask(updated);
    await reloadLocalTasks();

    if (isOnline && sessionToken) {
      const serverRes = await syncTasksWithServerApi([updated], sessionToken);
      if (serverRes.ok) {
        await reloadLocalTasks();
        return;
      }
    }

    if (isOnline && hasGoogleToken && spreadsheetInfo?.id) {
      const token = await getAccessToken();
      if (token) {
        try {
          const rowIndex = await pushTaskToSheet(spreadsheetInfo.id, updated, token);
          updated.syncStatus = 'synced';
          updated.sheetRowIndex = rowIndex;
          await saveTask(updated);
          await reloadLocalTasks();
        } catch (e) {
          console.warn('Status background push queued:', e);
        }
      }
    }
  };

  // Save Salida (auto-syncs via /api/salidas on Vercel when online)
  const handleSaveSalida = async (salida: SalidaMtto) => {
    await saveSalida(salida);
    await reloadLocalSalidas();

    if (!isOnline) {
      return;
    }

    if (sessionToken) {
      const serverRes = await syncSalidasWithServerApi([salida], sessionToken);
      if (serverRes.ok) {
        await reloadLocalSalidas();
        return;
      }
      if (serverRes.needsRelogin) {
        setSessionToken(null);
      }
      const errMsg =
        serverRes.error || 'No se pudo guardar la salida en Drive. Quedó pendiente localmente.';
      await saveSalida({
        ...salida,
        syncStatus: 'sync_error',
        syncError: errMsg
      });
      await reloadLocalSalidas();
      setToastMessage(errMsg);
      return;
    }

    if (spreadsheetInfo?.id) {
      const token = await getAccessToken();
      if (token) {
        try {
          const rowIndex = await pushSalidaToSheet(spreadsheetInfo.id, salida, token);
          salida.syncStatus = 'synced';
          salida.sheetRowIndex = rowIndex;
          await saveSalida(salida);
          await reloadLocalSalidas();
          return;
        } catch (err) {
          console.warn('Salida background push queued:', err);
        }
      }
    }

    setToastMessage(
      'Tu sesión con Drive expiró. Cierra sesión y vuelve a ingresar para subir la salida a Drive.'
    );
  };

  // Update Salida Estado (Solo Administrador: En proceso -> Entregado / Devolución / Cancelado)
  const handleUpdateSalidaEstado = async (salida: SalidaMtto, newEstado: string) => {
    if (!isAdmin) {
      setToastMessage('Solo el administrador puede cambiar el estado de una salida.');
      return;
    }

    const updated: SalidaMtto = {
      ...salida,
      estado: newEstado,
      syncStatus: 'pending_sync',
      syncError: undefined,
      updatedAt: new Date().toISOString()
    };
    await saveSalida(updated);
    await reloadLocalSalidas();

    if (!isOnline) {
      setToastMessage(`Estado cambiado a "${newEstado}" localmente. Se subirá a Drive al volver la conexión.`);
      return;
    }

    if (sessionToken) {
      const serverRes = await syncSalidasWithServerApi([updated], sessionToken);
      if (serverRes.ok) {
        await reloadLocalSalidas();
        setToastMessage(`Estado actualizado a "${newEstado}" y guardado en Drive.`);
        return;
      }
      if (serverRes.needsRelogin) {
        setSessionToken(null);
      }
      const errMsg =
        serverRes.error || 'No se pudo actualizar el estado en Drive.';
      await saveSalida({
        ...updated,
        syncStatus: 'sync_error',
        syncError: errMsg
      });
      await reloadLocalSalidas();
      setToastMessage(errMsg);
      return;
    }

    if (spreadsheetInfo?.id) {
      const token = await getAccessToken();
      if (token) {
        try {
          const rowIndex = await pushSalidaToSheet(spreadsheetInfo.id, updated, token);
          updated.syncStatus = 'synced';
          updated.sheetRowIndex = rowIndex;
          await saveSalida(updated);
          await reloadLocalSalidas();
          setToastMessage(`Estado actualizado a "${newEstado}" y guardado en Drive.`);
          return;
        } catch (err) {
          console.warn('Salida estado background push queued:', err);
        }
      }
    }

    const reloginMsg =
      'Tu sesión con Drive expiró. Cierra sesión y vuelve a ingresar para guardar el estado en Drive.';
    await saveSalida({
      ...updated,
      syncStatus: 'sync_error',
      syncError: reloginMsg
    });
    await reloadLocalSalidas();
    setToastMessage(reloginMsg);
  };

  // Delete Salida (no se permite eliminar una vez entregada)
  const handleDeleteSalida = async (idSalidas: string) => {
    const target = salidas.find((s) => s.idSalidas === idSalidas);
    if (target && (target.estado || '').trim().toLowerCase() === 'entregado') {
      setToastMessage('No se puede eliminar una salida que ya fue entregada.');
      return;
    }
    await deleteSalida(idSalidas);
    await reloadLocalSalidas();
  };

  // Login handler
  const handleLoginSuccess = async (user: UserCredential, token?: string | null) => {
    setCurrentUser(user);
    setSessionToken(token || null);
    setSelectedSedeFilter((user.sede || 'MG').toUpperCase());
    const userIsAdmin = checkIsAdmin(user);
    const userPerms = resolveEffectivePermissions(user, permissionsMap);
    setActiveModule(
      userIsAdmin || userPerms.tareas
        ? 'tareas'
        : userPerms.salidas
        ? 'salidas'
        : 'tareas'
    );
    setEditingTask(null);
    await setConfig('session_user', user);

    if (isOnline) {
      // Pull fresh central permissions & catalogs immediately after login
      handleRefreshCatalogs(false);
      setTimeout(() => {
        handleFullSyncRef.current(false);
      }, 150);
    }
  };

  // Logout handler
  const handleLogout = async () => {
    setCurrentUser(null);
    setSessionToken(null);
    setEditingTask(null);
    setSelectedTask(null);
    await setConfig('session_user', null);
    try {
      await logoutGoogle();
    } catch {}
    setHasGoogleToken(false);
  };

  // Role-scoped tasks for KPI cards (Admin sees all of selected/own sede; users see only their own)
  const scopedTasksForKpis = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin) {
      if (selectedSedeFilter === 'TODAS') return tasks;
      const target = selectedSedeFilter.trim().toUpperCase();
      return tasks.filter((t) => (t.sedeCrea || '').trim().toUpperCase() === target);
    }
    return tasks.filter((t) => taskBelongsToUser(t, currentUser));
  }, [tasks, currentUser, isAdmin, selectedSedeFilter]);

  const stats = useMemo(() => {
    const total = scopedTasksForKpis.length;
    const pendientes = scopedTasksForKpis.filter((t) => t.estado === 'Pendiente').length;
    const enEjecucion = scopedTasksForKpis.filter((t) => t.estado === 'En Ejecución').length;
    const completadas = scopedTasksForKpis.filter((t) => t.estado === 'Completada').length;
    const pendientesSync = scopedTasksForKpis.filter((t) => t.syncStatus !== 'synced').length;
    return { total, pendientes, enEjecucion, completadas, pendientesSync };
  }, [scopedTasksForKpis]);

  // Scoped salidas for display
  const scopedSalidas = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin) {
      if (selectedSedeFilter === 'TODAS') return salidas;
      const target = selectedSedeFilter.trim().toUpperCase();
      return salidas.filter(
        (s) => !s.sede || s.sede.trim().toUpperCase() === target
      );
    }
    const userSede = (currentUser.sede || '').trim().toUpperCase();
    return salidas.filter(
      (s) =>
        (!s.sede || s.sede.trim().toUpperCase() === userSede) &&
        (!s.usuarioCrea ||
          s.usuarioCrea.trim().toLowerCase() === currentUser.username.trim().toLowerCase())
    );
  }, [salidas, currentUser, isAdmin, selectedSedeFilter]);

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-[#0a2958] flex items-center justify-center p-4 text-white font-sans">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 text-sky-200 animate-spin" />
          <p className="text-sm font-medium text-slate-200">
            Cargando aplicación de mantenimiento...
          </p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginScreen
        onLoginSuccess={handleLoginSuccess}
        onGoogleConnected={() => setHasGoogleToken(true)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 font-sans flex">
      {/* Left Sidebar Navigation */}
      <Sidebar
        activeModule={activeModule}
        onSelectModule={setActiveModule}
        currentUser={currentUser}
        isAdmin={isAdmin}
        canAccessTareas={effectivePermissions.tareas}
        canAccessSalidas={effectivePermissions.salidas}
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        pendingTasksCount={pendingTasks.length}
        pendingSalidasCount={isAdmin || effectivePermissions.salidas ? pendingSalidas.length : 0}
      />

      {/* Right Main Workspace Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <Header
          currentUser={currentUser}
          isAdmin={isAdmin}
          pendingCount={totalPendingCount}
          onOpenSyncDrawer={() => setIsSyncDrawerOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onLogout={handleLogout}
          isSyncing={isSyncing}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {/* Expired Session Notice (after page reload when in-memory sessionToken is gone) */}
          {isOnline && !sessionToken && !hasGoogleToken && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs sm:text-sm">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-medium">
                  Tu sesión con Drive expiró al recargar la página. Vuelve a ingresar para guardar cambios en Google Sheets.
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="px-3 py-1.5 rounded-lg bg-[#0a2958] hover:bg-[#082146] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Volver a ingresar
              </button>
            </div>
          )}

          {/* Toast Banner */}
          {toastMessage && (() => {
            const lower = toastMessage.toLowerCase();
            const isWarnToast =
              lower.includes('expir') ||
              lower.includes('error') ||
              lower.includes('no se pudo') ||
              lower.includes('no se puede') ||
              lower.includes('solo el administrador') ||
              lower.includes('sin conexión') ||
              lower.includes('cierra sesión');
            return (
              <div
                className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-xs sm:text-sm ${
                  isWarnToast
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isWarnToast ? (
                    <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  )}
                  <span className="font-semibold break-words">{toastMessage}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!isWarnToast &&
                    activeModule === 'tareas' &&
                    (isAdmin || effectivePermissions.tareas) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTask(null);
                          setToastMessage(null);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Nueva tarea</span>
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setToastMessage(null)}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })()}

          {activeModule === 'tareas' && (isAdmin || effectivePermissions.tareas) ? (
            <>
              {/* Dark Navy Module Banner */}
              <div className="rounded-2xl bg-[#0a2958] text-white px-6 py-6 sm:px-8 sm:py-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                    Tareas Mtto
                  </h1>
                  <p className="text-sm text-slate-200 mt-1">
                    {isAdmin
                      ? `Panel de control y ejecución — ${selectedSedeFilter === 'TODAS' ? 'Todas las sedes' : `Sede ${selectedSedeFilter}`}.`
                      : `Solicitudes y seguimiento personal — Sede ${currentUser.sede}.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleFullSync(true)}
                  disabled={isSyncing}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Sincronizando...' : 'Sincronizar Drive'}</span>
                </button>
              </div>

              {/* Role-Scoped KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
                <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-medium text-slate-500 block">
                      Total Tareas
                    </span>
                    <span className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1 block">
                      {stats.total}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-sky-50 text-[#0a2958]">
                    <Layers className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-medium text-slate-500 block">
                      Pendientes
                    </span>
                    <span className="text-2xl font-extrabold text-amber-600 tabular-nums mt-1 block">
                      {stats.pendientes}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600">
                    <Clock className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-medium text-slate-500 block">
                      En Ejecución
                    </span>
                    <span className="text-2xl font-extrabold text-[#0a2958] tabular-nums mt-1 block">
                      {stats.enEjecucion}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-sky-50 text-[#0a2958]">
                    <Wrench className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-medium text-slate-500 block">
                      Completadas
                    </span>
                    <span className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1 block">
                      {stats.completadas}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsSyncDrawerOpen(true)}
                  className="col-span-2 sm:col-span-1 text-left p-4 rounded-xl bg-white border border-slate-200 hover:border-amber-400 flex items-center justify-between cursor-pointer transition"
                >
                  <div>
                    <span className="text-xs font-medium text-slate-500 block">
                      Por Subir a Sheets
                    </span>
                    <span
                      className={`text-2xl font-extrabold tabular-nums mt-1 block ${
                        stats.pendientesSync > 0 ? 'text-amber-600' : 'text-slate-400'
                      }`}
                    >
                      {stats.pendientesSync}
                    </span>
                  </div>
                  <div
                    className={`p-2.5 rounded-xl ${
                      stats.pendientesSync > 0
                        ? 'bg-amber-50 text-amber-600'
                        : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    <CloudUpload className="w-5 h-5" />
                  </div>
                </button>
              </div>

              {/* Embedded Tareas Form (with Admin search & Clasificación in Tab 3) */}
              <TaskFormModal
                embedded={true}
                onSave={handleSaveTask}
                currentUser={currentUser}
                editingTask={editingTask}
                onCancelEdit={() => setEditingTask(null)}
                tasks={tasks}
                onSelectTaskForEdit={(task) => setEditingTask(task)}
                selectedSedeFilter={selectedSedeFilter}
              />
            </>
          ) : activeModule === 'salidas' && (isAdmin || effectivePermissions.salidas) ? (
            <SalidasMttoView
              salidas={scopedSalidas}
              currentUser={currentUser}
              isSyncing={isSyncing}
              catalogVersion={catalogVersion}
              onSaveSalida={handleSaveSalida}
              onUpdateSalidaEstado={handleUpdateSalidaEstado}
              onDeleteSalida={handleDeleteSalida}
              onSyncDrive={() => handleFullSync(true)}
              onOpenSyncDrawer={() => setIsSyncDrawerOpen(true)}
            />
          ) : activeModule === 'permisos' && isAdmin ? (
            <PermisosView
              permissionsMap={permissionsMap}
              catalogVersion={catalogVersion}
              onTogglePermission={handleTogglePermission}
              onResetDefaults={handleResetPermissions}
              onRefreshPermissions={() => handleRefreshCatalogs(true)}
            />
          ) : !isAdmin && !effectivePermissions.tareas && !effectivePermissions.salidas ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center max-w-lg mx-auto mt-10">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-4">
                <Wrench className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Sin módulos habilitados
              </h2>
              <p className="text-sm text-slate-500 mt-1.5">
                Tu usuario no tiene acceso activo a Tareas Mtto ni a Salidas Mtto. Contacta al Administrador para habilitar los permisos.
              </p>
            </div>
          ) : null}
        </main>
      </div>

      {/* Task Full Details Modal */}
      <TaskDetailModal
        task={selectedTask}
        isOpen={!!selectedTask}
        onClose={() => setSelectedTask(null)}
        onEdit={(task) => {
          setSelectedTask(null);
          setActiveModule('tareas');
          setEditingTask(task);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onDelete={handleDeleteTask}
        onQuickStatusChange={handleQuickStatusChange}
      />

      {/* Real-time Sync Drawer */}
      <SyncDrawer
        isOpen={isSyncDrawerOpen}
        onClose={() => setIsSyncDrawerOpen(false)}
        spreadsheetInfo={spreadsheetInfo}
        pendingTasks={pendingTasks}
        pendingSalidas={pendingSalidas}
        onTriggerSync={() => handleFullSync(true)}
        isSyncing={isSyncing}
        syncProgressMessage={syncProgressMessage}
        lastSyncTime={lastSyncTime}
        hasGoogleToken={hasGoogleToken}
        onConnectGoogle={handleConnectGoogle}
        onCreateSpreadsheet={handleCreateSpreadsheet}
        currentUser={currentUser}
      />

      {/* Floating Offline / Pending Sync Indicator */}
      <OfflineIndicator
        pendingCount={totalPendingCount}
        onSyncClick={() => handleFullSync(true)}
        isSyncing={isSyncing}
      />
    </div>
  );
}
