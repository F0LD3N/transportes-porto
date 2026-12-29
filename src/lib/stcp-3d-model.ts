import * as THREE from "three";
import type { StcpGroupId } from "@/types/stcp";

/**
 * Reusable pooled THREE.Group factory for STCP 3D urban buses.
 * Uses the exact same proven WebGL pattern as Metro 3D trains (zero InstancedMesh VAO conflicts
 * inside MapLibre CustomLayerInterface), sharing all geometries and materials across every bus.
 *
 * Local convention:
 *   +Y = Up (seated at y = 0), -Z = Forward (bearing 0° / North), +Z = Rear.
 */
export interface StcpBusFactory {
  createBusMesh: (groupId: StcpGroupId, colorHex: string) => THREE.Group;
  dispose: () => void;
}

const BUS_W = 2.65;
const BUS_H = 3.05;
const BUS_L = 12.6;

export function createStcpBusFactory(): StcpBusFactory {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const groupColorMatCache = new Map<StcpGroupId, THREE.MeshStandardMaterial>();

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Shared materials
  const matChassis = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.8,
      metalness: 0.15,
    })
  );
  const matBodyWhite = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.34,
      metalness: 0.08,
    })
  );
  const matWindow = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.18,
      metalness: 0.52,
    })
  );
  const matWindshield = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.14,
      metalness: 0.65,
    })
  );
  const matRoofHvac = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.5,
      metalness: 0.2,
    })
  );
  const matDestAmber = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    })
  );
  const matHeadlight = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 0.95,
      roughness: 0.15,
    })
  );
  const matTaillight = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    })
  );

  // Shared geometries
  const geomChassis = trackGeom(
    new THREE.BoxGeometry(BUS_W * 0.92, 0.5, BUS_L * 0.94)
  );
  const geomBody = trackGeom(new THREE.BoxGeometry(BUS_W, BUS_H - 0.5, BUS_L));
  const geomStripe = trackGeom(
    new THREE.BoxGeometry(BUS_W + 0.1, 0.82, BUS_L + 0.06)
  );
  const geomRoofStrip = trackGeom(
    new THREE.BoxGeometry(BUS_W * 0.78, 0.14, BUS_L * 0.92)
  );
  const geomWindow = trackGeom(
    new THREE.BoxGeometry(BUS_W + 0.06, 1.05, BUS_L * 0.85)
  );
  const geomWindshield = trackGeom(
    new THREE.BoxGeometry(BUS_W * 0.86, 1.28, 0.18)
  );
  const geomDest = trackGeom(new THREE.BoxGeometry(1.25, 0.28, 0.12));
  const geomLight = trackGeom(new THREE.BoxGeometry(0.45, 0.22, 0.12));
  const geomHvac = trackGeom(new THREE.BoxGeometry(1.6, 0.34, 4.4));

  function getGroupColorMaterial(
    groupId: StcpGroupId,
    colorHex: string
  ): THREE.MeshStandardMaterial {
    let mat = groupColorMatCache.get(groupId);
    if (!mat) {
      mat = trackMat(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(colorHex),
          roughness: 0.32,
          metalness: 0.14,
        })
      );
      groupColorMatCache.set(groupId, mat);
    }
    return mat;
  }

  function createBusMesh(groupId: StcpGroupId, colorHex: string): THREE.Group {
    const g = new THREE.Group();
    const colorMat = getGroupColorMaterial(groupId, colorHex);

    const chassis = new THREE.Mesh(geomChassis, matChassis);
    chassis.position.set(0, 0.25, 0);
    g.add(chassis);

    const body = new THREE.Mesh(geomBody, matBodyWhite);
    body.position.set(0, 0.5 + (BUS_H - 0.5) / 2, 0);
    g.add(body);

    const stripe = new THREE.Mesh(geomStripe, colorMat);
    stripe.position.set(0, 0.92, 0);
    g.add(stripe);

    const roofStrip = new THREE.Mesh(geomRoofStrip, colorMat);
    roofStrip.position.set(0, BUS_H + 0.05, 0);
    g.add(roofStrip);

    const sideWindows = new THREE.Mesh(geomWindow, matWindow);
    sideWindows.position.set(0, 2.08, 0.1);
    g.add(sideWindows);

    const windshield = new THREE.Mesh(geomWindshield, matWindshield);
    windshield.position.set(0, 2.0, -BUS_L / 2 - 0.04);
    g.add(windshield);

    const dest = new THREE.Mesh(geomDest, matDestAmber);
    dest.position.set(0, 2.78, -BUS_L / 2 - 0.05);
    g.add(dest);

    const hlLeft = new THREE.Mesh(geomLight, matHeadlight);
    hlLeft.position.set(-0.78, 0.88, -BUS_L / 2 - 0.06);
    g.add(hlLeft);

    const hlRight = new THREE.Mesh(geomLight, matHeadlight);
    hlRight.position.set(0.78, 0.88, -BUS_L / 2 - 0.06);
    g.add(hlRight);

    const tlLeft = new THREE.Mesh(geomLight, matTaillight);
    tlLeft.position.set(-0.78, 1.08, BUS_L / 2 + 0.06);
    g.add(tlLeft);

    const tlRight = new THREE.Mesh(geomLight, matTaillight);
    tlRight.position.set(0.78, 1.08, BUS_L / 2 + 0.06);
    g.add(tlRight);

    const hvac = new THREE.Mesh(geomHvac, matRoofHvac);
    hvac.position.set(0, BUS_H + 0.24, 0.3);
    g.add(hvac);

    return g;
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    geometries.length = 0;
    materials.length = 0;
    groupColorMatCache.clear();
  }

  return { createBusMesh, dispose };
}
