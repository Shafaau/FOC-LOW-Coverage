import { GisZoneFeature, MobileSiteCell } from '../types/gis';

export interface CellTypeColorEntry {
  cellType: string;
  color: string;
}

export const PRIMARY_CELL_TYPE_COLORS: readonly CellTypeColorEntry[] = [
  { cellType: '2G & 3G', color: '#EA580C' },
  { cellType: '4G', color: '#2563EB' },
  { cellType: '2G 3G & 4G', color: '#059669' },
  { cellType: '5G', color: '#DC2626' },
  { cellType: '2G 3G 4G & 5G', color: '#7C3AED' },
];

export const ALL_CELL_TYPE_COLORS: readonly CellTypeColorEntry[] = [
  ...PRIMARY_CELL_TYPE_COLORS,
  { cellType: '2G', color: '#CA8A04' },
  { cellType: '3G', color: '#0891B2' },
  { cellType: '3G & 4G', color: '#4F46E5' },
  { cellType: '4G & 5G', color: '#DB2777' },
];

function extractTechSignature(cellType: string): string {
  const upper = cellType.toUpperCase();
  const techs: string[] = [];
  if (upper.includes('2G')) techs.push('2G');
  if (upper.includes('3G')) techs.push('3G');
  if (upper.includes('4G')) techs.push('4G');
  if (upper.includes('5G')) techs.push('5G');
  if (techs.length > 0) {
    return techs.join('+');
  }
  return upper.replace(/[,&\s]+/g, ' ').trim();
}

export function getCellTypeColor(cellType: string): string {
  switch (extractTechSignature(cellType)) {
    case '2G':
      return '#CA8A04'; // Gold
    case '3G':
      return '#0891B2'; // Cyan
    case '2G+3G':
      return '#EA580C'; // Vivid Orange
    case '4G':
      return '#2563EB'; // Royal Blue
    case '3G+4G':
      return '#4F46E5'; // Indigo
    case '2G+3G+4G':
      return '#059669'; // Emerald Green
    case '5G':
      return '#DC2626'; // Crimson Red
    case '4G+5G':
      return '#DB2777'; // Magenta
    case '2G+3G+4G+5G':
      return '#7C3AED'; // Vivid Purple
    case '3G+4G+5G':
      return '#0F766E'; // Deep Teal
    case '2G+4G':
      return '#65A30D'; // Lime Green
    case '2G+5G':
      return '#B45309'; // Burnt Amber
    case '3G+5G':
      return '#9333EA'; // Orchid
    default:
      return '#334155'; // Slate
  }
}

export function getShortCellLabel(cellType: string): string {
  switch (extractTechSignature(cellType)) {
    case '2G+3G':
      return '2G/3G';
    case '2G+3G+4G':
      return '2/3/4G';
    case '3G+4G':
      return '3G/4G';
    case '4G+5G':
      return '4G/5G';
    case '2G+3G+4G+5G':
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
      const sig = extractTechSignature(label);
      const key = `${sig}::${color}`;
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { cellType: label, color, count: 1 });
      }
    }
  }

  const order = ALL_CELL_TYPE_COLORS.map((c) => extractTechSignature(c.cellType));
  return Array.from(counts.values()).sort((a, b) => {
    const idxA = order.indexOf(extractTechSignature(a.cellType));
    const idxB = order.indexOf(extractTechSignature(b.cellType));
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.cellType.localeCompare(b.cellType);
  });
}
