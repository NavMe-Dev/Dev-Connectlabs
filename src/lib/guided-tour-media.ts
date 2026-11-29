import { client } from "./client";
import {
  TOUR_LANGUAGES,
  type TourCaption,
  type TourLanguage,
  type TourTrack,
} from "./narrated-tour";
import type { TourVoiceProfile } from "./tour-voice-catalog";
import {
  audioSha256,
  verifyWavAudio,
} from "../../supabase/functions/_shared/guided-tour-media-core";

export const GUIDED_TOUR_VOICES = ["female", "male"] as const;
export type GuidedTourVariant = {
  language: TourLanguage;
  voice: TourVoiceProfile;
};
export const FULL_GUIDED_TOUR_VARIANTS: GuidedTourVariant[] =
  TOUR_LANGUAGES.flatMap((language) =>
    GUIDED_TOUR_VOICES.map((voice) => ({ language, voice })),
  );
export type GuidedTourMediaAsset = {
  id: string;
  tour_id: string;
  stop_id: string;
  language: TourLanguage;
  voice: TourVoiceProfile;
  script_hash: string;
  content_hash?: string | null;
  checksum: string;
  storage_bucket: string;
  storage_path: string;
  mime_type: string;
  duration_ms: number;
  byte_length: number;
  captions: TourCaption[];
  rights: {
    license: string;
    attribution: string;
    source: string;
    commercial_use: boolean;
  };
  playback_validated_at?: string | null;
  verified_at?: string | null;
  reviewed_at?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  revoked_at?: string | null;
  approval_status: "draft" | "reviewed" | "approved" | "rejected";
};

// Synchronous SHA-256 lets every render assess the exact same script revision.
// The server independently hashes the UTF-8 script and never trusts this value.
export function guidedTourScriptHash(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const length = Math.ceil((bytes.length + 9) / 64) * 64;
  const input = new Uint8Array(length);
  input.set(bytes);
  input[bytes.length] = 0x80;
  const view = new DataView(input.buffer);
  view.setUint32(length - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(length - 4, (bytes.length * 8) >>> 0);
  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ];
  const rotate = (v: number, n: number) => (v >>> n) | (v << (32 - n));
  for (let block = 0; block < length; block += 64) {
    const w = new Uint32Array(64);
    for (let n = 0; n < 16; n++) w[n] = view.getUint32(block + n * 4);
    for (let n = 16; n < 64; n++) {
      const a = w[n - 15],
        b = w[n - 2];
      w[n] =
        (w[n - 16] +
          (rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3)) +
          w[n - 7] +
          (rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10))) >>>
        0;
    }
    let [a, b, c, d, e, f, g, z] = h;
    for (let n = 0; n < 64; n++) {
      const first =
        (z +
          (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) +
          ((e & f) ^ (~e & g)) +
          k[n] +
          w[n]) >>>
        0;
      const second =
        ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) +
          ((a & b) ^ (a & c) ^ (b & c))) >>>
        0;
      z = g;
      g = f;
      f = e;
      e = (d + first) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (first + second) >>> 0;
    }
    [a, b, c, d, e, f, g, z].forEach((value, index) => {
      h[index] = (h[index] + value) >>> 0;
    });
  }
  return h.map((value) => value.toString(16).padStart(8, "0")).join("");
}

export function validGuidedTourCaptions(
  captions: TourCaption[],
  durationMs: number,
): boolean {
  return (
    Number.isFinite(durationMs) &&
    durationMs > 0 &&
    Array.isArray(captions) &&
    captions.length > 0 &&
    captions.every((caption, index) =>
      Boolean(
        caption &&
        typeof caption.text === "string" &&
        caption.text.trim() &&
        Number.isFinite(caption.startMs) &&
        Number.isFinite(caption.endMs) &&
        caption.startMs >= 0 &&
        caption.endMs > caption.startMs &&
        caption.endMs <= durationMs &&
        (!index || caption.startMs >= captions[index - 1].endMs),
      ),
    )
  );
}

export function guidedTourAssetBlockers(
  asset: GuidedTourMediaAsset | undefined,
  script: string,
  content?: Pick<
    TourTrack,
    "title" | "description" | "narration" | "audioDescription"
  >,
): string[] {
  if (!asset) return ["Upload a permanent narration file."];
  const blockers: string[] = [];
  if (content && asset.content_hash !== guidedTourContentHash(content))
    blockers.push(
      "Localized content changed; review and approve the current title, description, script, and audio description.",
    );
  if (asset.revoked_at)
    blockers.push("This recording was revoked and cannot be published.");
  if (asset.script_hash !== guidedTourScriptHash(script))
    blockers.push(
      "The narration script changed; replace or review this recording for the current revision.",
    );
  if (
    !asset.storage_path ||
    !asset.checksum?.match(/^[a-f0-9]{64}$/) ||
    !(asset.byte_length > 0)
  )
    blockers.push("Uploaded file and checksum verification are missing.");
  if (
    !(asset.duration_ms > 0) ||
    !asset.verified_at ||
    !asset.playback_validated_at
  )
    blockers.push("Verify the recording duration and actual playback.");
  if (!validGuidedTourCaptions(asset.captions, asset.duration_ms))
    blockers.push("Review valid timed captions for the entire recording.");
  if (
    !asset.rights?.commercial_use ||
    !asset.rights.license?.trim() ||
    !asset.rights.source?.trim()
  )
    blockers.push("Confirm publication usage rights and source provenance.");
  if (
    asset.approval_status !== "approved" ||
    !asset.approved_at ||
    !asset.approved_by
  )
    blockers.push(
      "An authorized administrator must review and approve this revision.",
    );
  return blockers;
}

export async function listGuidedTourMedia(
  tourId: string,
): Promise<GuidedTourMediaAsset[]> {
  const { data, error } = await client().rpc("guided_tour_list_media", {
    p_tour_id: tourId,
  });
  if (error) throw new Error(error.message);
  return (data || []).map(normalizeGuidedTourMedia);
}

/** Imports server-prepared private clips using the current owner's session.
 * No listening approval or publication is performed. Missing manifests are benign. */
export async function importPreparedGuidedTourMedia(
  tourId: string,
): Promise<GuidedTourMediaAsset[]> {
  const result = await invokeGuidedTourMedia({
    action: "import-prepared",
    tourId,
  });
  return (Array.isArray(result.assets) ? result.assets : []).map(
    normalizeGuidedTourMedia,
  );
}

/** Normalize the persisted SQL column names at the API boundary. */
export function normalizeGuidedTourMedia(
  value: Record<string, unknown>,
): GuidedTourMediaAsset {
  const license = (value.license || {}) as Record<string, unknown>;
  return {
    ...value,
    stop_id: value.stable_stop_id,
    language: value.language_code,
    voice: value.voice_profile,
    script_hash: value.script_sha256,
    content_hash: value.content_sha256,
    mime_type: value.media_type,
    verified_at: value.file_verified_at,
    rights: {
      license: String(license.evidence || ""),
      attribution: String(license.attribution || ""),
      source: String(license.provider || value.provider || ""),
      commercial_use: license.status === "permitted",
    },
  } as GuidedTourMediaAsset;
}

/** Matches PostgreSQL jsonb_build_array(text, text, text, text)::text. */
export function guidedTourContentHash(
  content: Pick<
    TourTrack,
    "title" | "description" | "narration" | "audioDescription"
  >,
): string {
  return guidedTourScriptHash(
    `[${[content.title, content.description, content.narration, content.audioDescription].map((value) => JSON.stringify(value || "")).join(", ")}]`,
  );
}

export async function verifyGuidedTourMedia(assetId: string): Promise<void> {
  const result = await invokeGuidedTourMedia({ action: "verify", assetId });
  if (result?.verified !== true || result.checksum === undefined)
    throw new Error("The server did not confirm the recording verification.");
}

export type GuidedTourSpeechStatus = {
  reason?: string;
  enabled: boolean;
  configured: boolean;
  provider: string;
  usd_per_million_characters: number | null;
  daily_limit: number;
  used_today: number;
  preview_characters: Record<TourLanguage, number>;
};

export async function guidedTourSpeechStatus(
  tourId: string,
): Promise<GuidedTourSpeechStatus> {
  const result = await invokeGuidedTourMedia({
    action: "speech-status",
    tourId,
  });
  return result as GuidedTourSpeechStatus;
}

export function estimatedSpeechCharacters(script: string): number {
  return Array.from(script).reduce(
    (sum, char) => sum + (/\p{Script=Han}/u.test(char) ? 2 : 1),
    0,
  );
}

export async function generateGuidedTourNarration(input: {
  tourId: string;
  stopId: string;
  language: TourLanguage;
  voice: TourVoiceProfile;
  script: string;
  regenerate?: boolean;
}): Promise<{ assetId: string; reused: boolean }> {
  const result = await invokeGuidedTourMedia({
    action: "generate",
    tourId: input.tourId,
    stopId: input.stopId,
    language: input.language,
    voice: input.voice,
    scriptHash: guidedTourScriptHash(input.script),
    requestId: crypto.randomUUID(),
    regenerate: Boolean(input.regenerate),
  });
  if (typeof result.asset_id !== "string")
    throw new Error("The server did not confirm a saved narration recording.");
  return { assetId: result.asset_id, reused: result.reused === true };
}

export async function previewGuidedTourVoice(input: {
  tourId: string;
  language: TourLanguage;
  voice: TourVoiceProfile;
}): Promise<Blob> {
  const result = await invokeGuidedTourMedia({
    action: "voice-preview",
    tourId: input.tourId,
    language: input.language,
    voice: input.voice,
    requestId: crypto.randomUUID(),
  });
  if (
    typeof result.audio_base64 !== "string" ||
    result.mime_type !== "audio/wav"
  )
    throw new Error(
      "The server did not return a verified Azure voice preview.",
    );
  const binary = atob(result.audio_base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  verifyWavAudio(bytes);
  return new Blob([bytes as BlobPart], { type: "audio/wav" });
}

export async function verifyGuidedTourModel(
  scanId: string,
  modelId: string,
): Promise<{ count: number; modelId: string; verifiedAt: string }> {
  const result = await invokeGuidedTourMedia({
    action: "verify-model",
    scanId,
    modelId,
  });
  if (
    result?.verified !== true ||
    result.scan_id !== scanId ||
    result.model_id !== modelId ||
    !Number.isSafeInteger(result.sweep_count) ||
    Number(result.sweep_count) < 1 ||
    typeof result.verified_at !== "string" ||
    !Number.isFinite(Date.parse(result.verified_at))
  )
    throw new Error("The server did not confirm saved Matterport panoramas.");
  return {
    count: Number(result.sweep_count),
    modelId,
    verifiedAt: result.verified_at,
  };
}

async function invokeGuidedTourMedia(
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await client().functions.invoke("guided-tour-media", {
    body,
  });
  let explanation = data?.error;
  if (
    error &&
    !explanation &&
    typeof error === "object" &&
    "context" in error &&
    error.context instanceof Response
  ) {
    try {
      const response = await error.context.clone().json();
      if (typeof response.error === "string") explanation = response.error;
    } catch {
      /* Network errors do not have a JSON validation explanation. */
    }
  }
  if (error || data?.error)
    throw new Error(
      explanation ||
        "The private audio could not be verified. Check the reviewed backend configuration.",
    );
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("The verification service returned no confirmation.");
  return data as Record<string, unknown>;
}

export async function approveGuidedTourMedia(
  asset: GuidedTourMediaAsset,
  approved = true,
): Promise<GuidedTourMediaAsset> {
  const { data, error } = await client().rpc("guided_tour_review_media", {
    p_asset_id: asset.id,
    p_approved: approved,
    p_expected_checksum: asset.checksum,
    p_expected_script_sha256: asset.script_hash,
  });
  if (error) throw new Error(error.message);
  return normalizeGuidedTourMedia(data);
}

export async function downloadGuidedTourMedia(
  asset: GuidedTourMediaAsset,
): Promise<Blob> {
  const { data, error } = await client()
    .storage.from(asset.storage_bucket)
    .download(asset.storage_path);
  if (error || !data)
    throw new Error(
      "This private recording is unavailable to the current administrator.",
    );
  const checksum = [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", await data.arrayBuffer()),
    ),
  ]
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("");
  if (checksum !== asset.checksum)
    throw new Error(
      "The uploaded recording checksum changed. Replace and review this asset.",
    );
  return data;
}

export async function uploadGuidedTourNarration(input: {
  tourId: string;
  buildingId: string;
  stopId: string;
  language: TourLanguage;
  voice: TourVoiceProfile;
  script: string;
  file: File;
  captions: TourCaption[];
  license: {
    status: "permitted";
    evidence: string;
    provider: string;
    attribution: string;
  };
}): Promise<GuidedTourMediaAsset> {
  if (!input.script.trim())
    throw new Error("Save a narration script before uploading audio.");
  const bytes = new Uint8Array(await input.file.arrayBuffer());
  const decoded = verifyWavAudio(bytes);
  if (!validGuidedTourCaptions(input.captions, decoded.durationMs))
    throw new Error(
      "Provide valid, ordered timed captions within the recording duration.",
    );
  if (!input.license.evidence.trim() || !input.license.provider.trim())
    throw new Error(
      "Record the license evidence and source of this narration.",
    );
  const checksum = await audioSha256(bytes);
  const scriptHash = guidedTourScriptHash(input.script);
  const path = `${input.buildingId}/${input.tourId}/${encodeURIComponent(input.stopId)}/${scriptHash}/${input.language}/${input.voice}/${crypto.randomUUID()}.wav`;
  const storage = client().storage.from("guided-tour-drafts");
  const uploaded = await storage.upload(path, input.file, {
    contentType: "audio/wav",
    upsert: false,
    cacheControl: "0",
  });
  if (uploaded.error)
    throw new Error(
      "The private upload failed. Check building permissions and the draft Storage policy.",
    );
  const { data, error } = await client().rpc("guided_tour_register_media", {
    p_tour_id: input.tourId,
    p_payload: {
      stop_id: input.stopId,
      language: input.language,
      voice: input.voice,
      storage_bucket: "guided-tour-drafts",
      storage_path: path,
      mime_type: "audio/wav",
      duration_ms: decoded.durationMs,
      checksum,
      script_sha256: scriptHash,
      captions: input.captions,
      provider: input.license.provider,
      license: input.license,
    },
  });
  // Keep uploaded recovery files private if registration fails; never delete a
  // potentially referenced file in response to an ambiguous network failure.
  if (error)
    throw new Error(
      `The file remains private, but its metadata was not saved: ${error.message}`,
    );
  const asset = normalizeGuidedTourMedia(data);
  await verifyGuidedTourMedia(asset.id);
  return asset;
}

export const ENGLISH_FEMALE_GUIDED_TOUR_VARIANTS: GuidedTourVariant[] = [
  { language: "en-US", voice: "female" },
];
