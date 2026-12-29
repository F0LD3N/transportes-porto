import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://transportes-porto.vercel.app"),
  title: "Transportes do Porto — Live",
  description:
    "Metro do Porto & STCP em tempo real — mapa interativo 3D da Área Metropolitana do Porto.",
  openGraph: {
    title: "Transportes do Porto — Live",
    description:
      "Metro do Porto & STCP em tempo real — mapa interativo 3D da Área Metropolitana do Porto.",
    url: "https://transportes-porto.vercel.app",
    siteName: "Transportes do Porto",
    locale: "pt_PT",
    type: "website",
  },
  appleWebApp: {
    capable: true,
    title: "Transportes Porto",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon-192.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#0072CE",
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
