import { MobileSiteCell } from '../types/gis';

export function getCellTypeColor(cellType: string): string {
  switch (cellType.trim()) {
    case '2G':
      return '#D97706';
    case '3G':
      return '#7C3AED';
    case '2G & 3G':
      return '#EA580C';
    case '4G':
      return '#2563EB';
    case '2G 3G & 4G':
      return '#0D9488';
    case '5G':
      return '#DC2626';
    case '3G & 4G':
      return '#0284C7';
    case '4G & 5G':
      return '#DB2777';
    case '2G 3G 4G & 5G':
      return '#059669';
    default:
      return '#4F46E5';
  }
}

export function getShortCellLabel(cellType: string): string {
  switch (cellType.trim()) {
    case '2G & 3G':
      return '2G/3G';
    case '2G 3G & 4G':
      return '2/3/4G';
    case '3G & 4G':
      return '3G/4G';
    case '4G & 5G':
      return '4G/5G';
    case '2G 3G 4G & 5G':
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
