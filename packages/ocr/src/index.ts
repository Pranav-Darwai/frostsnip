import type { OcrWord } from "@snapshort/core";
import { createWorker, type Worker } from "tesseract.js";

let workerPromise: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

const MAX_OCR_EDGE = 1800;

function localOcrBase(): string {
  if (typeof window === "undefined") return "/ocr";
  return new URL("/ocr", window.location.origin).href.replace(/\/$/, "");
}

async function localOcrReady(): Promise<boolean> {
  if (typeof fetch === "undefined") return false;
  try {
    const res = await fetch(`${localOcrBase()}/worker.min.js`, { method: "GET" });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * OCR only runs from files bundled with the app. Without them tesseract.js would
 * download code and language data from a public CDN, breaking the offline promise.
 */
async function createOcrWorker(): Promise<Worker> {
  if (!(await localOcrReady())) {
    throw new Error("Text recognition files are missing from this build");
  }
  const base = localOcrBase();
  return createWorker("eng", 1, {
    logger: () => undefined,
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    gzip: true,
  });
}

/** Pre-warm OCR so the first Locate PII click feels instant. */
export function prewarmOcr(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createOcrWorker().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("OCR image failed to load"));
    img.src = src;
  });
}

async function sourceSize(
  image: string | HTMLCanvasElement | HTMLImageElement | Blob,
): Promise<{ width: number; height: number; draw: CanvasImageSource } | null> {
  if (typeof HTMLCanvasElement !== "undefined" && image instanceof HTMLCanvasElement) {
    return { width: image.width, height: image.height, draw: image };
  }
  if (typeof HTMLImageElement !== "undefined" && image instanceof HTMLImageElement) {
    return { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height, draw: image };
  }
  if (typeof Blob !== "undefined" && image instanceof Blob) {
    const url = URL.createObjectURL(image);
    try {
      const img = await loadImage(url);
      return { width: img.naturalWidth, height: img.naturalHeight, draw: img };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (typeof image === "string") {
    const img = await loadImage(image);
    return { width: img.naturalWidth, height: img.naturalHeight, draw: img };
  }
  return null;
}

async function prepareOcrInput(
  image: string | HTMLCanvasElement | HTMLImageElement | Blob,
): Promise<{ input: string | HTMLCanvasElement | HTMLImageElement | Blob; scale: number }> {
  try {
    const sized = await sourceSize(image);
    if (!sized || sized.width < 1 || sized.height < 1) return { input: image, scale: 1 };
    const edge = Math.max(sized.width, sized.height);
    let scale = 1;
    if (edge > MAX_OCR_EDGE) scale = MAX_OCR_EDGE / edge;
    else if (edge < 1200) scale = Math.min(2.5, 1600 / edge);

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sized.width * scale));
    canvas.height = Math.max(1, Math.round(sized.height * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { input: image, scale: 1 };
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(sized.draw, 0, 0, canvas.width, canvas.height);

    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    let sum = 0;
    let samples = 0;
    for (let i = 0; i < data.length; i += 16) {
      sum += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
      samples += 1;
    }
    if (samples > 0 && sum / samples < 118) {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255 - data[i]!;
        data[i + 1] = 255 - data[i + 1]!;
        data[i + 2] = 255 - data[i + 2]!;
      }
      ctx.putImageData(pixels, 0, 0);
    }
    return { input: canvas, scale };
  } catch {
    return { input: image, scale: 1 };
  }
}

function mapWord(word: { text?: string; bbox: { x0: number; y0: number; x1: number; y1: number }; confidence?: number }, scale: number): OcrWord | null {
  const text = word.text?.trim();
  if (!text) return null;
  const inv = scale === 0 ? 1 : 1 / scale;
  const b = word.bbox;
  return {
    text,
    bbox: {
      x: b.x0 * inv,
      y: b.y0 * inv,
      width: Math.max(1, (b.x1 - b.x0) * inv),
      height: Math.max(1, (b.y1 - b.y0) * inv),
    },
    confidence: word.confidence,
  };
}

async function recognizeWordsInner(
  image: string | HTMLCanvasElement | HTMLImageElement | Blob,
): Promise<OcrWord[]> {
  const worker = await prewarmOcr();
  // Sparse text (PSM 11) helps pick up spaced card digits / form fields
  await worker.setParameters({
    // tesseract.js types only expose enum; "11" is PSM.SPARSE_TEXT
    tessedit_pageseg_mode: 3 as never,
    preserve_interword_spaces: "1",
  });
  const prepared = await prepareOcrInput(image);
  const result = await worker.recognize(prepared.input);
  const words: OcrWord[] = [];

  const blocks = result.data.blocks ?? [];
  for (const block of blocks) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        for (const word of line.words ?? []) {
          const mapped = mapWord(word, prepared.scale);
          if (mapped) words.push(mapped);
        }
      }
    }
  }

  // Fallback: if hierarchy empty, split lines
  if (words.length === 0 && result.data.words) {
    for (const word of result.data.words) {
      const mapped = mapWord(word, prepared.scale);
      if (mapped) words.push(mapped);
    }
  }

  if (prepared.input instanceof HTMLCanvasElement) {
    prepared.input.width = 0;
    prepared.input.height = 0;
  }

  return words;
}

export function recognizeWords(
  image: string | HTMLCanvasElement | HTMLImageElement | Blob,
): Promise<OcrWord[]> {
  const run = queue.then(() => recognizeWordsInner(image));
  queue = run.then(
    () => undefined,
    async () => {
      // A dead worker would make every later scan fail. Recreate it next time.
      const pending = workerPromise;
      workerPromise = null;
      if (pending) {
        try {
          const worker = await pending;
          await worker.terminate();
        } catch {
          /* already gone */
        }
      }
    },
  );
  return run;
}

export async function terminateOcr(): Promise<void> {
  if (!workerPromise) return;
  const pending = workerPromise;
  workerPromise = null;
  const w = await pending;
  await w.terminate();
}
