export type StcpFuelType = "Elétrico" | "GNC" | "Gasóleo";

export interface StcpFleetInfo {
  fleetId: string;
  model: string;
  fuel: StcpFuelType;
  articulated: boolean;
}

/**
 * Maps official STCP 4-digit fleet numbering series to vehicle make/model,
 * propulsion type, and articulated status.
 *
 * Series verified from public STCP fleet documentation and spotter registries:
 * - 1101–1130: MAN Lion's City G (GNC, articulado)
 * - 1201–1220: Volvo B9LA / Caetano City Gold (Gasóleo, articulado)
 * - 1301–1315: Caetano e.City Gold (Elétrico)
 * - 1316–1499: Zhongtong N12 / LCK6126EVG (Elétrico)
 * - 2101–2299: Mercedes-Benz Citaro (Gasóleo)
 * - 3001–3599: MAN / Caetano City Gold (GNC)
 */
export function getStcpFleetInfo(fleetId?: string | null): StcpFleetInfo | null {
  if (!fleetId) return null;
  const digits = String(fleetId).trim().replace(/^#/, "");
  if (!/^\d{3,4}$/.test(digits)) return null;
  const num = Number.parseInt(digits, 10);
  if (!Number.isFinite(num)) return null;

  if (num >= 1101 && num <= 1130) {
    return {
      fleetId: digits,
      model: "MAN Lion's City G",
      fuel: "GNC",
      articulated: true,
    };
  }
  if (num >= 1201 && num <= 1220) {
    return {
      fleetId: digits,
      model: "Volvo B9LA / Caetano City Gold",
      fuel: "Gasóleo",
      articulated: true,
    };
  }
  if (num >= 1301 && num <= 1315) {
    return {
      fleetId: digits,
      model: "Caetano e.City Gold",
      fuel: "Elétrico",
      articulated: false,
    };
  }
  if (num >= 1316 && num <= 1499) {
    return {
      fleetId: digits,
      model: "Zhongtong N12",
      fuel: "Elétrico",
      articulated: false,
    };
  }
  if (num >= 2101 && num <= 2299) {
    return {
      fleetId: digits,
      model: "Mercedes-Benz Citaro",
      fuel: "Gasóleo",
      articulated: false,
    };
  }
  if (num >= 3001 && num <= 3599) {
    return {
      fleetId: digits,
      model: "MAN / Caetano City Gold",
      fuel: "GNC",
      articulated: false,
    };
  }

  return null;
}
