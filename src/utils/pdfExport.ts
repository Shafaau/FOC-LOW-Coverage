import { jsPDF } from 'jspdf';
import L from 'leaflet';
import {
  COVERAGE_LOG_OPTIONS,
  DroneLayerSettings,
  FEMTO_STATUS_OPTIONS,
  FUVAHMULAH_CENTER,
  GisZoneFeature,
  MobileSiteCell,
} from '../types/gis';
import {
  formatAreaHectares,
  formatAreaSqMeters,
  normalizeTileUrl,
} from './gisGeometry';
import {
  formatAzimuthDisplay,
  formatCellsSummary,
  getCellTypeColor,
  getShortCellLabel,
  getUsedCellTypeLegend,
  PRIMARY_CELL_TYPE_COLORS,
} from './mobileCells';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(13, 148, 136, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function loadProxiedImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `/api/tile-proxy?url=${encodeURIComponent(url)}`;
  });
}

async function renderTileLayerToCanvas(
  ctx: CanvasRenderingContext2D,
  map: L.Map,
  urlTemplate: string,
  tileZoom: number,
  tms: boolean,
  opacity: number
) {
  if (opacity <= 0) return;

  const size = map.getSize();
  const topLeftLatLng = map.containerPointToLatLng([0, 0]);
  const bottomRightLatLng = map.containerPointToLatLng([size.x, size.y]);

  const tlPx = map.project(topLeftLatLng, tileZoom);
  const brPx = map.project(bottomRightLatLng, tileZoom);

  const worldWidthPx = brPx.x - tlPx.x;
  const worldHeightPx = brPx.y - tlPx.y;
  if (worldWidthPx <= 0 || worldHeightPx <= 0) return;

  const tileSize = 256;
  const maxIndex = Math.pow(2, tileZoom) - 1;

  const minTileX = Math.max(0, Math.floor(tlPx.x / tileSize));
  const maxTileX = Math.min(maxIndex, Math.floor(brPx.x / tileSize));
  const minTileY = Math.max(0, Math.floor(tlPx.y / tileSize));
  const maxTileY = Math.min(maxIndex, Math.floor(brPx.y / tileSize));

  const subdomains = ['a', 'b', 'c'];
  const jobs: Array<{
    tx: number;
    ty: number;
    promise: Promise<HTMLImageElement | null>;
  }> = [];

  for (let tx = minTileX; tx <= maxTileX; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      const yCoord = tms ? maxIndex - ty : ty;
      const sub = subdomains[Math.abs(tx + ty) % subdomains.length];
      const url = urlTemplate
        .replace(/\{s\}/g, sub)
        .replace(/\{z\}/g, String(tileZoom))
        .replace(/\{x\}/g, String(tx))
        .replace(/\{y\}/g, String(yCoord));

      jobs.push({
        tx,
        ty,
        promise: loadProxiedImage(url),
      });
    }
  }

  const results = await Promise.all(
    jobs.map(async (job) => ({
      tx: job.tx,
      ty: job.ty,
      img: await job.promise,
    }))
  );

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, opacity));

  for (const item of results) {
    if (!item.img) continue;
    const drawX = ((item.tx * tileSize - tlPx.x) / worldWidthPx) * size.x;
    const drawY = ((item.ty * tileSize - tlPx.y) / worldHeightPx) * size.y;
    const drawW = (tileSize / worldWidthPx) * size.x;
    const drawH = (tileSize / worldHeightPx) * size.y;
    ctx.drawImage(item.img, drawX, drawY, drawW + 0.5, drawH + 0.5);
  }

  ctx.restore();
}

function drawPolygonRing(
  ctx: CanvasRenderingContext2D,
  map: L.Map,
  ring: number[][]
) {
  if (ring.length === 0) return;
  ring.forEach(([lng, lat], idx) => {
    const pt = map.latLngToContainerPoint([lat, lng]);
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.closePath();
}

function drawMarkerPin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string
) {
  ctx.save();

  // Teardrop marker pin anchored at (x, y)
  ctx.beginPath();
  ctx.arc(x, y - 20, 10.5, Math.PI * 0.82, Math.PI * 0.18, false);
  ctx.quadraticCurveTo(x + 7, y - 9, x, y);
  ctx.quadraticCurveTo(x - 7, y - 9, x - 9.2, y - 14.5);
  ctx.closePath();

  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  // Inner white dot
  ctx.beginPath();
  ctx.arc(x, y - 20, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.restore();
}

function drawMobileSiteMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  cells: MobileSiteCell[] = []
) {
  ctx.save();

  // Draw directional azimuth arrows behind the tower badge
  cells.forEach((cell, idx) => {
    const az = ((cell.azimuth % 360) + 360) % 360;
    const rad = (az * Math.PI) / 180;
    const cellColor = getCellTypeColor(cell.cellType);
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
        : (overlapCount % 2 === 1 ? 1 : -1) * Math.ceil(overlapCount / 2) * 6;
    const tipDist = 48 + overlapCount * 9;
    const shaftEndDist = tipDist - 9;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rad);
    ctx.translate(lateralOffset, 0);

    // White halo shaft & arrowhead
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(0, -shaftEndDist);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.moveTo(0, -(tipDist + 2));
    ctx.lineTo(-5.5, -(shaftEndDist - 1.5));
    ctx.lineTo(5.5, -(shaftEndDist - 1.5));
    ctx.closePath();
    ctx.fill();

    // Colored shaft & arrowhead
    ctx.strokeStyle = cellColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(0, -shaftEndDist);
    ctx.stroke();

    ctx.fillStyle = cellColor;
    ctx.beginPath();
    ctx.moveTo(0, -tipDist);
    ctx.lineTo(-4.2, -(shaftEndDist - 1));
    ctx.lineTo(4.2, -(shaftEndDist - 1));
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Upright compact label pill near arrowhead
    const labelDist = tipDist + 11;
    const lx = x + labelDist * Math.sin(rad) + lateralOffset * Math.cos(rad);
    const ly = y - labelDist * Math.cos(rad) + lateralOffset * Math.sin(rad);
    const labelText = `${getShortCellLabel(cell.cellType)} ${formatAzimuthDisplay(az)}`;

    ctx.save();
    ctx.font = 'bold 8px sans-serif';
    const textW = ctx.measureText(labelText).width;
    const pillW = Math.max(28, textW + 8);
    const pillH = 13;

    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.strokeStyle = cellColor;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(lx - pillW / 2, ly - pillH / 2, pillW, pillH, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, lx, ly + 0.5);
    ctx.restore();
  });

  // Circular radio tower badge centered at (x, y)
  ctx.beginPath();
  ctx.arc(x, y, 13, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  // Tower mast & crossbars
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(x, y - 2);
  ctx.lineTo(x, y + 6.5);
  ctx.moveTo(x - 3.5, y + 6.5);
  ctx.lineTo(x + 3.5, y + 6.5);
  ctx.moveTo(x - 1.8, y + 2.5);
  ctx.lineTo(x + 1.8, y + 2.5);
  ctx.stroke();

  // Antenna tip dot
  ctx.beginPath();
  ctx.arc(x, y - 3.5, 1.8, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // Signal arcs
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x, y - 3.5, 5, Math.PI * 0.72, Math.PI * 1.28);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - 3.5, 5, -Math.PI * 0.28, Math.PI * 0.28);
  ctx.stroke();

  ctx.restore();
}

export async function exportMapToPdf(options: {
  map: L.Map;
  zones: GisZoneFeature[];
  layerSettings: DroneLayerSettings;
  title?: string;
}): Promise<void> {
  const {
    map,
    zones,
    layerSettings,
    title = 'Fuvahmulah Low Coverage and FEMTO Status',
  } = options;

  const size = map.getSize();
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(size.x * scale));
  canvas.height = Math.max(1, Math.round(size.y * scale));

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize export canvas.');
  }

  ctx.scale(scale, scale);

  // Canvas background
  ctx.fillStyle = layerSettings.baseMap === 'none' ? '#0F172A' : '#F1F5F9';
  ctx.fillRect(0, 0, size.x, size.y);

  const currentZoom = Math.max(1, Math.floor(map.getZoom()));

  // 1. Base map layer
  if (layerSettings.baseMap === 'osm') {
    await renderTileLayerToCanvas(
      ctx,
      map,
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      Math.min(currentZoom, 19),
      false,
      1
    );
  } else if (layerSettings.baseMap === 'esri') {
    await renderTileLayerToCanvas(
      ctx,
      map,
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      Math.min(currentZoom, 19),
      false,
      1
    );
  }

  // 2. Drone tile layer
  const normalizedDroneUrl = normalizeTileUrl(layerSettings.url);
  if (layerSettings.visible && normalizedDroneUrl && layerSettings.opacity > 0) {
    await renderTileLayerToCanvas(
      ctx,
      map,
      normalizedDroneUrl,
      Math.min(currentZoom, layerSettings.maxZoom),
      layerSettings.tms,
      layerSettings.opacity / 100
    );
  }

  // 3. Draw Polygon & Rectangle features first, then centered labels
  const polygonZones = zones.filter(
    (z) => z.geometry.type === 'Polygon' || z.geometry.type === 'MultiPolygon'
  );

  for (const zone of polygonZones) {
    ctx.save();
    ctx.beginPath();
    if (zone.geometry.type === 'Polygon') {
      for (const ring of zone.geometry.coordinates) {
        drawPolygonRing(ctx, map, ring);
      }
    } else if (zone.geometry.type === 'MultiPolygon') {
      for (const poly of zone.geometry.coordinates) {
        for (const ring of poly) {
          drawPolygonRing(ctx, map, ring);
        }
      }
    }
    ctx.fillStyle = hexToRgba(zone.color, 0.28);
    ctx.fill('evenodd');
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = zone.color;
    ctx.stroke();
    ctx.restore();
  }

  // 4. Draw Point Markers & Mobile Sites on top (icons only)
  const markerZones = zones.filter((z) => z.geometry.type === 'Point');
  const mobileSiteCount = markerZones.filter(
    (z) => z.shapeType === 'mobile_site'
  ).length;
  const pointMarkerCount = markerZones.length - mobileSiteCount;

  for (const zone of markerZones) {
    if (zone.geometry.type !== 'Point') continue;
    const [lng, lat] = zone.geometry.coordinates;
    const pt = map.latLngToContainerPoint([lat, lng]);
    if (zone.shapeType === 'mobile_site') {
      drawMobileSiteMarker(ctx, pt.x, pt.y, zone.color, zone.cells);
    } else {
      drawMarkerPin(ctx, pt.x, pt.y, zone.color);
    }
  }

  // 5. Build Landscape A4 PDF
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 10;

  // Title Header
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.setTextColor(15, 23, 42);
  pdf.text(title, margin, 14);

  const center = map.getCenter();
  const totalSqMeters = zones.reduce((sum, z) => sum + (z.areaSqMeters || 0), 0);
  const dateStr = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    `Fuvahmulah, Maldives (${center.lat.toFixed(4)}, ${center.lng.toFixed(4)} | Zoom ${map.getZoom().toFixed(1)})  |  ${dateStr}  |  ${zones.length} Features (${mobileSiteCount} Mobile Sites, ${pointMarkerCount} Markers, ${polygonZones.length} Areas)`,
    margin,
    19.5
  );

  // Map frame dimensions
  const legendW = 68;
  const gap = 5;
  const mapTop = 23;
  const mapBoxW = pageW - margin * 2 - legendW - gap;
  const mapBoxH = pageH - mapTop - margin;

  // Fit canvas aspect ratio cleanly inside mapBox
  const imgRatio = canvas.width / canvas.height;
  const boxRatio = mapBoxW / mapBoxH;
  let drawW = mapBoxW;
  let drawH = mapBoxH;
  if (imgRatio > boxRatio) {
    drawH = mapBoxW / imgRatio;
  } else {
    drawW = mapBoxH * imgRatio;
  }
  const drawX = margin + (mapBoxW - drawW) / 2;
  const drawY = mapTop + (mapBoxH - drawH) / 2;

  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.3);
  pdf.rect(drawX, drawY, drawW, drawH);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  pdf.addImage(dataUrl, 'JPEG', drawX, drawY, drawW, drawH);

  // North arrow badge on top-right of map image
  const naX = drawX + drawW - 8;
  const naY = drawY + 9;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(148, 163, 184);
  pdf.roundedRect(naX - 4.5, naY - 6, 9, 12, 1.5, 1.5, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(15, 23, 42);
  pdf.text('N', naX, naY - 1.5, { align: 'center' });
  pdf.setFontSize(9);
  pdf.text('^', naX, naY + 3.5, { align: 'center' });

  // Right-hand Legend Box (Categorized by FEMTO Status & Coverage Log)
  const legX = margin + mapBoxW + gap;
  const legY = mapTop;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(legX, legY, legendW, mapBoxH, 1.5, 1.5, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('MAP LEGEND', legX + 4, legY + 6);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.2);
  pdf.setTextColor(71, 85, 105);
  pdf.text('FEMTO Status & Coverage Log', legX + 4, legY + 10);

  pdf.setDrawColor(226, 232, 240);
  pdf.line(legX + 4, legY + 12, legX + legendW - 4, legY + 12);

  type LegendSubGroup = {
    category: string;
    color: string;
    count: number;
    mobileSites: number;
    markers: number;
    polygons: number;
    sqMeters: number;
  };

  type StatusGroup = {
    status: string;
    count: number;
    sqMeters: number;
    subGroups: Map<string, LegendSubGroup>;
  };

  const statusGroupsMap = new Map<string, StatusGroup>();
  const addZoneToLegendGroup = (z: GisZoneFeature, statusKey: string) => {
    let sGroup = statusGroupsMap.get(statusKey);
    if (!sGroup) {
      sGroup = {
        status: statusKey,
        count: 0,
        sqMeters: 0,
        subGroups: new Map<string, LegendSubGroup>(),
      };
      statusGroupsMap.set(statusKey, sGroup);
    }
    sGroup.count += 1;
    sGroup.sqMeters += z.areaSqMeters || 0;

    const subKey = `${z.category}::${z.color.toLowerCase()}`;
    let sub = sGroup.subGroups.get(subKey);
    if (!sub) {
      sub = {
        category: z.category,
        color: z.color,
        count: 0,
        mobileSites: 0,
        markers: 0,
        polygons: 0,
        sqMeters: 0,
      };
      sGroup.subGroups.set(subKey, sub);
    }
    sub.count += 1;
    sub.sqMeters += z.areaSqMeters || 0;
    if (z.shapeType === 'mobile_site') sub.mobileSites += 1;
    else if (z.geometryType === 'Point') sub.markers += 1;
    else sub.polygons += 1;
  };

  for (const z of zones) {
    const femto = (z.femtoStatus || '').trim();
    const log = (z.coverageLog || '').trim();
    if (femto) addZoneToLegendGroup(z, femto);
    if (log && log !== femto) addZoneToLegendGroup(z, log);
  }

  // Sort status groups: FEMTO statuses first, then Coverage Log (Pending, Completed), then any custom
  const preferredOrder = [...FEMTO_STATUS_OPTIONS, ...COVERAGE_LOG_OPTIONS];

  const sortedStatusGroups = Array.from(statusGroupsMap.values()).sort(
    (a, b) => {
      const idxA = preferredOrder.indexOf(a.status);
      const idxB = preferredOrder.indexOf(b.status);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.status.localeCompare(b.status);
    }
  );

  const usedCellLegend = getUsedCellTypeLegend(zones);
  const cellArrowLegend =
    usedCellLegend.length > 0
      ? usedCellLegend
      : zones.some((z) => z.shapeType === 'mobile_site')
        ? PRIMARY_CELL_TYPE_COLORS.map((entry) => ({ ...entry, count: 0 }))
        : [];
  const cellLegendRows = Math.ceil(cellArrowLegend.length / 2);
  const cellLegendHeight =
    cellArrowLegend.length > 0 ? 10 + cellLegendRows * 4.5 : 0;

  const maxLegendY =
    legY +
    mapBoxH -
    (totalSqMeters > 0 ? 18 : 6) -
    cellLegendHeight;
  let cursorY = legY + 17;
  let legendTruncated = false;

  if (sortedStatusGroups.length === 0) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      zones.length === 0
        ? 'No markers or areas mapped.'
        : 'No assigned FEMTO status.',
      legX + 4,
      cursorY
    );
  } else {
    for (const sGroup of sortedStatusGroups) {
      if (cursorY + 9 > maxLegendY) {
        legendTruncated = true;
        break;
      }

      // Status section header bar
      pdf.setFillColor(226, 232, 240);
      pdf.roundedRect(legX + 3.5, cursorY - 3.6, legendW - 7, 5.2, 0.8, 0.8, 'F');

      const rawStatus = sGroup.status;
      const displayStatus =
        rawStatus === 'Pending'
          ? 'Coverage Log Pending'
          : rawStatus === 'Completed'
            ? 'Coverage Log Completed'
            : rawStatus;

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.6);
      pdf.setTextColor(15, 23, 42);
      const statusLabel =
        displayStatus.length > 28
          ? `${displayStatus.slice(0, 27)}...`
          : displayStatus;
      pdf.text(statusLabel, legX + 5, cursorY);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(71, 85, 105);
      pdf.text(`${sGroup.count}`, legX + legendW - 5, cursorY, {
        align: 'right',
      });

      cursorY += 6.2;

      const sortedSubs = Array.from(sGroup.subGroups.values()).sort(
        (a, b) => b.count - a.count || b.sqMeters - a.sqMeters
      );

      for (const sub of sortedSubs) {
        if (cursorY + 6.5 > maxLegendY) {
          legendTruncated = true;
          break;
        }

        const cleanHex = sub.color.replace('#', '');
        const num = parseInt(cleanHex, 16);
        const r = Number.isNaN(num) ? 13 : (num >> 16) & 255;
        const g = Number.isNaN(num) ? 148 : (num >> 8) & 255;
        const b = Number.isNaN(num) ? 136 : num & 255;

        pdf.setFillColor(r, g, b);
        pdf.rect(legX + 5, cursorY - 2.6, 2.8, 2.8, 'F');

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.5);
        pdf.setTextColor(15, 23, 42);
        const catText =
          sub.category.length > 19
            ? `${sub.category.slice(0, 18)}...`
            : sub.category;
        pdf.text(`${catText} (${sub.count})`, legX + 9.5, cursorY);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(6.8);
        pdf.setTextColor(71, 85, 105);
        const parts: string[] = [];
        if (sub.mobileSites > 0) {
          parts.push(
            `${sub.mobileSites} ${sub.mobileSites === 1 ? 'Site' : 'Sites'}`
          );
        }
        if (sub.markers > 0) {
          parts.push(
            `${sub.markers} ${sub.markers === 1 ? 'Marker' : 'Markers'}`
          );
        }
        if (sub.sqMeters > 0) {
          parts.push(formatAreaHectares(sub.sqMeters / 10000));
        } else if (sub.polygons > 0) {
          parts.push(`${sub.polygons} ${sub.polygons === 1 ? 'Area' : 'Areas'}`);
        }
        pdf.text(parts.join(' · ') || 'Point', legX + 9.5, cursorY + 3.2);
        cursorY += 7.2;
      }

      if (legendTruncated) break;
      cursorY += 1.5;
    }

    if (legendTruncated) {
      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(6.8);
      pdf.setTextColor(100, 116, 139);
      pdf.text('Full schedule on Page 2...', legX + 5, maxLegendY + 1.5);
    }
  }

  // Cell Type Arrows reference (uniform across all mobile sites)
  if (cellArrowLegend.length > 0) {
    const cellBoxTop =
      legY + mapBoxH - (totalSqMeters > 0 ? 15 : 3) - cellLegendHeight;
    pdf.setDrawColor(226, 232, 240);
    pdf.line(legX + 4, cellBoxTop, legX + legendW - 4, cellBoxTop);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(71, 85, 105);
    pdf.text('CELL TYPE ARROWS (ALL SITES)', legX + 4, cellBoxTop + 4);

    cellArrowLegend.forEach((entry, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const itemX = legX + 4 + col * ((legendW - 8) / 2);
      const itemY = cellBoxTop + 8.5 + row * 4.5;

      const cleanHex = entry.color.replace('#', '');
      const num = parseInt(cleanHex, 16);
      const r = Number.isNaN(num) ? 37 : (num >> 16) & 255;
      const g = Number.isNaN(num) ? 99 : (num >> 8) & 255;
      const b = Number.isNaN(num) ? 235 : num & 255;

      // Small directional arrow swatch
      pdf.setDrawColor(r, g, b);
      pdf.setLineWidth(0.7);
      pdf.line(itemX, itemY - 1, itemX + 3.8, itemY - 1);
      pdf.setFillColor(r, g, b);
      pdf.triangle(
        itemX + 5.2,
        itemY - 1,
        itemX + 3.3,
        itemY - 2,
        itemX + 3.3,
        itemY,
        'F'
      );

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.8);
      pdf.setTextColor(15, 23, 42);
      const label =
        entry.cellType.length > 13
          ? `${entry.cellType.slice(0, 12)}..`
          : entry.cellType;
      pdf.text(label, itemX + 6.5, itemY);
    });
  }

  // Total Surveyed Area footer inside legend
  if (totalSqMeters > 0) {
    const footY = legY + mapBoxH - 11;
    pdf.setDrawColor(226, 232, 240);
    pdf.line(legX + 4, footY - 4, legX + legendW - 4, footY - 4);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text('Total Surveyed Area', legX + 4, footY);
    pdf.setFont('helvetica', 'normal');
    pdf.text(
      `${formatAreaHectares(totalSqMeters / 10000)} (${formatAreaSqMeters(totalSqMeters)})`,
      legX + 4,
      footY + 4
    );
  }

  // 6. Add Page 2: Detailed Markers & Areas Directory Table if features exist
  if (zones.length > 0) {
    type ScheduleBucketKey = 'dhiraagu_site' | 'femto_installed' | 'pending' | 'other';
    interface ScheduleBucket {
      key: ScheduleBucketKey;
      legendLabel: string;
      sectionTitle: string;
      rgb: [number, number, number];
      tintRgb: [number, number, number];
      items: GisZoneFeature[];
    }

    const parseHexRgb = (hex: string): [number, number, number] => {
      const clean = hex.replace('#', '');
      const full =
        clean.length === 3
          ? clean
              .split('')
              .map((c) => c + c)
              .join('')
          : clean;
      const num = parseInt(full, 16);
      if (Number.isNaN(num)) return [13, 148, 136];
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    };

    const classifyForSchedule = (z: GisZoneFeature): ScheduleBucketKey => {
      if (z.shapeType === 'mobile_site') return 'dhiraagu_site';
      const femto = (z.femtoStatus || '').trim();
      const log = (z.coverageLog || '').trim();
      if (
        femto === '4G FEMTO' ||
        femto === '3G & 4G FEMTO' ||
        log === 'Completed'
      ) {
        return 'femto_installed';
      }
      if (log === 'Pending') {
        return 'pending';
      }
      const [r, g, b] = parseHexRgb(z.color);
      if (b >= 140 && b > r + 40 && b > g) return 'dhiraagu_site';
      if (g >= 110 && g > r + 30 && g >= b) return 'femto_installed';
      if (r >= 150 && r > g + 45 && r > b + 45) return 'pending';
      return 'other';
    };

    const buckets: ScheduleBucket[] = [
      {
        key: 'dhiraagu_site',
        legendLabel: 'Blue - Dhiraagu Site',
        sectionTitle: 'Dhiraagu Site',
        rgb: [37, 99, 235],
        tintRgb: [239, 246, 255],
        items: [],
      },
      {
        key: 'femto_installed',
        legendLabel: 'Green - FEMTO Installed',
        sectionTitle: 'FEMTO Installed',
        rgb: [5, 150, 105],
        tintRgb: [236, 253, 245],
        items: [],
      },
      {
        key: 'pending',
        legendLabel: 'Red - Pending',
        sectionTitle: 'Pending',
        rgb: [220, 38, 38],
        tintRgb: [254, 242, 242],
        items: [],
      },
      {
        key: 'other',
        legendLabel: 'Other',
        sectionTitle: 'Other Features',
        rgb: [100, 116, 139],
        tintRgb: [248, 250, 252],
        items: [],
      },
    ];

    const bucketByKey = new Map<ScheduleBucketKey, ScheduleBucket>(
      buckets.map((b) => [b.key, b])
    );

    for (const z of zones) {
      const key = classifyForSchedule(z);
      bucketByKey.get(key)?.items.push(z);
    }

    for (const b of buckets) {
      b.items.sort((a, c) =>
        (a.label || 'Unnamed').localeCompare(c.label || 'Unnamed')
      );
    }

    pdf.addPage();
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(15, 23, 42);
    pdf.text(`${title} — Markers & Areas Schedule`, margin, 14);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(
      `Center: ${FUVAHMULAH_CENTER.lat.toFixed(4)}, ${FUVAHMULAH_CENTER.lng.toFixed(4)} | Generated ${dateStr} | ${zones.length} Total Features`,
      margin,
      19.5
    );

    // Page 2 Schedule Legend Bar: Blue - Dhiraagu Site | Green - FEMTO Installed | Red - Pending
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(margin, 23, pageW - margin * 2, 9.5, 1.2, 1.2, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    pdf.text('LEGEND:', margin + 4, 29);

    const legendEntries: Array<{
      x: number;
      bucket: ScheduleBucket;
    }> = [
      { x: margin + 26, bucket: buckets[0] },
      { x: margin + 106, bucket: buckets[1] },
      { x: margin + 194, bucket: buckets[2] },
    ];

    for (const entry of legendEntries) {
      const [r, g, b] = entry.bucket.rgb;
      pdf.setFillColor(r, g, b);
      pdf.roundedRect(entry.x, 26.2, 3.6, 3.6, 0.5, 0.5, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.2);
      pdf.setTextColor(15, 23, 42);
      pdf.text(
        `${entry.bucket.legendLabel} (${entry.bucket.items.length})`,
        entry.x + 5.5,
        29
      );
    }

    let rowY = 39;
    const drawTableHeader = (y: number) => {
      pdf.setFillColor(241, 245, 249);
      pdf.rect(margin, y - 4.5, pageW - margin * 2, 7, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(15, 23, 42);
      pdf.text('Label', margin + 6, y);
      pdf.text('Type', margin + 44, y);
      pdf.text('Ward', margin + 63, y);
      pdf.text('Coverage', margin + 87, y);
      pdf.text('FEMTO Status', margin + 111, y);
      pdf.text('Coverage Log', margin + 139, y);
      pdf.text('Coordinates / Area', margin + 163, y);
      pdf.text('Notes', margin + 218, y);
    };

    drawTableHeader(rowY);
    rowY += 7.5;

    const activeBuckets = buckets.filter((b) => b.items.length > 0);

    for (const bucket of activeBuckets) {
      // Prevent orphaned group header near bottom of page
      if (rowY > pageH - 20) {
        pdf.addPage();
        rowY = 20;
        drawTableHeader(rowY);
        rowY += 7.5;
      }

      // Legend group section header row
      pdf.setFillColor(
        bucket.tintRgb[0],
        bucket.tintRgb[1],
        bucket.tintRgb[2]
      );
      pdf.rect(margin, rowY - 4.2, pageW - margin * 2, 6.2, 'F');

      pdf.setFillColor(bucket.rgb[0], bucket.rgb[1], bucket.rgb[2]);
      pdf.rect(margin + 1.5, rowY - 2.6, 3, 3, 'F');

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.2);
      pdf.setTextColor(15, 23, 42);
      pdf.text(
        `${bucket.legendLabel} (${bucket.items.length})`,
        margin + 6,
        rowY
      );
      rowY += 6.8;

      for (const z of bucket.items) {
        if (rowY > pageH - 14) {
          pdf.addPage();
          rowY = 20;
          drawTableHeader(rowY);
          rowY += 7.5;
        }

        const [r, g, b] = parseHexRgb(z.color);
        pdf.setFillColor(r, g, b);
        pdf.rect(margin + 1.5, rowY - 2.7, 2.8, 2.8, 'F');

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(15, 23, 42);
        const label = (z.label || 'Unnamed').slice(0, 20);
        pdf.text(label, margin + 6, rowY);

        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(51, 65, 85);
        const typeLabel =
          z.shapeType === 'mobile_site'
            ? 'Mobile Site'
            : z.shapeType === 'marker'
              ? 'Marker'
              : z.shapeType === 'rectangle'
                ? 'Rectangle'
                : 'Polygon';
        pdf.text(typeLabel, margin + 44, rowY);
        pdf.text((z.category || '').slice(0, 12), margin + 63, rowY);
        pdf.text((z.coverage || '-').slice(0, 12), margin + 87, rowY);
        pdf.text((z.femtoStatus || '-').slice(0, 14), margin + 111, rowY);
        pdf.text((z.coverageLog || '-').slice(0, 11), margin + 139, rowY);

        const metricText =
          z.geometryType === 'Point'
            ? `${z.centroid.lat.toFixed(6)}, ${z.centroid.lng.toFixed(6)}`
            : `${formatAreaHectares(z.areaHectares)} (${formatAreaSqMeters(z.areaSqMeters)})`;
        pdf.text(metricText, margin + 163, rowY);

        const cellInfo =
          z.shapeType === 'mobile_site' && z.cells && z.cells.length > 0
            ? formatCellsSummary(z.cells)
            : '';
        const combinedNotes = [cellInfo, z.notes || '']
          .filter(Boolean)
          .join(' | ');
        const notesText = (combinedNotes || '-').replace(/\s+/g, ' ').slice(0, 34);
        pdf.text(notesText, margin + 218, rowY);

        pdf.setDrawColor(241, 245, 249);
        pdf.line(margin, rowY + 2, pageW - margin, rowY + 2);
        rowY += 6.5;
      }

      rowY += 2;
    }
  }

  const filename = `fuvahmulah-gis-${new Date().toISOString().slice(0, 10)}.pdf`;
  pdf.save(filename);
}
