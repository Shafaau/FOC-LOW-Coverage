import {
  DEFAULT_DRONE_TILE_URL,
  DroneLayerSettings,
  GisZoneDocument,
  GisZoneFeature,
} from '../types/gis';
import { fromFirestoreDocument, toFirestoreDocument } from './gisGeometry';

const ZONES_STORAGE_KEY = 'fuvahmulah_gis_zones_v1';
const SETTINGS_STORAGE_KEY = 'fuvahmulah_gis_layer_settings_v1';

export const DEFAULT_LAYER_SETTINGS: DroneLayerSettings = {
  url: DEFAULT_DRONE_TILE_URL,
  maxZoom: 21,
  tms: false,
  opacity: 100,
  visible: true,
  baseMap: 'osm',
};

export function loadZonesFromStorage(): GisZoneFeature[] {
  try {
    const raw = localStorage.getItem(ZONES_STORAGE_KEY);
    if (!raw) return [];
    const docs = JSON.parse(raw) as GisZoneDocument[];
    if (!Array.isArray(docs)) return [];
    return docs
      .map(fromFirestoreDocument)
      .filter((z): z is GisZoneFeature => z !== null)
      .map((z) => {
        let updated = z;
        if (updated.category === 'Dhoondigan') {
          updated = { ...updated, category: 'Dhoodigan' };
        } else if (
          updated.category === 'Diguvando' ||
          updated.category === 'Dhigivaandu'
        ) {
          updated = { ...updated, category: 'Dhiguvaandu' };
        }
        if (
          updated.coverage === '4G FEMTO' ||
          updated.coverage === '3G & 4G FEMTO'
        ) {
          updated = {
            ...updated,
            femtoStatus: updated.femtoStatus || updated.coverage,
            coverage: '',
          };
        }
        if (
          updated.coverageLog === '4G FEMTO' ||
          updated.coverageLog === '3G & 4G FEMTO'
        ) {
          updated = {
            ...updated,
            femtoStatus: updated.femtoStatus || updated.coverageLog,
            coverageLog: '',
          };
        }
        return updated;
      });
  } catch {
    return [];
  }
}

export function saveZonesToStorage(zones: GisZoneFeature[]): void {
  try {
    const docs: GisZoneDocument[] = zones.map(toFirestoreDocument);
    localStorage.setItem(ZONES_STORAGE_KEY, JSON.stringify(docs));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function loadLayerSettings(): DroneLayerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LAYER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<DroneLayerSettings>;
    return {
      url:
        typeof parsed.url === 'string' && parsed.url.trim()
          ? parsed.url
          : DEFAULT_DRONE_TILE_URL,
      maxZoom: 21,
      tms: typeof parsed.tms === 'boolean' ? parsed.tms : false,
      opacity:
        typeof parsed.opacity === 'number'
          ? Math.min(100, Math.max(0, parsed.opacity))
          : 100,
      visible: typeof parsed.visible === 'boolean' ? parsed.visible : true,
      baseMap:
        parsed.baseMap === 'osm' ||
        parsed.baseMap === 'esri' ||
        parsed.baseMap === 'none'
          ? parsed.baseMap
          : 'osm',
    };
  } catch {
    return DEFAULT_LAYER_SETTINGS;
  }
}

export function saveLayerSettings(settings: DroneLayerSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors gracefully
  }
}
