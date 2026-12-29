import { createBusNetwork, type BusNetwork } from "@/lib/bus-engine";
import type { CompactBusDataset } from "@/types/bus";
import type { UnirGroupId } from "@/types/unir";

let cachedNetwork: BusNetwork<UnirGroupId> | null = null;
let loadPromise: Promise<BusNetwork<UnirGroupId>> | null = null;

export function getLoadedUnirNetwork(): BusNetwork<UnirGroupId> | null {
  return cachedNetwork;
}

export function loadUnirNetwork(): Promise<BusNetwork<UnirGroupId>> {
  if (cachedNetwork) return Promise.resolve(cachedNetwork);
  if (!loadPromise) {
    loadPromise = import("@/data/unir-lines.json")
      .then((mod) => {
        const raw = mod.default as unknown as CompactBusDataset<UnirGroupId>;
        cachedNetwork = createBusNetwork<UnirGroupId>("unir", raw);
        return cachedNetwork;
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}
