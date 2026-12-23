import { Suspense, useEffect, useState } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { GUIDE_EVENT, registerSavedHost, SAVED_EVENT } from "@/lib/guideBus";
import type { SavedInput } from "@/lib/afterSave";

// 창은 처음 열 때 불러온다 (첫 화면을 가볍게)
const GuideSheet = lazyWithRetry(() => import("@/components/guide/GuideSheet"));
const AfterSaveDialog = lazyWithRetry(() => import("@/components/guide/AfterSaveDialog"));

/** 어느 화면에서든 openGuide(id) · showAfterSave(...)를 듣고 창을 연다 (Layout에 하나) */
export function GuideHost() {
  const [guide, setGuide] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [saved, setSaved] = useState<{ input: SavedInput; stamp: number } | null>(null);
  const [savedOpen, setSavedOpen] = useState(false);

  useEffect(() => {
    const onGuide = (e: Event) => { setGuide((e as CustomEvent<string>).detail); setGuideOpen(true); };
    const onSaved = (e: Event) => { setSaved({ input: (e as CustomEvent<SavedInput>).detail, stamp: Date.now() }); setSavedOpen(true); };
    window.addEventListener(GUIDE_EVENT, onGuide);
    window.addEventListener(SAVED_EVENT, onSaved);
    const off = registerSavedHost();
    return () => { window.removeEventListener(GUIDE_EVENT, onGuide); window.removeEventListener(SAVED_EVENT, onSaved); off(); };
  }, []);

  return (
    <Suspense fallback={null}>
      {guide && <GuideSheet id={guide} open={guideOpen} onOpenChange={setGuideOpen} onPick={setGuide} />}
      {saved && <AfterSaveDialog key={saved.stamp} input={saved.input} stamp={saved.stamp} open={savedOpen} onOpenChange={setSavedOpen} />}
    </Suspense>
  );
}
