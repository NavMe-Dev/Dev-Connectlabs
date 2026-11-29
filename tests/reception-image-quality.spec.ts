import { expect, test } from "@playwright/test";

for (const [width, height, cropWidth] of [
  [390, 844, 472],
  [375, 667, 568],
  [1440, 900, 1520],
]) {
  test(`optimized reception retains the original source pixels at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.route("**/src/main.tsx", (route) => route.abort());
    await page.goto("/experience");
    const image = page.locator("#experience-boot img");
    await expect
      .poll(() =>
        image.evaluate(
          (element: HTMLImageElement) =>
            element.complete && element.naturalWidth,
        ),
      )
      .toBe(cropWidth);
    await image.evaluate((element: HTMLImageElement) => element.decode());
    expect(await image.boundingBox()).toEqual({ x: 0, y: 0, width, height });
    const comparison = await image.evaluate(
      async (element: HTMLImageElement) => {
        async function nativeImage(url: string) {
          const image = new Image();
          image.src = url;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return { width: canvas.width, height: canvas.height, context };
        }
        const [crop, original] = await Promise.all([
          nativeImage(element.currentSrc),
          nativeImage(
            "/images/responsive/reception-1672.webp?v=lossless-20261120",
          ),
        ]);
        const a = crop.context.getImageData(0, 0, crop.width, crop.height).data;
        const b = original.context.getImageData(
          (original.width - crop.width) / 2,
          0,
          crop.width,
          crop.height,
        ).data;
        let maxDifference = 0;
        for (let index = 0; index < a.length; index++)
          maxDifference = Math.max(
            maxDifference,
            Math.abs(a[index] - b[index]),
          );
        return { width: crop.width, height: crop.height, maxDifference };
      },
    );
    expect(comparison).toEqual({
      width: cropWidth,
      height: 941,
      maxDifference: 0,
    });
  });
}

test("reception selects the full scene when a phone rotates to landscape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/src/main.tsx", (route) => route.abort());
  await page.goto("/experience");
  const image = page.locator("#experience-boot img");
  await expect
    .poll(() =>
      image.evaluate((element: HTMLImageElement) => element.currentSrc),
    )
    .toContain("reception-crop-472");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect
    .poll(() =>
      image.evaluate((element: HTMLImageElement) => element.currentSrc),
    )
    .toMatch(/reception-(?:960|1440|1672)\.webp/);
  await image.evaluate((element: HTMLImageElement) => element.decode());
  expect(await image.boundingBox()).toEqual({
    x: 0,
    y: 0,
    width: 844,
    height: 390,
  });
});
