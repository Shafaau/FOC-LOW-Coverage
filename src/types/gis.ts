export type BaseMapOption = 'osm' | 'esri' | 'none';

export type ShapeType = 'polygon' | 'rectangle' | 'marker' | 'mobile_site';

export type GeoJsonGeometry =
  | {
      type: 'Point';
      coordinates: [number, number];
    }
  | {
      type: 'Polygon';
      coordinates: number[][][];
    }
  | {
      type: 'MultiPolygon';
      coordinates: number[][][][];
    };

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface MobileSiteCell {
  id: string;
  cellType: string;
  azimuth: number; // 0 to 359 degrees clockwise from North
}

export const MOBILE_SITE_CELL_TYPES: readonly string[] = [
  '2G & 3G',
  '4G',
  '2G 3G & 4G',
  '5G',
  '2G',
  '3G',
  '3G & 4G',
  '4G & 5G',
  '2G 3G 4G & 5G',
];

/**
 * Clean, Cloud Firestore-ready document representation for a GIS zone or marker.
 * Avoids nested arrays by serializing GeoJSON geometry into `geometryJson`
 * while exposing flat scalar fields for Firestore indexing and querying.
 */
export interface GisZoneDocument {
  id: string;
  label: string;
  category: string;
  isCustomCategory: boolean;
  coverage?: string;
  femtoStatus?: string;
  coverageLog?: string;
  cells?: MobileSiteCell[];
  color: string;
  notes: string;
  shapeType: ShapeType;
  geometryType: GeoJsonGeometry['type'];
  geometryJson: string;
  centroid: LatLngPoint;
  areaSqMeters: number;
  areaHectares: number;
  createdAt: string;
  updatedAt: string;
  createdByUid?: string;
  updatedByUid?: string;
  updatedByName?: string;
}

/**
 * Runtime representation including parsed GeoJSON geometry for Leaflet rendering.
 */
export interface GisZoneFeature extends GisZoneDocument {
  geometry: GeoJsonGeometry;
}

export interface DroneLayerSettings {
  url: string;
  maxZoom: number;
  tms: boolean;
  opacity: number; // 0 to 100
  visible: boolean;
  baseMap: BaseMapOption;
}

export interface WardDefinition {
  name: string;
  color: string;
}

export const FUVAHMULAH_CENTER: LatLngPoint = {
  lat: -0.2988,
  lng: 73.4240,
};

export const FUVAHMULAH_DEFAULT_ZOOM = 14;

export const DEFAULT_DRONE_TILE_URL =
  'https://tiles.fuvahmulahmap.com/tiles/{zoom}/{x}/{y}.webp';

export const FUVAHMULAH_WARDS: WardDefinition[] = [
  { name: 'Dhadimagu', color: '#0D9488' },
  { name: 'Hoadhadu', color: '#2563EB' },
  { name: 'Maadhadu', color: '#D97706' },
  { name: 'Miskiymagu', color: '#7C3AED' },
  { name: 'Funaadu', color: '#DC2626' },
  { name: 'Malegan', color: '#059669' },
  { name: 'Dhoodigan', color: '#DB2777' },
  { name: 'Dhiguvaandu', color: '#0284C7' },
];

export const COVERAGE_OPTIONS: readonly string[] = [
  'Low Coverage',
  '3G Low',
  '4G Low',
];

export const FEMTO_STATUS_OPTIONS: readonly string[] = [
  '4G FEMTO',
  '3G & 4G FEMTO',
];

export const COVERAGE_LOG_OPTIONS: readonly string[] = [
  'Pending',
  'Completed',
];

export const CUSTOM_COLOR_SWATCHES: string[] = [
  '#0D9488',
  '#2563EB',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#059669',
  '#DB2777',
  '#0284C7',
  '#EA580C',
  '#4F46E5',
];

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  name?: string;
  features: Array<{
    type: 'Feature';
    id?: string;
    geometry: GeoJsonGeometry;
    properties: {
      id: string;
      label: string;
      category: string;
      isCustomCategory: boolean;
      coverage?: string;
      femtoStatus?: string;
      coverageLog?: string;
      cells?: MobileSiteCell[];
      color: string;
      notes: string;
      shapeType: ShapeType;
      areaSqMeters: number;
      areaHectares: number;
      centroid: LatLngPoint;
      createdAt: string;
      updatedAt: string;
    };
  }>;
}
