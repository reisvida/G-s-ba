import * as THREE from 'three';
import { VEHICLE_SPECS, VehicleTypeId } from '../types/game';
import { EMOTE_LABELS, RoomPlayerState } from '../types/multiplayer';
import { AudioEngine } from './AudioEngine';
import {
  ArticulatedCharacter,
  createPlayerCharacter,
  createRemoteNameplateSprite,
  createVehicleMesh,
  RemoteNameplateHandle,
  VehicleInstance,
} from './Models';
import { ProceduralTextureSet } from './ProceduralTextures';
import { groundHeightAt } from './WorldLayout';

interface RemotePlayerVisual {
  id: string;
  char: ArticulatedCharacter;
  charColorHex: number;
  vehicle: VehicleInstance | null;
  vehicleId: VehicleTypeId | null;
  vehicleColorHex: number;
  nameplate: RemoteNameplateHandle;
  group: THREE.Group;
  smoothedX: number;
  smoothedY: number;
  smoothedZ: number;
  smoothedYaw: number;
  wheelSpin: number;
  walkCycle: number;
  lastHornAt: number;
  target: RoomPlayerState;
}

const _seatVec = new THREE.Vector3();

function shortestAngleLerp(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class RemotePlayersRenderer {
  private scene: THREE.Scene;
  private textures: ProceduralTextureSet;
  private audio: AudioEngine;
  private visuals = new Map<string, RemotePlayerVisual>();

  constructor(scene: THREE.Scene, textures: ProceduralTextureSet, audio: AudioEngine) {
    this.scene = scene;
    this.textures = textures;
    this.audio = audio;
  }

  public syncRoster(
    players: Record<string, RoomPlayerState> | null | undefined,
    localPlayerId: string,
    localX: number,
    localZ: number,
  ): void {
    if (!players) {
      this.clearAll();
      return;
    }

    const activeIds = new Set<string>();
    for (const p of Object.values(players)) {
      if (p.id === localPlayerId) continue;
      if (!p.connected) continue;
      activeIds.add(p.id);

      let vis = this.visuals.get(p.id);
      if (!vis) {
        const group = new THREE.Group();
        group.name = `RemotePlayer_${p.id}`;
        const char = createPlayerCharacter(p.colorHex);
        const nameplate = createRemoteNameplateSprite(p.name, p.colorHex, p.isBot);
        group.add(char.root);
        group.add(nameplate.sprite);
        this.scene.add(group);

        vis = {
          id: p.id,
          char,
          charColorHex: p.colorHex,
          vehicle: null,
          vehicleId: null,
          vehicleColorHex: p.colorHex,
          nameplate,
          group,
          smoothedX: p.x,
          smoothedY: p.y,
          smoothedZ: p.z,
          smoothedYaw: p.yaw,
          wheelSpin: 0,
          walkCycle: 0,
          lastHornAt: p.hornAt || 0,
          target: p,
        };
        this.visuals.set(p.id, vis);
      } else {
        vis.target = p;
      }

      // Trigger spatial horn if remote player just honked
      if (p.hornAt > vis.lastHornAt) {
        vis.lastHornAt = p.hornAt;
        const dist = Math.hypot(p.x - localX, p.z - localZ);
        const isMoto = VEHICLE_SPECS[p.vehicleId]?.isMoto ?? true;
        this.audio.playHornSpatial(isMoto, dist);
      }

      // Swap or recolor vehicle mesh if needed
      if (vis.vehicleId !== p.vehicleId || !vis.vehicle) {
        if (vis.vehicle) {
          vis.group.remove(vis.vehicle.root);
        }
        const vInst = createVehicleMesh(p.vehicleId, p.colorHex, 1, this.textures);
        vis.group.add(vInst.root);
        vis.vehicle = vInst;
        vis.vehicleId = p.vehicleId;
        vis.vehicleColorHex = p.colorHex;
      } else if (vis.vehicleColorHex !== p.colorHex) {
        vis.vehicle.bodyPaintMat.color.setHex(p.colorHex);
        vis.vehicleColorHex = p.colorHex;
      }

      // Sync visible loaded cylinders on remote vehicle
      if (vis.vehicle) {
        vis.vehicle.cylinderMeshes.forEach((cm, idx) => {
          cm.visible = idx < p.loadedCylinders;
        });
      }
    }

    // Remove disconnected players from 3D scene
    for (const [id, vis] of this.visuals.entries()) {
      if (!activeIds.has(id)) {
        this.removeVisual(id, vis);
      }
    }
  }

  public update(
    dt: number,
    localX: number,
    localZ: number,
    isNight: boolean,
    maxVisibleCount: number,
  ): void {
    if (this.visuals.size === 0) return;

    const now = Date.now();
    const sorted = Array.from(this.visuals.values()).sort(
      (a, b) =>
        Math.hypot(a.smoothedX - localX, a.smoothedZ - localZ) -
        Math.hypot(b.smoothedX - localX, b.smoothedZ - localZ),
    );

    const interpAlpha = 1 - Math.exp(-11 * dt);
    const rotAlpha = 1 - Math.exp(-12 * dt);

    sorted.forEach((vis, idx) => {
      const visible = idx < maxVisibleCount;
      vis.group.visible = visible;
      if (!visible) return;

      const t = vis.target;
      // Short dead-reckoning extrapolation (clamped <= 140ms so network jitter stays smooth)
      const lagSec = Math.min(0.14, Math.max(0, (now - t.updatedAt) / 1000));
      const predX = t.x + t.vx * lagSec;
      const predZ = t.z + t.vz * lagSec;

      const jumpDist = Math.hypot(predX - vis.smoothedX, predZ - vis.smoothedZ);
      if (jumpDist > 26) {
        vis.smoothedX = predX;
        vis.smoothedZ = predZ;
      } else {
        vis.smoothedX = THREE.MathUtils.lerp(vis.smoothedX, predX, interpAlpha);
        vis.smoothedZ = THREE.MathUtils.lerp(vis.smoothedZ, predZ, interpAlpha);
      }
      vis.smoothedY = groundHeightAt(vis.smoothedX, vis.smoothedZ);
      vis.smoothedYaw = shortestAngleLerp(vis.smoothedYaw, t.yaw, rotAlpha);

      const speedMs = Math.hypot(t.vx, t.vz) || t.speedKmh / 3.6;
      const spec = VEHICLE_SPECS[t.vehicleId] ?? VEHICLE_SPECS.moto_simples;

      if (t.inVehicle && vis.vehicle) {
        vis.vehicle.root.visible = true;
        vis.vehicle.root.position.set(vis.smoothedX, vis.smoothedY, vis.smoothedZ);
        vis.vehicle.root.rotation.set(0, vis.smoothedYaw, 0);

        const steer = t.steerAngle || 0;
        const speedRatio = Math.min(1, speedMs / 22);
        const leanZ = spec.isMoto ? -steer * speedRatio * 0.32 : -steer * speedRatio * 0.04;
        vis.vehicle.chassisGroup.rotation.set(0, 0, leanZ);

        // Rotate wheels & front steer
        vis.wheelSpin += (speedMs * dt) / Math.max(0.25, spec.wheelRadius);
        vis.vehicle.wheels.forEach((w) => {
          w.rotation.x = vis.wheelSpin;
        });
        if (vis.vehicle.frontForkGroup) {
          vis.vehicle.frontForkGroup.rotation.y = steer * 0.44;
        }
        vis.vehicle.frontSteerWheels.forEach((fw) => {
          fw.rotation.y = steer * 0.42;
        });

        // Headlights & taillights
        const hlIntensity = isNight ? 2.4 : 0.7;
        const tlIntensity = isNight ? 1.5 : 0.55;
        vis.vehicle.headlightMeshes.forEach((m) => {
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat && 'emissiveIntensity' in mat) mat.emissiveIntensity = hlIntensity;
        });
        vis.vehicle.taillightMeshes.forEach((m) => {
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat && 'emissiveIntensity' in mat) mat.emissiveIntensity = tlIntensity;
        });

        // Pose courier seated on vehicle
        vis.char.root.visible = true;
        vis.char.carriedCylinder.visible = false;
        _seatVec.copy(vis.vehicle.riderSeatAnchor);
        _seatVec.y -= spec.isMoto ? 0.72 : 0.78;
        vis.vehicle.chassisGroup.localToWorld(_seatVec);
        vis.char.root.position.copy(_seatVec);
        vis.char.root.quaternion.copy(vis.vehicle.root.quaternion);

        if (spec.isMoto) {
          vis.char.torsoGroup.position.set(0, 0.86, 0);
          vis.char.torsoGroup.rotation.set(-0.2 - speedRatio * 0.14, steer * 0.12, -steer * speedRatio * 0.16);
          vis.char.leftArm.rotation.set(-0.92, -steer * 0.25, 0.18);
          vis.char.leftForearm.rotation.set(-0.46, 0, 0);
          vis.char.rightArm.rotation.set(-0.92, -steer * 0.25, -0.18);
          vis.char.rightForearm.rotation.set(-0.46, 0, 0);
          vis.char.leftLeg.rotation.set(-0.88, 0.1, 0.22);
          vis.char.leftShin.rotation.set(1.02, 0, 0);
          vis.char.rightLeg.rotation.set(-0.88, -0.1, -0.22);
          vis.char.rightShin.rotation.set(1.02, 0, 0);
        } else {
          vis.char.torsoGroup.position.set(0, 0.86, 0);
          vis.char.torsoGroup.rotation.set(-0.04, 0, 0);
          vis.char.leftArm.rotation.set(-0.82, -steer * 0.2, 0.16);
          vis.char.leftForearm.rotation.set(-0.62, 0, 0);
          vis.char.rightArm.rotation.set(-0.82, -steer * 0.2, -0.16);
          vis.char.rightForearm.rotation.set(-0.62, 0, 0);
          vis.char.leftLeg.rotation.set(-1.35, 0, 0.08);
          vis.char.leftShin.rotation.set(1.32, 0, 0);
          vis.char.rightLeg.rotation.set(-1.35, 0, -0.08);
          vis.char.rightShin.rotation.set(1.32, 0, 0);
        }

        vis.nameplate.sprite.position.set(
          vis.smoothedX,
          vis.smoothedY + spec.height + 1.15,
          vis.smoothedZ,
        );
      } else {
        // On-foot remote courier
        if (vis.vehicle) {
          vis.vehicle.root.visible = false;
        }
        vis.char.root.visible = true;
        vis.char.root.position.set(vis.smoothedX, vis.smoothedY, vis.smoothedZ);
        vis.char.root.rotation.set(0, vis.smoothedYaw, 0);
        vis.char.carriedCylinder.visible = t.carryingOnFoot;

        if (speedMs > 0.35) {
          vis.walkCycle += speedMs * 2.2 * dt;
          const sw = Math.sin(vis.walkCycle);
          vis.char.torsoGroup.position.set(0, 0.86 + Math.abs(sw) * 0.025, 0);
          vis.char.torsoGroup.rotation.set(0.06, 0, 0);
          vis.char.leftLeg.rotation.set(sw * 0.52, 0, 0);
          vis.char.leftShin.rotation.set(Math.max(0.06, -Math.cos(vis.walkCycle) * 0.65), 0, 0);
          vis.char.rightLeg.rotation.set(-sw * 0.52, 0, 0);
          vis.char.rightShin.rotation.set(Math.max(0.06, Math.cos(vis.walkCycle) * 0.65), 0, 0);
          if (!t.carryingOnFoot) {
            vis.char.leftArm.rotation.set(-sw * 0.45, 0, 0.08);
            vis.char.rightArm.rotation.set(sw * 0.45, 0, -0.08);
          }
        } else {
          vis.char.torsoGroup.position.set(0, 0.86, 0);
          vis.char.torsoGroup.rotation.set(0, 0, 0);
          vis.char.leftLeg.rotation.set(0, 0, 0);
          vis.char.rightLeg.rotation.set(0, 0, 0);
          vis.char.leftShin.rotation.set(0.04, 0, 0);
          vis.char.rightShin.rotation.set(0.04, 0, 0);
          if (!t.carryingOnFoot) {
            vis.char.leftArm.rotation.set(0, 0, 0.08);
            vis.char.rightArm.rotation.set(0, 0, -0.08);
          }
        }

        if (t.carryingOnFoot) {
          vis.char.leftArm.rotation.set(-0.88, 0.22, 0.14);
          vis.char.leftForearm.rotation.set(-0.82, -0.18, 0);
          vis.char.rightArm.rotation.set(-0.88, -0.22, -0.14);
          vis.char.rightForearm.rotation.set(-0.82, 0.18, 0);
        }

        vis.nameplate.sprite.position.set(vis.smoothedX, vis.smoothedY + 2.32, vis.smoothedZ);
      }

      // Floating emote bubble for 4.0s
      const emoteActive = t.emoteId && now - t.emoteAt < 4000;
      const emoteText =
        emoteActive && t.emoteId
          ? `${EMOTE_LABELS[t.emoteId]?.symbol ?? '✨'} ${EMOTE_LABELS[t.emoteId]?.title ?? ''}`
          : null;
      vis.nameplate.update(t.name, t.colorHex, emoteText, t.isBot);
    });
  }

  /**
   * Soft radial separation push between local player and remote players so
   * collisions feel physical without ever locking players together.
   */
  public resolveCollisionWithLocalPlayer(
    x: number,
    z: number,
    localRadius: number,
  ): { x: number; z: number; bumped: boolean } {
    let rx = x;
    let rz = z;
    let bumped = false;

    for (const vis of this.visuals.values()) {
      if (!vis.group.visible) continue;
      const otherSpec = VEHICLE_SPECS[vis.target.vehicleId];
      const otherRadius = vis.target.inVehicle && otherSpec ? Math.max(0.7, otherSpec.width * 0.56) : 0.45;
      const minDist = localRadius + otherRadius;
      const dx = rx - vis.smoothedX;
      const dz = rz - vis.smoothedZ;
      const dist = Math.hypot(dx, dz);
      if (dist < minDist && dist > 0.001) {
        const push = (minDist - dist) * 0.65;
        rx += (dx / dist) * push;
        rz += (dz / dist) * push;
        bumped = true;
      }
    }

    return { x: rx, z: rz, bumped };
  }

  public getMinimapDots(): {
    id: string;
    name: string;
    x: number;
    z: number;
    yaw: number;
    colorHex: number;
    isBot: boolean;
  }[] {
    const out: {
      id: string;
      name: string;
      x: number;
      z: number;
      yaw: number;
      colorHex: number;
      isBot: boolean;
    }[] = [];
    for (const vis of this.visuals.values()) {
      out.push({
        id: vis.id,
        name: vis.target.name,
        x: Math.round(vis.smoothedX),
        z: Math.round(vis.smoothedZ),
        yaw: vis.smoothedYaw,
        colorHex: vis.target.colorHex,
        isBot: vis.target.isBot,
      });
    }
    return out;
  }

  private removeVisual(id: string, vis: RemotePlayerVisual): void {
    this.scene.remove(vis.group);
    vis.nameplate.dispose();
    this.visuals.delete(id);
  }

  public clearAll(): void {
    for (const [id, vis] of this.visuals.entries()) {
      this.removeVisual(id, vis);
    }
  }

  public dispose(): void {
    this.clearAll();
  }
}
