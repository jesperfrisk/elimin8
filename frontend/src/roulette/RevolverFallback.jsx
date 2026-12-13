import React from "react";
import { avatarHue, initials } from "../boardLayout";
import { CHAMBERS, LOADED_CHAMBER } from "./revolverTiming";

// The 2D version of the scene, used when WebGL is missing or fails. It shows the
// same phases for the same durations (the CSS timings in roulette.css mirror
// revolverTiming.js): a diagram of the cylinder is emptied and one round loaded
// during the intro, spins while aiming, and the hammer, flash and recoil play the
// click and the shot. With reduced motion every animation is off.

function TargetCard({ target, marked }) {
  return (
    <div className={`card2d${marked ? " is-marked" : ""}`} data-testid="fallback-card">
      <div className="card2d-picture" style={target ? { "--hue": avatarHue(target.id) } : undefined}>
        {!target ? (
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="36" r="17" />
            <ellipse cx="50" cy="96" rx="36" ry="30" />
          </svg>
        ) : target.photoUrl ? (
          <img src={target.photoUrl} alt="" />
        ) : (
          <span>{initials(target.name)}</span>
        )}
        {marked && <b aria-hidden="true">✕</b>}
      </div>
      <strong>{target ? target.name : "Unknown target"}</strong>
      <small>{marked ? "ELIMINATED" : target ? "TARGET" : "ANONYMOUS"}</small>
    </div>
  );
}

export function RevolverFallback({ phase, target, reduced }) {
  const chambers = Array.from({ length: CHAMBERS }, (_, i) => {
    const angle = (i * Math.PI * 2) / CHAMBERS;
    return { i, x: 70 + 36 * Math.sin(angle), y: 70 - 36 * Math.cos(angle) };
  });
  const showCard = phase !== "intro";
  return (
    <div
      className={`revolver-2d phase-${phase}${reduced ? " is-reduced" : ""}`}
      data-testid="revolver-fallback"
      role="img"
      aria-label={`Revolver, ${phase}`}
    >
      {/* key={phase}: a new phase restarts that phase's CSS animations */}
      <div className="stage2d" key={phase}>
        <svg className="gun2d" viewBox="0 0 520 230" aria-hidden="true">
          <g className="recoil2d">
            <rect className="part" x="150" y="38" width="340" height="30" rx="8" />
            <rect className="lime" x="160" y="42" width="300" height="4" />
            <circle className="ring" cx="492" cy="53" r="10" />
            <rect className="part" x="60" y="30" width="110" height="96" rx="14" />
            <path className="dark" d="M62 118 L128 118 L108 222 L38 222 Z" />
            <path className="part" d="M118 128 q8 40 -26 44" fill="none" />
            <g className="hammer2d">
              <rect className="dark" x="52" y="2" width="22" height="46" rx="4" />
              <rect className="lime" x="46" y="2" width="30" height="8" rx="3" />
            </g>
          </g>
          <polygon className="flash2d" points="500,53 560,20 540,53 560,86" />
        </svg>
        <svg className="cylinder2d" viewBox="0 0 140 140" aria-hidden="true">
          <g className="cyl2d">
            <circle className="drum" cx="70" cy="70" r="64" />
            {chambers.map(({ i, x, y }) => (
              <g key={i}>
                <circle className="hole" cx={x} cy={y} r="13" />
                <circle className={`round round-${i}`} cx={x} cy={y} r="9" />
                {i === LOADED_CHAMBER && <circle className="round loaded" cx={x} cy={y} r="9" />}
              </g>
            ))}
          </g>
        </svg>
        {showCard && <TargetCard target={target} marked={phase === "bang"} />}
      </div>
    </div>
  );
}
