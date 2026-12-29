import * as THREE from "three";
import type { LineId } from "@/types/metro";

/**
 * Reusable Three.js factory for Metro do Porto articulated 3D trains
 * (Eurotram / Flexity inspired, 5 carriages + 4 bellows, ~36m total length).
 *
 * Local coordinate convention:
 *   -X / +X : Left / Right (width ~2.65m)
 *   +Y      : Up (height ~3.35m, seated at y = 0)
 *   -Z      : Forward / North (bearing = 0°)
 *   +Z      : Rear / South
 */
export interface MetroTrainFactory {
  createTrainMesh: (lineId: LineId, colorHex: string) => THREE.Group;
  dispose: () => void;
}

const BODY_W = 2.65;
const BODY_H = 2.75;
const CHASSIS_H = 0.45;
const BODY_BOTTOM = CHASSIS_H; // 0.45m above track
const BODY_CENTER_Y = BODY_BOTTOM + BODY_H / 2; // 1.825m
const ROOF_Y = BODY_BOTTOM + BODY_H; // 3.2m

// 5 articulated carriages layout along Z (front is -Z, rear is +Z)
const CARRIAGE_SPECS = [
  { z: -14.2, len: 6.2, isFront: true, isRear: false },
  { z: -7.1, len: 6.1, isFront: false, isRear: false },
  { z: 0.0, len: 6.1, isFront: false, isRear: false },
  { z: 7.1, len: 6.1, isFront: false, isRear: false },
  { z: 14.2, len: 6.2, isFront: false, isRear: true },
] as const;

const BELLOWS_Z = [-10.62, -3.55, 3.55, 10.62] as const;

export function createMetroTrainFactory(): MetroTrainFactory {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const lineMaterialCache = new Map<LineId, THREE.MeshStandardMaterial>();
  const lineRoofMaterialCache = new Map<LineId, THREE.MeshStandardMaterial>();

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Shared materials
  const matBodyWhite = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.35,
      metalness: 0.12,
    })
  );
  const matChassis = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.72,
      metalness: 0.2,
    })
  );
  const matBellows = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.85,
      metalness: 0.05,
    })
  );
  const matWindow = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.18,
      metalness: 0.55,
    })
  );
  const matWindshield = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.14,
      metalness: 0.65,
    })
  );
  const matRoofPod = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.48,
      metalness: 0.22,
    })
  );
  const matPantograph = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.4,
      metalness: 0.6,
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
      emissiveIntensity: 1.0,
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
  const geomChassisMid = trackGeom(new THREE.BoxGeometry(BODY_W * 0.9, CHASSIS_H, 5.7));
  const geomBodyMid = trackGeom(new THREE.BoxGeometry(BODY_W, BODY_H, 6.1));
  const geomBodyEnd = trackGeom(new THREE.BoxGeometry(BODY_W, BODY_H, 5.1));
  const geomChassisEnd = trackGeom(new THREE.BoxGeometry(BODY_W * 0.9, CHASSIS_H, 5.8));
  const geomNose = trackGeom(new THREE.BoxGeometry(BODY_W * 0.94, BODY_H * 0.62, 1.25));
  const geomUpperSlope = trackGeom(new THREE.BoxGeometry(BODY_W * 0.9, BODY_H * 0.46, 1.05));
  const geomWindshield = trackGeom(new THREE.BoxGeometry(BODY_W * 0.8, 1.08, 0.18));
  const geomDestBoard = trackGeom(new THREE.BoxGeometry(1.15, 0.26, 0.12));
  const geomLight = trackGeom(new THREE.BoxGeometry(0.42, 0.22, 0.12));

  const geomStripeMid = trackGeom(new THREE.BoxGeometry(BODY_W + 0.06, 0.48, 6.08));
  const geomStripeEnd = trackGeom(new THREE.BoxGeometry(BODY_W + 0.06, 0.48, 5.12));
  const geomRoofStripMid = trackGeom(new THREE.BoxGeometry(BODY_W * 0.72, 0.12, 5.95));
  const geomRoofStripEnd = trackGeom(new THREE.BoxGeometry(BODY_W * 0.72, 0.12, 4.9));

  const geomWindowMid = trackGeom(new THREE.BoxGeometry(BODY_W + 0.04, 1.15, 5.35));
  const geomWindowEnd = trackGeom(new THREE.BoxGeometry(BODY_W + 0.04, 1.15, 4.35));
  const geomDoorMid = trackGeom(new THREE.BoxGeometry(BODY_W + 0.055, 1.95, 1.15));

  const geomBellows = trackGeom(new THREE.BoxGeometry(BODY_W * 0.84, BODY_H * 0.92, 1.12));
  const geomHvac = trackGeom(new THREE.BoxGeometry(1.45, 0.28, 2.2));
  const geomPantoBase = trackGeom(new THREE.BoxGeometry(1.1, 0.14, 1.3));
  const geomPantoBar = trackGeom(new THREE.BoxGeometry(1.55, 0.08, 0.14));

  function getLineMaterials(lineId: LineId, colorHex: string) {
    let stripeMat = lineMaterialCache.get(lineId);
    if (!stripeMat) {
      stripeMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(colorHex),
          roughness: 0.32,
          metalness: 0.14,
        })
      );
      lineMaterialCache.set(lineId, stripeMat);
    }
    let roofMat = lineRoofMaterialCache.get(lineId);
    if (!roofMat) {
      const c = new THREE.Color(colorHex);
      roofMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: c,
          roughness: 0.38,
          metalness: 0.15,
        })
      );
      lineRoofMaterialCache.set(lineId, roofMat);
    }
    return { stripeMat, roofMat };
  }

  function addEndCab(
    group: THREE.Group,
    centerZ: number,
    isFront: boolean,
    stripeMat: THREE.MeshStandardMaterial,
    roofMat: THREE.MeshStandardMaterial
  ) {
    const dir = isFront ? -1 : 1; // front faces -Z, rear faces +Z

    // Recessed chassis
    const chassis = new THREE.Mesh(geomChassisEnd, matChassis);
    chassis.position.set(0, CHASSIS_H / 2, centerZ + dir * 0.1);
    group.add(chassis);

    // Main straight section of cab car (shifted slightly inward)
    const bodyCenterZ = centerZ - dir * 0.45;
    const body = new THREE.Mesh(geomBodyEnd, matBodyWhite);
    body.position.set(0, BODY_CENTER_Y, bodyCenterZ);
    group.add(body);

    // Side line-color livery stripe
    const stripe = new THREE.Mesh(geomStripeEnd, stripeMat);
    stripe.position.set(0, BODY_BOTTOM + 0.46, bodyCenterZ);
    group.add(stripe);

    // Roof line-color accent strip
    const roofStrip = new THREE.Mesh(geomRoofStripEnd, roofMat);
    roofStrip.position.set(0, ROOF_Y + 0.04, bodyCenterZ);
    group.add(roofStrip);

    // Side tinted window band
    const winBand = new THREE.Mesh(geomWindowEnd, matWindow);
    winBand.position.set(0, BODY_BOTTOM + 1.62, bodyCenterZ);
    group.add(winBand);

    // Lower aerodynamic nose
    const noseZ = centerZ + dir * 2.52;
    const nose = new THREE.Mesh(geomNose, stripeMat);
    nose.position.set(0, BODY_BOTTOM + 0.82, noseZ);
    group.add(nose);

    // Sloped upper cab fairing + dark panoramic windshield
    const slope = new THREE.Mesh(geomUpperSlope, matBodyWhite);
    slope.position.set(0, BODY_BOTTOM + 2.02, centerZ + dir * 2.34);
    slope.rotation.x = dir * 0.24;
    group.add(slope);

    const windshield = new THREE.Mesh(geomWindshield, matWindshield);
    windshield.position.set(0, BODY_BOTTOM + 1.92, centerZ + dir * 2.91);
    windshield.rotation.x = dir * 0.26;
    group.add(windshield);

    // Amber destination LED strip above windshield
    const dest = new THREE.Mesh(geomDestBoard, matDestAmber);
    dest.position.set(0, BODY_BOTTOM + 2.55, centerZ + dir * 2.74);
    dest.rotation.x = dir * 0.2;
    group.add(dest);

    // Headlights (white front) or taillights (red rear)
    const lightMat = isFront ? matHeadlight : matTaillight;
    const lightZ = noseZ + dir * 0.63;
    const leftLight = new THREE.Mesh(geomLight, lightMat);
    leftLight.position.set(-0.78, BODY_BOTTOM + 0.42, lightZ);
    group.add(leftLight);

    const rightLight = new THREE.Mesh(geomLight, lightMat);
    rightLight.position.set(0.78, BODY_BOTTOM + 0.42, lightZ);
    group.add(rightLight);
  }

  function createTrainMesh(lineId: LineId, colorHex: string): THREE.Group {
    const group = new THREE.Group();
    const { stripeMat, roofMat } = getLineMaterials(lineId, colorHex);

    for (let i = 0; i < CARRIAGE_SPECS.length; i++) {
      const spec = CARRIAGE_SPECS[i];
      if (spec.isFront || spec.isRear) {
        addEndCab(group, spec.z, spec.isFront, stripeMat, roofMat);
      } else {
        const chassis = new THREE.Mesh(geomChassisMid, matChassis);
        chassis.position.set(0, CHASSIS_H / 2, spec.z);
        group.add(chassis);

        const body = new THREE.Mesh(geomBodyMid, matBodyWhite);
        body.position.set(0, BODY_CENTER_Y, spec.z);
        group.add(body);

        const stripe = new THREE.Mesh(geomStripeMid, stripeMat);
        stripe.position.set(0, BODY_BOTTOM + 0.46, spec.z);
        group.add(stripe);

        const roofStrip = new THREE.Mesh(geomRoofStripMid, roofMat);
        roofStrip.position.set(0, ROOF_Y + 0.04, spec.z);
        group.add(roofStrip);

        const winBand = new THREE.Mesh(geomWindowMid, matWindow);
        winBand.position.set(0, BODY_BOTTOM + 1.62, spec.z);
        group.add(winBand);

        // Dark recessed door panel centered on carriage
        const door = new THREE.Mesh(geomDoorMid, matChassis);
        door.position.set(0, BODY_BOTTOM + 1.18, spec.z);
        group.add(door);

        // Subtle HVAC pods on carriages 2 & 4
        if (i === 1 || i === 3) {
          const hvac = new THREE.Mesh(geomHvac, matRoofPod);
          hvac.position.set(0, ROOF_Y + 0.22, spec.z);
          group.add(hvac);
        }

        // Slim pantograph on center carriage
        if (i === 2) {
          const pBase = new THREE.Mesh(geomPantoBase, matRoofPod);
          pBase.position.set(0, ROOF_Y + 0.14, spec.z);
          group.add(pBase);
          const pBar = new THREE.Mesh(geomPantoBar, matPantograph);
          pBar.position.set(0, ROOF_Y + 0.42, spec.z);
          group.add(pBar);
        }
      }
    }

    // Articulated bellows connectors
    for (const bz of BELLOWS_Z) {
      const bellows = new THREE.Mesh(geomBellows, matBellows);
      bellows.position.set(0, BODY_BOTTOM + BODY_H * 0.48, bz);
      group.add(bellows);
    }

    return group;
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    geometries.length = 0;
    materials.length = 0;
    lineMaterialCache.clear();
    lineRoofMaterialCache.clear();
  }

  return { createTrainMesh, dispose };
}
