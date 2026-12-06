import { GisZoneFeature, MobileSiteCell } from '../types/gis';

export interface CellTypeColorEntry {
  cellType: string;
  color: string;
}

export const PRIMARY_CELL_TYPE_COLORS: readonly CellTypeColorEntry[] = [
  { cellType: '2G & 3G', color: '#EA580C' },
  { cellType: '4G', color: '#2563EB' },
  { cellType: '2G 3G & 4G', color: '#0D9488' },
  { cellType: '5G', color: '#DC2626' },
];

export const ALL_CELL_TYPE_COLORS: readonly CellTypeColorEntry[] = [
  ...PRIMARY_CELL_TYPE_COLORS,
  { cellType: '2G', color: '#D97706' },
  { cellType: '3G', color: '#7C3AED' },
  { cellType: '3G & 4G', color: '#0284C7' },
  { cellType: '4G & 5G', color: '#DB2777' },
  { cellType: '2G 3G 4G & 5G', color: '#059669' },
];

function normalizeCellTypeKey(cellType: string): string {
  return cellType
    .trim()
    .toUpperCase()
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ');
}

export function getCellTypeColor(cellType: string): string {
  switch (normalizeCellTypeKey(cellType)) {
    case '2G':
      return '#D97706';
    case '3G':
      return '#7C3AED';
    case '2G & 3G':
      return '#EA580C';
    case '4G':
      return '#2563EB';
    case '2G 3G & 4G':
    case '2G & 3G & 4G':
      return '#0D9488';
    case '5G':
      return '#DC2626';
    case '3G & 4G':
      return '#0284C7';
    case '4G & 5G':
      return '#DB2777';
    case '2G 3G 4G & 5G':
    case '2G & 3G & 4G & 5G':
      return '#059669';
    default:
      return '#4F46E5';
  }
}

export function getShortCellLabel(cellType: string): string {
  switch (normalizeCellTypeKey(cellType)) {
    case '2G & 3G':
      return '2G/3G';
    case '2G 3G & 4G':
    case '2G & 3G & 4G':
      return '2/3/4G';
    case '3G & 4G':
      return '3G/4G';
    case '4G & 5G':
      return '4G/5G';
    case '2G 3G 4G & 5G':
    case '2G & 3G & 4G & 5G':
      return '2-5G';
    default:
      return cellType.trim();
  }
}

export function formatCompassDirection(azimuth: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const normalized = ((azimuth % 360) + 360) % 360;
  const idx = Math.round(normalized / 45) % 8;
  return dirs[idx];
}

export function formatAzimuthDisplay(azimuth: number): string {
  const normalized = ((azimuth % 360) + 360) % 360;
  return Number.isInteger(normalized)
    ? `${normalized}°`
    : `${normalized.toFixed(1)}°`;
}

export function formatCellsSummary(cells?: MobileSiteCell[]): string {
  if (!cells || cells.length === 0) return '';
  return cells
    .map((c) => `${c.cellType} (${formatAzimuthDisplay(c.azimuth)})`)
    .join(', ');
}

export function getUsedCellTypeLegend(
  zones: GisZoneFeature[]
): Array<{ cellType: string; color: string; count: number }> {
  const counts = new Map<string, { cellType: string; color: string; count: number }>();

  for (const zone of zones) {
    if (zone.shapeType !== 'mobile_site' || !zone.cells) continue;
    for (const cell of zone.cells) {
      const label = cell.cellType.trim();
      if (!label) continue;
      const color = getCellTypeColor(label);
      const key = `${normalizeCellTypeKey(label)}::${color}`;
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { cellType: label, color, count: 1 });
      }
    }
  }

  const order = ALL_CELL_TYPE_COLORS.map((c) => normalizeCellTypeKey(c.cellType));
  return Array.from(counts.values()).sort((a, b) => {
    const idxA = order.indexOf(normalizeCellTypeKey(a.cellType));
    const idxB = order.indexOf(normalizeCellTypeKey(b.cellType));
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.cellType.localeCompare(b.cellType);
  });
}
