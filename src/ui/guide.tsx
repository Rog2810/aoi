"use client";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { Button, Tag } from "./parts";
import s from "./guide.module.css";

/**
 * One stop of a page's guide: the region to highlight (an element with data-guide="<target>") and what to say. When
 * several have the same target, it is the first one on show: a page can point somewhere else in a narrow window.
 */
export interface GuideStep { target: string; title: string; body: string }

const Ctx = createContext<{ steps: GuideStep[]; setSteps: (s: GuideStep[]) => void }>({ steps: [], setSteps: () => {} });

export function GuideProvider({ children }: { children: ReactNode }) {
  const [steps, setSteps] = useState<GuideStep[]>([]);
  return <Ctx.Provider value={{ steps, setSteps }}>{children}</Ctx.Provider>;
}

/** A page calls this with its steps; the top bar then shows the ⓘ button. Pass a stable (module-level) array. */
export function usePageGuide(steps: GuideStep[]) {
  const { setSteps } = useContext(Ctx);
  useEffect(() => {
    setSteps(steps);
    return () => setSteps([]);
  }, [steps, setSteps]);
}

export const useGuideSteps = () => useContext(Ctx).steps;

type Box = { x: number; y: number; w: number; h: number };
const TIP_W = 330;

/**
 * The guide overlay: the real page with one region cut out and highlighted, and a tip beside it.
 * Left/Right arrows step through, Esc closes. Instead of help text written into the page.
 */
export function GuideOverlay({ steps, onClose }: { steps: GuideStep[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const step = steps[i];
  const go = useCallback((d: number) => setI((n) => (n + d + steps.length) % steps.length), [steps.length]);

  useLayoutEffect(() => {
    const measure = () => {
      const el = [...document.querySelectorAll(`[data-guide="${step.target}"]`)].find((x) => x.getClientRects().length > 0);
      if (!el) return setBox(null);
      const r = el.getBoundingClientRect();
      setBox({ x: r.left, y: r.top, w: r.width, h: r.height });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [step.target]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go, onClose]);

  // The tip goes to the right of the region if it fits, else to its left, else inside it.
  const vw = typeof window === "undefined" ? 1440 : window.innerWidth;
  const vh = typeof window === "undefined" ? 900 : window.innerHeight;
  const tip = box
    ? {
        left: box.x + box.w + 24 + TIP_W < vw ? box.x + box.w + 24 : box.x - 24 - TIP_W > 0 ? box.x - 24 - TIP_W : Math.max(16, box.x + 24),
        top: Math.min(Math.max(16, box.y + 32), vh - 220),
      }
    : { left: vw / 2 - TIP_W / 2, top: vh / 3 };

  return (
    <div className={s.guide} role="dialog" aria-modal="true" aria-labelledby="guide-title">
      {box && <div className={s.hole} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true" />}
      {!box && <div className={s.shade} aria-hidden="true" />}
      <div className={s.tip} style={{ left: tip.left, top: tip.top, width: TIP_W }}>
        <span><Tag>Tips · {i + 1} / {steps.length}</Tag></span>
        <h3 id="guide-title">{step.title}</h3>
        <p>{step.body}</p>
      </div>
      <Button variant="primary" icon="close" className={s.close} onClick={onClose} autoFocus>Close</Button>
      <div className={s.nav}>
        <Button variant="primary" aria-label="Previous tip" onClick={() => go(-1)}><Icon name="left" /></Button>
        <span className={s.pips} aria-hidden="true">
          {steps.map((x, n) => <span key={x.target} className={n === i ? s.pipOn : s.pip} />)}
        </span>
        <Button variant="primary" aria-label="Next tip" onClick={() => go(1)}><Icon name="right" /></Button>
      </div>
    </div>
  );
}
