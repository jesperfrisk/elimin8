import React, { useEffect, useId, useRef, useState } from "react";
import "./GameMenu.css";

export const GAME_SECTIONS = [
  { id: "hunt", label: "Hunt" },
  { id: "team", label: "Team" },
  { id: "board", label: "Board" },
  { id: "me", label: "Me" },
];

const storageKey = gameId => `elimin8.section.${gameId}`;

// Selected section lives in state, mirrored to sessionStorage so a refresh
// keeps it. (The URL hash is the router, so it cannot carry it.)
export function useGameSection(gameId, available) {
  const [stored, setStored] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey(gameId)) || "hunt";
    } catch {
      return "hunt";
    }
  });
  const section = available.some(s => s.id === stored) ? stored : "hunt";
  const select = id => {
    setStored(id);
    try {
      sessionStorage.setItem(storageKey(gameId), id);
    } catch {
      /* storage unavailable: state alone is fine */
    }
  };
  return [section, select];
}

// Hamburger menu for the active-game player screen: a toggle button that opens
// a dropdown of sections. While open, Tab is trapped inside it, Escape closes
// it and returns focus to the button, and clicking outside closes it.
export function GameMenu({ sections, current, onSelect }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const items = () => Array.from(menuRef.current?.querySelectorAll("button") || []);
    const active = items().find(b => b.getAttribute("aria-current") === "page") || items()[0];
    active?.focus();
    function onKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      const list = items();
      if (!list.length) return;
      const i = list.indexOf(document.activeElement);
      if (e.key === "Tab") {
        // Focus trap: the menu items and the toggle button form the cycle.
        const cycle = [buttonRef.current, ...list];
        const at = cycle.indexOf(document.activeElement);
        const next = (at + (e.shiftKey ? -1 : 1) + cycle.length) % cycle.length;
        e.preventDefault();
        cycle[next].focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        list[(i + step + list.length) % list.length].focus();
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        list[e.key === "Home" ? 0 : list.length - 1].focus();
      }
    }
    function onPointer(e) {
      if (!menuRef.current?.contains(e.target) && !buttonRef.current?.contains(e.target)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const label = sections.find(s => s.id === current)?.label;
  return (
    <div className="game-menu">
      <button
        ref={buttonRef}
        type="button"
        className="game-menu-toggle secondary"
        aria-expanded={open}
        aria-controls={menuId}
        aria-haspopup="true"
        onClick={() => setOpen(o => !o)}
      >
        <span className="game-menu-icon" aria-hidden="true">
          <i /><i /><i />
        </span>
        <span>Menu</span>
        <span className="game-menu-current">{label}</span>
      </button>
      <nav id={menuId} ref={menuRef} className="game-menu-list" aria-label="Game sections" hidden={!open}>
        <ul>
          {sections.map(s => (
            <li key={s.id}>
              <button
                type="button"
                aria-current={s.id === current ? "page" : undefined}
                onClick={() => {
                  onSelect(s.id);
                  setOpen(false);
                  buttonRef.current?.focus();
                }}
              >
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
