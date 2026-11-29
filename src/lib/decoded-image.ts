// Prepare a replacement offscreen. A failed/cancelled request must leave the
// currently displayed image intact; callers swap only after successful decode.
export function decodeImageReplacement(
  image: HTMLImageElement,
  source: string,
  onReady: () => void,
  onFailure: () => void,
) {
  let active = true;
  const fail = () => {
    if (!active) return;
    active = false;
    onFailure();
  };
  image.onload = async () => {
    try {
      await image.decode();
      if (active) {
        active = false;
        onReady();
      }
    } catch {
      fail();
    }
  };
  image.onerror = fail;
  image.src = source;
  return () => {
    active = false;
    image.onload = null;
    image.onerror = null;
  };
}
