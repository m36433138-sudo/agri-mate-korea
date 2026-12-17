import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { thumbCanvas } from "@/lib/diagramThumb";

// Cropped previews are kept for the session so revisiting the list is instant.
const cache = new Map<string, string>();

function makePreview(image: HTMLImageElement): string | null {
  try {
    const c = thumbCanvas(image, image.naturalWidth, image.naturalHeight);
    if (!c) return null;
    const url = c.toDataURL("image/jpeg", 0.8);
    c.width = c.height = 0;
    return url;
  } catch {
    return null;
  }
}

/** Shows only the enlarged illustration; the full page never flashes first. */
export default function DiagramThumbnail({ src, title }: { src: string; title: string }) {
  const [preview, setPreview] = useState<string | null>(() => cache.get(src) ?? null);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (preview || !ref.current) return;
    const io = new IntersectionObserver((e) => {
      if (e[0].isIntersecting) { setVisible(true); io.disconnect(); }
    }, { rootMargin: "300px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [preview]);

  useEffect(() => {
    if (!visible || preview) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      const p = makePreview(img);
      if (p) { cache.set(src, p); setPreview(p); } else setFailed(true);
    };
    img.onerror = () => setFailed(true);
    img.src = src;
  }, [visible, preview, src]);

  return (
    <div ref={ref} className="aspect-square w-full overflow-hidden bg-[hsl(var(--diagram-paper))] p-2">
      {preview || failed ? (
        <img src={preview ?? src} alt={title} className="h-full w-full object-contain" />
      ) : (
        <Skeleton className="h-full w-full" />
      )}
    </div>
  );
}
