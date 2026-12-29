import * as THREE from 'three';
import type { BuildingCollider, CircleCollider } from './WorldBuilder';
import { groundHeightAt } from './WorldLayout';

/**
 * 1. FÍSICA E COLISÃO (Equivalente WebGL ao Jolt Physics)
 * Spatial Hash Grid (broadphase O(1)) + substepped continuous collision detection
 * + wall-sliding + dynamic pushable street props (cones, crates, P13 cylinders).
 */
export class SpatialHashGrid {
  private readonly cellSize: number;
  private aabbBuckets = new Map<number, number[]>();
  private circleBuckets = new Map<number, number[]>();
  private aabbs: BuildingCollider[] = [];
  private circles: CircleCollider[] = [];
  private queriedAabbStamp: Int32Array = new Int32Array(0);
  private queriedCircleStamp: Int32Array = new Int32Array(0);
  private currentStamp = 1;

  constructor(cellSize = 24) {
    this.cellSize = cellSize;
  }

  private hashCell(cx: number, cz: number): number {
    // Safe integer hash for world coordinates in [-1000..1000]
    return ((cx + 512) & 0x3ff) | (((cz + 512) & 0x3ff) << 10);
  }

  public rebuild(aabbs: BuildingCollider[], circles: CircleCollider[]): void {
    this.aabbs = aabbs;
    this.circles = circles;
    this.aabbBuckets.clear();
    this.circleBuckets.clear();
    this.queriedAabbStamp = new Int32Array(aabbs.length);
    this.queriedCircleStamp = new Int32Array(circles.length);
    this.currentStamp = 1;

    for (let i = 0; i < aabbs.length; i++) {
      const c = aabbs[i];
      const minCx = Math.floor(c.minX / this.cellSize);
      const maxCx = Math.floor(c.maxX / this.cellSize);
      const minCz = Math.floor(c.minZ / this.cellSize);
      const maxCz = Math.floor(c.maxZ / this.cellSize);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const k = this.hashCell(cx, cz);
          let arr = this.aabbBuckets.get(k);
          if (!arr) {
            arr = [];
            this.aabbBuckets.set(k, arr);
          }
          arr.push(i);
        }
      }
    }

    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      const minCx = Math.floor((c.x - c.radius) / this.cellSize);
      const maxCx = Math.floor((c.x + c.radius) / this.cellSize);
      const minCz = Math.floor((c.z - c.radius) / this.cellSize);
      const maxCz = Math.floor((c.z + c.radius) / this.cellSize);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const k = this.hashCell(cx, cz);
          let arr = this.circleBuckets.get(k);
          if (!arr) {
            arr = [];
            this.circleBuckets.set(k, arr);
          }
          arr.push(i);
        }
      }
    }
  }

  public queryNear(
    x: number,
    z: number,
    radius: number,
    outAabbs: BuildingCollider[],
    outCircles: CircleCollider[],
  ): void {
    outAabbs.length = 0;
    outCircles.length = 0;
    this.currentStamp++;
    if (this.currentStamp > 0x70000000) {
      this.queriedAabbStamp.fill(0);
      this.queriedCircleStamp.fill(0);
      this.currentStamp = 1;
    }
    const stamp = this.currentStamp;

    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCz = Math.floor((z - radius) / this.cellSize);
    const maxCz = Math.floor((z + radius) / this.cellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = this.hashCell(cx, cz);
        const ab = this.aabbBuckets.get(k);
        if (ab) {
          for (let j = 0; j < ab.length; j++) {
            const idx = ab[j];
            if (this.queriedAabbStamp[idx] !== stamp) {
              this.queriedAabbStamp[idx] = stamp;
              outAabbs.push(this.aabbs[idx]);
            }
          }
        }
        const cb = this.circleBuckets.get(k);
        if (cb) {
          for (let j = 0; j < cb.length; j++) {
            const idx = cb[j];
            if (this.queriedCircleStamp[idx] !== stamp) {
              this.queriedCircleStamp[idx] = stamp;
              outCircles.push(this.circles[idx]);
            }
          }
        }
      }
    }
  }
}

export type PushablePropKind = 'cone' | 'crate' | 'cylinder';

interface DynamicProp {
  kind: PushablePropKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  tiltVx: number;
  tiltVz: number;
  radius: number;
  mass: number;
  instanceIdx: number;
  active: boolean;
}

/**
 * Pooled InstancedMesh dynamic pushable street props (traffic cones, wooden crates,
 * spare blue P13 LPG cylinders). Only 3 draw calls total across the entire open world!
 */
export class DynamicPropManager {
  private props: DynamicProp[] = [];
  private coneInst: THREE.InstancedMesh;
  private crateInst: THREE.InstancedMesh;
  private cylInst: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private group = new THREE.Group();

  constructor(scene: THREE.Scene) {
    this.group.name = 'DynamicPushableProps';

    const placements: { kind: PushablePropKind; x: number; z: number }[] = [
      // Visible right near Depósito São Jorge & Rua das Flores spawn!
      { kind: 'cone', x: -108.5, z: 45.2 },
      { kind: 'cone', x: -106.5, z: 45.2 },
      { kind: 'cone', x: -120.2, z: 45.0 },
      { kind: 'crate', x: -119.5, z: 36.2 },
      { kind: 'crate', x: -118.2, z: 36.2 },
      { kind: 'cylinder', x: -121.0, z: 36.4 },
      { kind: 'cylinder', x: -117.5, z: 45.4 },
      // Along Rua das Flores & Av. Brasil corner
      { kind: 'cone', x: -62.0, z: 44.8 },
      { kind: 'cone', x: -59.5, z: 44.8 },
      { kind: 'crate', x: -88.0, z: 34.4 },
      { kind: 'cone', x: -143.0, z: 35.0 },
      { kind: 'cone', x: -143.0, z: 45.0 },
      // Depósito São Jorge yard (-124, 88)
      { kind: 'cone', x: -118.2, z: 80.5 },
      { kind: 'cone', x: -118.2, z: 84.5 },
      { kind: 'crate', x: -117.5, z: 93.0 },
      { kind: 'cylinder', x: -116.5, z: 91.5 },
      { kind: 'cylinder', x: -116.5, z: 92.6 },
      // Gas Station Vila Nova (-24, 66)
      { kind: 'cone', x: -16.0, z: 59.5 },
      { kind: 'cone', x: -16.0, z: 62.5 },
      { kind: 'crate', x: -30.5, z: 72.0 },
      // Centro Av. Central (-50, -60) & (50, -60)
      { kind: 'cone', x: -42.5, z: -53.5 },
      { kind: 'cone', x: -40.5, z: -53.5 },
      { kind: 'crate', x: 57.5, z: -65.5 },
      { kind: 'cone', x: 43.0, z: -53.5 },
      // Industrial & Workshop props
      { kind: 'crate', x: 84.0, z: 162.0 },
      { kind: 'crate', x: 85.4, z: 162.0 },
      { kind: 'cylinder', x: 82.8, z: 162.0 },
      { kind: 'cone', x: 142.0, z: 112.0 },
      { kind: 'cone', x: 142.0, z: 115.0 },
      { kind: 'cylinder', x: 178.0, z: 192.0 },
      { kind: 'cylinder', x: 179.0, z: 192.0 },
      { kind: 'crate', x: -118.0, z: 160.0 },
      // Morro & Jardim accents
      { kind: 'cone', x: -194.0, z: -104.0 },
      { kind: 'crate', x: -174.0, z: -115.0 },
      { kind: 'cone', x: 208.0, z: -98.0 },
      { kind: 'cone', x: 208.0, z: -101.0 },
    ];

    const cones = placements.filter((p) => p.kind === 'cone');
    const crates = placements.filter((p) => p.kind === 'crate');
    const cyls = placements.filter((p) => p.kind === 'cylinder');

    // Traffic Cone (orange reflective cone)
    const coneGeo = new THREE.ConeGeometry(0.24, 0.72, 10);
    coneGeo.translate(0, 0.36, 0);
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.14,
      roughness: 0.48,
      metalness: 0.08,
    });
    this.coneInst = new THREE.InstancedMesh(coneGeo, coneMat, Math.max(1, cones.length));
    this.coneInst.castShadow = true;
    this.coneInst.receiveShadow = true;
    this.group.add(this.coneInst);

    // Wooden Delivery Crate
    const crateGeo = new THREE.BoxGeometry(0.72, 0.62, 0.72);
    crateGeo.translate(0, 0.31, 0);
    const crateMat = new THREE.MeshStandardMaterial({
      color: 0xa16207,
      roughness: 0.85,
      metalness: 0.04,
    });
    this.crateInst = new THREE.InstancedMesh(crateGeo, crateMat, Math.max(1, crates.length));
    this.crateInst.castShadow = true;
    this.crateInst.receiveShadow = true;
    this.group.add(this.crateInst);

    // Blue P13 LPG Cylinder
    const cylGeo = new THREE.CylinderGeometry(0.185, 0.185, 0.56, 12);
    cylGeo.translate(0, 0.28, 0);
    const cylMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.28,
      metalness: 0.62,
      envMapIntensity: 1.4,
    });
    this.cylInst = new THREE.InstancedMesh(cylGeo, cylMat, Math.max(1, cyls.length));
    this.cylInst.castShadow = true;
    this.cylInst.receiveShadow = true;
    this.group.add(this.cylInst);

    const register = (list: typeof placements, mass: number, radius: number) => {
      list.forEach((p, idx) => {
        const y = groundHeightAt(p.x, p.z);
        this.props.push({
          kind: p.kind,
          x: p.x,
          y,
          z: p.z,
          vx: 0,
          vy: 0,
          vz: 0,
          rotY: (idx * 1.1) % (Math.PI * 2),
          tiltX: 0,
          tiltZ: 0,
          tiltVx: 0,
          tiltVz: 0,
          radius,
          mass,
          instanceIdx: idx,
          active: false,
        });
      });
    };

    register(cones, 0.25, 0.3);
    register(crates, 0.75, 0.44);
    register(cyls, 0.9, 0.28);

    this.syncAllMatrices();
    scene.add(this.group);
  }

  /**
   * Checks player/vehicle impact against pushable props and imparts realistic impulse.
   * Returns true if a prop was bumped (so audio/particles can trigger).
   */
  public applyBodyImpulse(
    bx: number,
    bz: number,
    bVx: number,
    bVz: number,
    bRadius: number,
    onBump?: (kind: PushablePropKind, x: number, y: number, z: number, speed: number) => void,
  ): number {
    let bumps = 0;
    const bodySpeed = Math.hypot(bVx, bVz);
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      const dx = p.x - bx;
      const dz = p.z - bz;
      const minDist = p.radius + bRadius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;
        p.x += nx * overlap * 1.15;
        p.z += nz * overlap * 1.15;

        const pushPower = Math.max(2.6, bodySpeed * 0.85) / Math.max(0.35, p.mass);
        p.vx += nx * pushPower + bVx * 0.35;
        p.vz += nz * pushPower + bVz * 0.35;
        p.vy = Math.max(p.vy, Math.min(4.2, pushPower * 0.32));
        p.tiltVx += nz * pushPower * 0.9;
        p.tiltVz -= nx * pushPower * 0.9;
        p.active = true;
        bumps++;
        onBump?.(p.kind, p.x, p.y + 0.35, p.z, bodySpeed);
      }
    }
    return bumps;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public update(dt: number): void {
    let dirtyCones = false;
    let dirtyCrates = false;
    let dirtyCyls = false;

    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (!p.active) continue;

      const gy = groundHeightAt(p.x, p.z);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += p.vy * dt;
      p.vy -= 14.5 * dt;

      if (p.y <= gy) {
        p.y = gy;
        if (Math.abs(p.vy) > 1.2) {
          p.vy = -p.vy * 0.3;
        } else {
          p.vy = 0;
        }
        // Ground friction
        const drag = Math.exp(-5.5 * dt);
        p.vx *= drag;
        p.vz *= drag;
      }

      // Tilt tumble + gentle recovery spring
      p.tiltX += p.tiltVx * dt;
      p.tiltZ += p.tiltVz * dt;
      p.tiltVx *= Math.exp(-4.0 * dt);
      p.tiltVz *= Math.exp(-4.0 * dt);
      p.tiltX = THREE.MathUtils.clamp(p.tiltX, -1.25, 1.25);
      p.tiltZ = THREE.MathUtils.clamp(p.tiltZ, -1.25, 1.25);

      // Gentle upright recovery once stopped
      const spd = Math.hypot(p.vx, p.vz);
      if (spd < 0.25 && Math.abs(p.y - gy) < 0.04) {
        p.tiltX = THREE.MathUtils.damp(p.tiltX, 0, 2.5, dt);
        p.tiltZ = THREE.MathUtils.damp(p.tiltZ, 0, 2.5, dt);
        if (spd < 0.04 && Math.abs(p.tiltX) < 0.02 && Math.abs(p.tiltZ) < 0.02) {
          p.vx = 0;
          p.vz = 0;
          p.tiltX = 0;
          p.tiltZ = 0;
          p.active = false;
        }
      }

      this.writeMatrix(p);
      if (p.kind === 'cone') dirtyCones = true;
      else if (p.kind === 'crate') dirtyCrates = true;
      else dirtyCyls = true;
    }

    if (dirtyCones) this.coneInst.instanceMatrix.needsUpdate = true;
    if (dirtyCrates) this.crateInst.instanceMatrix.needsUpdate = true;
    if (dirtyCyls) this.cylInst.instanceMatrix.needsUpdate = true;
  }

  private writeMatrix(p: DynamicProp): void {
    this.dummy.position.set(p.x, p.y, p.z);
    this.dummy.rotation.set(p.tiltX, p.rotY, p.tiltZ);
    this.dummy.scale.setScalar(1);
    this.dummy.updateMatrix();
    if (p.kind === 'cone') this.coneInst.setMatrixAt(p.instanceIdx, this.dummy.matrix);
    else if (p.kind === 'crate') this.crateInst.setMatrixAt(p.instanceIdx, this.dummy.matrix);
    else this.cylInst.setMatrixAt(p.instanceIdx, this.dummy.matrix);
  }

  private syncAllMatrices(): void {
    this.props.forEach((p) => this.writeMatrix(p));
    this.coneInst.instanceMatrix.needsUpdate = true;
    this.crateInst.instanceMatrix.needsUpdate = true;
    this.cylInst.instanceMatrix.needsUpdate = true;
    this.coneInst.computeBoundingSphere();
    this.crateInst.computeBoundingSphere();
    this.cylInst.computeBoundingSphere();
  }
}
