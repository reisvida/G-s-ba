import React, { useEffect, useRef } from 'react';
import { CITY_LANDMARKS, CITY_PARK_RECT, ROAD_SEGMENTS, WORLD_POIS } from '../game/WorldLayout';
import { RIVER_BOUNDS } from '../game/ProceduralCityGenerator';
import { ActiveDeliveryPhase, DeliveryOrder } from '../types/game';

interface MapRoadItem {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
  isBridge?: boolean;
  surface?: string;
}

interface MinimapProps {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  trafficDots?: { x: number; z: number }[];
  remotePlayerDots?: {
    id: string;
    name: string;
    x: number;
    z: number;
    yaw: number;
    colorHex: number;
    isBot: boolean;
  }[];
  activeOrder: DeliveryOrder | null;
  deliveryPhase: ActiveDeliveryPhase | null;
  customWaypoint: { x: number; z: number; label: string } | null;
  districtName: string;
  streetName?: string;
  parkedVehicles?: { typeId: string; x: number; z: number; isMoto: boolean }[];
  realCityActive?: boolean;
  routeWaypoints?: { x: number; z: number }[];
  mapRoads?: MapRoadItem[];
  mapDepotPos?: { x: number; z: number } | null;
  mapPois?: { type: string; name?: string; x: number; z: number }[];
  mapAreas?: { kind: string; name: string; pts: [number, number][] }[];
}

export const Minimap: React.FC<MinimapProps> = ({
  playerX,
  playerZ,
  playerYaw,
  trafficDots = [],
  remotePlayerDots = [],
  activeOrder,
  deliveryPhase,
  customWaypoint,
  districtName,
  streetName,
  parkedVehicles = [],
  realCityActive = false,
  routeWaypoints,
  mapRoads,
  mapDepotPos,
  mapPois,
  mapAreas,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 136;
    const half = size / 2;
    const scale = realCityActive ? 0.34 : 0.4; // readable zoom showing full surrounding blocks

    ctx.clearRect(0, 0, size, size);

    // Circular radar background (high-contrast daylight-friendly cartographic slate)
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric range rings
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.14)';
    ctx.lineWidth = 1;
    [26, 52].forEach((r) => {
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.stroke();
    });

    const toRadar = (wx: number, wz: number) => ({
      rx: half + (wx - playerX) * scale,
      ry: half + (wz - playerZ) * scale,
    });

    const hasRealRoads = Boolean(realCityActive && mapRoads && mapRoads.length > 0);

    if (hasRealRoads && mapAreas && mapAreas.length > 0) {
      // Draw real OSM waterways and parks only when present in dataset (no fake river!)
      for (let i = 0; i < mapAreas.length; i++) {
        const area = mapAreas[i];
        if (!area.pts || area.pts.length < 2) continue;
        if (area.kind === 'river') {
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 4.2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          for (let j = 0; j < area.pts.length; j++) {
            const p = toRadar(area.pts[j][0], area.pts[j][1]);
            if (j === 0) ctx.moveTo(p.rx, p.ry);
            else ctx.lineTo(p.rx, p.ry);
          }
          ctx.stroke();
        } else if (area.pts.length >= 3) {
          ctx.fillStyle = area.kind === 'water' ? '#0284c7' : '#2d5a34';
          ctx.beginPath();
          for (let j = 0; j < area.pts.length; j++) {
            const p = toRadar(area.pts[j][0], area.pts[j][1]);
            if (j === 0) ctx.moveTo(p.rx, p.ry);
            else ctx.lineTo(p.rx, p.ry);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (!hasRealRoads) {
      // Draw procedural river channel
      ctx.fillStyle = '#0284c7';
      const rSouthTL = toRadar(RIVER_BOUNDS.southMinX, RIVER_BOUNDS.southMinZ);
      const rSouthBR = toRadar(RIVER_BOUNDS.southMaxX, RIVER_BOUNDS.southMaxZ);
      ctx.fillRect(rSouthTL.rx, rSouthTL.ry, rSouthBR.rx - rSouthTL.rx, rSouthBR.ry - rSouthTL.ry);
      const rEastTL = toRadar(RIVER_BOUNDS.eastMinX, RIVER_BOUNDS.eastMinZ);
      const rEastBR = toRadar(RIVER_BOUNDS.eastMaxX, RIVER_BOUNDS.eastMaxZ);
      ctx.fillRect(rEastTL.rx, rEastTL.ry, rEastBR.rx - rEastTL.rx, rEastBR.ry - rEastTL.ry);

      // Draw Praça green square
      const parkTL = toRadar(
        CITY_PARK_RECT.x - CITY_PARK_RECT.w * 0.5,
        CITY_PARK_RECT.z - CITY_PARK_RECT.d * 0.5,
      );
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(parkTL.rx, parkTL.ry, CITY_PARK_RECT.w * scale, CITY_PARK_RECT.d * scale);
    }

    // Draw Roads — casing pass first for crisp high-contrast street readability
    const roadsToDraw: MapRoadItem[] = hasRealRoads
      ? mapRoads!
      : ROAD_SEGMENTS.map((seg) => ({
          x1: seg.x1,
          z1: seg.z1,
          x2: seg.x2,
          z2: seg.z2,
          width: seg.width,
          isBridge: seg.id === 'ew_ponte_rio' || seg.id === 'ew_ponte_nova',
          surface: seg.surface,
        }));

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Dark casing underneath roads
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    for (let i = 0; i < roadsToDraw.length; i++) {
      const seg = roadsToDraw[i];
      if (Math.max(Math.abs(seg.x1 - playerX), Math.abs(seg.x2 - playerX)) > 290 && Math.abs(seg.x1 - playerX) > 260) {
        continue;
      }
      if (Math.max(Math.abs(seg.z1 - playerZ), Math.abs(seg.z2 - playerZ)) > 290 && Math.abs(seg.z1 - playerZ) > 260) {
        continue;
      }
      const p1 = toRadar(seg.x1, seg.z1);
      const p2 = toRadar(seg.x2, seg.z2);
      ctx.lineWidth = Math.max(3.6, seg.width * scale + 2.0);
      ctx.beginPath();
      ctx.moveTo(p1.rx, p1.ry);
      ctx.lineTo(p2.rx, p2.ry);
      ctx.stroke();
    }

    // 2. Bright legible road surface on top
    for (let i = 0; i < roadsToDraw.length; i++) {
      const seg = roadsToDraw[i];
      if (Math.max(Math.abs(seg.x1 - playerX), Math.abs(seg.x2 - playerX)) > 290 && Math.abs(seg.x1 - playerX) > 260) {
        continue;
      }
      if (Math.max(Math.abs(seg.z1 - playerZ), Math.abs(seg.z2 - playerZ)) > 290 && Math.abs(seg.z1 - playerZ) > 260) {
        continue;
      }
      const p1 = toRadar(seg.x1, seg.z1);
      const p2 = toRadar(seg.x2, seg.z2);
      ctx.strokeStyle = seg.isBridge
        ? '#f8fafc'
        : seg.surface === 'dirt'
          ? '#d6a374'
          : seg.surface === 'alley'
            ? '#94a3b8'
            : seg.width >= 10
              ? '#e2e8f0'
              : '#cbd5e1';
      ctx.lineWidth = Math.max(2.1, seg.width * scale);
      ctx.beginPath();
      ctx.moveTo(p1.rx, p1.ry);
      ctx.lineTo(p2.rx, p2.ry);
      ctx.stroke();
    }

    // Draw Civic Landmarks in procedural mode
    if (!hasRealRoads) {
      CITY_LANDMARKS.forEach((lm) => {
        if (lm.kind === 'bus_stop' || lm.kind === 'plaza' || lm.kind === 'bridge') return;
        const { rx, ry } = toRadar(lm.x, lm.z);
        ctx.fillStyle = lm.kind === 'church' ? '#c084fc' : '#38bdf8';
        ctx.beginPath();
        ctx.rect(rx - 2.6, ry - 2.6, 5.2, 5.2);
        ctx.fill();
      });
    }

    // Draw POIs (Depot, Gas Stations, Workshops, Wholesale)
    const poisToDraw =
      mapPois && mapPois.length > 0
        ? mapPois
        : WORLD_POIS.filter((p) => p.type !== 'speed_camera');
    poisToDraw.forEach((poi) => {
      if (poi.type === 'speed_camera') return;
      const { rx, ry } = toRadar(poi.x, poi.z);
      ctx.fillStyle =
        poi.type === 'depot'
          ? '#f97316'
          : poi.type === 'gas_station'
            ? '#22c55e'
            : poi.type === 'workshop'
              ? '#eab308'
              : '#3b82f6';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(rx, ry, poi.type === 'depot' ? 4.2 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // Draw Live AI Traffic Blips
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    for (let i = 0; i < trafficDots.length; i++) {
      const td = trafficDots[i];
      const { rx, ry } = toRadar(td.x, td.z);
      ctx.beginPath();
      ctx.arc(rx, ry, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw Parked Owned Fleet Vehicles
    for (let i = 0; i < parkedVehicles.length; i++) {
      const pv = parkedVehicles[i];
      const { rx, ry } = toRadar(pv.x, pv.z);
      ctx.fillStyle = pv.isMoto ? '#0ea5e9' : '#fb923c';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.rect(rx - 3.0, ry - 3.0, 6.0, 6.0);
      ctx.fill();
      ctx.stroke();
    }

    // Determine active route target
    let targetX: number | null = null;
    let targetZ: number | null = null;
    let targetColor = '#ef4444';

    if (activeOrder) {
      if (deliveryPhase === 'TO_DEPOT') {
        targetX = mapDepotPos ? mapDepotPos.x : -120;
        targetZ = mapDepotPos ? mapDepotPos.z : 91;
        targetColor = '#06b6d4';
      } else {
        targetX = activeOrder.targetX;
        targetZ = activeOrder.targetZ;
        targetColor = '#ef4444';
      }
    } else if (customWaypoint) {
      targetX = customWaypoint.x;
      targetZ = customWaypoint.z;
      targetColor = '#38bdf8';
    }

    // Draw STREET-FOLLOWING ROUTE POLYLINE (never straight diagonal across blocks!)
    if (routeWaypoints && routeWaypoints.length >= 2) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      for (let i = 0; i < routeWaypoints.length; i++) {
        const rp = toRadar(routeWaypoints[i].x, routeWaypoints[i].z);
        if (i === 0) ctx.moveTo(rp.rx, rp.ry);
        else ctx.lineTo(rp.rx, rp.ry);
      }
      ctx.stroke();

      ctx.strokeStyle = deliveryPhase === 'TO_DEPOT' ? '#22d3ee' : '#38bdf8';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      for (let i = 0; i < routeWaypoints.length; i++) {
        const rp = toRadar(routeWaypoints[i].x, routeWaypoints[i].z);
        if (i === 0) ctx.moveTo(rp.rx, rp.ry);
        else ctx.lineTo(rp.rx, rp.ry);
      }
      ctx.stroke();
    }

    if (targetX !== null && targetZ !== null) {
      const tp = toRadar(targetX, targetZ);

      // Clamp marker to radar edge if far away
      const dx = tp.rx - half;
      const dy = tp.ry - half;
      const dist = Math.hypot(dx, dy);
      const maxR = half - 8;
      const mx = dist > maxR ? half + (dx / dist) * maxR : tp.rx;
      const my = dist > maxR ? half + (dy / dist) * maxR : tp.ry;

      ctx.fillStyle = targetColor;
      ctx.beginPath();
      ctx.arc(mx, my, 4.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Draw Remote Multiplayer Players
    for (let i = 0; i < remotePlayerDots.length; i++) {
      const rp = remotePlayerDots[i];
      const tp = toRadar(rp.x, rp.z);
      const dx = tp.rx - half;
      const dy = tp.ry - half;
      const dist = Math.hypot(dx, dy);
      const maxR = half - 7;
      const mx = dist > maxR ? half + (dx / dist) * maxR : tp.rx;
      const my = dist > maxR ? half + (dy / dist) * maxR : tp.ry;
      const hexCss = `#${rp.colorHex.toString(16).padStart(6, '0')}`;

      ctx.fillStyle = hexCss;
      ctx.beginPath();
      ctx.arc(mx, my, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Draw Player Directional Arrow at Center
    ctx.save();
    ctx.translate(half, half);
    const angle = Math.atan2(Math.sin(playerYaw), Math.cos(playerYaw));
    ctx.rotate(-angle + Math.PI);
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -6.8);
    ctx.lineTo(5.0, 5.2);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5.0, 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Outer metallic ring border
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, half - 1.5, 0, Math.PI * 2);
    ctx.stroke();

    // North-Up compass indicator ('N') at top rim
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(half, 9.5, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', half, 10);
  }, [
    playerX,
    playerZ,
    playerYaw,
    trafficDots,
    remotePlayerDots,
    parkedVehicles,
    activeOrder,
    deliveryPhase,
    customWaypoint,
    realCityActive,
    routeWaypoints,
    mapRoads,
    mapDepotPos,
    mapPois,
    mapAreas,
  ]);

  return (
    <div className="flex flex-col items-center shrink-0">
      <div className="relative w-16 h-16 xl:w-[136px] xl:h-[136px] rounded-full shadow-lg bg-slate-900/95">
        <canvas
          ref={canvasRef}
          width={136}
          height={136}
          className="w-full h-full block rounded-full"
        />
      </div>
      <div className="mt-1 xl:mt-1.5 px-2 xl:px-2.5 py-0.5 rounded bg-slate-950/90 border border-white/15 text-[10px] xl:text-[11px] font-semibold text-slate-100 tracking-wide whitespace-nowrap max-w-[96px] xl:max-w-[148px] truncate text-center">
        {districtName}
      </div>
      {streetName && (
        <div className="hidden xl:block mt-0.5 px-2 py-0.5 rounded bg-emerald-950/90 border border-emerald-500/35 text-[9.5px] font-semibold text-emerald-200 tracking-wide whitespace-nowrap max-w-[148px] truncate text-center">
          {streetName}
        </div>
      )}
    </div>
  );
};
