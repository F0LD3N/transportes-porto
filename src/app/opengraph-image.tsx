import { ImageResponse } from "next/og";

export const alt = "Transportes do Porto — Metro do Porto, STCP & UNIR em tempo real";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px",
          background:
            "linear-gradient(135deg, #0f172a 0%, #0b2545 55%, #004e64 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "16px",
              background: "#0072CE",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "28px",
              fontWeight: 900,
              color: "#ffffff",
            }}
          >
            M
          </div>
          <div
            style={{
              fontSize: "24px",
              fontWeight: 700,
              color: "#bae6fd",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
            }}
          >
            Área Metropolitana do Porto
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ fontSize: "76px", fontWeight: 900, lineHeight: 1.05 }}>
            Transportes do Porto
          </div>
          <div style={{ fontSize: "34px", fontWeight: 500, color: "#cbd5e1" }}>
            Mapa interativo 3D · Metro do Porto, STCP & UNIR
          </div>
        </div>

        <div style={{ display: "flex", gap: "16px", alignItems: "center" }}>
          <div
            style={{
              padding: "12px 28px",
              borderRadius: "999px",
              background: "#0072CE",
              fontSize: "26px",
              fontWeight: 800,
            }}
          >
            Metro A–F
          </div>
          <div
            style={{
              padding: "12px 28px",
              borderRadius: "999px",
              background: "#0284C7",
              fontSize: "26px",
              fontWeight: 800,
            }}
          >
            STCP
          </div>
          <div
            style={{
              padding: "12px 28px",
              borderRadius: "999px",
              background: "#009B77",
              fontSize: "26px",
              fontWeight: 800,
            }}
          >
            UNIR
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
