export function parseScan(input: string) {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Enter a complete 3D Tour HTTPS URL.");
  }
  if (
    url.protocol !== "https:" ||
    !["my.matterport.com", "my.matterportvr.cn"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    !/^\/show\/?$/.test(url.pathname)
  )
    throw new Error("Use an HTTPS Showcase URL from my.matterport.com/show/.");
  const modelId = url.searchParams.get("m");
  if (
    !modelId ||
    !/^[a-zA-Z0-9]{11}$/.test(modelId) ||
    url.searchParams.getAll("m").length !== 1 ||
    !/[?&]m=[a-zA-Z0-9]{11}(?:&|$)/.test(url.search)
  )
    throw new Error(
      "The 3D Tour URL must contain one valid 11-character 3D Model ID.",
    );
  return { model_id: modelId, original_url: url.href, host: url.hostname };
}
export function embedUrl(
  original: string,
  applicationKey?: string,
  customControls = false,
) {
  const scan = parseScan(original);
  const url = new URL(`https://${scan.host}/show/?m=${scan.model_id}&play=1`);
  // Matterport-supported embed parameters remove the top-left branding/title
  // panel without trying to reach into the cross-origin Showcase iframe.
  url.searchParams.set("brand", "0");
  url.searchParams.set("title", "2");
  // Start at the photographic panorama while it preloads behind the arrival.
  // This documented Quick Start option skips the provider's mesh fly-in.
  url.searchParams.set("qs", "1");
  if (customControls) {
    // Suppress optional Showcase UI. Keep dh/fp enabled: disabling those also
    // prevents our SDK mode buttons from navigating to Dollhouse/Floorplan.
    for (const name of ["gt", "hr", "vr", "search", "help", "measurements"]) {
      url.searchParams.set(name, "0");
    }
  }
  if (applicationKey) url.searchParams.set("applicationKey", applicationKey);
  return url.href;
}
export type Position = { x: number; y: number; z: number };
export function validPosition(p: Position) {
  return [p.x, p.y, p.z].every(Number.isFinite);
}
