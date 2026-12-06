import { useState } from 'react';
import { ArrowLeft, FileDown, Printer } from 'lucide-react';
import {
  COVERAGE_LOG_OPTIONS,
  FEMTO_STATUS_OPTIONS,
  FUVAHMULAH_CENTER,
  GisZoneFeature,
} from '../types/gis';
import { formatAreaHectares, formatAreaSqMeters } from '../utils/gisGeometry';
import {
  getUsedCellTypeLegend,
  PRIMARY_CELL_TYPE_COLORS,
} from '../utils/mobileCells';

interface CleanPrintOverlayProps {
  zones: GisZoneFeature[];
  isExportingPdf: boolean;
  onExportPdf: (title: string) => void;
  onExitPrintMode: () => void;
}

interface LegendSubGroup {
  category: string;
  color: string;
  count: number;
  mobileSites: number;
  markers: number;
  polygons: number;
  sqMeters: number;
}

interface LegendStatusGroup {
  status: string;
  count: number;
  subGroups: LegendSubGroup[];
}

export function CleanPrintOverlay({
  zones,
  isExportingPdf,
  onExportPdf,
  onExitPrintMode,
}: CleanPrintOverlayProps) {
  const [mapTitle, setMapTitle] = useState(
    'Fuvahmulah Low Coverage and FEMTO Status'
  );

  // Aggregate legend items categorized by FEMTO Status & Coverage Log, excluding unassigned
  const statusMap = new Map<
    string,
    { status: string; count: number; subs: Map<string, LegendSubGroup> }
  >();

  const addZoneToStatusGroup = (zone: GisZoneFeature, statusKey: string) => {
    let sGroup = statusMap.get(statusKey);
    if (!sGroup) {
      sGroup = {
        status: statusKey,
        count: 0,
        subs: new Map<string, LegendSubGroup>(),
      };
      statusMap.set(statusKey, sGroup);
    }
    sGroup.count += 1;

    const subKey = `${zone.category}::${zone.color.toLowerCase()}`;
    let sub = sGroup.subs.get(subKey);
    if (!sub) {
      sub = {
        category: zone.category,
        color: zone.color,
        count: 0,
        mobileSites: 0,
        markers: 0,
        polygons: 0,
        sqMeters: 0,
      };
      sGroup.subs.set(subKey, sub);
    }
    sub.count += 1;
    sub.sqMeters += zone.areaSqMeters || 0;
    if (zone.shapeType === 'mobile_site') sub.mobileSites += 1;
    else if (zone.geometryType === 'Point') sub.markers += 1;
    else sub.polygons += 1;
  };

  for (const zone of zones) {
    const femto = (zone.femtoStatus || '').trim();
    const log = (zone.coverageLog || '').trim();
    if (femto) addZoneToStatusGroup(zone, femto);
    if (log && log !== femto) addZoneToStatusGroup(zone, log);
  }

  const preferredOrder = [...FEMTO_STATUS_OPTIONS, ...COVERAGE_LOG_OPTIONS];

  const statusGroups: LegendStatusGroup[] = Array.from(statusMap.values())
    .sort((a, b) => {
      const idxA = preferredOrder.indexOf(a.status);
      const idxB = preferredOrder.indexOf(b.status);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.status.localeCompare(b.status);
    })
    .map((s) => ({
      status: s.status,
      count: s.count,
      subGroups: Array.from(s.subs.values()).sort(
        (a, b) => b.count - a.count || b.sqMeters - a.sqMeters
      ),
    }));

  const totalSqMeters = zones.reduce((acc, z) => acc + (z.areaSqMeters || 0), 0);

  const usedCells = getUsedCellTypeLegend(zones);
  const cellArrowLegend =
    usedCells.length > 0
      ? usedCells
      : zones.some((z) => z.shapeType === 'mobile_site')
        ? PRIMARY_CELL_TYPE_COLORS.map((entry) => ({ ...entry, count: 0 }))
        : [];

  return (
    <div className="pointer-events-none fixed inset-0 z-[1000] flex flex-col justify-between p-4 print:p-0">
      {/* Top Cartographic Title Bar + Non-Printing Action Controls */}
      <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white/95 px-4 py-3 shadow-md backdrop-blur-sm print:rounded-none print:border-x-0 print:border-t-0 print:shadow-none">
        <div className="min-w-0 flex-1">
          <input
            type="text"
            value={mapTitle}
            onChange={(e) => setMapTitle(e.target.value)}
            aria-label="Print map title"
            className="w-full max-w-lg border-b border-transparent bg-transparent text-base font-bold text-slate-900 focus:border-teal-600 focus:outline-none print:border-none"
          />
          <p className="mt-0.5 text-xs text-slate-600 font-mono-tabular">
            Fuvahmulah, Maldives ({FUVAHMULAH_CENTER.lat.toFixed(4)},{' '}
            {FUVAHMULAH_CENTER.lng.toFixed(4)}) ·{' '}
            {new Date().toLocaleDateString('en-US', {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            })}
          </p>
        </div>

        <div className="no-print flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExitPrintMode}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Editor</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Browser Print</span>
          </button>
          <button
            type="button"
            onClick={() => onExportPdf(mapTitle)}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>{isExportingPdf ? 'Generating PDF...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {/* Bottom Row: North Arrow + Cartographic Legend */}
      <div className="flex items-end justify-between gap-4">
        {/* Crisp North Arrow */}
        <div className="pointer-events-auto flex flex-col items-center rounded-lg border border-slate-300 bg-white/95 px-3 py-2.5 shadow-md backdrop-blur-sm">
          <svg
            width="24"
            height="32"
            viewBox="0 0 24 32"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="North arrow"
          >
            <path d="M12 2L19 22L12 18L5 22L12 2Z" fill="#0F172A" />
            <path d="M12 2L19 22L12 18V2Z" fill="#334155" />
          </svg>
          <span className="mt-1 text-[11px] font-bold tracking-wider text-slate-900">
            N
          </span>
        </div>

        {/* Map Legend */}
        <div className="pointer-events-auto w-full max-w-sm rounded-lg border border-slate-300 bg-white/95 p-4 shadow-md backdrop-blur-sm">
          <div className="mb-2.5 flex items-baseline justify-between border-b border-slate-200 pb-2">
            <div>
              <h3 className="text-xs font-bold tracking-wide text-slate-900 uppercase">
                Map Legend
              </h3>
              <p className="text-[11px] text-slate-500">
                FEMTO Status &amp; Coverage Log
              </p>
            </div>
            <span className="text-[11px] text-slate-600 font-mono-tabular">
              {zones.length} {zones.length === 1 ? 'Feature' : 'Features'}
            </span>
          </div>

          {statusGroups.length === 0 ? (
            <p className="text-xs text-slate-500">
              {zones.length === 0
                ? 'No labeled areas or markers have been placed on this map.'
                : 'No features with assigned FEMTO status.'}
            </p>
          ) : (
            <div className="max-h-60 space-y-2.5 overflow-y-auto pr-1">
              {statusGroups.map((statusGroup) => (
                <div key={statusGroup.status} className="space-y-1">
                  <div className="flex items-center justify-between rounded bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-800">
                    <span>
                      {statusGroup.status === 'Pending'
                        ? 'Coverage Log Pending'
                        : statusGroup.status === 'Completed'
                          ? 'Coverage Log Completed'
                          : statusGroup.status}
                    </span>
                    <span className="font-mono-tabular text-slate-600">
                      {statusGroup.count}
                    </span>
                  </div>
                  <div className="space-y-1 pl-1.5">
                    {statusGroup.subGroups.map((group) => {
                      const metricParts: string[] = [];
                      if (group.mobileSites > 0) {
                        metricParts.push(
                          `${group.mobileSites} ${group.mobileSites === 1 ? 'Site' : 'Sites'}`
                        );
                      }
                      if (group.markers > 0) {
                        metricParts.push(
                          `${group.markers} ${group.markers === 1 ? 'Marker' : 'Markers'}`
                        );
                      }
                      if (group.sqMeters > 0) {
                        metricParts.push(
                          formatAreaHectares(group.sqMeters / 10000)
                        );
                      } else if (group.polygons > 0) {
                        metricParts.push(
                          `${group.polygons} ${group.polygons === 1 ? 'Area' : 'Areas'}`
                        );
                      }

                      return (
                        <div
                          key={`${statusGroup.status}-${group.category}-${group.color}`}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-3 w-3 shrink-0 rounded-[2px] border border-black/20"
                              style={{ backgroundColor: group.color }}
                            />
                            <span className="truncate font-medium text-slate-900">
                              {group.category}
                            </span>
                            <span className="text-[11px] text-slate-500 font-mono-tabular">
                              ({group.count})
                            </span>
                          </div>
                          <div className="shrink-0 text-right text-[11px] text-slate-700 font-mono-tabular">
                            {metricParts.join(' · ') || 'Point'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {cellArrowLegend.length > 0 && (
            <div className="mt-2.5 border-t border-slate-200 pt-2">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Cell Type Arrows (All Mobile Sites)
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {cellArrowLegend.map((entry) => (
                  <div
                    key={entry.cellType}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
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
                      <span className="truncate font-medium text-slate-900">
                        {entry.cellType}
                      </span>
                    </div>
                    {entry.count > 0 && (
                      <span className="text-[10px] text-slate-500 font-mono-tabular">
                        ({entry.count})
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {totalSqMeters > 0 && (
            <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2 text-xs font-semibold text-slate-900 font-mono-tabular">
              <span className="font-sans">Total Surveyed Area</span>
              <span>
                {formatAreaHectares(totalSqMeters / 10000)} (
                {formatAreaSqMeters(totalSqMeters)})
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
