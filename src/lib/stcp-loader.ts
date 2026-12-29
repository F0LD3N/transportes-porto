import { createBusNetwork, type BusNetwork } from "@/lib/bus-engine";
import type { CompactBusDataset } from "@/types/bus";
import type { StcpGroupId } from "@/types/stcp";

let cachedNetwork: BusNetwork<StcpGroupId> | null = null;
let loadPromise: Promise<BusNetwork<StcpGroupId>> | null = null;

export function getLoadedStcpNetwork(): BusNetwork<StcpGroupId> | null {
  return cachedNetwork;
}

export function loadStcpNetwork(): Promise<BusNetwork<StcpGroupId>> {
  if (cachedNetwork) return Promise.resolve(cachedNetwork);
  if (!loadPromise) {
    loadPromise = import("@/data/stcp-lines.json")
      .then((mod) => {
        const raw = mod.default as unknown as CompactBusDataset<StcpGroupId>;
        cachedNetwork = createBusNetwork<StcpGroupId>("stcp", raw);
        return cachedNetwork;
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}
