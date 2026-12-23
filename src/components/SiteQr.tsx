import QRCode from "qrcode";

/** An address as a QR code. Always black on white, in every theme: that is what a camera reads. */
export default async function SiteQr({ address, label }: { address: string; label: string }) {
  const { modules } = QRCode.create(address, { errorCorrectionLevel: "M" });
  const size = modules.size;
  let path = "";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (modules.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
  return (
    <svg role="img" aria-label={label} className="site-qr" viewBox={`-3 -3 ${size + 6} ${size + 6}`} shapeRendering="crispEdges">
      <rect x="-3" y="-3" width="100%" height="100%" fill="#ffffff" /><path d={path} fill="#000000" />
    </svg>
  );
}
