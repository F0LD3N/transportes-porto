import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Transportes do Porto — Live",
    short_name: "Transportes Porto",
    description:
      "Metro do Porto & STCP em tempo real — mapa interativo 3D da Área Metropolitana do Porto.",
    start_url: "/",
    display: "standalone",
    background_color: "#eef2f6",
    theme_color: "#f8fafc",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
