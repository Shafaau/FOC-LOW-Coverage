import { useEffect, useRef, useState } from 'react';
import { Compass, Crosshair, Plus, Trash2, X } from 'lucide-react';
import {
  COVERAGE_LOG_OPTIONS,
  COVERAGE_OPTIONS,
  CUSTOM_COLOR_SWATCHES,
  FEMTO_STATUS_OPTIONS,
  FUVAHMULAH_WARDS,
  GisZoneFeature,
  MOBILE_SITE_CELL_TYPES,
  MobileSiteCell,
} from '../types/gis';
import {
  formatAreaHectares,
  formatAreaSqMeters,
  getWardColor,
  isOfficialWard,
} from '../utils/gisGeometry';
import {
  formatCompassDirection,
  getCellTypeColor,
  PRIMARY_CELL_TYPE_COLORS,
} from '../utils/mobileCells';

interface ZoneInspectorProps {
  zone: GisZoneFeature;
  autoFocusLabel?: boolean;
  onUpdateZone: (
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
        | 'cells'
        | 'shapeType'
        | 'color'
        | 'notes'
      >
    >
  ) => void;
  onDeleteZone: (zoneId: string) => void;
  onFocusZone: (zoneId: string) => void;
  onClose: () => void;
}

function AzimuthNumberInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (nextAzimuth: number) => void;
}) {
  const [draft, setDraft] = useState(() => String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const commit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setDraft(String(value));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const wrapped = ((Math.round(parsed * 10) / 10) % 360 + 360) % 360;
    onChange(wrapped);
    setDraft(String(wrapped));
  };

  return (
    <input
      type="number"
      min={0}
      max={359}
      step={1}
      value={draft}
      aria-label="Cell azimuth degrees"
      onFocus={(e) => {
        setFocused(true);
        e.target.select();
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() !== '') {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            const wrapped = ((Math.round(parsed * 10) / 10) % 360 + 360) % 360;
            onChange(wrapped);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        commit(draft);
      }}
      placeholder="0"
      className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 font-mono-tabular focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
    />
  );
}

export function ZoneInspector({
  zone,
  autoFocusLabel,
  onUpdateZone,
  onDeleteZone,
  onFocusZone,
  onClose,
}: ZoneInspectorProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setConfirmDelete(false);
    if (autoFocusLabel && labelInputRef.current) {
      labelInputRef.current.focus();
      labelInputRef.current.select();
    }
  }, [zone.id, autoFocusLabel]);

  const selectValue =
    !zone.isCustomCategory && isOfficialWard(zone.category)
      ? zone.category
      : '__custom__';

  const handleCategorySelect = (value: string) => {
    if (value === '__custom__') {
      onUpdateZone(zone.id, {
        isCustomCategory: true,
        category:
          isOfficialWard(zone.category) || !zone.category.trim()
            ? 'Custom Zone'
            : zone.category,
      });
    } else {
      onUpdateZone(zone.id, {
        isCustomCategory: false,
        category: value,
        color: getWardColor(value),
      });
    }
  };

  const shapeLabel =
    zone.shapeType === 'mobile_site'
      ? 'Mobile Site'
      : zone.shapeType === 'marker'
        ? 'Point Marker'
        : zone.shapeType === 'rectangle'
          ? 'Rectangle Zone'
          : 'Polygon Zone';

  const isPointFeature = zone.geometryType === 'Point';

  return (
    <aside className="no-print flex h-full w-full sm:w-[350px] shrink-0 flex-col border-l border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-slate-500">{shapeLabel}</p>
          <h2 className="truncate text-sm font-semibold text-slate-900">
            {zone.label || 'Unnamed Zone'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {isPointFeature && (
          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-700">
              Marker Type
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => onUpdateZone(zone.id, { shapeType: 'marker' })}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  zone.shapeType === 'marker'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Point Marker
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateZone(zone.id, { shapeType: 'mobile_site' })
                }
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  zone.shapeType === 'mobile_site'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mobile Site
              </button>
            </div>
          </div>
        )}

        {zone.shapeType === 'mobile_site' && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-teal-600" />
                <span className="text-xs font-semibold text-slate-900">
                  Cells &amp; Azimuth Arrows
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const existingCells = zone.cells ?? [];
                  if (existingCells.length >= 16) return;
                  const lastAzimuth =
                    existingCells.length > 0
                      ? existingCells[existingCells.length - 1].azimuth
                      : -120;
                  const nextAzimuth = ((lastAzimuth + 120) % 360 + 360) % 360;
                  const nextCell: MobileSiteCell = {
                    id: `cell_${Date.now()}_${existingCells.length + 1}`,
                    cellType: '4G',
                    azimuth: nextAzimuth,
                  };
                  onUpdateZone(zone.id, {
                    cells: [...existingCells, nextCell],
                  });
                }}
                disabled={(zone.cells?.length ?? 0) >= 16}
                className="inline-flex items-center gap-1 rounded-md bg-teal-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50 transition-colors"
              >
                <Plus className="h-3 w-3" />
                <span>Add Cell</span>
              </button>
            </div>

            {(!zone.cells || zone.cells.length === 0) ? (
              <p className="text-[11px] leading-relaxed text-slate-500">
                Add a cell (2G, 3G, 4G, 5G) and enter an azimuth (0°–359°) to draw a directional arrow from this Mobile Site.
              </p>
            ) : (
              <div className="space-y-2">
                {zone.cells.map((cell, index) => {
                  const cellColor = getCellTypeColor(cell.cellType);
                  const compass = formatCompassDirection(cell.azimuth);
                  return (
                    <div
                      key={cell.id}
                      className="rounded-md border border-slate-200 bg-white p-2 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/10"
                            style={{ backgroundColor: cellColor }}
                          />
                          <select
                            value={cell.cellType}
                            aria-label={`Cell ${index + 1} type`}
                            onChange={(e) => {
                              const next = (zone.cells ?? []).map((item) =>
                                item.id === cell.id
                                  ? { ...item, cellType: e.target.value }
                                  : item
                              );
                              onUpdateZone(zone.id, { cells: next });
                            }}
                            className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
                          >
                            {MOBILE_SITE_CELL_TYPES.map((typeOption) => (
                              <option key={typeOption} value={typeOption}>
                                {typeOption}
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            const next = (zone.cells ?? []).filter(
                              (item) => item.id !== cell.id
                            );
                            onUpdateZone(zone.id, { cells: next });
                          }}
                          aria-label={`Remove cell ${index + 1}`}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-medium text-slate-600">
                            Azimuth
                          </span>
                          <AzimuthNumberInput
                            value={cell.azimuth}
                            onChange={(nextAzimuth) => {
                              const next = (zone.cells ?? []).map((item) =>
                                item.id === cell.id
                                  ? { ...item, azimuth: nextAzimuth }
                                  : item
                              );
                              onUpdateZone(zone.id, { cells: next });
                            }}
                          />
                          <span className="text-xs font-medium text-slate-500">
                            °
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono-tabular">
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 16 16"
                            className="shrink-0"
                            aria-hidden="true"
                          >
                            <circle
                              cx="8"
                              cy="8"
                              r="6.5"
                              fill="#F8FAFC"
                              stroke="#CBD5E1"
                              strokeWidth="1"
                            />
                            <g transform={`rotate(${cell.azimuth} 8 8)`}>
                              <line
                                x1="8"
                                y1="11"
                                x2="8"
                                y2="3.5"
                                stroke={cellColor}
                                strokeWidth="1.6"
                                strokeLinecap="round"
                              />
                              <polygon
                                points="8,2 5.6,5.6 10.4,5.6"
                                fill={cellColor}
                              />
                            </g>
                          </svg>
                          <span className="font-semibold text-slate-700">
                            {compass}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="rounded border border-slate-200 bg-white px-2 py-1.5">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Arrow Color Key (All Mobile Sites)
                  </p>
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                    {PRIMARY_CELL_TYPE_COLORS.map((entry) => (
                      <div
                        key={entry.cellType}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-700"
                      >
                        <span
                          className="inline-block h-2 w-3 rounded-xs"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span>{entry.cellType}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">
                  0° North · 90° East · 180° South · 270° West
                </p>
              </div>
            )}
          </div>
        )}

        {/* Area / Zone Label */}
        <div>
          <label
            htmlFor="zone-label-input"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            Area / Zone Label
          </label>
          <input
            ref={labelInputRef}
            id="zone-label-input"
            type="text"
            value={zone.label}
            onChange={(e) => onUpdateZone(zone.id, { label: e.target.value })}
            placeholder="e.g. Dhadimagu Kilhi North"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Shown in the sidebar list, hover tooltip, and PDF schedule.
          </p>
        </div>

        {/* Category / Ward */}
        <div>
          <label
            htmlFor="zone-ward-select"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            Category / Ward
          </label>
          <select
            id="zone-ward-select"
            value={selectValue}
            onChange={(e) => handleCategorySelect(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
          >
            <optgroup label="Fuvahmulah Wards">
              {FUVAHMULAH_WARDS.map((ward) => (
                <option key={ward.name} value={ward.name}>
                  {ward.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Custom">
              <option value="__custom__">Custom Category...</option>
            </optgroup>
          </select>

          {selectValue === '__custom__' && (
            <div className="mt-2">
              <label
                htmlFor="custom-category-name"
                className="mb-1 block text-xs font-medium text-slate-600"
              >
                Custom Category Name
              </label>
              <input
                id="custom-category-name"
                type="text"
                value={zone.category}
                onChange={(e) =>
                  onUpdateZone(zone.id, {
                    category: e.target.value,
                    isCustomCategory: true,
                  })
                }
                placeholder="e.g. Wetland Reserve, Harbor, Roadway"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
              />
            </div>
          )}
        </div>

        {/* Signal / Coverage Type */}
        <div>
          <label
            htmlFor="zone-coverage-select"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            Signal / Coverage
          </label>
          <select
            id="zone-coverage-select"
            value={zone.coverage || ''}
            onChange={(e) =>
              onUpdateZone(zone.id, { coverage: e.target.value })
            }
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
          >
            <option value="">None / Unassigned</option>
            {COVERAGE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>

        {/* FEMTO Status */}
        <div>
          <label
            htmlFor="zone-femto-status-select"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            FEMTO Status
          </label>
          <select
            id="zone-femto-status-select"
            value={zone.femtoStatus || ''}
            onChange={(e) =>
              onUpdateZone(zone.id, { femtoStatus: e.target.value })
            }
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
          >
            <option value="">None / Unassigned</option>
            {FEMTO_STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>

        {/* Coverage Log */}
        <div>
          <label
            htmlFor="zone-coverage-log-select"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            Coverage Log
          </label>
          <select
            id="zone-coverage-log-select"
            value={zone.coverageLog || ''}
            onChange={(e) =>
              onUpdateZone(zone.id, { coverageLog: e.target.value })
            }
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
          >
            <option value="">None / Unassigned</option>
            {COVERAGE_LOG_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>

        {/* Color Picker */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label
              htmlFor="zone-color-picker"
              className="text-xs font-medium text-slate-700"
            >
              Feature Color
            </label>
            <span className="text-xs text-slate-500 font-mono-tabular">
              {zone.color.toUpperCase()}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="zone-color-picker"
              type="color"
              value={zone.color}
              onChange={(e) => onUpdateZone(zone.id, { color: e.target.value })}
              className="h-8 w-10 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
            />
            <div className="flex flex-wrap gap-1.5">
              {CUSTOM_COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => onUpdateZone(zone.id, { color: swatch })}
                  aria-label={`Select color ${swatch}`}
                  className={`h-6 w-6 rounded border transition-transform hover:scale-105 ${
                    zone.color.toLowerCase() === swatch.toLowerCase()
                      ? 'border-slate-900 ring-1 ring-slate-900'
                      : 'border-black/15'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Notes / Description */}
        <div>
          <label
            htmlFor="zone-notes"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            Notes / Description
          </label>
          <textarea
            id="zone-notes"
            rows={4}
            value={zone.notes}
            onChange={(e) => onUpdateZone(zone.id, { notes: e.target.value })}
            placeholder="Add parcel numbers, land use notes, elevation, or field survey details..."
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600"
          />
        </div>

        {/* Spatial Measurements & Firestore Record Metadata */}
        <div className="border-t border-slate-200 pt-3.5">
          <h3 className="mb-2 text-xs font-semibold text-slate-900">
            Spatial Measurements
          </h3>
          <dl className="space-y-1.5 text-xs">
            {!isPointFeature && (
              <>
                <div className="flex items-center justify-between py-0.5">
                  <dt className="text-slate-500">Area (m²)</dt>
                  <dd className="font-medium text-slate-900 font-mono-tabular">
                    {formatAreaSqMeters(zone.areaSqMeters)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-0.5">
                  <dt className="text-slate-500">Area (Hectares)</dt>
                  <dd className="font-medium text-slate-900 font-mono-tabular">
                    {formatAreaHectares(zone.areaHectares)}
                  </dd>
                </div>
              </>
            )}
            <div className="flex items-center justify-between py-0.5">
              <dt className="text-slate-500">
                {isPointFeature ? 'Coordinates' : 'Centroid'}
              </dt>
              <dd className="font-medium text-slate-900 font-mono-tabular">
                {zone.centroid.lat.toFixed(6)}, {zone.centroid.lng.toFixed(6)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-0.5">
              <dt className="text-slate-500">Document ID</dt>
              <dd className="max-w-[165px] truncate text-slate-600 font-mono-tabular">
                {zone.id}
              </dd>
            </div>
            <div className="flex items-center justify-between py-0.5">
              <dt className="text-slate-500">Updated</dt>
              <dd className="text-slate-600 font-mono-tabular">
                {new Date(zone.updatedAt).toLocaleString()}
              </dd>
            </div>
            {zone.updatedByName && (
              <div className="flex items-center justify-between py-0.5">
                <dt className="text-slate-500">Edited by</dt>
                <dd className="max-w-[165px] truncate text-slate-600">
                  {zone.updatedByName}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 p-3">
        <button
          type="button"
          onClick={() => onFocusZone(zone.id)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span>Zoom to Feature</span>
        </button>

        {confirmDelete ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onDeleteZone(zone.id)}
              className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              Delete
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        )}
      </div>
    </aside>
  );
}
