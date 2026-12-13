export interface MagnifierBox {
  destX: number;
  destY: number;
  destWidth: number;
  destHeight: number;
}

export const ZOOM_SIZES = [1.5, 2, 2.5, 3, 4] as const;

export function magnifierPlacement(
  x: number,
  y: number,
  width: number,
  height: number,
  imageWidth: number,
  imageHeight: number,
  scale = 2.5,
): MagnifierBox {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const magnify = Math.max(1.25, Math.min(6, scale));
  let destWidth = safeW * magnify;
  let destHeight = safeH * magnify;

  const maxW = Math.max(80, Math.min(440, imageWidth * 0.48));
  const maxH = Math.max(56, Math.min(300, imageHeight * 0.48));
  const fit = Math.min(1, maxW / destWidth, maxH / destHeight);
  destWidth *= fit;
  destHeight *= fit;

  if (destWidth < 128 && destHeight > 0) {
    const grow = Math.min(128 / destWidth, maxW / destWidth, maxH / destHeight);
    if (grow > 1) {
      destWidth *= grow;
      destHeight *= grow;
    }
  }

  destWidth = Math.min(destWidth, Math.max(1, imageWidth - 8));
  destHeight = Math.min(destHeight, Math.max(1, imageHeight - 8));

  const destX = x + width / 2 - destWidth / 2;
  const destY = y + height / 2 - destHeight / 2;
  return {
    destX: Math.max(4, Math.min(Math.max(4, imageWidth - destWidth - 4), destX)),
    destY: Math.max(4, Math.min(Math.max(4, imageHeight - destHeight - 4), destY)),
    destWidth,
    destHeight,
  };
}

