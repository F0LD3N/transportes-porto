import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Metro do Porto — Live",
  description:
    "Mapa interativo 3D em tempo real da rede do Metro do Porto — Linhas A, B, C, D, E e F.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#f8fafc",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt" className={inter.variable}>
      <body className="bg-[#eef2f6] font-sans text-slate-900 antialiased overflow-hidden">
        {children}
      </body>
    </html>
  );
}
