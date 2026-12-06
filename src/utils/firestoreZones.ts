import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  GeoJsonGeometry,
  GisZoneFeature,
  LatLngPoint,
  MobileSiteCell,
  ShapeType,
} from '../types/gis';
import { sanitizeZoneId } from './gisGeometry';

export const ZONES_COLLECTION = 'zones';
const SHARED_ZONES_LIMIT = 500;

interface FirestoreRing {
  polygonIndex: number;
  points: LatLngPoint[];
}

interface FirestoreZoneDoc {
  id: string;
  label: string;
  category: string;
  isCustomCategory: boolean;
  coverage: string;
  femtoStatus: string;
  coverageLog: string;
  cells?: MobileSiteCell[];
  color: string;
  notes: string;
  shapeType: ShapeType;
  geometryType: GeoJsonGeometry['type'];
  point?: LatLngPoint;
  rings?: FirestoreRing[];
  centroid: LatLngPoint;
  areaSqMeters: number;
  areaHectares: number;
  visibility: 'shared';
  createdByUid: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

function clampLat(lat: number): number {
  if (!Number.isFinite(lat)) return -0.2988;
  return Math.min(90, Math.max(-90, lat));
}

function clampLng(lng: number): number {
  if (!Number.isFinite(lng)) return 73.424;
  return Math.min(180, Math.max(-180, lng));
}

function sanitizeLatLng(pt: LatLngPoint): LatLngPoint {
  return {
    lat: clampLat(pt.lat),
    lng: clampLng(pt.lng),
  };
}

function sanitizeColor(color: string): string {
  return /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#0D9488';
}

function sanitizeCategory(category: string): string {
  const trimmed = category.trim().slice(0, 80);
  return trimmed.length > 0 ? trimmed : 'Custom Zone';
}

function sanitizeUpdatedByName(user: User): string {
  const name = (user.displayName || 'Field User').trim();
  return name.slice(0, 120);
}

function normalizeAzimuth(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 10) / 10;
  const wrapped = ((rounded % 360) + 360) % 360;
  return wrapped;
}

function sanitizeCells(raw: unknown): MobileSiteCell[] {
  if (!Array.isArray(raw)) return [];
  const result: MobileSiteCell[] = [];
  for (const item of raw) {
    if (result.length >= 16) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<MobileSiteCell>;
    const cellType =
      typeof obj.cellType === 'string' && obj.cellType.trim()
        ? obj.cellType.trim().slice(0, 40)
        : '4G';
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `cell_${result.length + 1}`;
    const azimuth =
      typeof obj.azimuth === 'number' ? normalizeAzimuth(obj.azimuth) : 0;
    result.push({ id, cellType, azimuth });
  }
  return result;
}

function geometryToFirestoreFields(geometry: GeoJsonGeometry): {
  point?: LatLngPoint;
  rings?: FirestoreRing[];
} {
  if (geometry.type === 'Point') {
    const [lng, lat] = geometry.coordinates;
    return {
      point: sanitizeLatLng({ lat, lng }),
    };
  }

  if (geometry.type === 'Polygon') {
    const rings: FirestoreRing[] = geometry.coordinates
      .slice(0, 50)
      .filter((ring) => Array.isArray(ring) && ring.length >= 3)
      .map((ring) => ({
        polygonIndex: 0,
        points: ring
          .slice(0, 5000)
          .map(([lng, lat]) => sanitizeLatLng({ lat, lng })),
      }));
    return { rings };
  }

  const rings: FirestoreRing[] = [];
  geometry.coordinates.slice(0, 21).forEach((polygon, polygonIndex) => {
    polygon.forEach((ring) => {
      if (rings.length < 50 && Array.isArray(ring) && ring.length >= 3) {
        rings.push({
          polygonIndex,
          points: ring
            .slice(0, 5000)
            .map(([lng, lat]) => sanitizeLatLng({ lat, lng })),
        });
      }
    });
  });
  return { rings };
}

function firestoreFieldsToGeometry(
  geometryType: GeoJsonGeometry['type'],
  point?: LatLngPoint,
  rings?: FirestoreRing[]
): GeoJsonGeometry | null {
  if (
    geometryType === 'Point' &&
    point &&
    typeof point.lat === 'number' &&
    typeof point.lng === 'number'
  ) {
    return {
      type: 'Point',
      coordinates: [point.lng, point.lat],
    };
  }

  if (
    geometryType === 'Polygon' &&
    Array.isArray(rings) &&
    rings.length > 0
  ) {
    return {
      type: 'Polygon',
      coordinates: rings.map((ring) =>
        ring.points.map((pt) => [pt.lng, pt.lat])
      ),
    };
  }

  if (
    geometryType === 'MultiPolygon' &&
    Array.isArray(rings) &&
    rings.length > 0
  ) {
    const polygonsMap = new Map<number, number[][][]>();
    for (const ring of rings) {
      const idx = typeof ring.polygonIndex === 'number' ? ring.polygonIndex : 0;
      const group = polygonsMap.get(idx) ?? [];
      group.push(ring.points.map((pt) => [pt.lng, pt.lat]));
      polygonsMap.set(idx, group);
    }
    return {
      type: 'MultiPolygon',
      coordinates: Array.from(polygonsMap.values()),
    };
  }

  return null;
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}

function docToZoneFeature(
  docId: string,
  data: Partial<FirestoreZoneDoc>
): GisZoneFeature | null {
  if (!data.geometryType) return null;
  const geometry = firestoreFieldsToGeometry(
    data.geometryType,
    data.point,
    data.rings
  );
  if (!geometry) return null;

  const centroid =
    data.centroid &&
    typeof data.centroid.lat === 'number' &&
    typeof data.centroid.lng === 'number'
      ? data.centroid
      : { lat: -0.2988, lng: 73.424 };

  return {
    id: data.id || docId,
    label: typeof data.label === 'string' ? data.label : '',
    category: typeof data.category === 'string' ? data.category : 'Dhadimagu',
    isCustomCategory: Boolean(data.isCustomCategory),
    coverage: typeof data.coverage === 'string' ? data.coverage : '',
    femtoStatus: typeof data.femtoStatus === 'string' ? data.femtoStatus : '',
    coverageLog: typeof data.coverageLog === 'string' ? data.coverageLog : '',
    cells: sanitizeCells(data.cells),
    color: typeof data.color === 'string' ? data.color : '#0D9488',
    notes: typeof data.notes === 'string' ? data.notes : '',
    shapeType: data.shapeType || (geometry.type === 'Point' ? 'marker' : 'polygon'),
    geometryType: data.geometryType,
    geometryJson: JSON.stringify(geometry),
    geometry,
    centroid,
    areaSqMeters: typeof data.areaSqMeters === 'number' ? data.areaSqMeters : 0,
    areaHectares: typeof data.areaHectares === 'number' ? data.areaHectares : 0,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
    createdByUid: typeof data.createdByUid === 'string' ? data.createdByUid : undefined,
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
    updatedByName:
      typeof data.updatedByName === 'string' ? data.updatedByName : undefined,
  };
}

function buildCreateZonePayload(
  zone: GisZoneFeature,
  user: User
): FirestoreZoneDoc {
  const safeId = sanitizeZoneId(zone.id);
  const geomFields = geometryToFirestoreFields(zone.geometry);

  const safeCells = sanitizeCells(zone.cells);

  return {
    id: safeId,
    label: zone.label.slice(0, 120),
    category: sanitizeCategory(zone.category),
    isCustomCategory: Boolean(zone.isCustomCategory),
    coverage: (zone.coverage || '').slice(0, 40),
    femtoStatus: (zone.femtoStatus || '').slice(0, 40),
    coverageLog: (zone.coverageLog || '').slice(0, 40),
    ...(safeCells.length > 0 ? { cells: safeCells } : {}),
    color: sanitizeColor(zone.color),
    notes: (zone.notes || '').slice(0, 2000),
    shapeType: zone.shapeType,
    geometryType: zone.geometry.type,
    ...(geomFields.point ? { point: geomFields.point } : {}),
    ...(geomFields.rings ? { rings: geomFields.rings } : {}),
    centroid: sanitizeLatLng(zone.centroid),
    areaSqMeters: Math.min(1e12, Math.max(0, zone.areaSqMeters || 0)),
    areaHectares: Math.min(1e8, Math.max(0, zone.areaHectares || 0)),
    visibility: 'shared',
    createdByUid: user.uid,
    updatedByUid: user.uid,
    updatedByName: sanitizeUpdatedByName(user),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function subscribeToSharedZones(
  onZones: (zones: GisZoneFeature[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const sharedQuery = query(
    collection(db, ZONES_COLLECTION),
    where('visibility', '==', 'shared'),
    limit(SHARED_ZONES_LIMIT)
  );

  return onSnapshot(
    sharedQuery,
    (snapshot) => {
      const next: GisZoneFeature[] = [];
      for (const snapDoc of snapshot.docs) {
        const parsed = docToZoneFeature(
          snapDoc.id,
          snapDoc.data() as Partial<FirestoreZoneDoc>
        );
        if (parsed) {
          next.push(parsed);
        }
      }
      next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onZones(next);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, ZONES_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createZoneInFirestore(
  zone: GisZoneFeature,
  user: User
): Promise<void> {
  const safeId = sanitizeZoneId(zone.id);
  const path = `${ZONES_COLLECTION}/${safeId}`;
  try {
    await setDoc(doc(db, ZONES_COLLECTION, safeId), buildCreateZonePayload({ ...zone, id: safeId }, user));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateZoneGeometryInFirestore(
  zoneId: string,
  geometry: GeoJsonGeometry,
  metrics: {
    centroid: LatLngPoint;
    areaSqMeters: number;
    areaHectares: number;
  },
  user: User
): Promise<void> {
  const path = `${ZONES_COLLECTION}/${zoneId}`;
  const geomFields = geometryToFirestoreFields(geometry);
  try {
    await updateDoc(doc(db, ZONES_COLLECTION, zoneId), {
      geometryType: geometry.type,
      ...(geomFields.point
        ? { point: geomFields.point, rings: deleteField() }
        : { rings: geomFields.rings, point: deleteField() }),
      centroid: sanitizeLatLng(metrics.centroid),
      areaSqMeters: Math.min(1e12, Math.max(0, metrics.areaSqMeters || 0)),
      areaHectares: Math.min(1e8, Math.max(0, metrics.areaHectares || 0)),
      updatedByUid: user.uid,
      updatedByName: sanitizeUpdatedByName(user),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateZoneMetadataInFirestore(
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
  >,
  user: User
): Promise<void> {
  const path = `${ZONES_COLLECTION}/${zoneId}`;
  const sanitizedPatch: Record<string, unknown> = {
    updatedByUid: user.uid,
    updatedByName: sanitizeUpdatedByName(user),
    updatedAt: serverTimestamp(),
  };

  if (patch.label !== undefined) {
    sanitizedPatch.label = patch.label.slice(0, 120);
  }
  if (patch.category !== undefined) {
    sanitizedPatch.category = sanitizeCategory(patch.category);
  }
  if (patch.isCustomCategory !== undefined) {
    sanitizedPatch.isCustomCategory = Boolean(patch.isCustomCategory);
  }
  if (patch.coverage !== undefined) {
    sanitizedPatch.coverage = patch.coverage.slice(0, 40);
  }
  if (patch.femtoStatus !== undefined) {
    sanitizedPatch.femtoStatus = patch.femtoStatus.slice(0, 40);
  }
  if (patch.coverageLog !== undefined) {
    sanitizedPatch.coverageLog = patch.coverageLog.slice(0, 40);
  }
  if (patch.cells !== undefined) {
    sanitizedPatch.cells = sanitizeCells(patch.cells);
  }
  if (patch.shapeType !== undefined) {
    sanitizedPatch.shapeType = patch.shapeType;
  }
  if (patch.color !== undefined) {
    sanitizedPatch.color = sanitizeColor(patch.color);
  }
  if (patch.notes !== undefined) {
    sanitizedPatch.notes = patch.notes.slice(0, 2000);
  }

  try {
    await updateDoc(doc(db, ZONES_COLLECTION, zoneId), sanitizedPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteZoneInFirestore(zoneId: string): Promise<void> {
  const path = `${ZONES_COLLECTION}/${zoneId}`;
  try {
    await deleteDoc(doc(db, ZONES_COLLECTION, zoneId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncZonesBatchToFirestore(
  zonesToSync: GisZoneFeature[],
  existingIds: Set<string>,
  user: User
): Promise<number> {
  if (zonesToSync.length === 0) return 0;

  const CHUNK_SIZE = 200;
  let written = 0;

  for (let i = 0; i < zonesToSync.length; i += CHUNK_SIZE) {
    const chunk = zonesToSync.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const zone of chunk) {
      const safeId = sanitizeZoneId(zone.id);
      const ref = doc(db, ZONES_COLLECTION, safeId);
      const geomFields = geometryToFirestoreFields(zone.geometry);

      if (existingIds.has(safeId)) {
        batch.update(ref, {
          label: zone.label.slice(0, 120),
          category: sanitizeCategory(zone.category),
          isCustomCategory: Boolean(zone.isCustomCategory),
          coverage: (zone.coverage || '').slice(0, 40),
          femtoStatus: (zone.femtoStatus || '').slice(0, 40),
          coverageLog: (zone.coverageLog || '').slice(0, 40),
          cells: sanitizeCells(zone.cells),
          color: sanitizeColor(zone.color),
          notes: (zone.notes || '').slice(0, 2000),
          shapeType: zone.shapeType,
          geometryType: zone.geometry.type,
          ...(geomFields.point
            ? { point: geomFields.point, rings: deleteField() }
            : { rings: geomFields.rings, point: deleteField() }),
          centroid: sanitizeLatLng(zone.centroid),
          areaSqMeters: Math.min(1e12, Math.max(0, zone.areaSqMeters || 0)),
          areaHectares: Math.min(1e8, Math.max(0, zone.areaHectares || 0)),
          updatedByUid: user.uid,
          updatedByName: sanitizeUpdatedByName(user),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, buildCreateZonePayload({ ...zone, id: safeId }, user));
      }
      written++;
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, ZONES_COLLECTION);
    }
  }

  return written;
}
