import * as THREE from 'three';

/**
 * 8. PARTÍCULAS GPU (Shader + InstancedBufferGeometry com pooling circular)
 * Kinematics (gravity, drag, expansion, fade) execute 100% on the GPU vertex/fragment shaders
 * with zero per-frame CPU particle iteration or allocations.
 */
export class ParticleEngine {
  private readonly maxCount: number;
  private qualityScale = 1.0;
  private enabled = true;
  private cursor = 0;
  private elapsed = 0;

  private mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  private aStartPos: THREE.InstancedBufferAttribute;
  private aVelocity: THREE.InstancedBufferAttribute;
  private aMeta: THREE.InstancedBufferAttribute; // x: birthTime, y: maxLife, z: size, w: gravity
  private aColorGrow: THREE.InstancedBufferAttribute; // rgb: color, a: growRate

  constructor(scene: THREE.Scene, maxCount = 320) {
    this.maxCount = maxCount;

    const baseGeo = new THREE.PlaneGeometry(0.32, 0.32);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseGeo.index;
    geo.attributes.position = baseGeo.attributes.position;
    geo.attributes.uv = baseGeo.attributes.uv;
    geo.instanceCount = maxCount;

    const startPos = new Float32Array(maxCount * 3);
    const velocity = new Float32Array(maxCount * 3);
    const meta = new Float32Array(maxCount * 4);
    const colorGrow = new Float32Array(maxCount * 4);

    for (let i = 0; i < maxCount; i++) {
      startPos[i * 3 + 1] = -200;
      meta[i * 4] = -999; // already expired
      meta[i * 4 + 1] = 1;
      meta[i * 4 + 2] = 0.001;
      colorGrow[i * 4] = 1;
      colorGrow[i * 4 + 1] = 1;
      colorGrow[i * 4 + 2] = 1;
    }

    this.aStartPos = new THREE.InstancedBufferAttribute(startPos, 3);
    this.aVelocity = new THREE.InstancedBufferAttribute(velocity, 3);
    this.aMeta = new THREE.InstancedBufferAttribute(meta, 4);
    this.aColorGrow = new THREE.InstancedBufferAttribute(colorGrow, 4);

    this.aStartPos.setUsage(THREE.DynamicDrawUsage);
    this.aVelocity.setUsage(THREE.DynamicDrawUsage);
    this.aMeta.setUsage(THREE.DynamicDrawUsage);
    this.aColorGrow.setUsage(THREE.DynamicDrawUsage);

    geo.setAttribute('aStartPos', this.aStartPos);
    geo.setAttribute('aVelocity', this.aVelocity);
    geo.setAttribute('aMeta', this.aMeta);
    geo.setAttribute('aColorGrow', this.aColorGrow);
    baseGeo.dispose();

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aStartPos;
        attribute vec3 aVelocity;
        attribute vec4 aMeta;      // x: birth, y: maxLife, z: size, w: gravity
        attribute vec4 aColorGrow; // rgb: color, a: grow

        uniform float uTime;

        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          float age = uTime - aMeta.x;
          float maxLife = max(aMeta.y, 0.001);
          float t = clamp(age / maxLife, 0.0, 1.0);

          if (age < 0.0 || age > maxLife) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            vAlpha = 0.0;
            vUv = uv;
            vColor = aColorGrow.rgb;
            return;
          }

          // GPU Ballistic kinematics: p(t) = p0 + v*age - 0.5*g*age^2
          vec3 worldCenter = aStartPos + aVelocity * age;
          worldCenter.y -= 0.5 * aMeta.w * age * age;

          // Scale evolves over lifetime entirely on GPU
          float scale = max(0.01, aMeta.z * (1.0 + aColorGrow.a * t) * (1.0 - t * 0.72));

          // Camera-aligned billboard axes from viewMatrix
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 worldPos = worldCenter + (camRight * position.x + camUp * position.y) * scale;

          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
          vUv = uv;
          vColor = aColorGrow.rgb;
          vAlpha = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.45, 1.0, t));
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec2 c = vUv - 0.5;
          float d = length(c) * 2.0;
          if (d > 1.0 || vAlpha <= 0.01) discard;
          float soft = pow(1.0 - d, 1.6);
          gl_FragColor = vec4(vColor, soft * vAlpha * 0.92);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.mesh.visible = enabled;
  }

  public setQualityScale(scale: number): void {
    this.qualityScale = THREE.MathUtils.clamp(scale, 0.3, 1.0);
  }

  private emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    size: number,
    maxLife: number,
    gravity: number,
    grow = 0,
  ): void {
    if (!this.enabled) return;
    if (this.qualityScale < 0.99 && Math.random() > this.qualityScale) return;

    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxCount;

    const i3 = i * 3;
    const i4 = i * 4;

    this.aStartPos.array[i3] = x;
    this.aStartPos.array[i3 + 1] = y;
    this.aStartPos.array[i3 + 2] = z;

    this.aVelocity.array[i3] = vx;
    this.aVelocity.array[i3 + 1] = vy;
    this.aVelocity.array[i3 + 2] = vz;

    this.aMeta.array[i4] = this.elapsed;
    this.aMeta.array[i4 + 1] = maxLife;
    this.aMeta.array[i4 + 2] = size;
    this.aMeta.array[i4 + 3] = gravity;

    this.aColorGrow.array[i4] = ((colorHex >> 16) & 255) / 255;
    this.aColorGrow.array[i4 + 1] = ((colorHex >> 8) & 255) / 255;
    this.aColorGrow.array[i4 + 2] = (colorHex & 255) / 255;
    this.aColorGrow.array[i4 + 3] = grow;

    this.aStartPos.needsUpdate = true;
    this.aVelocity.needsUpdate = true;
    this.aMeta.needsUpdate = true;
    this.aColorGrow.needsUpdate = true;
  }

  public spawnCollisionSparks(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    intensity: number,
  ): void {
    const count = Math.min(24, Math.max(5, Math.round(7 + intensity * 15)));
    for (let i = 0; i < count; i++) {
      const spreadX = (Math.random() - 0.5) * 5.2;
      const spreadZ = (Math.random() - 0.5) * 5.2;
      const spd = 2.8 + Math.random() * (4.2 + intensity * 5.5);
      const col = i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xfbbf24 : 0xf97316;
      this.emit(
        x,
        y,
        z,
        nx * spd + spreadX,
        2.2 + Math.random() * 4.5,
        nz * spd + spreadZ,
        col,
        0.65 + Math.random() * 0.5,
        0.28 + Math.random() * 0.24,
        14.0,
        -0.4,
      );
    }
  }

  public spawnDeliveryConfetti(x: number, y: number, z: number): void {
    const colors = [0x22c55e, 0xfacc15, 0x38bdf8, 0xf97316, 0xffffff];
    const count = 30;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const rSpd = 1.6 + Math.random() * 3.8;
      this.emit(
        x,
        y + 0.6,
        z,
        Math.cos(a) * rSpd,
        3.2 + Math.random() * 4.8,
        Math.sin(a) * rSpd,
        colors[i % colors.length],
        0.9 + Math.random() * 0.5,
        0.9 + Math.random() * 0.55,
        6.5,
        -0.2,
      );
    }
  }

  public spawnCylinderGlow(x: number, y: number, z: number, colorHex = 0x38bdf8): void {
    const count = 16;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const spd = 2.2 + Math.random() * 1.1;
      this.emit(
        x,
        y,
        z,
        Math.cos(a) * spd,
        1.1 + Math.random() * 1.4,
        Math.sin(a) * spd,
        i % 2 === 0 ? colorHex : 0xfef08a,
        0.85,
        0.5 + Math.random() * 0.22,
        -1.2,
        0.5,
      );
    }
  }

  public spawnBurst(x: number, y: number, z: number, colorHex: number, count = 10): void {
    const n = Math.min(24, count);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.6;
      this.emit(
        x,
        y,
        z,
        Math.cos(a) * spd,
        1.8 + Math.random() * 3.5,
        Math.sin(a) * spd,
        colorHex,
        0.75 + Math.random() * 0.45,
        0.45 + Math.random() * 0.35,
        9.2,
        -0.2,
      );
    }
  }

  public spawnExhaust(x: number, y: number, z: number, dvx: number, dvz: number, throttling: boolean): void {
    this.emit(
      x + (Math.random() - 0.5) * 0.1,
      y,
      z + (Math.random() - 0.5) * 0.1,
      dvx * 0.6 + (Math.random() - 0.5) * 0.35,
      0.55 + Math.random() * 0.45,
      dvz * 0.6 + (Math.random() - 0.5) * 0.35,
      throttling ? 0x9ca3af : 0xd1d5db,
      throttling ? 1.1 : 0.72,
      throttling ? 0.6 : 0.42,
      -0.6,
      1.8,
    );
  }

  public spawnDust(x: number, y: number, z: number, dvx: number, dvz: number, intensity: number): void {
    this.emit(
      x + (Math.random() - 0.5) * 0.25,
      y + 0.08,
      z + (Math.random() - 0.5) * 0.25,
      dvx + (Math.random() - 0.5) * 0.9,
      0.45 + Math.random() * 0.8 * intensity,
      dvz + (Math.random() - 0.5) * 0.9,
      0xb48a64,
      1.05 + intensity * 1.1,
      0.5 + Math.random() * 0.28,
      -0.3,
      2.1,
    );
  }

  public update(dt: number): void {
    if (!this.enabled) return;
    this.elapsed += dt;
    this.mat.uniforms.uTime.value = this.elapsed;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
