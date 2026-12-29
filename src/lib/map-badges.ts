export function createTrainBadgeImage(
  letter: string,
  color: string,
  textColor: string
): ImageData {
  const size = 56;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
  ctx.filter = "blur(3px)";
  ctx.beginPath();
  ctx.arc(cx, cy + 2, 18.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(cx, cy, 18.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, 14.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.font = "800 19px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, cx, cy + 1);

  return ctx.getImageData(0, 0, size, size);
}

/** Adaptive pill badge supporting 2-4+ character codes (e.g. "205", "10M", "5001", "9058"). */
export function createBusBadgeImage(
  lineId: string,
  color: string,
  textColor: string
): ImageData {
  const charLen = lineId.length;
  const width = charLen >= 4 ? 92 : charLen === 3 ? 76 : 64;
  const height = 44;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;

  const rx = 17;
  const bx = 6;
  const by = 5;
  const bw = width - 12;
  const bh = height - 10;

  const pill = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.25)";
  ctx.filter = "blur(2.5px)";
  pill(bx, by + 2, bw, bh, rx);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#FFFFFF";
  pill(bx, by, bw, bh, rx);
  ctx.fill();

  ctx.fillStyle = color;
  pill(bx + 3, by + 3, bw - 6, bh - 6, rx - 3);
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.font =
    charLen >= 4
      ? "800 16px system-ui, -apple-system, BlinkMacSystemFont, sans-serif"
      : "800 18px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(lineId, width / 2, height / 2 + 1);

  return ctx.getImageData(0, 0, width, height);
}
