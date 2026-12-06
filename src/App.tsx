import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import L from 'leaflet';
import {
  Compass,
  List,
  LogIn,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import firebaseConfig from '../firebase-applet-config.json';
import { CleanPrintOverlay } from './components/CleanPrintOverlay';
import { LayerSidebar } from './components/LayerSidebar';
import { MapCanvas } from './components/MapCanvas';
import { ZoneInspector } from './components/ZoneInspector';
import { auth, googleProvider } from './firebase';
import {
  DroneLayerSettings,
  FUVAHMULAH_WARDS,
  GeoJsonGeometry,
  GisZoneFeature,
  ShapeType,
} from './types/gis';
import {
  createZoneInFirestore,
  deleteZoneInFirestore,
  subscribeToSharedZones,
  syncZonesBatchToFirestore,
  updateZoneGeometryInFirestore,
  updateZoneMetadataInFirestore,
} from './utils/firestoreZones';
import {
  computeGeometryMetrics,
  formatAreaHectares,
  generateZoneId,
  parseGeoJSONToZones,
  sanitizeZoneId,
  zonesToGeoJSON,
} from './utils/gisGeometry';
import {
  getUsedCellTypeLegend,
  PRIMARY_CELL_TYPE_COLORS,
} from './utils/mobileCells';
import { exportMapToPdf } from './utils/pdfExport';
import {
  loadLayerSettings,
  loadZonesFromStorage,
  saveLayerSettings,
  saveZonesToStorage,
} from './utils/storage';

type ZoneMetaPatch = Partial<
  Pick<
    GisZoneFeature,
    | 'label'
    | 'category'
    | 'isCustomCategory'
    | 'coverage'
    | 'femtoStatus'
    | 'coverageLog'
    | 'cells'
    | 'shapeType'
    | 'color'
    | 'notes'
  >
>;

interface PendingMetaEdit {
  patch: ZoneMetaPatch;
  timer: ReturnType<typeof setTimeout> | null;
}

const METADATA_DEBOUNCE_MS = 1000;

function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('Quota exceeded') ||
    msg.includes('resource-exhausted') ||
    msg.includes('Free daily')
  );
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [localZones, setLocalZones] = useState<GisZoneFeature[]>(() =>
    loadZonesFromStorage()
  );
  const [sharedZones, setSharedZones] = useState<GisZoneFeature[]>([]);
  const [sharedSnapshotLoaded, setSharedSnapshotLoaded] = useState(false);
  const [isSyncingLocal, setIsSyncingLocal] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [layerSettings, setLayerSettings] = useState<DroneLayerSettings>(() =>
    loadLayerSettings()
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [autoFocusZoneId, setAutoFocusZoneId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isPrintMode, setIsPrintMode] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showMapLegend, setShowMapLegend] = useState(false);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const pendingMetaRef = useRef<Map<string, PendingMetaEdit>>(new Map());
  const userRef = useRef<User | null>(null);

  const [focusRequest, setFocusRequest] = useState<{
    zoneId: string;
    nonce: number;
  } | null>(null);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [notice, setNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const handleFirestoreFailure = useCallback((err: unknown) => {
    if (isQuotaExceededError(err)) {
      const upgradeUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
      setNotice({
        type: 'error',
        text: `Daily Firestore free-tier quota exceeded (resets midnight Pacific). Manage quota: ${upgradeUrl}`,
      });
      return;
    }
    setFatalError(err instanceof Error ? err : new Error(String(err)));
  }, []);

  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) {
      setSharedZones([]);
      setSharedSnapshotLoaded(false);
      return;
    }

    const unsubscribe = subscribeToSharedZones(
      (incomingZones) => {
        const pendingMap = pendingMetaRef.current;
        const merged =
          pendingMap.size === 0
            ? incomingZones
            : incomingZones.map((zone) => {
                const pending = pendingMap.get(zone.id);
                return pending ? { ...zone, ...pending.patch } : zone;
              });
        setSharedZones(merged);
        setSharedSnapshotLoaded(true);
      },
      (err) => {
        handleFirestoreFailure(err);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [authReady, uid, handleFirestoreFailure]);

  useEffect(() => {
    saveZonesToStorage(localZones);
  }, [localZones]);

  useEffect(() => {
    saveLayerSettings(layerSettings);
  }, [layerSettings]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const flushPendingMetaEdit = useCallback(
    async (zoneId: string) => {
      const pending = pendingMetaRef.current.get(zoneId);
      if (!pending) return;
      if (pending.timer) {
        clearTimeout(pending.timer);
      }
      pendingMetaRef.current.delete(zoneId);

      const activeUser = userRef.current;
      if (!activeUser) return;
      try {
        await updateZoneMetadataInFirestore(zoneId, pending.patch, activeUser);
      } catch (err) {
        handleFirestoreFailure(err);
      }
    },
    [handleFirestoreFailure]
  );

  const flushAllPendingMetaEdits = useCallback(async () => {
    const ids = Array.from(pendingMetaRef.current.keys());
    await Promise.all(ids.map((id) => flushPendingMetaEdit(id)));
  }, [flushPendingMetaEdit]);

  useEffect(() => {
    return () => {
      for (const pending of pendingMetaRef.current.values()) {
        if (pending.timer) {
          clearTimeout(pending.timer);
        }
      }
      pendingMetaRef.current.clear();
    };
  }, []);

  if (fatalError) {
    throw fatalError;
  }

  const zones = user ? sharedZones : localZones;
  const selectedZone = zones.find((z) => z.id === selectedZoneId) ?? null;

  const unsyncedLocalZones = useMemo(() => {
    if (!user || !sharedSnapshotLoaded || localZones.length === 0) return [];
    const sharedIds = new Set(sharedZones.map((z) => z.id));
    return localZones.filter((z) => !sharedIds.has(sanitizeZoneId(z.id)));
  }, [user, sharedSnapshotLoaded, localZones, sharedZones]);

  const handleSignIn = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setNotice({
        type: 'success',
        text: 'Signed in. Shared Mapped Areas are now synced.',
      });
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setNotice({
          type: 'error',
          text: `Domain "${host}" is not authorized in Firebase Auth. Add it under Firebase Console → Authentication → Settings → Authorized domains.`,
        });
      } else if (!msg.includes('popup-closed-by-user')) {
        setNotice({
          type: 'error',
          text: `Google sign-in failed: ${msg}`,
        });
      }
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy]);

  const handleSignOut = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await flushAllPendingMetaEdits();
      await signOut(auth);
      setSelectedZoneId(null);
      setAutoFocusZoneId(null);
      setNotice({
        type: 'success',
        text: 'Signed out of shared workspace.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sign-out failed.',
      });
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy, flushAllPendingMetaEdits]);

  const handleSyncLocalZones = useCallback(async () => {
    if (!user || unsyncedLocalZones.length === 0 || isSyncingLocal) return;
    setIsSyncingLocal(true);
    try {
      const existingIds = new Set(sharedZones.map((z) => z.id));
      const count = await syncZonesBatchToFirestore(
        unsyncedLocalZones,
        existingIds,
        user
      );
      setLocalZones([]);
      setNotice({
        type: 'success',
        text: `Uploaded ${count} local ${count === 1 ? 'area' : 'areas'} to the shared map.`,
      });
    } catch (err) {
      handleFirestoreFailure(err);
    } finally {
      setIsSyncingLocal(false);
    }
  }, [user, unsyncedLocalZones, isSyncingLocal, sharedZones, handleFirestoreFailure]);

  const handleUpdateLayerSettings = useCallback(
    (patch: Partial<DroneLayerSettings>) => {
      setLayerSettings((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleCreateShape = useCallback(
    (shapeType: ShapeType, geometry: GeoJsonGeometry) => {
      const metrics = computeGeometryMetrics(geometry);
      const defaultWard = FUVAHMULAH_WARDS[0];
      const now = new Date().toISOString();
      const id = generateZoneId();
      const activeUser = userRef.current;

      const currentZones = activeUser ? sharedZones : localZones;
      const count = currentZones.length + 1;
      const defaultLabel =
        shapeType === 'mobile_site'
          ? `Mobile Site ${count}`
          : shapeType === 'marker'
            ? `Marker ${count}`
            : shapeType === 'rectangle'
              ? `Parcel ${count}`
              : `Zone ${count}`;

      const nextZone: GisZoneFeature = {
        id,
        label: defaultLabel,
        category: defaultWard.name,
        isCustomCategory: false,
        coverage: '',
        femtoStatus: '',
        coverageLog: '',
        cells: [],
        color: defaultWard.color,
        notes: '',
        shapeType,
        geometryType: geometry.type,
        geometryJson: JSON.stringify(geometry),
        geometry,
        centroid: metrics.centroid,
        areaSqMeters: metrics.areaSqMeters,
        areaHectares: metrics.areaHectares,
        createdAt: now,
        updatedAt: now,
        ...(activeUser
          ? {
              createdByUid: activeUser.uid,
              updatedByUid: activeUser.uid,
              updatedByName: activeUser.displayName || 'Field User',
            }
          : {}),
      };

      if (activeUser) {
        setSharedZones((prev) => [nextZone, ...prev]);
        void createZoneInFirestore(nextZone, activeUser).catch(
          handleFirestoreFailure
        );
      } else {
        setLocalZones((prev) => [nextZone, ...prev]);
      }

      setSelectedZoneId(id);
      setAutoFocusZoneId(id);
    },
    [sharedZones, localZones, handleFirestoreFailure]
  );

  const handleUpdateGeometry = useCallback(
    (zoneId: string, geometry: GeoJsonGeometry) => {
      const metrics = computeGeometryMetrics(geometry);
      const now = new Date().toISOString();
      const activeUser = userRef.current;
      const applyUpdate = (list: GisZoneFeature[]) =>
        list.map((zone) =>
          zone.id === zoneId
            ? {
                ...zone,
                geometry,
                geometryType: geometry.type,
                geometryJson: JSON.stringify(geometry),
                centroid: metrics.centroid,
                areaSqMeters: metrics.areaSqMeters,
                areaHectares: metrics.areaHectares,
                updatedAt: now,
                ...(activeUser
                  ? {
                      updatedByUid: activeUser.uid,
                      updatedByName: activeUser.displayName || 'Field User',
                    }
                  : {}),
              }
            : zone
        );

      if (activeUser) {
        setSharedZones(applyUpdate);
        void updateZoneGeometryInFirestore(
          zoneId,
          geometry,
          metrics,
          activeUser
        ).catch(handleFirestoreFailure);
      } else {
        setLocalZones(applyUpdate);
      }
    },
    [handleFirestoreFailure]
  );

  const handleUpdateZoneMeta = useCallback(
    (zoneId: string, patch: ZoneMetaPatch) => {
      const now = new Date().toISOString();
      const activeUser = userRef.current;
      const applyPatch = (list: GisZoneFeature[]) =>
        list.map((zone) =>
          zone.id === zoneId
            ? {
                ...zone,
                ...patch,
                updatedAt: now,
                ...(activeUser
                  ? {
                      updatedByUid: activeUser.uid,
                      updatedByName: activeUser.displayName || 'Field User',
                    }
                  : {}),
              }
            : zone
        );

      if (!activeUser) {
        setLocalZones(applyPatch);
        return;
      }

      setSharedZones(applyPatch);

      const isContinuousTextEdit =
        patch.label !== undefined ||
        patch.notes !== undefined ||
        patch.cells !== undefined ||
        (patch.category !== undefined && patch.isCustomCategory === true) ||
        (patch.color !== undefined && patch.category === undefined);

      const existingPending = pendingMetaRef.current.get(zoneId);
      const mergedPatch: ZoneMetaPatch = {
        ...(existingPending?.patch ?? {}),
        ...patch,
      };

      if (existingPending?.timer) {
        clearTimeout(existingPending.timer);
      }

      if (isContinuousTextEdit) {
        const timer = setTimeout(() => {
          void flushPendingMetaEdit(zoneId);
        }, METADATA_DEBOUNCE_MS);
        pendingMetaRef.current.set(zoneId, { patch: mergedPatch, timer });
      } else {
        pendingMetaRef.current.delete(zoneId);
        void updateZoneMetadataInFirestore(
          zoneId,
          mergedPatch,
          activeUser
        ).catch(handleFirestoreFailure);
      }
    },
    [flushPendingMetaEdit, handleFirestoreFailure]
  );

  const handleDeleteZone = useCallback(
    (zoneId: string) => {
      const pending = pendingMetaRef.current.get(zoneId);
      if (pending?.timer) {
        clearTimeout(pending.timer);
      }
      pendingMetaRef.current.delete(zoneId);

      const activeUser = userRef.current;
      if (activeUser) {
        setSharedZones((prev) => prev.filter((z) => z.id !== zoneId));
        void deleteZoneInFirestore(zoneId).catch(handleFirestoreFailure);
      } else {
        setLocalZones((prev) => prev.filter((z) => z.id !== zoneId));
      }
      setSelectedZoneId((curr) => (curr === zoneId ? null : curr));
      setAutoFocusZoneId((curr) => (curr === zoneId ? null : curr));
    },
    [handleFirestoreFailure]
  );

  const handleSelectZone = useCallback(
    (zoneId: string | null) => {
      if (selectedZoneId && selectedZoneId !== zoneId) {
        void flushPendingMetaEdit(selectedZoneId);
      }
      setSelectedZoneId(zoneId);
      setAutoFocusZoneId(null);
    },
    [selectedZoneId, flushPendingMetaEdit]
  );

  const handleFocusZone = useCallback((zoneId: string) => {
    setFocusRequest((prev) => ({
      zoneId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleExportGeoJSON = useCallback(() => {
    const collection = zonesToGeoJSON(zones);
    const blob = new Blob([JSON.stringify(collection, null, 2)], {
      type: 'application/geo+json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fuvahmulah-gis-${new Date().toISOString().slice(0, 10)}.geojson`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setNotice({
      type: 'success',
      text: `Exported ${zones.length} ${zones.length === 1 ? 'feature' : 'features'} to GeoJSON.`,
    });
  }, [zones]);

  const handleImportGeoJSON = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as unknown;
        const { zones: imported, skipped } = parseGeoJSONToZones(parsed);

        if (imported.length === 0) {
          setNotice({
            type: 'error',
            text: 'No valid Polygon or Point features found in the GeoJSON file.',
          });
          return;
        }

        const activeUser = userRef.current;
        if (activeUser) {
          const existingIds = new Set(sharedZones.map((z) => z.id));
          await syncZonesBatchToFirestore(imported, existingIds, activeUser);
        } else {
          setLocalZones((prev) => {
            const byId = new Map(prev.map((z) => [z.id, z]));
            for (const item of imported) {
              byId.set(item.id, item);
            }
            return Array.from(byId.values());
          });
        }

        const firstId = imported[0].id;
        setSelectedZoneId(firstId);
        setFocusRequest((prev) => ({
          zoneId: firstId,
          nonce: (prev?.nonce ?? 0) + 1,
        }));

        setNotice({
          type: 'success',
          text: `Imported ${imported.length} ${imported.length === 1 ? 'feature' : 'features'}${
            skipped > 0 ? ` (${skipped} unsupported skipped)` : ''
          }.`,
        });
      } catch (err) {
        if (isQuotaExceededError(err)) {
          handleFirestoreFailure(err);
          return;
        }
        setNotice({
          type: 'error',
          text:
            err instanceof Error
              ? `Import failed: ${err.message}`
              : 'Import failed: invalid GeoJSON file.',
        });
      }
    },
    [sharedZones, handleFirestoreFailure]
  );

  const handleMapReady = useCallback((map: L.Map | null) => {
    mapInstanceRef.current = map;
  }, []);

  const handleExportPdf = useCallback(
    async (customTitle?: string) => {
      const map = mapInstanceRef.current;
      if (!map || isExportingPdf) return;
      setIsExportingPdf(true);
      try {
        await exportMapToPdf({
          map,
          zones,
          layerSettings,
          title: customTitle || 'Fuvahmulah Low Coverage and FEMTO Status',
        });
        setNotice({
          type: 'success',
          text: 'Exported map with markers and legend to PDF.',
        });
      } catch (err) {
        setNotice({
          type: 'error',
          text:
            err instanceof Error
              ? `PDF export failed: ${err.message}`
              : 'PDF export failed.',
        });
      } finally {
        setIsExportingPdf(false);
      }
    },
    [zones, layerSettings, isExportingPdf]
  );

  // Build compact legend groups for optional floating map legend
  const legendItems = Array.from(
    zones
      .reduce((map, z) => {
        const key = `${z.category}::${z.color.toLowerCase()}`;
        const existing = map.get(key);
        if (existing) {
          existing.count += 1;
          existing.sqMeters += z.areaSqMeters || 0;
        } else {
          map.set(key, {
            category: z.category,
            color: z.color,
            count: 1,
            sqMeters: z.areaSqMeters || 0,
          });
        }
        return map;
      }, new Map<string, { category: string; color: string; count: number; sqMeters: number }>())
      .values()
  );

  const cellArrowLegend = useMemo(() => {
    const used = getUsedCellTypeLegend(zones);
    if (used.length > 0) return used;
    const hasMobileSite = zones.some((z) => z.shapeType === 'mobile_site');
    if (!hasMobileSite) return [];
    return PRIMARY_CELL_TYPE_COLORS.map((entry) => ({
      ...entry,
      count: 0,
    }));
  }, [zones]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100 text-slate-900">
      {/* Compact Top Bar */}
      {!isPrintMode && (
        <header className="no-print flex h-12 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </button>
            <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate max-w-[220px] sm:max-w-none">
              Fuvahmulah Low Coverage and FEMTO Status
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowMapLegend((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showMapLegend
                  ? 'border-teal-600 bg-teal-50 text-teal-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>Legend</span>
            </button>
            <button
              type="button"
              onClick={() => setRecenterNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              title="Recenter map on Fuvahmulah (-0.2988, 73.4240)"
            >
              <Compass className="h-3.5 w-3.5 text-teal-600" />
              <span className="hidden sm:inline">Recenter Fuvahmulah</span>
            </button>

            {authReady && (
              user ? (
                <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
                  <span className="hidden md:inline max-w-[140px] truncate text-xs font-medium text-slate-700">
                    {user.displayName || user.email || 'Signed in'}
                  </span>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={authBusy}
                    title="Sign out"
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="h-3.5 w-3.5 text-slate-500" />
                    <span>Sign out</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={authBusy}
                  className="inline-flex items-center gap-1.5 rounded-md bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>{authBusy ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              )
            )}
          </div>
        </header>
      )}

      {/* Main Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {!isPrintMode && sidebarOpen && (
          <LayerSidebar
            layerSettings={layerSettings}
            zones={zones}
            selectedZoneId={selectedZoneId}
            isExportingPdf={isExportingPdf}
            authReady={authReady}
            isSignedIn={Boolean(user)}
            authBusy={authBusy}
            unsyncedLocalCount={unsyncedLocalZones.length}
            isSyncingLocal={isSyncingLocal}
            onSignIn={handleSignIn}
            onSyncLocalZones={handleSyncLocalZones}
            onUpdateLayerSettings={handleUpdateLayerSettings}
            onSelectZone={handleSelectZone}
            onFocusZone={handleFocusZone}
            onExportGeoJSON={handleExportGeoJSON}
            onImportGeoJSON={handleImportGeoJSON}
            onExportPdf={() => handleExportPdf()}
            onEnterPrintMode={() => setIsPrintMode(true)}
          />
        )}

        <main
          className={`relative min-w-0 flex-1 ${
            isPrintMode ? 'print-only-full' : ''
          }`}
        >
          <MapCanvas
            zones={zones}
            selectedZoneId={selectedZoneId}
            layerSettings={layerSettings}
            isPrintMode={isPrintMode}
            focusRequest={focusRequest}
            recenterNonce={recenterNonce}
            onCreateShape={handleCreateShape}
            onUpdateGeometry={handleUpdateGeometry}
            onDeleteZone={handleDeleteZone}
            onSelectZone={handleSelectZone}
            onMapReady={handleMapReady}
          />

          {/* Floating Notification Toast */}
          {notice && !isPrintMode && (
            <div
              role="status"
              className={`no-print absolute top-3 left-1/2 z-[500] -translate-x-1/2 rounded-md border px-3.5 py-2 text-xs font-medium shadow-md ${
                notice.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-teal-200 bg-white text-slate-900'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* Optional Floating Legend in Standard Editing View */}
          {showMapLegend && !isPrintMode && (
            <div className="no-print absolute right-3 bottom-7 z-[450] w-64 rounded-lg border border-slate-200 bg-white/95 p-3 shadow-md backdrop-blur-sm">
              <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
                <span className="text-xs font-semibold text-slate-900">
                  Ward & Category Legend
                </span>
                <span className="text-[11px] text-slate-500 font-mono-tabular">
                  {zones.length}
                </span>
              </div>
              {legendItems.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Draw a polygon or marker to populate the legend.
                </p>
              ) : (
                <div className="max-h-44 space-y-1.5 overflow-y-auto">
                  {legendItems.map((item) => (
                    <div
                      key={`${item.category}-${item.color}`}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-[2px] border border-black/15"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate font-medium text-slate-800">
                          {item.category}
                        </span>
                      </div>
                      <span className="shrink-0 text-slate-500 font-mono-tabular">
                        {item.sqMeters > 0
                          ? formatAreaHectares(item.sqMeters / 10000)
                          : `${item.count} pt`}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {cellArrowLegend.length > 0 && (
                <div className="mt-2.5 border-t border-slate-100 pt-2">
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Cell Type Arrows (All Sites)
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {cellArrowLegend.map((entry) => (
                      <div
                        key={entry.cellType}
                        className="flex items-center gap-1.5 text-[11px]"
                      >
                        <svg
                          width="14"
                          height="10"
                          viewBox="0 0 14 10"
                          className="shrink-0"
                          aria-hidden="true"
                        >
                          <line
                            x1="1"
                            y1="5"
                            x2="10"
                            y2="5"
                            stroke={entry.color}
                            strokeWidth="2.2"
                            strokeLinecap="round"
                          />
                          <polygon
                            points="13,5 8.5,2 8.5,8"
                            fill={entry.color}
                          />
                        </svg>
                        <span className="truncate font-medium text-slate-800">
                          {entry.cellType}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>

        {!isPrintMode && selectedZone && (
          <ZoneInspector
            zone={selectedZone}
            autoFocusLabel={autoFocusZoneId === selectedZone.id}
            onUpdateZone={handleUpdateZoneMeta}
            onDeleteZone={handleDeleteZone}
            onFocusZone={handleFocusZone}
            onClose={() => handleSelectZone(null)}
          />
        )}

        {isPrintMode && (
          <CleanPrintOverlay
            zones={zones}
            isExportingPdf={isExportingPdf}
            onExportPdf={(title) => handleExportPdf(title)}
            onExitPrintMode={() => setIsPrintMode(false)}
          />
        )}
      </div>
    </div>
  );
}
