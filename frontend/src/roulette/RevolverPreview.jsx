import React, { useCallback, useMemo, useRef, useState } from "react";
import { RevolverScene } from "./RevolverScene";
import { PHASES, phaseDuration } from "./revolverTiming";

// Dev-only page (#/dev/revolver). Steps the scene through its phases by hand or as a
// sequence, with a named, anonymous or photo target. Not linked from the app and not
// part of the production build (see App.jsx).

const TARGETS = {
  named: { id: "p-ada", name: "Ada Lovelace", photoUrl: null },
  photo: {
    id: "p-photo",
    name: "Photo Person",
    photoUrl:
      "data:image/svg+xml;utf8," +
      encodeURIComponent(
        "<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><rect width='256' height='256' fill='#4a7fb5'/><circle cx='128' cy='100' r='52' fill='#f1d3b3'/><rect x='56' y='160' width='144' height='96' rx='48' fill='#2d4a6b'/></svg>",
      ),
  },
  anonymous: null,
};

export function RevolverPreview() {
  const [phase, setPhase] = useState("intro");
  const [run, setRun] = useState(0);
  const [targetKey, setTargetKey] = useState("named");
  const [forceFallback, setForceFallback] = useState(false);
  const [auto, setAuto] = useState(false);
  const [bangs, setBangs] = useState(true);
  const [log, setLog] = useState([]);
  const started = useRef(performance.now());
  const target = TARGETS[targetKey];

  const onPhaseEnd = useCallback(
    (ended) => {
      setLog((entries) => [`${((performance.now() - started.current) / 1000).toFixed(1)}s  ${ended} ended`, ...entries].slice(0, 30));
      if (!auto) return;
      if (ended === "intro") setPhase("aim");
      else if (ended === "aim") setPhase(bangs ? "bang" : "click");
    },
    [auto, bangs],
  );

  // Like the game, a new phase goes to the scene that is already running; clicking the
  // phase that is playing remounts the scene to replay it.
  function show(next) {
    if (next === phase) setRun((n) => n + 1);
    setPhase(next);
    started.current = performance.now();
  }

  const key = useMemo(() => `${run}-${forceFallback}`, [run, forceFallback]);

  return (
    <div className="roulette-preview" data-testid="revolver-preview">
      <h1>Revolver scene preview</h1>
      <p className="preview-stats">Dev only. Phase durations: {PHASES.map((p) => `${p} ${phaseDuration(p, false)} ms`).join(", ")}.</p>
      <div className="preview-controls">
        {PHASES.map((p) => (
          <button key={p} type="button" aria-pressed={phase === p} onClick={() => show(p)}>
            {p}
          </button>
        ))}
        <label>
          Target
          <select value={targetKey} onChange={(e) => setTargetKey(e.target.value)}>
            <option value="named">Named (initials)</option>
            <option value="photo">With photo</option>
            <option value="anonymous">Anonymous (null)</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={forceFallback} onChange={(e) => setForceFallback(e.target.checked)} /> 2D fallback
        </label>
        <label>
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Play on
        </label>
        <label>
          <input type="checkbox" checked={bangs} onChange={(e) => setBangs(e.target.checked)} /> Ends in a shot
        </label>
      </div>
      <RevolverScene key={key} phase={phase} target={target} onPhaseEnd={onPhaseEnd} forceFallback={forceFallback} />
      <ul className="preview-log" aria-label="Phase log">
        {log.map((entry, i) => (
          <li key={i}>{entry}</li>
        ))}
      </ul>
    </div>
  );
}
