"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

// QR code for <current origin>/submit, drawn in the browser. Click to enlarge for the room.
export default function SubmitQr() {
  const [url, setUrl] = useState("");
  const [img, setImg] = useState("");
  const [big, setBig] = useState(false);

  useEffect(() => {
    const u = `${window.location.origin}/submit`;
    setUrl(u);
    QRCode.toDataURL(u, { margin: 1, width: 360 }).then(setImg).catch(() => setImg(""));
  }, []);

  if (!img) return null;
  return (
    <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}
      onClick={() => setBig(!big)} title={url}>
      <span className="muted" style={{ fontSize: 13, textAlign: "right" }}>Send us a trick email{big && <><br />{url}</>}</span>
      <img src={img} alt={`QR code for ${url}`} width={big ? 300 : 40} height={big ? 300 : 40}
        style={{ background: "#fff", borderRadius: 6 }} />
    </span>
  );
}
