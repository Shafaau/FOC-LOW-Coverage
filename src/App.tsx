import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Compass, List, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { CleanPrintOverlay } from './components/CleanPrintOverlay';
import { LayerSidebar } from './components/LayerSidebar';
import { MapCanvas } from './components/MapCanvas';
import { ZoneInspector } from './components/ZoneInspector';
import {
  DroneLayerSettings,
  FUVAHMULAH_WARDS,
  GeoJsonGeometry,
  GisZoneFeature,
  ShapeType,
} from './types/gis';
import {
  computeGeometryMetrics,
  formatAreaHectares,
  generateZoneId,
  parseGeoJSONToZones,
  zonesToGeoJSON,
} from './utils/gisGeometry';
import { exportMapToPdf } from './utils/pdfExport';
import {
  loadLayerSettings,
  loadZonesFromStorage,
  saveLayerSettings,
  saveZonesToStorage,
} from './utils/storage';

export default function App() {
  const [zones, setZones] = useState<GisZoneFeature[]>(() =>
    loadZonesFromStorage()
  );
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
    saveZonesToStorage(zones);
  }, [zones]);

  useEffect(() => {
    saveLayerSettings(layerSettings);
  }, [layerSettings]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const selectedZone = zones.find((z) => z.id === selectedZoneId) ?? null;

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

      setZones((prev) => {
        const count = prev.length + 1;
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
        };

        return [nextZone, ...prev];
      });

      setSelectedZoneId(id);
      setAutoFocusZoneId(id);
    },
    []
  );

  const handleUpdateGeometry = useCallback(
    (zoneId: string, geometry: GeoJsonGeometry) => {
      const metrics = computeGeometryMetrics(geometry);
      const now = new Date().toISOString();
      setZones((prev) =>
        prev.map((zone) =>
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
              }
            : zone
        )
      );
    },
    []
  );

  const handleUpdateZoneMeta = useCallback(
    (
      zoneId: string,
      patch: Partial<
        Pick<
          GisZoneFeature,
          | 'label'
          | 'category'
          | 'isCustomCategory'
          | 'coverage'
          | 'femtoStatus'
          | 'coverageLog'
          | 'shapeType'
          | 'color'
          | 'notes'
        >
      >
    ) => {
      const now = new Date().toISOString();
      setZones((prev) =>
        prev.map((zone) =>
          zone.id === zoneId
            ? {
                ...zone,
                ...patch,
                updatedAt: now,
              }
            : zone
        )
      );
    },
    []
  );

  const handleDeleteZone = useCallback((zoneId: string) => {
    setZones((prev) => prev.filter((z) => z.id !== zoneId));
    setSelectedZoneId((curr) => (curr === zoneId ? null : curr));
    setAutoFocusZoneId((curr) => (curr === zoneId ? null : curr));
  }, []);

  const handleSelectZone = useCallback((zoneId: string | null) => {
    setSelectedZoneId(zoneId);
    setAutoFocusZoneId(null);
  }, []);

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

  const handleImportGeoJSON = useCallback(async (file: File) => {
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

      setZones((prev) => {
        const byId = new Map(prev.map((z) => [z.id, z]));
        for (const item of imported) {
          byId.set(item.id, item);
        }
        return Array.from(byId.values());
      });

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
      setNotice({
        type: 'error',
        text:
          err instanceof Error
            ? `Import failed: ${err.message}`
            : 'Import failed: invalid GeoJSON file.',
      });
    }
  }, []);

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
          title: customTitle || 'FOC Mobile Coverage Log',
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

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100 text-slate-900">
      {/* Compact Top Bar */}
      {!isPrintMode && (
        <header className="no-print flex h-12 shrink-0 items-center justify-between gap-6 border-b border-slate-200 bg-white px-4">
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
            <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Fuvahmulah GIS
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
              <span>Recenter Fuvahmulah</span>
            </button>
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
