import { describe, expect, it } from "vitest";
import {
  applyFrostsToImageData,
  PIXELATE_BLOCK,
  PIXELATE_BLOCK_MAX,
  pixelateBlockSize,
} from "../src/frost";

function stripedImage(width: number, height: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = (x + y) % 2 === 0 ? 0 : 255;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width, height, colorSpace: "srgb" } as ImageData;
}

function pixel(img: ImageData, x: number, y: number) {
  const i = (y * img.width + x) * 4;
  return Array.from(img.data.slice(i, i + 4));
}

describe("pixelateBlockSize", () => {
  it("scales cells with the line height", () => {
    expect(pixelateBlockSize({ width: 300, height: 16 })).toBe(PIXELATE_BLOCK);
    expect(pixelateBlockSize({ width: 300, height: 40 })).toBe(20);
    expect(pixelateBlockSize({ width: 900, height: 600 })).toBe(PIXELATE_BLOCK_MAX);
  });
});

describe("applyFrostsToImageData", () => {
  it("only changes pixels inside the region", () => {
    const img = stripedImage(80, 80);
    const before = stripedImage(80, 80);
    applyFrostsToImageData(img, [{ x: 20, y: 20, width: 40, height: 40 }]);
    for (const [x, y] of [
      [0, 0],
      [19, 30],
      [60, 30],
      [30, 79],
    ] as const) {
      expect(pixel(img, x, y)).toEqual(pixel(before, x, y));
    }
  });

  it("fills each cell with one colour so tall text loses its shape", () => {
    const img = stripedImage(120, 60);
    applyFrostsToImageData(img, [{ x: 0, y: 0, width: 120, height: 40 }]);
    const block = pixelateBlockSize({ width: 120, height: 40 });
    const first = pixel(img, 0, 0);
    for (let y = 0; y < block; y++) {
      for (let x = 0; x < block; x++) {
        expect(pixel(img, x, y)).toEqual(first);
      }
    }
  });
});
