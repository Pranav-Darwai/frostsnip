import type { Annotation, ZoomAnnotation } from "@snapshort/core";
import { applyFrostsToImageData } from "@snapshort/core";
import Konva from "konva";

export const TEXT_FONT_FAMILY = "DM Sans, Segoe UI, sans-serif";
export const ZOOM_CORNER_RADIUS = 10;

/**
 * Bake pixelation into the pixels, then draw every other annotation in the same
 * order as the editor canvas so the file matches what the user sees.
 */
export async function exportStagePng(
  imageEl: HTMLImageElement,
  annotations: Annotation[],
  width: number,
  height: number,
): Promise<string> {
  const base = document.createElement("canvas");
  base.width = width;
  base.height = height;
  const ctx = base.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(imageEl, 0, 0, width, height);

  const frosts = annotations.filter((a) => a.tool === "frost");
  if (frosts.length > 0) {
    const imageData = ctx.getImageData(0, 0, width, height);
    applyFrostsToImageData(
      imageData,
      frosts.map((f) => ({ x: f.x, y: f.y, width: f.width, height: f.height })),
    );
    ctx.putImageData(imageData, 0, 0);
  }

  const container = document.createElement("div");
  container.style.position = "fixed";
  container.style.left = "-99999px";
  document.body.appendChild(container);
  const stage = new Konva.Stage({ container, width, height });
  try {
    const layer = new Konva.Layer();
    stage.add(layer);
    layer.add(new Konva.Image({ image: base, x: 0, y: 0, width, height }));
    for (const a of annotations) {
      if (a.tool !== "frost") drawAnnotation(layer, a, base);
    }
    layer.draw();
    return stage.toDataURL({ mimeType: "image/png", pixelRatio: 1 });
  } finally {
    stage.destroy();
    container.remove();
    base.width = 0;
    base.height = 0;
  }
}

function drawZoom(layer: Konva.Layer, a: ZoomAnnotation, source: CanvasImageSource) {
  const radius = ZOOM_CORNER_RADIUS;
  const w = a.destWidth;
  const h = a.destHeight;
  const group = new Konva.Group({ x: a.destX, y: a.destY });
  group.add(
    new Konva.Rect({
      width: w,
      height: h,
      cornerRadius: radius,
      fill: "#ffffff",
      shadowColor: "rgba(15,23,42,0.35)",
      shadowBlur: 16,
      shadowOffsetY: 4,
      shadowOpacity: 1,
    }),
  );
  const clip = new Konva.Group({
    clipFunc: (c) => {
      c.beginPath();
      c.moveTo(radius, 0);
      c.arcTo(w, 0, w, h, radius);
      c.arcTo(w, h, 0, h, radius);
      c.arcTo(0, h, 0, 0, radius);
      c.arcTo(0, 0, w, 0, radius);
      c.closePath();
    },
  });
  clip.add(
    new Konva.Image({
      image: source,
      crop: { x: a.x, y: a.y, width: Math.max(1, a.width), height: Math.max(1, a.height) },
      width: w,
      height: h,
    }),
  );
  group.add(clip);
  group.add(
    new Konva.Rect({ width: w, height: h, cornerRadius: radius, stroke: a.color, strokeWidth: 2.5 }),
  );
  layer.add(group);
}

function drawAnnotation(layer: Konva.Layer, a: Annotation, source: CanvasImageSource) {
  switch (a.tool) {
    case "arrow": {
      layer.add(
        new Konva.Arrow({
          points: [a.x1, a.y1, a.x2, a.y2],
          stroke: a.color,
          fill: a.color,
          strokeWidth: a.strokeWidth,
          pointerLength: 12,
          pointerWidth: 10,
        }),
      );
      break;
    }
    case "pen": {
      layer.add(
        new Konva.Line({
          points: a.points,
          stroke: a.color,
          strokeWidth: a.strokeWidth,
          lineCap: "round",
          lineJoin: "round",
          tension: 0.3,
        }),
      );
      break;
    }
    case "rect": {
      layer.add(
        new Konva.Rect({
          x: a.x,
          y: a.y,
          width: a.width,
          height: a.height,
          stroke: a.color,
          strokeWidth: a.strokeWidth,
        }),
      );
      break;
    }
    case "underline": {
      layer.add(
        new Konva.Line({
          points: [a.x1, a.y1, a.x2, a.y2],
          stroke: a.color,
          strokeWidth: a.strokeWidth,
          lineCap: "round",
        }),
      );
      break;
    }
    case "text": {
      layer.add(
        new Konva.Text({
          x: a.x,
          y: a.y,
          text: a.text,
          fontSize: a.fontSize,
          fill: a.color,
          fontFamily: TEXT_FONT_FAMILY,
          fontStyle: "600",
        }),
      );
      break;
    }
    case "zoom": {
      drawZoom(layer, a, source);
      break;
    }
    default:
      break;
  }
}

export async function copyPngToClipboard(dataUrl: string): Promise<void> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  if (navigator.clipboard && "write" in navigator.clipboard) {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return;
  }
  throw new Error("Clipboard image write not supported");
}

export function downloadPng(dataUrl: string, filename = "snapshort.png"): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.click();
}
