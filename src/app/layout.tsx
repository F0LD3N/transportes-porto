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
    "Metro do Porto, STCP & UNIR em tempo real — mapa interativo 3D da Área Metropolitana do Porto.",
  openGraph: {
    title: "Transportes do Porto — Live",
    description:
      "Metro do Porto, STCP & UNIR em tempo real — mapa interativo 3D da Área Metropolitana do Porto.",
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
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0072CE" },
    { media: "(prefers-color-scheme: dark)", color: "#020617" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt" className={inter.variable} suppressHydrationWarning>
      <body className="bg-[#eef2f6] font-sans text-slate-900 antialiased overflow-hidden dark:bg-slate-950 dark:text-slate-100">
        {children}
      </body>
    </html>
  );
}
