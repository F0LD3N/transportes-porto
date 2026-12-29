import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Transportes do Porto — Live",
    short_name: "Transportes Porto",
    description:
      "Metro do Porto, STCP & UNIR em tempo real — mapa interativo 3D da Área Metropolitana do Porto.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0072CE",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
