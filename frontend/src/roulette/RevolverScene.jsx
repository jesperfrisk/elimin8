import React, { useEffect, useRef, useState } from "react";
import { RevolverFallback } from "./RevolverFallback";
import { isPhase, phaseDuration } from "./revolverTiming";
import { hasWebGL } from "./webgl";
import "./roulette.css";

// <RevolverScene phase="intro|aim|click|bang" target={{id, name, photoUrl} | null} onPhaseEnd={fn} />
//
// A standalone 3D revolver (three.js, loaded lazily the first time it renders) with
// a 2D fallback of the same phases. The parent decides everything: which phase,
// at which target (null = an anonymous silhouette) and what happens when a phase
// has finished playing (onPhaseEnd(phase), after phaseDuration(phase)). The scene
// holds no game logic. "aim" keeps spinning for as long as the parent leaves it.
//
//   forceFallback   show the 2D version even where WebGL works (preview and tests)

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return undefined;
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return reduced;
}

export function RevolverScene({ phase = "intro", target = null, onPhaseEnd, forceFallback = false, className = "" }) {
  const reduced = useReducedMotion();
  // "3d" until WebGL (or the lazy chunk) turns out to be unavailable, then "2d" for good.
  const [engine, setEngine] = useState(() => (hasWebGL() ? "3d" : "2d"));
  const use2d = forceFallback || engine === "2d";
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const controllerRef = useRef(null);
  const latest = useRef({});
  latest.current = { phase, target, reduced, onPhaseEnd };

  // The renderer: created after the lazy import, released on unmount or when switching to 2D.
  useEffect(() => {
    if (use2d) return undefined;
    let cancelled = false;
    let controller = null;
    let observer = null;
    import("./revolver3d.js")
      .then(({ createRevolver }) => {
        if (cancelled) return;
        try {
          controller = createRevolver(canvasRef.current, {
            reduced: latest.current.reduced,
            onLost: () => setEngine("2d"),
          });
        } catch {
          setEngine("2d");
          return;
        }
        controllerRef.current = controller;
        if (import.meta.env.DEV) window.__revolver = controller;
        controller.setTarget(latest.current.target);
        controller.setPhase(latest.current.phase);
        observer = new ResizeObserver(() => controller.resize());
        observer.observe(containerRef.current);
      })
      .catch(() => {
        if (!cancelled) setEngine("2d");
      });
    return () => {
      cancelled = true;
      observer?.disconnect();
      controller?.dispose();
      controllerRef.current = null;
      if (import.meta.env.DEV && window.__revolver === controller) delete window.__revolver;
    };
  }, [use2d]);

  useEffect(() => {
    controllerRef.current?.setPhase(phase);
  }, [phase]);
  useEffect(() => {
    controllerRef.current?.setTarget(target);
  }, [target?.id, target?.name, target?.photoUrl]);
  useEffect(() => {
    controllerRef.current?.setReduced(reduced);
  }, [reduced]);

  // onPhaseEnd is the same for both renderers: it follows the shared durations.
  useEffect(() => {
    if (!isPhase(phase)) return undefined;
    const timer = setTimeout(() => latest.current.onPhaseEnd?.(phase), phaseDuration(phase, reduced));
    return () => clearTimeout(timer);
  }, [phase, reduced]);

  return (
    <div
      ref={containerRef}
      className={`roulette-scene ${className}`.trim()}
      data-phase={phase}
      data-engine={use2d ? "2d" : "3d"}
      data-reduced={reduced ? "true" : "false"}
    >
      {use2d ? (
        <RevolverFallback phase={phase} target={target} reduced={reduced} />
      ) : (
        <canvas ref={canvasRef} aria-label={`Revolver, ${phase}`} role="img" />
      )}
    </div>
  );
}
