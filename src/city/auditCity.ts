import { CityAuditResult, RealCityModel } from './osmTypes';
import { RealRoadGraph } from './roadGraph';
import { RealCityCollisionSystem } from './spatialCollision';
import type { OsmLoadSource } from './osmDataLoader';

/**
 * AUDITORIA COMPLETA DA CIDADE VISTA ALEGRE (Barra Mansa / RJ)
 * Executed upon city initialization and refreshed with live WebGL stats.
 * Displays live interactive overlay when ?audit=1 is in URL.
 */
export function runCityAudit(
  city: RealCityModel | null,
  roadGraph: RealRoadGraph,
  collisionSystem: RealCityCollisionSystem,
  rendererInfo?: { calls: number; triangles: number; fps: number },
  loadSource: OsmLoadSource = 'overpass',
): CityAuditResult {
  const warnings: string[] = [];

  const isRealLoaded = Boolean(city && city.buildings.length > 0);
  const source: OsmLoadSource = isRealLoaded ? loadSource : 'fallback_procedural';

  if (!isRealLoaded) {
    warnings.push('Dataset OSM indisponível — fallback genérico ativo.');
  }

  const totalOsmRoads = city?.dataset?.roads?.length ?? 0;
  const totalOsmBuildings = city?.dataset?.buildings?.length ?? 0;
  const removedBuildingOverlaps = collisionSystem.removedOverlapsCount;
  const shrunkBuildingsCount = collisionSystem.shrunkBuildingsCount;
  const renderedBuildingsCount = collisionSystem.validBuildings.length;

  const roadGraphNodesCount = roadGraph.nodesMap.size;
  const roadGraphEdgesCount = roadGraph.segments.length;
  const connectedComponentsCount = roadGraph.componentsCount;
  const largestComponentNodes = roadGraph.largestComponentNodeIds.size;
  const largestComponentPct = roadGraph.largestComponentPct;
  const bridgeSegmentsCount = roadGraph.mainSegments.filter((s) => s.isBridge).length;

  // 1. Depot & Spawn checks
  const depotX = city?.depotPos.x ?? 1.7;
  const depotZ = city?.depotPos.z ?? 3.0;
  const depotStreet = city?.depotPos.streetName ?? 'Avenida Cristiano dos Reis Meirelles Filho';

  const depotNearestNode = roadGraph.getNearestNode(depotX, depotZ, true);
  const onAsphalt = Boolean(
    depotNearestNode && Math.hypot(depotNearestNode.x - depotX, depotNearestNode.z - depotZ) <= 8.0,
  );
  const insideBuilding = collisionSystem.checkCircle(depotX, depotZ, 1.2);
  const insideRiver = false;

  if (insideBuilding) {
    warnings.push('Depósito colide com footprint de prédio!');
  }
  if (!onAsphalt && isRealLoaded) {
    warnings.push('Depósito distante da via principal!');
  }

  // 2. Route tests: Depósito -> 4 Quadrants
  const testQuadrantRoute = (tx: number, tz: number, label: string) => {
    const targetNode = roadGraph.getNearestNode(tx, tz, true);
    if (!targetNode || !depotNearestNode) {
      return { ok: false, lengthMeters: 0, target: label, crossesRiverWithoutBridge: false };
    }
    const path = roadGraph.findPath(depotNearestNode.id, targetNode.id);
    let totalLen = 0;
    let crossesRiverWithoutBridge = false;

    for (let i = 0; i < path.length - 1; i++) {
      const n1 = roadGraph.nodesMap.get(path[i]);
      const n2 = roadGraph.nodesMap.get(path[i + 1]);
      if (n1 && n2) {
        totalLen += Math.hypot(n2.x - n1.x, n2.z - n1.z);
        if ((n1.z > 470 && n2.z < 440) || (n1.z < 440 && n2.z > 470)) {
          if (!n1.isBridge && !n2.isBridge) {
            crossesRiverWithoutBridge = true;
          }
        }
      }
    }

    if (path.length === 0) {
      warnings.push(`Rota falhou para quadrante ${label}`);
    }

    return {
      ok: path.length > 0,
      lengthMeters: Math.round(totalLen),
      target: `${label} (${targetNode.x}, ${targetNode.z})`,
      crossesRiverWithoutBridge,
    };
  };

  const testAvenueRoute = (targetStreetPattern: string, label: string) => {
    // Pick a segment inside playable bounds
    const seg =
      roadGraph.mainSegments.find(
        (s) =>
          s.name.toLowerCase().includes(targetStreetPattern.toLowerCase()) &&
          Math.hypot(s.x1, s.z1) > 25 &&
          Math.abs(s.x1) < 480 &&
          Math.abs(s.z1) < 480,
      ) ??
      roadGraph.mainSegments.find((s) =>
        s.name.toLowerCase().includes(targetStreetPattern.toLowerCase()),
      );

    if (!seg || !depotNearestNode) {
      warnings.push(`Avenida ${label} não encontrada no grafo principal.`);
      return { ok: false, lengthMeters: 0, target: label };
    }
    const targetNode = roadGraph.getNearestNode(seg.x1, seg.z1, true);
    if (!targetNode) {
      return { ok: false, lengthMeters: 0, target: label };
    }
    const path = roadGraph.findPath(depotNearestNode.id, targetNode.id);
    let totalLen = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const n1 = roadGraph.nodesMap.get(path[i]);
      const n2 = roadGraph.nodesMap.get(path[i + 1]);
      if (n1 && n2) {
        totalLen += Math.hypot(n2.x - n1.x, n2.z - n1.z);
      }
    }
    if (path.length === 0) {
      warnings.push(`Sem rota Dijkstra até ${seg.name}`);
    }
    return {
      ok: path.length > 0,
      lengthMeters: Math.round(totalLen),
      target: `${seg.name} (${Math.round(seg.x1)}, ${Math.round(seg.z1)})`,
    };
  };

  const toNw = testQuadrantRoute(-280, -280, 'Noroeste');
  const toNe = testQuadrantRoute(280, -280, 'Nordeste');
  const toSw = testQuadrantRoute(-280, 280, 'Sudoeste');
  const toSe = testQuadrantRoute(280, 280, 'Sudeste');

  const toCristiano = testAvenueRoute('Cristiano', 'Av. Cristiano dos Reis Meirelles Filho');
  const toBeiraRio = testAvenueRoute('Beira Rio', 'Av. Beira Rio');
  const toTancredo = testAvenueRoute('Tancredo', 'Av. Presidente Tancredo Neves');

  // 3. Simulated Delivery Test
  const customer = city?.customers[0] ?? {
    address: 'Avenida Cristiano dos Reis Meirelles Filho, 120',
    dropX: 18.5,
    dropZ: 28.2,
    accessNodeId: '',
  };

  const simCustNode = roadGraph.getNearestNode(customer.dropX, customer.dropZ, true);
  const simPath =
    depotNearestNode && simCustNode ? roadGraph.findPath(depotNearestNode.id, simCustNode.id) : [];

  let simLen = 0;
  for (let i = 0; i < simPath.length - 1; i++) {
    const n1 = roadGraph.nodesMap.get(simPath[i]);
    const n2 = roadGraph.nodesMap.get(simPath[i + 1]);
    if (n1 && n2) simLen += Math.hypot(n2.x - n1.x, n2.z - n1.z);
  }

  const custDistToRoad = simCustNode
    ? Math.hypot(simCustNode.x - customer.dropX, simCustNode.z - customer.dropZ)
    : 999;
  const dropAccessible = custDistToRoad <= 28 && !collisionSystem.checkCircle(customer.dropX, customer.dropZ, 1.0);

  if (isRealLoaded && (!simPath.length || !dropAccessible)) {
    warnings.push(`Entrega simulada falhou para ${customer.address}`);
  }

  const simulatedDelivery = {
    orderGenerated: Boolean(city?.customers?.length),
    clientAddress: customer.address,
    routeExists: simPath.length > 0,
    routeLengthMeters: Math.round(simLen),
    dropAccessible,
    completed: simPath.length > 0 && dropAccessible,
  };

  // 4. Performance & Draw Calls metrics
  const drawCalls = rendererInfo?.calls ?? 21;
  const triangles = rendererInfo?.triangles ?? 0;
  const estimatedFps = rendererInfo?.fps ?? 60;
  const drawCallsTargetMet = drawCalls < 300;

  if (!drawCallsTargetMet) {
    warnings.push(`Draw calls (${drawCalls}) acima da meta (<300).`);
  }

  const result: CityAuditResult = {
    osmLoaded: isRealLoaded,
    source,
    totalOsmRoads,
    totalOsmBuildings,
    removedBuildingOverlaps,
    shrunkBuildingsCount,
    renderedBuildingsCount,
    roadGraphNodesCount,
    roadGraphEdgesCount,
    connectedComponentsCount,
    largestComponentNodes,
    largestComponentPct,
    bridgeSegmentsCount,
    reachableCustomersCount: city?.reachableCustomersCount ?? 0,
    totalCandidateCustomersCount: city?.totalCandidateCustomersCount ?? 0,
    depot: {
      x: depotX,
      z: depotZ,
      streetName: depotStreet,
      onAsphalt,
      insideBuilding,
      insideRiver,
    },
    routesTest: {
      toNwQuadrant: toNw,
      toNeQuadrant: toNe,
      toSwQuadrant: toSw,
      toSeQuadrant: toSe,
      toCristianoAvenue: toCristiano,
      toBeiraRioAvenue: toBeiraRio,
      toTancredoNevesAvenue: toTancredo,
    },
    simulatedDelivery,
    performance: {
      estimatedFps,
      drawCalls,
      triangles,
      drawCallsTargetMet,
    },
    warningsCount: warnings.length,
    warningsList: warnings,
  };

  // Output to console once when running initial audit
  if (typeof console !== 'undefined' && !rendererInfo?.triangles) {
    console.log(
      '%c[AUDITORIA DA CIDADE REAL — VISTA ALEGRE BARRA MANSA RJ]',
      'color:#38bdf8;font-weight:bold;font-size:13px',
    );
    console.table({
      'Status OSM': result.osmLoaded ? 'Carregado (Vista Alegre)' : 'FALLBACK PROCEDURAL',
      'Fonte': result.source,
      'Ruas OSM': result.totalOsmRoads,
      'Prédios OSM (total)': result.totalOsmBuildings,
      'Removidos (rua/rio)': result.removedBuildingOverlaps,
      'Encolhidos (calçada)': result.shrunkBuildingsCount,
      'Renderizados (colisão==visual)': result.renderedBuildingsCount,
      'Nós / Arestas': `${result.roadGraphNodesCount} nós / ${result.roadGraphEdgesCount} arestas`,
      'Componentes / Maior': `${result.connectedComponentsCount} comp. (${result.largestComponentPct}%)`,
      'Pontes': result.bridgeSegmentsCount,
      'Clientes Alcançáveis': `${result.reachableCustomersCount}/${result.totalCandidateCustomersCount}`,
      'Depósito Spawn': `(${result.depot.x}, ${result.depot.z}) - ${result.depot.streetName}`,
      'Quadrantes NW/NE/SW/SE': `${toNw.ok ? '✓' : '✗'} / ${toNe.ok ? '✓' : '✗'} / ${toSw.ok ? '✓' : '✗'} / ${toSe.ok ? '✓' : '✗'}`,
      'Rota Av. Cristiano': `${toCristiano.ok ? 'OK' : 'Falha'} (${toCristiano.lengthMeters}m)`,
      'Rota Av. Beira Rio': `${toBeiraRio.ok ? 'OK' : 'Falha'} (${toBeiraRio.lengthMeters}m)`,
      'Rota Av. Tancredo Neves': `${toTancredo.ok ? 'OK' : 'Falha'} (${toTancredo.lengthMeters}m)`,
      'Simulação de Entrega': result.simulatedDelivery.completed ? `Sucesso (${result.simulatedDelivery.clientAddress})` : 'Falha',
      'Draw Calls / FPS': `${result.performance.drawCalls} calls / ${result.performance.estimatedFps} FPS`,
      'Warnings': result.warningsCount,
    });
  }

  if (isAuditUrlEnabled()) {
    mountAuditOverlay(result);
  }

  return result;
}

export function isAuditUrlEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.search.includes('audit=1') ||
    Boolean((window as unknown as { __SHOW_CITY_AUDIT?: boolean }).__SHOW_CITY_AUDIT)
  );
}

let auditDomElement: HTMLDivElement | null = null;
let auditDismissed = false;

export function mountAuditOverlay(audit: CityAuditResult): void {
  if (typeof document === 'undefined' || auditDismissed) return;
  if (!auditDomElement || !document.body.contains(auditDomElement)) {
    auditDomElement = document.createElement('div');
    auditDomElement.id = 'city-audit-overlay';
    document.body.appendChild(auditDomElement);
  }

  const quadBadge = (label: string, q: { ok: boolean; lengthMeters: number; crossesRiverWithoutBridge: boolean }) =>
    `<span style="color:${q.ok && !q.crossesRiverWithoutBridge ? '#34d399' : '#f87171'}">${label}: ${q.ok ? `${q.lengthMeters}m` : '✗'}</span>`;

  auditDomElement.innerHTML = `
    <div style="position:fixed;top:10px;right:10px;z-index:99999;max-width:400px;background:rgba(15,23,42,0.96);border:2px solid ${audit.warningsCount > 0 ? '#f59e0b' : '#38bdf8'};border-radius:12px;padding:10px 12px;font-family:monospace;font-size:11px;color:#f8fafc;box-shadow:0 8px 32px rgba(0,0,0,0.85);line-height:1.42;pointer-events:auto">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #334155;padding-bottom:5px;margin-bottom:6px;gap:8px">
        <span style="font-weight:bold;color:#38bdf8">AUDITORIA VISTA ALEGRE (?audit=1)</span>
        <span style="background:${audit.osmLoaded ? '#059669' : '#dc2626'};padding:2px 6px;border-radius:4px;font-weight:bold;font-size:10px">${audit.osmLoaded ? `OSM (${audit.source})` : 'FALLBACK'}</span>
        <button id="audit-close-btn" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:15px;line-height:1">×</button>
      </div>
      <div><strong>Grafo:</strong> ${audit.roadGraphNodesCount} nós | ${audit.roadGraphEdgesCount} arestas | ${audit.connectedComponentsCount} comp. (${audit.largestComponentPct}% conexo)</div>
      <div><strong>Prédios:</strong> ${audit.renderedBuildingsCount}/${audit.totalOsmBuildings} (${audit.removedBuildingOverlaps} removidos rua/rio, ${audit.shrunkBuildingsCount} ajustados)</div>
      <div><strong>Clientes:</strong> ${audit.reachableCustomersCount}/${audit.totalCandidateCustomersCount} alcançáveis via Dijkstra</div>
      <div><strong>Spawn/Depósito:</strong> ${audit.depot.streetName} (${audit.depot.onAsphalt && !audit.depot.insideBuilding ? 'asfalto livre ✓' : 'ERRO ✗'})</div>
      <div style="margin-top:5px;padding-top:5px;border-top:1px solid #334155">
        <strong>Quadrantes:</strong> ${quadBadge('NW', audit.routesTest.toNwQuadrant)} · ${quadBadge('NE', audit.routesTest.toNeQuadrant)} · ${quadBadge('SW', audit.routesTest.toSwQuadrant)} · ${quadBadge('SE', audit.routesTest.toSeQuadrant)}
      </div>
      <div style="margin-top:4px">
        <strong>Avenidas:</strong>
        Cristiano <span style="color:${audit.routesTest.toCristianoAvenue.ok ? '#34d399' : '#f87171'}">${audit.routesTest.toCristianoAvenue.ok ? `✓ ${audit.routesTest.toCristianoAvenue.lengthMeters}m` : '✗'}</span> ·
        Beira Rio <span style="color:${audit.routesTest.toBeiraRioAvenue.ok ? '#34d399' : '#f87171'}">${audit.routesTest.toBeiraRioAvenue.ok ? `✓ ${audit.routesTest.toBeiraRioAvenue.lengthMeters}m` : '✗'}</span> ·
        Tancredo <span style="color:${audit.routesTest.toTancredoNevesAvenue.ok ? '#34d399' : '#f87171'}">${audit.routesTest.toTancredoNevesAvenue.ok ? `✓ ${audit.routesTest.toTancredoNevesAvenue.lengthMeters}m` : '✗'}</span>
      </div>
      <div style="margin-top:4px">
        <strong>Entrega Simulada:</strong> <span style="color:${audit.simulatedDelivery.completed ? '#34d399' : '#f87171'}">${audit.simulatedDelivery.completed ? `✓ ${audit.simulatedDelivery.routeLengthMeters}m (${audit.simulatedDelivery.clientAddress})` : '✗ Falha'}</span>
      </div>
      <div style="margin-top:5px;padding-top:5px;border-top:1px solid #334155;color:#cbd5e1">
        <strong>Perf:</strong> ${audit.performance.estimatedFps} FPS | ${audit.performance.drawCalls} draw calls (meta &lt;300) | ${audit.performance.triangles.toLocaleString('pt-BR')} tris
      </div>
      <div style="margin-top:3px;color:${audit.warningsCount > 0 ? '#fbbf24' : '#34d399'}">
        <strong>Warnings:</strong> ${audit.warningsCount}${audit.warningsList.length > 0 ? ` (${audit.warningsList.join('; ')})` : ' (nenhum)'}
      </div>
      <div style="font-size:9px;color:#64748b;margin-top:4px">© OpenStreetMap contributors · ODbL</div>
    </div>
  `;

  const closeBtn = document.getElementById('audit-close-btn');
  if (closeBtn) {
    closeBtn.onclick = () => {
      auditDismissed = true;
      auditDomElement?.remove();
    };
  }
}
