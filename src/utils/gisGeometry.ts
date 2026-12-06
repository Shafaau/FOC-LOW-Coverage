import area from '@turf/area';
import centroid from '@turf/centroid';
import { feature as turfFeature } from '@turf/helpers';
import {
  FUVAHMULAH_WARDS,
  GeoJsonFeatureCollection,
  GeoJsonGeometry,
  GisZoneDocument,
  GisZoneFeature,
  LatLngPoint,
  MobileSiteCell,
  ShapeType,
} from '../types/gis';

export function normalizeTileUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/\{zoom\}/gi, '{z}')
    .replace(/\{x\}/gi, '{x}')
    .replace(/\{y\}/gi, '{y}');
}

export function getWardColor(category: string): string {
  const match = FUVAHMULAH_WARDS.find(
    (w) => w.name.toLowerCase() === category.trim().toLowerCase()
  );
  return match ? match.color : '#4F46E5';
}

export function isOfficialWard(category: string): boolean {
  return FUVAHMULAH_WARDS.some(
    (w) => w.name.toLowerCase() === category.trim().toLowerCase()
  );
}

export function computeGeometryMetrics(geometry: GeoJsonGeometry): {
  areaSqMeters: number;
  areaHectares: number;
  centroid: LatLngPoint;
} {
  if (geometry.type === 'Point') {
    const [lng, lat] = geometry.coordinates;
    return {
      areaSqMeters: 0,
      areaHectares: 0,
      centroid: { lat, lng },
    };
  }

  try {
    const feat = turfFeature(geometry);
    const sqMeters = area(feat);
    const center = centroid(feat);
    const [lng, lat] = center.geometry.coordinates;

    return {
      areaSqMeters: Number.isFinite(sqMeters) ? sqMeters : 0,
      areaHectares: Number.isFinite(sqMeters) ? sqMeters / 10000 : 0,
      centroid: {
        lat: Number.isFinite(lat) ? lat : -0.2988,
        lng: Number.isFinite(lng) ? lng : 73.424,
      },
    };
  } catch {
    const ring =
      geometry.type === 'Polygon'
        ? geometry.coordinates[0] ?? []
        : geometry.coordinates[0]?.[0] ?? [];
    if (ring.length === 0) {
      return {
        areaSqMeters: 0,
        areaHectares: 0,
        centroid: { lat: -0.2988, lng: 73.424 },
      };
    }
    const sum = ring.reduce(
      (acc, pt) => ({ lng: acc.lng + pt[0], lat: acc.lat + pt[1] }),
      { lng: 0, lat: 0 }
    );
    return {
      areaSqMeters: 0,
      areaHectares: 0,
      centroid: {
        lat: sum.lat / ring.length,
        lng: sum.lng / ring.length,
      },
    };
  }
}

export function formatAreaSqMeters(sqMeters: number): string {
  if (sqMeters <= 0) return '0.0 m²';
  if (sqMeters < 100) {
    return `${sqMeters.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} m²`;
  }
  return `${sqMeters.toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} m²`;
}

export function formatAreaHectares(hectares: number): string {
  if (hectares <= 0) return '0.0000 ha';
  if (hectares < 1) {
    return `${hectares.toLocaleString('en-US', {
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    })} ha`;
  }
  return `${hectares.toLocaleString('en-US', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })} ha`;
}

export function toFirestoreDocument(zone: GisZoneFeature): GisZoneDocument {
  const { geometry: _geometry, ...doc } = zone;
  return {
    ...doc,
    geometryJson: JSON.stringify(zone.geometry),
  };
}

export function fromFirestoreDocument(doc: GisZoneDocument): GisZoneFeature | null {
  try {
    const parsed = JSON.parse(doc.geometryJson) as GeoJsonGeometry;
    if (!parsed || !parsed.type) return null;
    const rawCoverage = typeof doc.coverage === 'string' ? doc.coverage : '';
    const rawCoverageLog =
      typeof doc.coverageLog === 'string' ? doc.coverageLog : '';
    let femtoStatus =
      typeof doc.femtoStatus === 'string' ? doc.femtoStatus : '';
    let coverage = rawCoverage;
    let coverageLog = rawCoverageLog;

    if (
      !femtoStatus &&
      (coverageLog === '4G FEMTO' || coverageLog === '3G & 4G FEMTO')
    ) {
      femtoStatus = coverageLog;
      coverageLog = '';
    }
    if (
      !femtoStatus &&
      (coverage === '4G FEMTO' || coverage === '3G & 4G FEMTO')
    ) {
      femtoStatus = coverage;
      coverage = '';
    }

    return {
      ...doc,
      coverage,
      femtoStatus,
      coverageLog,
      cells: Array.isArray(doc.cells) ? doc.cells : [],
      geometry: parsed,
    };
  } catch {
    return null;
  }
}

export function zonesToGeoJSON(zones: GisZoneFeature[]): GeoJsonFeatureCollection {
  return {
    type: 'FeatureCollection',
    name: 'Fuvahmulah_GIS_Zones',
    features: zones.map((zone) => ({
      type: 'Feature',
      id: zone.id,
      geometry: zone.geometry,
      properties: {
        id: zone.id,
        label: zone.label,
        category: zone.category,
        isCustomCategory: zone.isCustomCategory,
        coverage: zone.coverage || '',
        femtoStatus: zone.femtoStatus || '',
        coverageLog: zone.coverageLog || '',
        ...(zone.cells && zone.cells.length > 0 ? { cells: zone.cells } : {}),
        color: zone.color,
        notes: zone.notes,
        shapeType: zone.shapeType,
        areaSqMeters: zone.areaSqMeters,
        areaHectares: zone.areaHectares,
        centroid: zone.centroid,
        createdAt: zone.createdAt,
        updatedAt: zone.updatedAt,
      },
    })),
  };
}

export function parseGeoJSONToZones(input: unknown): {
  zones: GisZoneFeature[];
  skipped: number;
} {
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid JSON structure.');
  }

  const obj = input as Record<string, unknown>;
  let rawFeatures: unknown[] = [];

  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    rawFeatures = obj.features;
  } else if (obj.type === 'Feature' && obj.geometry) {
    rawFeatures = [obj];
  } else {
    throw new Error('GeoJSON must be a FeatureCollection or Feature.');
  }

  const zones: GisZoneFeature[] = [];
  let skipped = 0;

  for (const item of rawFeatures) {
    if (!item || typeof item !== 'object') {
      skipped++;
      continue;
    }
    const feat = item as Record<string, unknown>;
    const geom = feat.geometry as GeoJsonGeometry | undefined;
    if (
      !geom ||
      (geom.type !== 'Point' &&
        geom.type !== 'Polygon' &&
        geom.type !== 'MultiPolygon')
    ) {
      skipped++;
      continue;
    }

    const props = (feat.properties && typeof feat.properties === 'object'
      ? feat.properties
      : {}) as Record<string, unknown>;

    const rawCategory =
      typeof props.category === 'string' && props.category.trim()
        ? props.category.trim()
        : typeof props.ward === 'string' && props.ward.trim()
          ? props.ward.trim()
          : 'Dhadimagu';

    const official = isOfficialWard(rawCategory);
    const color =
      typeof props.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(props.color)
        ? props.color
        : getWardColor(rawCategory);

    const shapeType: ShapeType =
      geom.type === 'Point'
        ? props.shapeType === 'mobile_site'
          ? 'mobile_site'
          : 'marker'
        : props.shapeType === 'rectangle'
          ? 'rectangle'
          : 'polygon';

    const metrics = computeGeometryMetrics(geom);
    const now = new Date().toISOString();
    const rawId =
      typeof props.id === 'string' && props.id.trim()
        ? props.id.trim()
        : typeof feat.id === 'string' && feat.id.trim()
          ? feat.id.trim()
          : '';
    const id = sanitizeZoneId(rawId);

    const label =
      typeof props.label === 'string' && props.label.trim()
        ? props.label.trim()
        : typeof props.name === 'string' && props.name.trim()
          ? props.name.trim()
          : shapeType === 'mobile_site'
            ? `Mobile Site ${zones.length + 1}`
            : shapeType === 'marker'
              ? `Point ${zones.length + 1}`
              : `Zone ${zones.length + 1}`;

    let importedCoverage =
      typeof props.coverage === 'string' ? props.coverage.trim() : '';
    let importedCoverageLog =
      typeof props.coverageLog === 'string' ? props.coverageLog.trim() : '';
    let importedFemtoStatus =
      typeof props.femtoStatus === 'string' ? props.femtoStatus.trim() : '';

    if (
      !importedFemtoStatus &&
      (importedCoverageLog === '4G FEMTO' ||
        importedCoverageLog === '3G & 4G FEMTO')
    ) {
      importedFemtoStatus = importedCoverageLog;
      importedCoverageLog = '';
    }
    if (
      !importedFemtoStatus &&
      (importedCoverage === '4G FEMTO' || importedCoverage === '3G & 4G FEMTO')
    ) {
      importedFemtoStatus = importedCoverage;
      importedCoverage = '';
    }

    const importedCells: MobileSiteCell[] = Array.isArray(props.cells)
      ? props.cells
          .slice(0, 16)
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
          .map((c, idx) => ({
            id:
              typeof c.id === 'string' && c.id.trim()
                ? c.id.trim().slice(0, 64)
                : `cell_${idx + 1}`,
            cellType:
              typeof c.cellType === 'string' && c.cellType.trim()
                ? c.cellType.trim().slice(0, 40)
                : '4G',
            azimuth:
              typeof c.azimuth === 'number' && Number.isFinite(c.azimuth)
                ? ((Math.round(c.azimuth * 10) / 10) % 360 + 360) % 360
                : 0,
          }))
      : [];

    zones.push({
      id,
      label,
      category: rawCategory,
      isCustomCategory:
        typeof props.isCustomCategory === 'boolean'
          ? props.isCustomCategory
          : !official,
      coverage: importedCoverage,
      femtoStatus: importedFemtoStatus,
      coverageLog: importedCoverageLog,
      cells: importedCells,
      color,
      notes: typeof props.notes === 'string' ? props.notes : '',
      shapeType,
      geometryType: geom.type,
      geometryJson: JSON.stringify(geom),
      geometry: geom,
      centroid: metrics.centroid,
      areaSqMeters: metrics.areaSqMeters,
      areaHectares: metrics.areaHectares,
      createdAt: typeof props.createdAt === 'string' ? props.createdAt : now,
      updatedAt: typeof props.updatedAt === 'string' ? props.updatedAt : now,
    });
  }

  return { zones, skipped };
}

export function generateZoneId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `zone_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function sanitizeZoneId(rawId: string): string {
  const cleaned = rawId.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 128);
  if (cleaned && /^[a-zA-Z0-9_-]{1,128}$/.test(cleaned)) {
    return cleaned;
  }
  return generateZoneId();
}
