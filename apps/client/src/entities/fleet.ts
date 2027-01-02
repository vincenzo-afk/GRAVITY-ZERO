import * as THREE from 'three';

/** Liveries sit side by side in one image, so one material can paint the whole grid. */
export const LIVERY_SLOTS = 8;

/** One copy of a shared part. It moves with its craft in the scene graph but draws nothing itself. */
export class Slot extends THREE.Object3D {
  readonly tint = new THREE.Color(1, 1, 1);
  livery = 0;
}

interface Pool {
  mesh: THREE.InstancedMesh;
  livery: THREE.InstancedBufferAttribute;
  slots: Slot[];
}

const MAX = 16;

/** Reads the livery that belongs to each instance out of the shared image. */
export function withLivery<T extends THREE.Material>(m: T): T {
  const before = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (s, gl) => {
    before(s, gl);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float livery;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>\nvMapUv.x = (clamp(vMapUv.x, 0.01, 0.99) + livery) / ${LIVERY_SLOTS}.0;`,
      );
  };
  m.customProgramCacheKey = () => 'livery';
  return m;
}

/** Parts are drawn from here and not from the scene, so a hidden parent has to be looked up. */
function shown(o: THREE.Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** Draws every craft's matching parts together: one draw call per part, however many craft there are. */
export class Fleet {
  readonly group = new THREE.Group();
  private pools = new Map<string, Pool>();

  /** `make` runs only for the first craft that needs the part. */
  slot(key: string, make: () => { geometry: THREE.BufferGeometry; material: THREE.Material }): Slot {
    let p = this.pools.get(key);
    if (!p) {
      const { geometry, material } = make();
      const own = new THREE.BufferGeometry();
      // Share the shape's buffers, but keep the per-instance list private to this fleet.
      for (const [name, a] of Object.entries(geometry.attributes)) own.setAttribute(name, a);
      own.setIndex(geometry.index);
      const livery = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
      livery.setUsage(THREE.DynamicDrawUsage);
      own.setAttribute('livery', livery);
      const mesh = new THREE.InstancedMesh(own, material, MAX);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      mesh.frustumCulled = false;
      mesh.renderOrder = -3;
      mesh.count = 0;
      p = { mesh, livery, slots: [] };
      this.pools.set(key, p);
      this.group.add(mesh);
    }
    const s = new Slot();
    p.slots.push(s);
    return s;
  }
  mesh(key: string) {
    return this.pools.get(key)!.mesh;
  }

  /** Call once per frame, after the craft have moved. Hidden parts cost nothing. */
  sync(roots: THREE.Object3D[]) {
    for (const r of roots) r.updateMatrixWorld();
    for (const { mesh, livery, slots } of this.pools.values()) {
      let n = 0;
      for (const s of slots) {
        if (!shown(s)) continue;
        mesh.setMatrixAt(n, s.matrixWorld);
        mesh.setColorAt(n, s.tint);
        livery.array[n++] = s.livery;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      livery.needsUpdate = true;
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const { mesh } of this.pools.values()) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
