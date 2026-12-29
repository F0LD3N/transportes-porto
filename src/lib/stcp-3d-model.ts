import * as THREE from "three";

export interface StcpBusTransform {
  x: number;
  z: number;
  bearingDeg: number;
  scale: number;
}

export interface StcpBusInstancedGroup {
  group: THREE.Group;
  updateInstances: (transforms: StcpBusTransform[]) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

const MAX_BUSES = 160;
const BUS_W = 2.55;
const BUS_H = 2.85;
const BUS_L = 12.2;

/**
 * Lightweight urban STCP bus model using THREE.InstancedMesh (1 draw call per part)
 * for smooth 60fps rendering even with dozens of buses on mobile.
 *
 * Local convention matches Metro 3D models:
 *   +Y = Up (seated at y = 0), -Z = Forward (bearing 0° / North).
 */
export function createStcpBusInstances(): StcpBusInstancedGroup {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const meshes: THREE.InstancedMesh[] = [];

  const trackPart = (
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
    localY: number,
    localZ: number,
    localX = 0
  ) => {
    geom.translate(localX, localY, localZ);
    geometries.push(geom);
    materials.push(mat);
    const mesh = new THREE.InstancedMesh(geom, mat, MAX_BUSES);
    mesh.count = 0;
    mesh.frustumCulled = false;
    meshes.push(mesh);
    group.add(mesh);
    return mesh;
  };

  const matChassis = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.78,
    metalness: 0.15,
  });
  const matBodyWhite = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.35,
    metalness: 0.08,
  });
  const matStcpBlue = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.32,
    metalness: 0.14,
  });
  const matWindow = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.18,
    metalness: 0.52,
  });
  const matWindshield = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.14,
    metalness: 0.65,
  });
  const matRoofHvac = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.5,
    metalness: 0.2,
  });
  const matDestAmber = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  const matHeadlight = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfef08a,
    emissiveIntensity: 0.95,
    roughness: 0.15,
  });
  const matTaillight = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  // Recessed dark chassis / wheels skirt
  trackPart(new THREE.BoxGeometry(BUS_W * 0.92, 0.5, BUS_L * 0.94), matChassis, 0.25, 0);

  // Main white urban bus body
  trackPart(new THREE.BoxGeometry(BUS_W, BUS_H - 0.5, BUS_L), matBodyWhite, 0.5 + (BUS_H - 0.5) / 2, 0);

  // STCP blue lower livery band
  trackPart(new THREE.BoxGeometry(BUS_W + 0.08, 0.72, BUS_L + 0.04), matStcpBlue, 0.88, 0);

  // Dark tinted side window ribbon
  trackPart(new THREE.BoxGeometry(BUS_W + 0.06, 1.05, BUS_L * 0.86), matWindow, 2.02, 0.1);

  // Front panoramic windshield (-Z)
  trackPart(new THREE.BoxGeometry(BUS_W * 0.86, 1.25, 0.16), matWindshield, 1.92, -BUS_L / 2 - 0.03);

  // Amber front destination display
  trackPart(new THREE.BoxGeometry(1.18, 0.26, 0.12), matDestAmber, 2.66, -BUS_L / 2 - 0.04);

  // Front headlights
  trackPart(new THREE.BoxGeometry(0.42, 0.2, 0.12), matHeadlight, 0.86, -BUS_L / 2 - 0.05, -0.78);
  trackPart(new THREE.BoxGeometry(0.42, 0.2, 0.12), matHeadlight, 0.86, -BUS_L / 2 - 0.05, 0.78);

  // Rear taillights (+Z)
  trackPart(new THREE.BoxGeometry(0.42, 0.24, 0.12), matTaillight, 1.05, BUS_L / 2 + 0.05, -0.78);
  trackPart(new THREE.BoxGeometry(0.42, 0.24, 0.12), matTaillight, 1.05, BUS_L / 2 + 0.05, 0.78);

  // Light gray HVAC roof pod
  trackPart(new THREE.BoxGeometry(1.55, 0.3, 4.2), matRoofHvac, BUS_H + 0.15, 0.3);

  const dummy = new THREE.Object3D();

  function updateInstances(transforms: StcpBusTransform[]) {
    const count = Math.min(transforms.length, MAX_BUSES);
    for (let i = 0; i < count; i++) {
      const t = transforms[i];
      dummy.position.set(t.x, 0, t.z);
      dummy.rotation.set(0, -(t.bearingDeg * Math.PI) / 180, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      for (let m = 0; m < meshes.length; m++) {
        meshes[m].setMatrixAt(i, dummy.matrix);
      }
    }
    for (let m = 0; m < meshes.length; m++) {
      meshes[m].count = count;
      if (count > 0) {
        meshes[m].instanceMatrix.needsUpdate = true;
      }
    }
  }

  function setVisible(visible: boolean) {
    group.visible = visible;
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    geometries.length = 0;
    materials.length = 0;
    meshes.length = 0;
  }

  return { group, updateInstances, setVisible, dispose };
}
