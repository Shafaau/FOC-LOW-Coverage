import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import '@geoman-io/leaflet-geoman-free';
import { MapPin, Pentagon, Radio, Square, X } from 'lucide-react';
import {
  DroneLayerSettings,
  FUVAHMULAH_CENTER,
  FUVAHMULAH_DEFAULT_ZOOM,
  GeoJsonGeometry,
  GisZoneFeature,
  MobileSiteCell,
  ShapeType,
} from '../types/gis';
import { normalizeTileUrl } from '../utils/gisGeometry';
import {
  formatAzimuthDisplay,
  formatCellsSummary,
  getCellTypeColor,
  getShortCellLabel,
} from '../utils/mobileCells';

interface MapCanvasProps {
  zones: GisZoneFeature[];
  selectedZoneId: string | null;
  layerSettings: DroneLayerSettings;
  isPrintMode: boolean;
  focusRequest: { zoneId: string; nonce: number } | null;
  recenterNonce: number;
  onCreateShape: (shapeType: ShapeType, geometry: GeoJsonGeometry) => void;
  onUpdateGeometry: (zoneId: string, geometry: GeoJsonGeometry) => void;
  onDeleteZone: (zoneId: string) => void;
  onSelectZone: (zoneId: string | null) => void;
  onMapReady?: (map: L.Map | null) => void;
}

interface GisManagedLayer {
  _gisZoneId?: string;
  _gisGeometryJson?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TRANSPARENT_TILE_URL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function createPinIcon(color: string, isSelected: boolean): L.DivIcon {
  const stroke = isSelected ? '#0F172A' : '#FFFFFF';
  const strokeWidth = isSelected ? 2.5 : 2;
  const size = isSelected ? 34 : 28;
  const height = Math.round(size * 1.28);

  return L.divIcon({
    className: 'gis-custom-marker-icon',
    iconSize: [size, height],
    iconAnchor: [size / 2, height - 2],
    tooltipAnchor: [0, -(height - 4)],
    html: `<svg width="${size}" height="${height}" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;filter:drop-shadow(0 2px 4px rgba(15,23,42,0.45));">
      <path d="M14 1.5C7.09644 1.5 1.5 7.09644 1.5 14C1.5 23.375 14 34.5 14 34.5C14 34.5 26.5 23.375 26.5 14C26.5 7.09644 20.9036 1.5 14 1.5Z" fill="${escapeHtml(color)}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
      <circle cx="14" cy="14" r="4.5" fill="#FFFFFF"/>
    </svg>`,
  });
}

function createMobileSiteIcon(
  color: string,
  isSelected: boolean,
  cells: MobileSiteCell[] = []
): L.DivIcon {
  const outerStroke = isSelected ? '#0F172A' : '#FFFFFF';
  const strokeWidth = isSelected ? 2.5 : 2;
  const badgeSize = isSelected ? 36 : 30;

  if (!cells || cells.length === 0) {
    return L.divIcon({
      className: 'gis-custom-marker-icon',
      iconSize: [badgeSize, badgeSize],
      iconAnchor: [badgeSize / 2, badgeSize / 2],
      tooltipAnchor: [0, -(badgeSize / 2 + 2)],
      html: `<svg width="${badgeSize}" height="${badgeSize}" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;filter:drop-shadow(0 2px 5px rgba(15,23,42,0.48));">
        <circle cx="16" cy="16" r="14" fill="${escapeHtml(color)}" stroke="${outerStroke}" stroke-width="${strokeWidth}"/>
        <path d="M16 14V23M12.5 23H19.5M14.2 18.5H17.8" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/>
        <circle cx="16" cy="12.5" r="2" fill="#FFFFFF"/>
        <path d="M11.6 15.6A6 6 0 0 1 11.6 9.4M20.4 9.4A6 6 0 0 1 20.4 15.6" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M9.2 17.8A9.2 9.2 0 0 1 9.2 7.2M22.8 7.2A9.2 9.2 0 0 1 22.8 17.8" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" opacity="0.85"/>
      </svg>`,
    });
  }

  const canvasSize = 188;
  const cx = canvasSize / 2;
  const cy = canvasSize / 2;
  const halfBadge = badgeSize / 2;

  const arrowsSvg = cells
    .map((cell, idx) => {
      const cellColor = getCellTypeColor(cell.cellType);
      const az = ((cell.azimuth % 360) + 360) % 360;
      const rad = (az * Math.PI) / 180;
      const overlapCount = cells
        .slice(0, idx)
        .filter((prev) => {
          const prevAz = ((prev.azimuth % 360) + 360) % 360;
          const diff = Math.abs(prevAz - az);
          return Math.min(diff, 360 - diff) < 16;
        }).length;

      const lateralOffset =
        overlapCount === 0
          ? 0
          : (overlapCount % 2 === 1 ? 1 : -1) * Math.ceil(overlapCount / 2) * 7;
      const shaftEndOffset = overlapCount * 10;
      const tipY = cy - 60 - shaftEndOffset;
      const shaftEndY = tipY + 11;
      const labelRadius = 74 + overlapCount * 11;
      const lx = cx + labelRadius * Math.sin(rad) + lateralOffset * Math.cos(rad);
      const ly = cy - labelRadius * Math.cos(rad) + lateralOffset * Math.sin(rad);
      const badgeText = `${getShortCellLabel(cell.cellType)} ${formatAzimuthDisplay(az)}`;
      const pillW = Math.max(36, badgeText.length * 5.6 + 8);
      const pillH = 14;

      return `<g style="pointer-events:auto;cursor:pointer;">
        <g transform="rotate(${az} ${cx} ${cy}) translate(${lateralOffset} 0)">
          <line x1="${cx}" y1="${cy - 14}" x2="${cx}" y2="${shaftEndY}" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" opacity="0.94"/>
          <polygon points="${cx},${tipY - 2} ${cx - 6.5},${shaftEndY + 2} ${cx + 6.5},${shaftEndY + 2}" fill="#FFFFFF" opacity="0.95"/>
          <line x1="${cx}" y1="${cy - 14}" x2="${cx}" y2="${shaftEndY}" stroke="${escapeHtml(cellColor)}" stroke-width="2.6" stroke-linecap="round"/>
          <polygon points="${cx},${tipY} ${cx - 4.8},${shaftEndY + 1} ${cx + 4.8},${shaftEndY + 1}" fill="${escapeHtml(cellColor)}"/>
        </g>
        <rect x="${lx - pillW / 2}" y="${ly - pillH / 2}" width="${pillW}" height="${pillH}" rx="3.5" fill="rgba(255,255,255,0.96)" stroke="${escapeHtml(cellColor)}" stroke-width="1.2"/>
        <text x="${lx}" y="${ly + 3.2}" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="8.5" font-weight="700" fill="#0F172A">${escapeHtml(badgeText)}</text>
      </g>`;
    })
    .join('');

  return L.divIcon({
    className: 'gis-custom-marker-icon pointer-events-none',
    iconSize: [canvasSize, canvasSize],
    iconAnchor: [cx, cy],
    tooltipAnchor: [0, -(halfBadge + 4)],
    html: `<svg width="${canvasSize}" height="${canvasSize}" viewBox="0 0 ${canvasSize} ${canvasSize}" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;overflow:visible;pointer-events:none;filter:drop-shadow(0 1px 3px rgba(15,23,42,0.35));">
      ${arrowsSvg}
      <g transform="translate(${cx - halfBadge} ${cy - halfBadge}) scale(${badgeSize / 32})" style="pointer-events:auto;cursor:pointer;">
        <circle cx="16" cy="16" r="14" fill="${escapeHtml(color)}" stroke="${outerStroke}" stroke-width="${strokeWidth}"/>
        <path d="M16 14V23M12.5 23H19.5M14.2 18.5H17.8" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/>
        <circle cx="16" cy="12.5" r="2" fill="#FFFFFF"/>
        <path d="M11.6 15.6A6 6 0 0 1 11.6 9.4M20.4 9.4A6 6 0 0 1 20.4 15.6" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M9.2 17.8A9.2 9.2 0 0 1 9.2 7.2M22.8 7.2A9.2 9.2 0 0 1 22.8 17.8" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" opacity="0.85"/>
      </g>
    </svg>`,
  });
}

function getIconForPointZone(zone: GisZoneFeature, isSelected: boolean): L.DivIcon {
  return zone.shapeType === 'mobile_site'
    ? createMobileSiteIcon(zone.color, isSelected, zone.cells)
    : createPinIcon(zone.color, isSelected);
}

function formatZoneTooltip(zone: GisZoneFeature, fallback: string): string {
  const title = escapeHtml(zone.label || fallback);
  const subParts = [zone.coverage, zone.femtoStatus, zone.coverageLog].filter(
    (v): v is string => Boolean(v && v.trim())
  );
  if (zone.shapeType === 'mobile_site' && zone.cells && zone.cells.length > 0) {
    subParts.push(formatCellsSummary(zone.cells));
  }
  if (subParts.length === 0) return title;
  return `<div>${title}</div><div style="font-size:10px;font-weight:500;opacity:0.92;margin-top:1px;">${escapeHtml(subParts.join(' · '))}</div>`;
}

function createLayerFromZone(zone: GisZoneFeature, isSelected: boolean): L.Layer | null {
  const geom = zone.geometry;

  if (geom.type === 'Point') {
    const [lng, lat] = geom.coordinates;
    const isMobileSite = zone.shapeType === 'mobile_site';
    const marker = L.marker([lat, lng], {
      icon: getIconForPointZone(zone, isSelected),
    });
    marker.bindTooltip(
      formatZoneTooltip(zone, isMobileSite ? 'Mobile Site' : 'Point Marker'),
      {
        permanent: false,
        direction: 'top',
        offset: [0, -4],
        className: 'gis-marker-label',
        opacity: 1,
      }
    );
    return marker;
  }

  if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
    const geoLayer = L.geoJSON(
      {
        type: 'Feature',
        geometry: geom,
        properties: {},
      } as GeoJSON.Feature,
      {
        style: () => ({
          color: isSelected ? '#0F172A' : zone.color,
          weight: isSelected ? 3 : 2,
          opacity: 1,
          fillColor: zone.color,
          fillOpacity: isSelected ? 0.38 : 0.24,
        }),
      }
    );

    const innerLayers = geoLayer.getLayers();
    const primaryLayer = innerLayers[0];
    if (!primaryLayer) return null;

    primaryLayer.bindTooltip(formatZoneTooltip(zone, 'Unnamed Zone'), {
      permanent: false,
      sticky: true,
      direction: 'top',
      className: 'gis-marker-label',
      opacity: 1,
    });

    return primaryLayer;
  }

  return null;
}

export function MapCanvas({
  zones,
  selectedZoneId,
  layerSettings,
  isPrintMode,
  focusRequest,
  recenterNonce,
  onCreateShape,
  onUpdateGeometry,
  onDeleteZone,
  onSelectZone,
  onMapReady,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const droneLayerRef = useRef<L.TileLayer | null>(null);
  const featureGroupRef = useRef<L.FeatureGroup | null>(null);
  const layerMapRef = useRef<Map<string, L.Layer>>(new Map());
  const lastCreatedAtRef = useRef<number>(0);
  const pendingMarkerKindRef = useRef<'marker' | 'mobile_site'>('marker');

  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number }>({
    lat: FUVAHMULAH_CENTER.lat,
    lng: FUVAHMULAH_CENTER.lng,
  });
  const [currentZoom, setCurrentZoom] = useState<number>(FUVAHMULAH_DEFAULT_ZOOM);
  const [activeDrawShape, setActiveDrawShape] = useState<ShapeType | null>(null);

  // Latest callback refs for Leaflet event listeners
  const onCreateRef = useRef(onCreateShape);
  const onUpdateGeomRef = useRef(onUpdateGeometry);
  const onDeleteRef = useRef(onDeleteZone);
  const onSelectRef = useRef(onSelectZone);
  const onMapReadyRef = useRef(onMapReady);

  useEffect(() => {
    onCreateRef.current = onCreateShape;
    onUpdateGeomRef.current = onUpdateGeometry;
    onDeleteRef.current = onDeleteZone;
    onSelectRef.current = onSelectZone;
    onMapReadyRef.current = onMapReady;
  }, [onCreateShape, onUpdateGeometry, onDeleteZone, onSelectZone, onMapReady]);

  // Initialize Leaflet Map + Geoman once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [FUVAHMULAH_CENTER.lat, FUVAHMULAH_CENTER.lng],
      zoom: FUVAHMULAH_DEFAULT_ZOOM,
      maxZoom: 21,
      minZoom: 2,
      zoomControl: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ imperial: false, metric: true, position: 'bottomleft' }).addTo(map);

    const featureGroup = L.featureGroup().addTo(map);
    featureGroupRef.current = featureGroup;

    // Configure Leaflet-Geoman controls & drawing styles
    map.pm.setGlobalOptions({
      layerGroup: featureGroup,
      markerStyle: {
        icon: createPinIcon('#0D9488', false),
      },
      pathOptions: {
        color: '#0D9488',
        fillColor: '#0D9488',
        fillOpacity: 0.25,
        weight: 2,
      },
      templineStyle: {
        color: '#0D9488',
        weight: 2,
      },
      hintlineStyle: {
        color: '#0D9488',
        dashArray: '5, 5',
      },
    });

    map.pm.addControls({
      position: 'topleft',
      drawMarker: true,
      drawCircleMarker: false,
      drawPolyline: false,
      drawRectangle: true,
      drawPolygon: true,
      drawCircle: false,
      drawText: false,
      editMode: true,
      dragMode: true,
      cutPolygon: false,
      removalMode: true,
      rotateMode: false,
    });

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setCursorCoords({ lat: e.latlng.lat, lng: e.latlng.lng });
    });

    map.on('zoomend', () => {
      setCurrentZoom(map.getZoom());
    });

    map.on('pm:drawstart', (e) => {
      const shape = e.shape;
      if (shape === 'Marker') {
        setActiveDrawShape(pendingMarkerKindRef.current);
      } else if (shape === 'Rectangle') {
        pendingMarkerKindRef.current = 'marker';
        setActiveDrawShape('rectangle');
      } else if (shape === 'Polygon') {
        pendingMarkerKindRef.current = 'marker';
        setActiveDrawShape('polygon');
      }
    });

    map.on('pm:drawend', () => {
      pendingMarkerKindRef.current = 'marker';
      map.pm.setGlobalOptions({
        markerStyle: {
          icon: createPinIcon('#0D9488', false),
        },
      });
      setActiveDrawShape(null);
    });

    map.on('click', () => {
      // Prevent click event from deselecting a shape/marker created in the same click tick
      if (Date.now() - lastCreatedAtRef.current < 250) {
        return;
      }
      if (
        !map.pm.globalDrawModeEnabled() &&
        !map.pm.globalEditModeEnabled() &&
        !map.pm.globalDragModeEnabled() &&
        !map.pm.globalRemovalModeEnabled()
      ) {
        onSelectRef.current(null);
      }
    });

    map.on('pm:create', (e) => {
      lastCreatedAtRef.current = Date.now();
      const createdLayer = e.layer as L.Polygon | L.Marker;
      const geo = createdLayer.toGeoJSON();
      const shapeStr = e.shape;
      const shapeType: ShapeType =
        shapeStr === 'Marker'
          ? pendingMarkerKindRef.current
          : shapeStr === 'Rectangle'
            ? 'rectangle'
            : 'polygon';

      // Remove temporary drawn layer; React state effect renders the canonical layer
      map.removeLayer(createdLayer);
      featureGroup.removeLayer(createdLayer);

      if (
        geo.geometry &&
        (geo.geometry.type === 'Point' ||
          geo.geometry.type === 'Polygon' ||
          geo.geometry.type === 'MultiPolygon')
      ) {
        onCreateRef.current(shapeType, geo.geometry as GeoJsonGeometry);
      }
    });

    map.on('pm:remove', (e) => {
      const managed = e.layer as L.Layer & GisManagedLayer;
      if (managed._gisZoneId) {
        layerMapRef.current.delete(managed._gisZoneId);
        onDeleteRef.current(managed._gisZoneId);
      }
    });

    mapRef.current = map;
    onMapReadyRef.current?.(map);

    const handleBeforePrint = () => {
      map.invalidateSize({ animate: false });
    };
    window.addEventListener('beforeprint', handleBeforePrint);

    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(containerRef.current);

    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      observer.disconnect();
      onMapReadyRef.current?.(null);
      map.remove();
      mapRef.current = null;
      featureGroupRef.current = null;
      baseLayerRef.current = null;
      droneLayerRef.current = null;
      layerMapRef.current.clear();
    };
  }, []);

  // Sync Base Map Layer
  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }

    if (layerSettings.baseMap === 'none') {
      container.classList.add('basemap-none');
      return;
    }

    container.classList.remove('basemap-none');

    if (layerSettings.baseMap === 'osm') {
      baseLayerRef.current = L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        {
          maxZoom: 21,
          maxNativeZoom: 19,
          attribution: '&copy; OpenStreetMap contributors',
          zIndex: 1,
        }
      ).addTo(map);
    } else if (layerSettings.baseMap === 'esri') {
      baseLayerRef.current = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 21,
          maxNativeZoom: 19,
          attribution: 'Tiles &copy; Esri',
          zIndex: 1,
        }
      ).addTo(map);
    }
  }, [layerSettings.baseMap]);

  // Sync Drone Tile Layer (URL, TMS, maxZoom, visibility)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (droneLayerRef.current) {
      map.removeLayer(droneLayerRef.current);
      droneLayerRef.current = null;
    }

    const normalizedUrl = normalizeTileUrl(layerSettings.url);
    if (!normalizedUrl || !layerSettings.visible) return;

    // Do NOT set crossOrigin: 'anonymous' so tile servers without ACAO headers load normally in <img> tags
    const droneLayer = L.tileLayer(normalizedUrl, {
      maxZoom: layerSettings.maxZoom,
      maxNativeZoom: layerSettings.maxZoom,
      tms: layerSettings.tms,
      opacity: layerSettings.opacity / 100,
      errorTileUrl: TRANSPARENT_TILE_URL,
      zIndex: 10,
      attribution: 'Drone Orthoimagery',
    });

    droneLayer.addTo(map);
    droneLayerRef.current = droneLayer;
  }, [
    layerSettings.url,
    layerSettings.tms,
    layerSettings.maxZoom,
    layerSettings.visible,
  ]);

  // Fast Drone Layer opacity updates without reloading tiles
  useEffect(() => {
    if (droneLayerRef.current) {
      droneLayerRef.current.setOpacity(
        layerSettings.visible ? layerSettings.opacity / 100 : 0
      );
    }
  }, [layerSettings.opacity, layerSettings.visible]);

  // Sync Zones to Leaflet layers with permanent centered labels
  useEffect(() => {
    const featureGroup = featureGroupRef.current;
    if (!featureGroup) return;

    const currentIds = new Set(zones.map((z) => z.id));

    // Remove deleted zones
    for (const [id, layer] of layerMapRef.current.entries()) {
      if (!currentIds.has(id)) {
        featureGroup.removeLayer(layer);
        layerMapRef.current.delete(id);
      }
    }

    // Add or update existing zones
    for (const zone of zones) {
      const isSelected = zone.id === selectedZoneId;
      const existing = layerMapRef.current.get(zone.id) as
        | (L.Layer & GisManagedLayer)
        | undefined;

      if (existing && existing._gisGeometryJson === zone.geometryJson) {
        // Update style and label in-place without disrupting Geoman edit handles
        if (existing instanceof L.Marker) {
          existing.setIcon(getIconForPointZone(zone, isSelected));
          existing.setTooltipContent(
            formatZoneTooltip(
              zone,
              zone.shapeType === 'mobile_site' ? 'Mobile Site' : 'Point Marker'
            )
          );
        } else if (existing instanceof L.Path) {
          existing.setStyle({
            color: isSelected ? '#0F172A' : zone.color,
            weight: isSelected ? 3 : 2,
            opacity: 1,
            fillColor: zone.color,
            fillOpacity: isSelected ? 0.38 : 0.24,
          });
          existing.setTooltipContent(formatZoneTooltip(zone, 'Unnamed Zone'));
          if (isSelected) {
            existing.bringToFront();
          }
        }
        continue;
      }

      if (existing) {
        featureGroup.removeLayer(existing);
        layerMapRef.current.delete(zone.id);
      }

      const layer = createLayerFromZone(zone, isSelected);
      if (!layer) continue;

      const managed = layer as L.Layer & GisManagedLayer;
      managed._gisZoneId = zone.id;
      managed._gisGeometryJson = zone.geometryJson;

      layer.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        onSelectRef.current(zone.id);
      });

      const handleGeometryEdit = () => {
        const geo = (layer as L.Polygon | L.Marker).toGeoJSON();
        if (
          geo.geometry &&
          (geo.geometry.type === 'Point' ||
            geo.geometry.type === 'Polygon' ||
            geo.geometry.type === 'MultiPolygon')
        ) {
          const nextGeom = geo.geometry as GeoJsonGeometry;
          managed._gisGeometryJson = JSON.stringify(nextGeom);
          onUpdateGeomRef.current(zone.id, nextGeom);
        }
      };

      layer.on('pm:edit', handleGeometryEdit);
      layer.on('pm:dragend', handleGeometryEdit);
      if (layer instanceof L.Marker) {
        layer.on('dragend', handleGeometryEdit);
      }

      featureGroup.addLayer(layer);
      layerMapRef.current.set(zone.id, layer);

      if (isSelected && layer instanceof L.Path) {
        layer.bringToFront();
      }
    }
  }, [zones, selectedZoneId]);

  // Focus on requested zone
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusRequest) return;

    const layer = layerMapRef.current.get(focusRequest.zoneId);
    if (!layer) return;

    if (layer instanceof L.Marker) {
      map.flyTo(layer.getLatLng(), Math.max(map.getZoom(), 18), {
        duration: 0.5,
      });
    } else if ('getBounds' in layer && typeof (layer as L.Polygon).getBounds === 'function') {
      const bounds = (layer as L.Polygon).getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [72, 72], maxZoom: 19, animate: true });
      }
    }
  }, [focusRequest]);

  // Recenter to Fuvahmulah
  useEffect(() => {
    const map = mapRef.current;
    if (!map || recenterNonce === 0) return;
    map.flyTo([FUVAHMULAH_CENTER.lat, FUVAHMULAH_CENTER.lng], FUVAHMULAH_DEFAULT_ZOOM, {
      duration: 0.6,
    });
  }, [recenterNonce]);

  // Hide/show interactive controls in print mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const container = map.getContainer();
    const pmToolbar = container.querySelector('.leaflet-pm-toolbar') as HTMLElement | null;
    const zoomCtrl = container.querySelector('.leaflet-control-zoom') as HTMLElement | null;

    if (isPrintMode) {
      if (pmToolbar) pmToolbar.style.display = 'none';
      if (zoomCtrl) zoomCtrl.style.display = 'none';
      if (map.pm.globalDrawModeEnabled()) map.pm.disableDraw();
      if (map.pm.globalEditModeEnabled()) map.pm.disableGlobalEditMode();
      if (map.pm.globalDragModeEnabled()) map.pm.disableGlobalDragMode();
      if (map.pm.globalRemovalModeEnabled()) map.pm.disableGlobalRemovalMode();
    } else {
      if (pmToolbar) pmToolbar.style.display = '';
      if (zoomCtrl) zoomCtrl.style.display = '';
    }

    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 60);
    return () => clearTimeout(timer);
  }, [isPrintMode]);

  const handleToggleDraw = (shape: ShapeType) => {
    const map = mapRef.current;
    if (!map) return;
    const pmShape =
      shape === 'marker' || shape === 'mobile_site'
        ? 'Marker'
        : shape === 'rectangle'
          ? 'Rectangle'
          : 'Polygon';

    if (activeDrawShape === shape) {
      pendingMarkerKindRef.current = 'marker';
      map.pm.disableDraw();
      setActiveDrawShape(null);
    } else {
      map.pm.disableDraw();
      map.pm.disableGlobalEditMode();
      map.pm.disableGlobalDragMode();
      map.pm.disableGlobalRemovalMode();
      if (shape === 'mobile_site') {
        pendingMarkerKindRef.current = 'mobile_site';
        map.pm.setGlobalOptions({
          markerStyle: {
            icon: createMobileSiteIcon('#0D9488', false),
          },
        });
      } else {
        pendingMarkerKindRef.current = 'marker';
        map.pm.setGlobalOptions({
          markerStyle: {
            icon: createPinIcon('#0D9488', false),
          },
        });
      }
      map.pm.enableDraw(pmShape);
      setActiveDrawShape(shape);
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={containerRef} className="h-full w-full z-0" />

      {!isPrintMode && (
        <div className="no-print absolute top-3 left-1/2 z-[450] flex -translate-x-1/2 flex-col items-center gap-1.5">
          <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white/95 p-1 shadow-md backdrop-blur-sm">
            <button
              type="button"
              onClick={() => handleToggleDraw('marker')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeDrawShape === 'marker'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Add Marker</span>
            </button>
            <button
              type="button"
              onClick={() => handleToggleDraw('mobile_site')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeDrawShape === 'mobile_site'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Add Mobile Site</span>
            </button>
            <button
              type="button"
              onClick={() => handleToggleDraw('polygon')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeDrawShape === 'polygon'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Pentagon className="h-3.5 w-3.5" />
              <span>Draw Polygon</span>
            </button>
            <button
              type="button"
              onClick={() => handleToggleDraw('rectangle')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeDrawShape === 'rectangle'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Square className="h-3.5 w-3.5" />
              <span>Draw Rectangle</span>
            </button>
            {activeDrawShape && (
              <button
                type="button"
                onClick={() => {
                  pendingMarkerKindRef.current = 'marker';
                  mapRef.current?.pm.disableDraw();
                  setActiveDrawShape(null);
                }}
                aria-label="Cancel drawing"
                className="inline-flex items-center rounded-md px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {activeDrawShape && (
            <div className="pointer-events-none rounded-md border border-slate-300 bg-slate-900/90 px-3 py-1 text-[11px] font-medium text-white shadow-sm">
              {activeDrawShape === 'mobile_site'
                ? 'Click anywhere on the map to mark a Mobile Site (Esc to cancel)'
                : activeDrawShape === 'marker'
                  ? 'Click anywhere on the map to place a labeled marker (Esc to cancel)'
                  : activeDrawShape === 'rectangle'
                    ? 'Click and drag or click two corners to draw a rectangle'
                    : 'Click vertices on the map and click the first point to close the polygon'}
            </div>
          )}
        </div>
      )}

      {!isPrintMode && (
        <div className="pointer-events-none absolute bottom-3 left-28 z-[400] hidden sm:flex items-center gap-2 rounded-md border border-slate-300/80 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-sm backdrop-blur-sm font-mono-tabular">
          <span>
            {cursorCoords.lat.toFixed(5)}, {cursorCoords.lng.toFixed(5)}
          </span>
          <span className="text-slate-400" aria-hidden="true">
            ·
          </span>
          <span>Z{currentZoom}</span>
        </div>
      )}
    </div>
  );
}
