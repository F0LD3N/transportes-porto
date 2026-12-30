"use client";

import { useEffect } from "react";
import Image from "next/image";
import { Bus, Check, Download, Heart, Smartphone, TrainFront, X } from "lucide-react";
import { usePwaInstall } from "@/hooks/usePwaInstall";

interface AboutModalProps {
  open: boolean;
  visitCount: number | null;
  onClose: () => void;
}

export default function AboutModal({
  open,
  visitCount,
  onClose,
}: AboutModalProps) {
  const { canPrompt, isStandalone, isIos, promptInstall } = usePwaInstall();
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm dark:bg-black/60"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-3xl border border-black/8 bg-white/96 text-slate-900 shadow-2xl shadow-slate-900/20 backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/96 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 pt-5 pb-4 dark:border-slate-700/80">
          <div className="flex items-center gap-3">
            <Image
              src="/metroportologo.svg"
              alt="Transportes do Porto"
              width={44}
              height={44}
              unoptimized
              className="h-11 w-11 shrink-0 rounded-2xl bg-white p-1 shadow-sm ring-1 ring-slate-200/80"
            />
            <div>
              <h2
                id="about-modal-title"
                className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Transportes do Porto — Live
              </h2>
              <p className="text-xs font-medium text-sky-600 dark:text-sky-400">
                Do povo para o povo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 px-5 py-4">
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            Um portal em tempo real feito com carinho para a comunidade do Porto
            e de Gaia — sem anúncios e sem complicações.
          </p>

          <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-3.5 text-xs text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-300">
            <div className="flex items-start gap-2.5">
              <TrainFront className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <p>
                <strong className="text-slate-900 dark:text-slate-100">
                  Metro do Porto e CP (Urbanos):
                </strong>{" "}
                funcionam com base no horário oficial GTFS e percursos exatos das
                linhas A–F, Aveiro, Braga, Guimarães e Marco.
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <Bus className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <p>
                <strong className="text-slate-900 dark:text-slate-100">
                  STCP e UNIR:
                </strong>{" "}
                usam posições GPS em tempo real das operadoras, com apoio do
                horário oficial GTFS.
              </p>
            </div>
          </div>

          {canPrompt ? (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-sky-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-sky-700 active:scale-[0.98] dark:bg-sky-500 dark:hover:bg-sky-400"
            >
              <Download className="h-4 w-4" />
              Instalar no telemóvel
            </button>
          ) : isStandalone ? (
            <div className="flex items-center justify-center gap-1.5 rounded-2xl border border-emerald-200/80 bg-emerald-50/80 px-3 py-2 text-[11px] font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Check className="h-3.5 w-3.5" />
              App instalada neste dispositivo
            </div>
          ) : isIos ? (
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/90 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-300">
              <Smartphone className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>
                Para instalar no iPhone: toque em <strong>Partilhar</strong> →{" "}
                <strong>Adicionar ao ecrã principal</strong>.
              </span>
            </div>
          ) : null}

          <div className="flex items-center justify-between pt-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-200/80 bg-rose-50/90 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              <Heart className="h-3.5 w-3.5 fill-rose-500 text-rose-500" />
              <span className="tabular-nums">
                {visitCount !== null
                  ? `${visitCount.toLocaleString("pt-PT")} visitantes <3`
                  : "A contar visitantes…"}
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white transition-colors hover:bg-slate-800 active:scale-95 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
