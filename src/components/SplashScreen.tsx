"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

const SPLASH_SEEN_KEY = "tp_splash_seen_v1";

interface SplashScreenProps {
  mapReady: boolean;
}

export default function SplashScreen({ mapReady }: SplashScreenProps) {
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(SPLASH_SEEN_KEY) === "1") {
        return;
      }
    } catch {
      // Ignore storage errors and show splash normally
    }

    const startId = requestAnimationFrame(() => setVisible(true));
    // Guarantee 1.1s visible display time before fade-out so message is readable
    const minTimer = setTimeout(() => setMinElapsed(true), 1100);
    // Hard cap at 1.6s so splash never blocks navigation if map takes longer
    const maxTimer = setTimeout(() => setFading(true), 1600);

    return () => {
      cancelAnimationFrame(startId);
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, []);

  useEffect(() => {
    if (!visible || !minElapsed || !mapReady) return;
    const id = requestAnimationFrame(() => setFading(true));
    return () => cancelAnimationFrame(id);
  }, [visible, minElapsed, mapReady]);

  useEffect(() => {
    if (!fading) return;
    // Mark as seen only when fade-out actually starts (prevents React 19 StrictMode double-mount hiding it)
    try {
      sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    } catch {
      // Ignore storage errors
    }
    const unmountTimer = setTimeout(() => setVisible(false), 500);
    return () => clearTimeout(unmountTimer);
  }, [fading]);

  if (!visible) return null;

  return (
    <div
      className={`pointer-events-none fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#eef2f6]/96 backdrop-blur-md transition-opacity duration-500 ease-out dark:bg-slate-950/96 ${
        fading ? "opacity-0" : "opacity-100"
      }`}
      aria-hidden={fading}
    >
      <div
        className={`flex flex-col items-center gap-3.5 transition-all duration-500 ease-out ${
          fading ? "scale-95 opacity-0" : "scale-100 opacity-100"
        }`}
      >
        <div className="rounded-3xl bg-white p-2.5 shadow-xl shadow-slate-900/8 ring-1 ring-black/6 dark:bg-slate-900 dark:ring-white/10">
          <Image
            src="/metroportologo.svg"
            alt="Transportes do Porto"
            width={60}
            height={60}
            unoptimized
            priority
            className="h-15 w-15 object-contain"
          />
        </div>
        <div className="text-center">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Transportes do Porto
          </h1>
          <p className="mt-1 text-xs font-medium tracking-wide text-sky-600 dark:text-sky-400">
            Do povo para o povo
          </p>
        </div>
        <div className="mt-1 h-1 w-28 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div className="h-full w-1/2 animate-[splash-slide_1s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-sky-500 via-[#0072CE] to-[#009B77]" />
        </div>
      </div>
    </div>
  );
}
