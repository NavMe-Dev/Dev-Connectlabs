import { describe, expect, it, vi } from "vitest";
import { decodeImageReplacement } from "./decoded-image";

function pendingImage() {
  let finish!: () => void;
  const image = {
    src: "",
    onload: null,
    onerror: null,
    decode: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    ),
  } as unknown as HTMLImageElement;
  return { image, finish: () => finish() };
}

describe("decoded image replacement", () => {
  it("keeps the displayed frame until its offscreen replacement finishes decoding", async () => {
    const { image, finish } = pendingImage();
    let displayed = "/already-decoded.webp";
    const failed = vi.fn();
    decodeImageReplacement(
      image,
      "/larger.webp",
      () => {
        displayed = image.src;
      },
      failed,
    );
    const loaded = image.onload!.call(image, new Event("load"));
    expect(displayed).toBe("/already-decoded.webp");
    finish();
    await loaded;
    expect(displayed).toBe("/larger.webp");
    expect(failed).not.toHaveBeenCalled();
  });

  it.each(["request", "decode"])(
    "preserves the displayed frame when replacement %s fails",
    async (failure) => {
      const { image } = pendingImage();
      let displayed = "/already-decoded.webp";
      const failed = vi.fn();
      decodeImageReplacement(
        image,
        "/larger.webp",
        () => {
          displayed = image.src;
        },
        failed,
      );
      if (failure === "request") image.onerror!.call(image, new Event("error"));
      else {
        image.decode = vi.fn().mockRejectedValue(new Error("Invalid image"));
        await image.onload!.call(image, new Event("load"));
      }
      expect(displayed).toBe("/already-decoded.webp");
      expect(failed).toHaveBeenCalledOnce();
    },
  );

  it("does not replace an image after an upgrade is cancelled during decode", async () => {
    const { image, finish } = pendingImage();
    const ready = vi.fn();
    const failed = vi.fn();
    const cancel = decodeImageReplacement(image, "/larger.webp", ready, failed);
    const loaded = image.onload!.call(image, new Event("load"));
    cancel();
    finish();
    await loaded;
    expect(ready).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
