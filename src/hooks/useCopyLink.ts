"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useCopyLink(resetMs = 2000) {
  const [copiedQuery, setCopiedQuery] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const copyLink = useCallback(
    (query: string) => {
      if (typeof window === "undefined") return;
      const url = `${window.location.origin}${window.location.pathname}${query}`;

      const markCopied = () => {
        setCopiedQuery(query);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          setCopiedQuery((cur) => (cur === query ? null : cur));
        }, resetMs);
      };

      const fallbackCopy = () => {
        try {
          const ta = document.createElement("textarea");
          ta.value = url;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
          markCopied();
        } catch {
          // Ignore clipboard fallback error
        }
      };

      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(markCopied).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
    },
    [resetMs]
  );

  return { copiedQuery, copyLink };
}
