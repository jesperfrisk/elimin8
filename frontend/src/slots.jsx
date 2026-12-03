import React from "react";
import { Withdrawal } from "./Withdrawal";
import { Results } from "./Results";
import { Recap } from "./Recap";

// Extension points for new game panels.
//
// To add a panel, create `src/MyPanel.jsx` exporting a component and add two
// lines to this file: an import and one entry in the array for the game phase
// it belongs to. Nothing else in the game page needs to change.
//
// Each panel is rendered below the existing game content for every viewer
// (organizer and player) in that phase and receives:
//   game    latest game state for the current role (from useGame)
//   access  { role, token, game } for the current tab
//   action  action(async work): run work with the busy flag, then refresh
//   busy    true while any action is in flight
// A panel decides for itself what each role may see; return null to render
// nothing. Server responses are already scoped per role, so never rely on the
// UI to hide private data.

// game.status === "lobby"
import { Timer } from "./Timer";
import { Teams } from "./Teams";
import { KillBoard } from "./KillBoard";
import { PhotoUpload } from "./PhotoUpload";

export const lobbyPanels = [Timer, Teams, PhotoUpload];

// game.status === "active"
export const inGamePanels = [Timer, Teams, Withdrawal, KillBoard, PhotoUpload];

// Active game, player view: the hamburger menu (GameMenu) shows one section at
// a time. PlayerView (victim, mission, eliminations) is always part of Hunt;
// every inGamePanels entry belongs to exactly one section below.
export const huntPanels = [Timer];
export const teamPanels = [Teams];
export const boardPanels = [KillBoard];
export const mePanels = [PhotoUpload, Withdrawal];

// game.status === "ended"
export const gameOverPanels = [Results, Recap];

export function PanelSlot({ panels, ...props }) {
  return panels.map((Panel, i) => (
    <Panel key={Panel.displayName || Panel.name || i} {...props} />
  ));
}
