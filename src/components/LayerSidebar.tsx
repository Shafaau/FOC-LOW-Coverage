import { useRef, useState } from 'react';
import {
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  FileDown,
  Layers,
  LogIn,
  MapPin,
  Printer,
  Radio,
  Search,
  Square,
  Upload,
  Users,
} from 'lucide-react';
import {
  BaseMapOption,
  COVERAGE_LOG_OPTIONS,
  COVERAGE_OPTIONS,
  DroneLayerSettings,
  FEMTO_STATUS_OPTIONS,
  FUVAHMULAH_WARDS,
  GisZoneFeature,
} from '../types/gis';
import { formatAreaHectares, formatAreaSqMeters } from '../utils/gisGeometry';

interface LayerSidebarProps {
  layerSettings: DroneLayerSettings;
  zones: GisZoneFeature[];
  selectedZoneId: string | null;
  isExportingPdf: boolean;
  authReady: boolean;
  isSignedIn: boolean;
  authBusy: boolean;
  unsyncedLocalCount: number;
  isSyncingLocal: boolean;
  onSignIn: () => void;
  onSyncLocalZones: () => void;
  onUpdateLayerSettings: (patch: Partial<DroneLayerSettings>) => void;
  onSelectZone: (zoneId: string) => void;
  onFocusZone: (zoneId: string) => void;
  onExportGeoJSON: () => void;
  onImportGeoJSON: (file: File) => void;
  onExportPdf: () => void;
  onEnterPrintMode: () => void;
}

export function LayerSidebar({
  layerSettings,
  zones,
  selectedZoneId,
  isExportingPdf,
  authReady,
  isSignedIn,
  authBusy,
  unsyncedLocalCount,
  isSyncingLocal,
  onSignIn,
  onSyncLocalZones,
  onUpdateLayerSettings,
  onSelectZone,
  onFocusZone,
  onExportGeoJSON,
  onImportGeoJSON,
  onExportPdf,
  onEnterPrintMode,
}: LayerSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [coverageFilter, setCoverageFilter] = useState<string>('all');
  const [femtoStatusFilter, setFemtoStatusFilter] = useState<string>('all');
  const [coverageLogFilter, setCoverageLogFilter] = useState<string>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const uniqueCategories = Array.from(
    new Set([
      ...FUVAHMULAH_WARDS.map((w) => w.name),
      ...zones.map((z) => z.category),
    ])
  );

  const filteredZones = zones.filter((zone) => {
    const matchesCategory =
      categoryFilter === 'all' || zone.category === categoryFilter;
    const matchesCoverage =
      coverageFilter === 'all' || (zone.coverage || '') === coverageFilter;
    const matchesFemto =
      femtoStatusFilter === 'all' ||
      (zone.femtoStatus || '') === femtoStatusFilter;
    const matchesLog =
      coverageLogFilter === 'all' ||
      (zone.coverageLog || '') === coverageLogFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      zone.label.toLowerCase().includes(q) ||
      zone.category.toLowerCase().includes(q) ||
      (zone.coverage || '').toLowerCase().includes(q) ||
      (zone.femtoStatus || '').toLowerCase().includes(q) ||
      (zone.coverageLog || '').toLowerCase().includes(q) ||
      zone.notes.toLowerCase().includes(q);
    return (
      matchesCategory &&
      matchesCoverage &&
      matchesFemto &&
      matchesLog &&
      matchesQuery
    );
  });

  const totalSqMeters = filteredZones.reduce(
    (sum, z) => sum + (z.areaSqMeters || 0),
    0
  );
  const totalHectares = totalSqMeters / 10000;

  const baseMapOptions: Array<{ id: BaseMapOption; label: string }> = [
    { id: 'osm', label: 'OSM' },
    { id: 'esri', label: 'Esri Imagery' },
    { id: 'none', label: 'None' },
  ];

  return (
    <aside className="no-print flex h-full w-full sm:w-[340px] shrink-0 flex-col border-r border-slate-200 bg-white">
      {/* Map Layers Section */}
      <div className="border-b border-slate-200 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Layers className="h-4 w-4 text-teal-600" />
            <span>Map Layers</span>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateLayerSettings({ visible: !layerSettings.visible })
            }
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            title={layerSettings.visible ? 'Hide drone tiles' : 'Show drone tiles'}
          >
            {layerSettings.visible ? (
              <>
                <Eye className="h-3.5 w-3.5 text-teal-600" />
                <span>Drone On</span>
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                <span>Drone Off</span>
              </>
            )}
          </button>
        </div>

        <div className="space-y-2.5">

          {/* TMS Checkbox & Opacity Slider */}
          <div className="flex items-center justify-between pt-0.5">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={layerSettings.tms}
                onChange={(e) =>
                  onUpdateLayerSettings({ tms: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
              />
              <span>TMS Tile Scheme</span>
            </label>
            <span className="text-xs font-medium text-slate-700 font-mono-tabular">
              Opacity {layerSettings.opacity}%
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={layerSettings.opacity}
            aria-label="Drone layer opacity"
            onChange={(e) =>
              onUpdateLayerSettings({ opacity: Number(e.target.value) })
            }
            className="gis-slider h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200"
          />

          {/* Base Map Toggle */}
          <div className="pt-1">
            <span className="mb-1.5 block text-xs font-medium text-slate-700">
              Base Map
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
              {baseMapOptions.map((opt) => {
                const active = layerSettings.baseMap === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayerSettings({ baseMap: opt.id })}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Zones & Markers Directory */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="border-b border-slate-100 px-4 pt-3.5 pb-2.5">
          <div className="mb-2 flex items-baseline justify-between">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Mapped Areas
              </h2>
              {isSignedIn && (
                <span
                  className="inline-flex items-center gap-1 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700"
                  title="Shared across signed-in collaborators"
                >
                  <Users className="h-2.5 w-2.5" />
                  <span>Shared</span>
                </span>
              )}
            </div>
            <span className="text-xs text-slate-500 font-mono-tabular">
              {filteredZones.length} {filteredZones.length === 1 ? 'item' : 'items'}
            </span>
          </div>

          {authReady && !isSignedIn && (
            <div className="mb-2.5 rounded-md border border-teal-200 bg-teal-50/70 p-2.5">
              <p className="text-[11px] leading-relaxed text-slate-700">
                Sign in with Google to load and collaboratively edit shared Mapped Areas across the site.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                disabled={authBusy}
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60 transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{authBusy ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
            </div>
          )}

          {isSignedIn && unsyncedLocalCount > 0 && (
            <div className="mb-2.5 rounded-md border border-amber-200 bg-amber-50 p-2.5">
              <p className="text-[11px] leading-relaxed text-amber-900">
                {unsyncedLocalCount} local {unsyncedLocalCount === 1 ? 'area' : 'areas'} saved on this browser {unsyncedLocalCount === 1 ? 'is' : 'are'} not on the shared map yet.
              </p>
              <button
                type="button"
                onClick={onSyncLocalZones}
                disabled={isSyncingLocal}
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60 transition-colors"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>
                  {isSyncingLocal
                    ? 'Uploading...'
                    : `Upload ${unsyncedLocalCount} to Shared Map`}
                </span>
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search labels, wards, coverage..."
                className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pr-2.5 pl-8 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by Ward or Category"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="all">All Wards</option>
                {uniqueCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <select
                value={coverageFilter}
                onChange={(e) => setCoverageFilter(e.target.value)}
                aria-label="Filter by Signal / Coverage"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="all">Coverage</option>
                {COVERAGE_OPTIONS.map((cov) => (
                  <option key={cov} value={cov}>
                    {cov}
                  </option>
                ))}
              </select>
              <select
                value={femtoStatusFilter}
                onChange={(e) => setFemtoStatusFilter(e.target.value)}
                aria-label="Filter by FEMTO Status"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="all">FEMTO Status</option>
                {FEMTO_STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
              <select
                value={coverageLogFilter}
                onChange={(e) => setCoverageLogFilter(e.target.value)}
                aria-label="Filter by Coverage Log"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                <option value="all">Coverage Log</option>
                {COVERAGE_LOG_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredZones.length > 0 && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-600 font-mono-tabular">
              <span>Total: {formatAreaHectares(totalHectares)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatAreaSqMeters(totalSqMeters)}</span>
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100">
          {filteredZones.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-xs font-medium text-slate-700">
                {zones.length === 0
                  ? 'No mapped areas yet'
                  : 'No areas match your filter'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {zones.length === 0
                  ? 'Use the polygon, rectangle, or marker tools on the top-left of the map to annotate Fuvahmulah.'
                  : 'Try clearing the search query or selecting All Wards.'}
              </p>
            </div>
          ) : (
            filteredZones.map((zone) => {
              const isSelected = zone.id === selectedZoneId;
              return (
                <button
                  key={zone.id}
                  type="button"
                  onClick={() => {
                    onSelectZone(zone.id);
                    onFocusZone(zone.id);
                  }}
                  className={`w-full px-4 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'bg-teal-50/70'
                      : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-[3px] border border-black/10"
                        style={{ backgroundColor: zone.color }}
                      />
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {zone.label || 'Unnamed Zone'}
                      </span>
                    </div>
                    {zone.shapeType === 'mobile_site' ? (
                      <Radio className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                    ) : zone.shapeType === 'marker' ? (
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    ) : (
                      <Square className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-4 text-[11px] text-slate-500 font-mono-tabular">
                    <span className="font-sans text-slate-600">
                      {zone.category}
                    </span>
                    {zone.coverage && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans font-medium text-slate-700">
                          {zone.coverage}
                        </span>
                      </>
                    )}
                    {zone.femtoStatus && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans font-medium text-teal-700">
                          {zone.femtoStatus}
                        </span>
                      </>
                    )}
                    {zone.coverageLog && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-sans font-medium ${
                            zone.coverageLog === 'Completed'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {zone.coverageLog}
                        </span>
                      </>
                    )}
                    {zone.shapeType === 'mobile_site' &&
                      zone.cells &&
                      zone.cells.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans font-medium text-blue-700">
                            {zone.cells.length}{' '}
                            {zone.cells.length === 1 ? 'cell' : 'cells'}
                          </span>
                        </>
                      )}
                    <span aria-hidden="true">·</span>
                    {zone.geometryType === 'Point' ? (
                      <span>
                        {zone.centroid.lat.toFixed(5)},{' '}
                        {zone.centroid.lng.toFixed(5)}
                      </span>
                    ) : (
                      <>
                        <span>{formatAreaHectares(zone.areaHectares)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatAreaSqMeters(zone.areaSqMeters)}</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Data & Export Footer */}
      <div className="border-t border-slate-200 bg-slate-50 p-3">
        <input
          ref={fileInputRef}
          type="file"
          accept=".geojson,.json,application/geo+json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportGeoJSON(file);
              e.target.value = '';
            }
          }}
        />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import GeoJSON</span>
          </button>
          <button
            type="button"
            onClick={onExportGeoJSON}
            disabled={zones.length === 0}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export GeoJSON</span>
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onEnterPrintMode}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print View</span>
          </button>
          <button
            type="button"
            onClick={onExportPdf}
            disabled={isExportingPdf}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-teal-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>{isExportingPdf ? 'Exporting...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
