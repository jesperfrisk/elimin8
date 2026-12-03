import React from "react";
import { avatarHue, statusLabel } from "./boardLayout";
import { PlayerAvatar } from "./PlayerAvatar";
import "./board.css";

// One poster tile: the player's photo (or initials), name and status. Shared by
// the live board and the player's Team panel (#149). The parent sets --tile
// (the tile width in px); status styling and dimming come from board.css.
export function Tile({ player, ended = false, moment = null, you = false }) {
  const label = statusLabel(player.status, ended);
  return (
    <li
      className={`tile ${player.status}${ended && player.status === "active" ? " survivor" : ""}${moment ? ` moment-${moment.kind}` : ""}`}
      style={{ "--hue": avatarHue(player.id), ...(moment ? { "--moment": `${moment.ms}ms` } : null) }}
      aria-label={`${player.name}${you ? " (you)" : ""}, ${label}`}
      title={player.name}
      data-status={player.status}
    >
      {/* The picture: the player's photo, or initials when they have none. It dims with .tile-face. */}
      <div className="tile-art" aria-hidden="true">
        <div className="tile-face">
          <PlayerAvatar className="avatar-fill" id={player.id} name={player.name} photoUrl={player.photoUrl} />
        </div>
      </div>
      <div className="tile-caption" aria-hidden="true">
        <span className="tile-name">{player.name}</span>
        <span className="tile-status">{you ? `You · ${label}` : label}</span>
      </div>
    </li>
  );
}
