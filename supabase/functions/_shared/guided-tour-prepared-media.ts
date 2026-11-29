// @ts-ignore Deno uses explicit extensions.
import {
  audioSha256,
  verifyAudio,
  verifyTimedCaptions,
} from "./guided-tour-media-core.ts";
type Row = Record<string, any>;
export class PreparedNarrationError extends Error {
  safeNarrationError = true;
  status = 422;
}
export type PreparedMediaDependencies = {
  tour: (
    tourId: string,
    token: string,
  ) => Promise<{ id: string; building_id: string; document: Row }>;
  manifest: (path: string) => Promise<Uint8Array | null>;
  download: (bucket: string, path: string) => Promise<Uint8Array>;
  list: (tourId: string, token: string) => Promise<Row[]>;
  register: (tourId: string, asset: Row, token: string) => Promise<Row>;
  verify: (assetId: string, token: string) => Promise<void>;
};
const sha = /^[a-f0-9]{64}$/;
function generatedStorageKey(
  value: unknown,
  prefix: string,
  extension: string,
) {
  if (
    typeof value !== "string" ||
    value.length > 1024 ||
    !value.startsWith(prefix + "prepared/") ||
    !value.endsWith(extension)
  )
    return false;
  // Storage download concatenates object keys into a URL. Reject URL syntax,
  // encoded traversal, controls and non-generated characters before privileged I/O.
  const segments = value.slice(prefix.length).split("/");
  return (
    segments.length >= 3 &&
    segments.every(
      (segment) =>
        /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(segment) &&
        !segment.includes(".."),
    )
  );
}
function samePreparedAsset(row: Row, asset: Row, tourId: string) {
  return (
    row.tour_id === tourId &&
    row.stable_stop_id === asset.stop_id &&
    row.language_code === asset.language &&
    row.voice_profile === asset.voice &&
    row.storage_bucket === asset.storage_bucket &&
    row.storage_path === asset.storage_path &&
    row.media_type === asset.mime_type &&
    row.provider === asset.provider &&
    row.checksum === asset.checksum &&
    row.script_sha256 === asset.script_sha256 &&
    !row.revoked_at &&
    row.approval_status !== "rejected"
  );
}
function webVtt(captions: { startMs: number; endMs: number; text: string }[]) {
  const time = (ms: number) => {
    const n = Math.round(ms);
    return `${String(Math.floor(n / 3600000)).padStart(2, "0")}:${String(Math.floor(n / 60000) % 60).padStart(2, "0")}:${String(Math.floor(n / 1000) % 60).padStart(2, "0")}.${String(n % 1000).padStart(3, "0")}`;
  };
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `WEBVTT\n\n${captions.map((cue, i) => `${i + 1}\n${time(cue.startMs)} --> ${time(cue.endMs)}\n${escape(cue.text).replace(/\r?\n/g, " ")}\n`).join("\n")}`;
}
/** A signed-in owner imports server-prepared files through the existing guarded
 * registration/verification RPCs. This never creates an approval or publication. */
export async function importPreparedGuidedTourNarration(
  tourId: string,
  token: string,
  deps: PreparedMediaDependencies,
) {
  const tour = await deps.tour(tourId, token);
  const prefix = `${tour.building_id}/${tour.id}/`;
  const bytes = await deps.manifest(prefix + "prepared-narration.json");
  if (!bytes) return { prepared: false, assets: [] };
  if (bytes.length > 500000)
    throw new PreparedNarrationError(
      "Prepared narration manifest is too large.",
    );
  const manifest = JSON.parse(new TextDecoder().decode(bytes));
  if (
    manifest.version !== 1 ||
    manifest.tour_id !== tour.id ||
    manifest.building_id !== tour.building_id ||
    !Array.isArray(manifest.assets) ||
    !manifest.assets.length ||
    manifest.assets.length > 32
  )
    throw new PreparedNarrationError(
      "Prepared narration does not match this tour.",
    );
  const audioPaths = new Set<string>();
  for (const asset of manifest.assets) {
    if (
      !asset ||
      typeof asset !== "object" ||
      Array.isArray(asset) ||
      typeof asset.storage_path !== "string" ||
      audioPaths.has(asset.storage_path)
    )
      throw new PreparedNarrationError(
        "Prepared recordings must have distinct generated audio paths.",
      );
    audioPaths.add(asset.storage_path);
  }
  const prior = await deps.list(tour.id, token),
    seen = new Set<string>();
  const checked: Row[] = [];
  // Validate every source and file before registering any newly prepared row.
  for (const asset of manifest.assets) {
    if (
      asset.language !== "en-US" ||
      asset.voice !== "female" ||
      asset.provider !== "local-chatterbox" ||
      typeof asset.stop_id !== "string" ||
      seen.has(asset.stop_id) ||
      asset.storage_bucket !== "guided-tour-drafts" ||
      asset.mime_type !== "audio/mpeg" ||
      !sha.test(asset.checksum || "") ||
      !sha.test(asset.script_sha256 || "") ||
      asset.license?.status !== "permitted" ||
      !asset.license?.evidence?.trim() ||
      !asset.license?.provider?.trim()
    )
      throw new PreparedNarrationError(
        "Prepared English female narration metadata or usage evidence is invalid.",
      );
    seen.add(asset.stop_id);
    const paths = [
      [asset.storage_path, ".mp3"],
      [asset.license.captions_storage_path, ".vtt"],
      [asset.license.captions_json_storage_path, ".json"],
    ];
    if (
      paths.some(
        ([path, extension]) => !generatedStorageKey(path, prefix, extension),
      )
    )
      throw new PreparedNarrationError(
        "Prepared files must belong to the current building and tour.",
      );
    const stop = tour.document.resolved_stops?.find(
      (item: Row) => item.id === asset.stop_id,
    );
    const script = stop?.tracks?.["en-US"]?.narration;
    if (
      typeof script !== "string" ||
      (await audioSha256(new TextEncoder().encode(script))) !==
        asset.script_sha256
    )
      throw new PreparedNarrationError(
        "A prepared English script changed. Generate a recording for the saved revision.",
      );
    const audio = await deps.download("guided-tour-drafts", asset.storage_path);
    const measured = verifyAudio(audio, "audio/mpeg");
    if (
      (await audioSha256(audio)) !== asset.checksum ||
      Math.abs(measured.durationMs - asset.duration_ms) > 20 ||
      !verifyTimedCaptions(asset.captions, measured.durationMs)
    )
      throw new PreparedNarrationError(
        "Prepared recording checksum, duration or captions do not match.",
      );
    const vtt = new TextDecoder().decode(
      await deps.download(
        "guided-tour-drafts",
        asset.license.captions_storage_path,
      ),
    );
    const json = JSON.parse(
      new TextDecoder().decode(
        await deps.download(
          "guided-tour-drafts",
          asset.license.captions_json_storage_path,
        ),
      ),
    );
    if (
      vtt.replace(/\r\n/g, "\n").trim() !== webVtt(asset.captions).trim() ||
      JSON.stringify(json) !== JSON.stringify(asset.captions)
    )
      throw new PreparedNarrationError(
        "Stored WebVTT and caption metadata differ from the prepared recording.",
      );
    checked.push(asset);
  }
  const assets: Row[] = [];
  for (const asset of checked) {
    const previous = prior.find(
      (row) => row.storage_path === asset.storage_path,
    );
    if (previous && !samePreparedAsset(previous, asset, tour.id))
      throw new PreparedNarrationError(
        "An existing prepared recording differs or was rejected. Prepare a replacement.",
      );
    let row = previous;
    if (!row) {
      try {
        row = await deps.register(tour.id, asset, token);
      } catch (error) {
        // Two signed-in tabs may import the same immutable prepared path.
        // Recover only a unique-path race, never a permission/source failure.
        if (
          !(error instanceof Error) ||
          !/unique|duplicate/i.test(error.message)
        )
          throw error;
        row = (await deps.list(tour.id, token)).find(
          (item) => item.storage_path === asset.storage_path,
        );
        if (!row || !samePreparedAsset(row, asset, tour.id)) throw error;
      }
    }
    if (!row?.id)
      throw new PreparedNarrationError(
        "Prepared recording registration was not confirmed.",
      );
    if (!row.file_verified_at || !row.playback_validated_at)
      await deps.verify(row.id, token);
    assets.push(row);
  }
  return { prepared: true, assets };
}
