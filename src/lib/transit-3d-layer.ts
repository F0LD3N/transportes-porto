import * as maplibregl from "maplibre-gl";
import type { CustomLayerInterface, CustomRenderMethodInput } from "maplibre-gl";
import * as THREE from "three";
import { lineMap, PORTO_CENTER } from "@/lib/metro-engine";
import { createMetroTrainFactory } from "@/lib/metro-3d-model";
import { createStcpBusFactory } from "@/lib/stcp-3d-model";
import type { BusNetwork } from "@/lib/bus-engine";
import { ALL_CP_LINE_IDS, type ActiveCpTrain, type CpLineId } from "@/types/cp";
import { cpLineMap } from "@/lib/cp-engine";
import { ALL_LINE_IDS, type ActiveTrain, type LineId } from "@/types/metro";
import type { BusVehicle } from "@/types/bus";
import type { StcpGroupId } from "@/types/stcp";
import type { UnirGroupId } from "@/types/unir";

export interface NetworkVisibility {
  metro: boolean;
  stcp: boolean;
  unir: boolean;
  cp: boolean;
}

export interface Transit3DLayerState {
  getNetworkVisibility: () => NetworkVisibility;
  getTheme: () => "light" | "dark";
  getActiveTrains: () => ActiveTrain[];
  getActiveCpTrains: () => ActiveCpTrain[];
  getActiveStcpVehicles: () => BusVehicle[];
  getActiveUnirVehicles: () => BusVehicle[];
  getStcpNetwork: () => BusNetwork<StcpGroupId> | null;
  getUnirNetwork: () => BusNetwork<UnirGroupId> | null;
}

export function createTransit3DLayer(
  state: Transit3DLayerState
): CustomLayerInterface {
  const origin = maplibregl.MercatorCoordinate.fromLngLat(
    [PORTO_CENTER.lng, PORTO_CENTER.lat],
    0
  );
  const meterScale = origin.meterInMercatorCoordinateUnits();
  const rotationX = new THREE.Matrix4().makeRotationAxis(
    new THREE.Vector3(1, 0, 0),
    Math.PI / 2
  );
  const originMatrix = new THREE.Matrix4()
    .makeTranslation(origin.x, origin.y, origin.z)
    .scale(new THREE.Vector3(meterScale, -meterScale, meterScale))
    .multiply(rotationX);

  let mapInstance: maplibregl.Map | null = null;
  let camera: THREE.Camera | null = null;
  let scene: THREE.Scene | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let trainFactory: ReturnType<typeof createMetroTrainFactory> | null = null;
  let busFactory: ReturnType<typeof createStcpBusFactory> | null = null;
  let metroGroup: THREE.Group | null = null;
  let cpGroup: THREE.Group | null = null;
  let stcpGroup: THREE.Group | null = null;
  let unirGroup: THREE.Group | null = null;
  let ambientLight: THREE.AmbientLight | null = null;
  let sunLight: THREE.DirectionalLight | null = null;
  let fillLight: THREE.DirectionalLight | null = null;

  const projMatrix = new THREE.Matrix4();
  const trainPools = new Map<LineId, THREE.Group[]>();
  const trainUsed = new Map<LineId, number>();
  const cpPools = new Map<CpLineId, THREE.Group[]>();
  const cpUsed = new Map<CpLineId, number>();
  const stcpPools = new Map<string, THREE.Group[]>();
  const stcpUsed = new Map<string, number>();
  const unirPools = new Map<string, THREE.Group[]>();
  const unirUsed = new Map<string, number>();

  for (const id of ALL_LINE_IDS) {
    trainPools.set(id, []);
    trainUsed.set(id, 0);
  }
  for (const id of ALL_CP_LINE_IDS) {
    cpPools.set(id, []);
    cpUsed.set(id, 0);
  }

  const renderBusPool = (
    group: THREE.Group,
    pools: Map<string, THREE.Group[]>,
    usedMap: Map<string, number>,
    vehicles: BusVehicle[],
    network: { lineMap: Map<string, { color: string }> } | null,
    fallbackColor: string,
    busScale: number,
    factory: ReturnType<typeof createStcpBusFactory>
  ) => {
    for (const k of pools.keys()) usedMap.set(k, 0);

    for (let i = 0; i < vehicles.length; i++) {
      const b = vehicles[i];
      const poolKey = `${group.name}_${b.groupId}`;
      let pool = pools.get(poolKey);
      if (!pool) {
        pool = [];
        pools.set(poolKey, pool);
      }

      const idx = usedMap.get(poolKey) ?? 0;
      usedMap.set(poolKey, idx + 1);

      let mesh = pool[idx];
      if (!mesh) {
        const color = network?.lineMap.get(b.lineId)?.color ?? fallbackColor;
        mesh = factory.createBusMesh(poolKey, color);
        pool.push(mesh);
        group.add(mesh);
      }

      const mc = maplibregl.MercatorCoordinate.fromLngLat([b.lng, b.lat], 0);
      mesh.position.set(
        (mc.x - origin.x) / meterScale,
        0,
        (mc.y - origin.y) / meterScale
      );
      mesh.rotation.y = -(b.bearing * Math.PI) / 180;
      mesh.scale.setScalar(busScale);
      mesh.visible = true;
    }

    for (const [k, pool] of pools.entries()) {
      const used = usedMap.get(k) ?? 0;
      for (let j = used; j < pool.length; j++) {
        pool[j].visible = false;
      }
    }
  };

  return {
    id: "transit-3d-models",
    type: "custom",
    renderingMode: "3d",

    onAdd(m, gl) {
      mapInstance = m;
      camera = new THREE.Camera();
      scene = new THREE.Scene();

      metroGroup = new THREE.Group();
      metroGroup.name = "metro";
      scene.add(metroGroup);

      cpGroup = new THREE.Group();
      cpGroup.name = "cp";
      scene.add(cpGroup);

      stcpGroup = new THREE.Group();
      stcpGroup.name = "stcp";
      scene.add(stcpGroup);

      unirGroup = new THREE.Group();
      unirGroup.name = "unir";
      scene.add(unirGroup);

      trainFactory = createMetroTrainFactory();
      busFactory = createStcpBusFactory();

      const isDark = state.getTheme() === "dark";
      ambientLight = new THREE.AmbientLight(0xffffff, isDark ? 0.65 : 1.05);
      scene.add(ambientLight);

      sunLight = new THREE.DirectionalLight(0xffffff, isDark ? 0.85 : 1.0);
      sunLight.position.set(80, 140, -60);
      scene.add(sunLight);

      fillLight = new THREE.DirectionalLight(
        isDark ? 0x60a5fa : 0xe2e8f0,
        isDark ? 0.45 : 0.5
      );
      fillLight.position.set(-70, 90, 70);
      scene.add(fillLight);

      renderer = new THREE.WebGLRenderer({
        canvas: m.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;
    },

    render(_gl, args: CustomRenderMethodInput) {
      if (
        !renderer ||
        !scene ||
        !camera ||
        !trainFactory ||
        !busFactory ||
        !metroGroup ||
        !cpGroup ||
        !stcpGroup ||
        !unirGroup ||
        !mapInstance
      ) {
        return;
      }

      const rawMatrix = args.defaultProjectionData?.mainMatrix;
      if (!rawMatrix) return;

      const isDark = state.getTheme() === "dark";
      if (ambientLight && sunLight && fillLight) {
        ambientLight.intensity = isDark ? 0.65 : 1.05;
        sunLight.intensity = isDark ? 0.85 : 1.0;
        fillLight.intensity = isDark ? 0.45 : 0.5;
      }

      projMatrix.fromArray(rawMatrix);
      camera.projectionMatrix.copy(projMatrix).multiply(originMatrix);

      const zoom = mapInstance.getZoom();
      const vis = state.getNetworkVisibility();

      metroGroup.visible = vis.metro;
      cpGroup.visible = vis.cp;
      stcpGroup.visible = vis.stcp;
      unirGroup.visible = vis.unir;

      if (vis.metro) {
        for (const id of ALL_LINE_IDS) trainUsed.set(id, 0);

        const visualScale = Math.max(
          3.2,
          Math.min(8.4, Math.pow(2, (15.6 - zoom) * 0.45) * 1.85)
        );

        const trains = state.getActiveTrains();
        for (let i = 0; i < trains.length; i++) {
          const tr = trains[i];
          const pool = trainPools.get(tr.lineId);
          if (!pool) continue;

          const idx = trainUsed.get(tr.lineId) ?? 0;
          trainUsed.set(tr.lineId, idx + 1);

          let mesh = pool[idx];
          if (!mesh) {
            const color = lineMap.get(tr.lineId)?.color ?? "#0072CE";
            mesh = trainFactory.createTrainMesh(tr.lineId, color);
            pool.push(mesh);
            metroGroup.add(mesh);
          }

          const mc = maplibregl.MercatorCoordinate.fromLngLat(
            [tr.lng, tr.lat],
            0
          );
          mesh.position.set(
            (mc.x - origin.x) / meterScale,
            0,
            (mc.y - origin.y) / meterScale
          );
          mesh.rotation.y = -(tr.bearing * Math.PI) / 180;
          mesh.scale.setScalar(visualScale);
          mesh.visible = true;
        }

        for (const id of ALL_LINE_IDS) {
          const pool = trainPools.get(id);
          const used = trainUsed.get(id) ?? 0;
          if (!pool) continue;
          for (let j = used; j < pool.length; j++) {
            pool[j].visible = false;
          }
        }
      }

      if (vis.cp) {
        for (const id of ALL_CP_LINE_IDS) cpUsed.set(id, 0);

        const cpScale = Math.max(
          3.8,
          Math.min(11.5, Math.pow(2, (15.4 - zoom) * 0.48) * 2.2)
        );

        const trains = state.getActiveCpTrains();
        for (let i = 0; i < trains.length; i++) {
          const tr = trains[i];
          const pool = cpPools.get(tr.lineId);
          if (!pool) continue;

          const idx = cpUsed.get(tr.lineId) ?? 0;
          cpUsed.set(tr.lineId, idx + 1);

          let mesh = pool[idx];
          if (!mesh) {
            const color = cpLineMap.get(tr.lineId)?.color ?? "#006A4E";
            mesh = trainFactory.createTrainMesh(`cp_${tr.lineId}`, color);
            pool.push(mesh);
            cpGroup.add(mesh);
          }

          const mc = maplibregl.MercatorCoordinate.fromLngLat(
            [tr.lng, tr.lat],
            0
          );
          mesh.position.set(
            (mc.x - origin.x) / meterScale,
            0,
            (mc.y - origin.y) / meterScale
          );
          mesh.rotation.y = -(tr.bearing * Math.PI) / 180;
          mesh.scale.setScalar(cpScale);
          mesh.visible = true;
        }

        for (const id of ALL_CP_LINE_IDS) {
          const pool = cpPools.get(id);
          const used = cpUsed.get(id) ?? 0;
          if (!pool) continue;
          for (let j = used; j < pool.length; j++) {
            pool[j].visible = false;
          }
        }
      }

      if (vis.stcp) {
        const busScale = Math.max(
          3.6,
          Math.min(9.2, Math.pow(2, (15.5 - zoom) * 0.45) * 2.1)
        );
        renderBusPool(
          stcpGroup,
          stcpPools,
          stcpUsed,
          state.getActiveStcpVehicles(),
          state.getStcpNetwork(),
          "#0072CE",
          busScale,
          busFactory
        );
      }

      if (vis.unir) {
        const busScale = Math.max(
          3.6,
          Math.min(9.2, Math.pow(2, (15.5 - zoom) * 0.45) * 2.1)
        );
        renderBusPool(
          unirGroup,
          unirPools,
          unirUsed,
          state.getActiveUnirVehicles(),
          state.getUnirNetwork(),
          "#009B77",
          busScale,
          busFactory
        );
      }

      renderer.resetState();
      renderer.render(scene, camera);
      // Repaint scheduling is driven by MetroMap's animation loop to avoid wasting GPU when idle/hidden
    },

    onRemove() {
      if (trainFactory) {
        trainFactory.dispose();
        trainFactory = null;
      }
      if (busFactory) {
        busFactory.dispose();
        busFactory = null;
      }
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
      scene = null;
      camera = null;
      metroGroup = null;
      cpGroup = null;
      stcpGroup = null;
      unirGroup = null;
      ambientLight = null;
      sunLight = null;
      fillLight = null;
      mapInstance = null;
      for (const id of ALL_LINE_IDS) trainPools.set(id, []);
      stcpPools.clear();
      unirPools.clear();
    },
  };
}
