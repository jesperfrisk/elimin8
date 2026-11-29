import React, { useMemo } from "react";
import qrcode from "qrcode-generator";
import { CopyButton } from "./common";
import "./LobbyInvite.css";

export function LobbyInvite({ invitationCode }) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = `/join/${encodeURIComponent(invitationCode)}`;
  const link = url.href;
  const qr = useMemo(() => {
    try {
      const code = qrcode(0, "M");
      code.addData(link);
      code.make();
      // Four white modules on every side form the quiet zone for phone cameras.
      const size = code.getModuleCount();
      let path = "";
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          if (code.isDark(row, col)) path += `M${col + 4} ${row + 4}h1v1h-1z`;
        }
      }
      return { size: size + 8, path };
    } catch {
      return null;
    }
  }, [link]);

  return (
    <section className="panel lobby-invite" aria-label="Invite players">
      <div className="lobby-invite-qr">
        {qr ? (
          <svg role="img" aria-label="Scan to join this lobby" viewBox={`0 0 ${qr.size} ${qr.size}`}>
            <rect width={qr.size} height={qr.size} fill="white" />
            <path d={qr.path} fill="black" />
          </svg>
        ) : (
          <p role="status">The QR code could not be displayed. Share the link or lobby code below.</p>
        )}
      </div>
      <div className="lobby-invite-details">
        <h2>Invite players</h2>
        <p>Scan the QR code or open this link, choose a display name, and join the lobby.</p>
        <a className="lobby-invite-link" href={link}>{link}</a>
        <div className="actions">
          <CopyButton text={link} label="Copy join link" />
        </div>
        <p className="lobby-invite-code">Lobby code: <code>{invitationCode}</code></p>
        <div className="actions">
          <CopyButton text={invitationCode} label="Copy lobby code" />
        </div>
        <p className="muted">Players can also enter this lobby code on the Play page. Share this invitation with everyone; keep private recovery and organizer codes to yourself.</p>
      </div>
    </section>
  );
}
