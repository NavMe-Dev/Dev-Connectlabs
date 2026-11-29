import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import {
  createGuidedTourMediaHandler,
  type GuidedTourMediaDependencies,
} from "../_shared/guided-tour-media-handler.ts";
import { importPreparedGuidedTourNarration } from "../_shared/guided-tour-prepared-media.ts";
import { audioSha256 } from "../_shared/guided-tour-media-core.ts";
import {
  billableSpeechCharacters,
  narrationSentences,
  speechVoice,
  synthesizeAzureMp3Narration,
  VOICE_PREVIEW_TEXT,
  type SpeechLanguage,
  type SpeechVoice,
} from "../_shared/guided-tour-azure-speech.ts";

const url = Deno.env.get("SUPABASE_URL") || "";
const publishable = Deno.env.get("SUPABASE_ANON_KEY") || "";
const admin = createClient(
  url,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const caller = (token?: string) =>
  createClient(url, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(token
      ? { global: { headers: { Authorization: `Bearer ${token}` } } }
      : {}),
  });
const allowedOrigins = [
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "https://connectlabs.navme.space",
  "https://connectlabs.onrender.com",
  ...(Deno.env.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
];
async function owner(token: string, buildingId: string) {
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return false;
  const result = await caller(token)
    .from("spatial_buildings")
    .select("id")
    .eq("id", buildingId)
    .eq("owner_id", data.user.id)
    .maybeSingle();
  return !result.error && Boolean(result.data);
}
// All paid narration uses the durable queue. Preserve the prepared adapter for
// compatibility, but never run a second provider lane from browser requests.
const speechEnabled = () => false;
const speechRegion = () => Deno.env.get("AZURE_SPEECH_REGION") || "";
const speechKey = () => Deno.env.get("AZURE_SPEECH_KEY") || "";
const speechDailyLimit = () => {
  const value = Number(
    Deno.env.get("AZURE_SPEECH_DAILY_CHARACTER_LIMIT") || "10000",
  );
  return Number.isInteger(value) && value >= 1 && value <= 1000000
    ? value
    : 10000;
};
const speechRate = () => {
  const value = Number(
    Deno.env.get("AZURE_SPEECH_USD_PER_MILLION_CHARS") || "",
  );
  return Number.isFinite(value) && value > 0 && value <= 1000 ? value : null;
};
function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 16384)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  return btoa(binary);
}
async function ownedTour(token: string, tourId: string) {
  const user = await admin.auth.getUser(token);
  if (user.error || !user.data.user)
    throw Object.assign(new Error("Sign in as an authorized administrator."), {
      safeNarrationError: true,
      status: 401,
    });
  const result = await caller(token)
    .from("guided_tours")
    .select("id,building_id,draft_version_id")
    .eq("id", tourId)
    .maybeSingle();
  if (
    result.error ||
    !result.data ||
    !(await owner(token, result.data.building_id))
  )
    throw Object.assign(new Error("Building owner access is required."), {
      safeNarrationError: true,
      status: 403,
    });
  return { ...result.data, actorId: user.data.user.id };
}
const mediaDependencies: GuidedTourMediaDependencies = {
  allowedOrigins,
  async importPrepared(tourId, token) {
    return importPreparedGuidedTourNarration(tourId, token, {
      async tour(id, session) {
        const tour = await ownedTour(session, id);
        const version = await caller(session)
          .from("guided_tour_versions")
          .select("document")
          .eq("id", tour.draft_version_id)
          .eq("tour_id", id)
          .single();
        if (version.error || !version.data)
          throw new Error("Saved narration draft is unavailable.");
        return {
          id,
          building_id: tour.building_id,
          document: version.data.document,
        };
      },
      async manifest(path) {
        const result = await admin.storage
          .from("guided-tour-drafts")
          .download(path);
        if (result.error) {
          const errorCode =
            "code" in result.error ? result.error.code : undefined;
          if (
            errorCode === "NoSuchKey" ||
            (result.error.status === 404 && !errorCode)
          )
            return null;
          throw new Error("Prepared narration manifest is unavailable.");
        }
        return new Uint8Array(await result.data.arrayBuffer());
      },
      download: mediaDependencies.download,
      async list(id, session) {
        const result = await caller(session).rpc("guided_tour_list_media", {
          p_tour_id: id,
        });
        if (result.error) throw new Error("Saved recordings are unavailable.");
        return result.data || [];
      },
      async register(id, asset, session) {
        const result = await caller(session).rpc("guided_tour_register_media", {
          p_tour_id: id,
          p_payload: asset,
        });
        if (result.error)
          throw new Error(
            `Prepared recording registration failed: ${result.error.message}`,
          );
        return result.data;
      },
      async verify(assetId, session) {
        const response = await mediaHandler(
          new Request(url + "/functions/v1/guided-tour-media", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${session}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ action: "verify", assetId }),
          }),
        );
        if (!response.ok) {
          const detail = await response.json();
          throw new Error(
            detail.error || "Prepared recording verification failed.",
          );
        }
      },
    });
  },
  async speechStatus(tourId, token) {
    await ownedTour(token, tourId);
    return {
      reason:
        "Use Translate & Generate All Languages to run persistent generation jobs.",
      enabled:
        speechEnabled() &&
        Boolean(speechKey()) &&
        Boolean(speechRegion()) &&
        speechRate() !== null,
      configured: Boolean(speechKey()) && Boolean(speechRegion()),
      provider: "Azure AI Speech standard neural voices",
      usd_per_million_characters: speechRate(),
      daily_limit: speechDailyLimit(),
      used_today: 0,
      preview_characters: Object.fromEntries(
        Object.entries(VOICE_PREVIEW_TEXT).map(([language, script]) => [
          language,
          billableSpeechCharacters(script),
        ]),
      ),
    };
  },
  async previewVoice(input) {
    const tour = await ownedTour(input.token, input.tourId);
    if (
      !speechEnabled() ||
      !speechKey() ||
      !speechRegion() ||
      speechRate() === null
    )
      throw new Error(
        "Use Translate & Generate All Languages to run persistent generation jobs.",
      );
    if (!speechVoice(input.language, input.voice))
      throw new Error(
        "Narration generation does not support that language and voice.",
      );
    const script = VOICE_PREVIEW_TEXT[input.language as SpeechLanguage];
    const scriptHash = await audioSha256(new TextEncoder().encode(script));
    const reserved = await admin.rpc("guided_tour_speech_reserve", {
      p_request_id: input.requestId,
      p_tour_id: input.tourId,
      p_actor_id: tour.actorId,
      p_stop_id: "voice-preview",
      p_language: input.language,
      p_voice: input.voice,
      p_script_sha256: scriptHash,
      p_characters: billableSpeechCharacters(script),
      p_daily_limit: speechDailyLimit(),
      p_kind: "preview",
    });
    if (reserved.error) {
      if (reserved.error.message.includes("Daily narration"))
        throw new Error(
          "Daily narration character limit reached. Increase the configured limit after reviewing usage.",
        );
      throw new Error(
        "Narration generation could not reserve voice preview usage.",
      );
    }
    if (reserved.data?.replayed)
      throw new Error(
        "Narration generation is already processing this voice preview.",
      );
    try {
      const result = await synthesizeAzureMp3Narration({
        script,
        language: input.language as SpeechLanguage,
        voice: input.voice as SpeechVoice,
        region: speechRegion(),
        key: speechKey(),
      });
      const finished = await admin.rpc("guided_tour_speech_finish", {
        p_request_id: input.requestId,
        p_status: "completed",
        p_asset_id: null,
      });
      if (finished.error)
        throw new Error(
          "Narration generation usage record could not be completed.",
        );
      return {
        audio_base64: encodeBase64(result.audio),
        mime_type: "audio/mpeg",
        characters: result.characters,
        voice_name: result.voiceName,
      };
    } catch (error) {
      await Promise.resolve(
        admin.rpc("guided_tour_speech_finish", {
          p_request_id: input.requestId,
          p_status: "failed",
          p_asset_id: null,
        }),
      ).catch(() => {});
      throw error;
    }
  },
  async generateNarration(input) {
    const tour = await ownedTour(input.token, input.tourId);
    if (
      !speechEnabled() ||
      !speechKey() ||
      !speechRegion() ||
      speechRate() === null
    )
      throw new Error(
        "Use Translate & Generate All Languages to run persistent generation jobs.",
      );
    if (!speechVoice(input.language, input.voice))
      throw new Error(
        "Narration generation does not support that language and voice.",
      );
    if (!tour.draft_version_id)
      throw new Error("Save the narration draft before generating audio.");
    const version = await admin
      .from("guided_tour_versions")
      .select("document")
      .eq("id", tour.draft_version_id)
      .eq("tour_id", tour.id)
      .single();
    if (version.error || !version.data)
      throw new Error("Save the narration draft before generating audio.");
    const document = version.data.document as {
      resolved_stops?: Record<string, unknown>[];
    };
    const stop = document.resolved_stops?.find(
      (item) => item.id === input.stopId,
    );
    const tracks = stop?.tracks as
      Record<string, { narration?: string }> | undefined;
    const script = tracks?.[input.language]?.narration || "";
    if (!script.trim())
      throw new Error(
        "Save the narration script and translation before generating audio.",
      );
    narrationSentences(script);
    const scriptHash = await audioSha256(new TextEncoder().encode(script));
    if (scriptHash !== input.scriptHash)
      throw new Error(
        "The saved narration script changed. Refresh the draft before generating audio.",
      );
    const previous = await admin
      .from("guided_tour_media")
      .select("id,approval_status,revoked_at")
      .eq("tour_id", input.tourId)
      .eq("stable_stop_id", input.stopId)
      .eq("language_code", input.language)
      .eq("voice_profile", input.voice)
      .eq("script_sha256", scriptHash)
      .order("created_at", { ascending: false })
      .limit(1);
    if (previous.error)
      throw new Error(
        "Narration generation could not inspect saved recordings.",
      );
    const existing = previous.data?.[0];
    if (existing && !existing.revoked_at && !input.regenerate)
      return {
        asset_id: existing.id,
        reused: true,
        approval_status: existing.approval_status,
      };
    const characters = billableSpeechCharacters(script);
    const reserved = await admin.rpc("guided_tour_speech_reserve", {
      p_request_id: input.requestId,
      p_tour_id: input.tourId,
      p_actor_id: tour.actorId,
      p_stop_id: input.stopId,
      p_language: input.language,
      p_voice: input.voice,
      p_script_sha256: scriptHash,
      p_characters: characters,
      p_daily_limit: speechDailyLimit(),
    });
    if (reserved.error) {
      if (reserved.error.message.includes("Daily narration"))
        throw new Error(
          "Daily narration character limit reached. Increase the configured limit after reviewing usage.",
        );
      if (reserved.error.code === "23505")
        throw new Error(
          "Narration generation is already in progress for this script and voice.",
        );
      throw new Error(
        "Narration generation could not reserve usage. Check the reviewed database migration.",
      );
    }
    if (reserved.data?.replayed)
      throw new Error(
        "Narration generation is already processing this request. Refresh saved recordings before retrying.",
      );
    let assetId: string | null = null;
    try {
      const result = await synthesizeAzureMp3Narration({
        script,
        language: input.language as SpeechLanguage,
        voice: input.voice as SpeechVoice,
        region: speechRegion(),
        key: speechKey(),
      });
      const path = `${tour.building_id}/${tour.id}/${encodeURIComponent(input.stopId)}/${scriptHash}/${input.language}/${input.voice}/${input.requestId}.mp3`;
      const captionsPath = path.replace(/\.mp3$/, ".captions.json");
      const audioUpload = await admin.storage
        .from("guided-tour-drafts")
        .upload(path, result.audio, {
          contentType: "audio/mpeg",
          upsert: false,
          cacheControl: "0",
        });
      if (audioUpload.error)
        throw new Error("Narration generation could not save private audio.");
      const captionsUpload = await admin.storage
        .from("guided-tour-drafts")
        .upload(
          captionsPath,
          new Blob([JSON.stringify(result.captions)], {
            type: "application/json",
          }),
          {
            contentType: "application/json",
            upsert: false,
            cacheControl: "0",
          },
        );
      if (captionsUpload.error)
        throw new Error(
          "Narration generation could not save private captions.",
        );
      const registered = await caller(input.token).rpc(
        "guided_tour_register_media",
        {
          p_tour_id: input.tourId,
          p_payload: {
            stop_id: input.stopId,
            language: input.language,
            voice: input.voice,
            storage_bucket: "guided-tour-drafts",
            storage_path: path,
            mime_type: "audio/mpeg",
            duration_ms: result.captions.at(-1)?.endMs,
            checksum: await audioSha256(result.audio),
            script_sha256: scriptHash,
            captions: result.captions,
            provider: "azure-ai-speech",
            license: {
              status: "permitted",
              provider: "Azure AI Speech",
              evidence:
                "Azure AI Speech standard neural voice under the account's current service terms; administrator must confirm project publication rights before approval.",
              attribution: "",
              voice: result.voiceName,
              captions_storage_path: captionsPath,
              billable_characters: characters,
            },
          },
        },
      );
      if (registered.error || !registered.data?.id)
        throw new Error(
          `Narration generation audio is private, but registration failed: ${registered.error?.message || "no confirmation"}`,
        );
      assetId = registered.data.id;
      const finished = await admin.rpc("guided_tour_speech_finish", {
        p_request_id: input.requestId,
        p_status: "completed",
        p_asset_id: assetId,
      });
      if (finished.error)
        throw new Error(
          "Narration generation usage record could not be completed.",
        );
      return {
        asset_id: assetId,
        reused: false,
        approval_status: "draft",
        characters,
        voice_name: result.voiceName,
      };
    } catch (error) {
      if (!assetId)
        await Promise.resolve(
          admin.rpc("guided_tour_speech_finish", {
            p_request_id: input.requestId,
            p_status: "failed",
            p_asset_id: null,
          }),
        ).catch(() => {});
      throw error;
    }
  },
  async authorizedAsset(id, token) {
    const result = await caller(token)
      .from("guided_tour_media")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (result.error || !result.data) return null;
    const tour = await caller(token)
      .from("guided_tours")
      .select("building_id")
      .eq("id", result.data.tour_id)
      .maybeSingle();
    if (
      tour.error ||
      !tour.data ||
      !(await owner(token, tour.data.building_id))
    )
      return null;
    return result.data;
  },
  async authorizedScan(scanId, modelId, token) {
    const scan = await caller(token)
      .from("spatial_scans")
      .select("building_id")
      .eq("id", scanId)
      .eq("model_id", modelId)
      .maybeSingle();
    return (
      !scan.error &&
      Boolean(scan.data && (await owner(token, scan.data.building_id)))
    );
  },
  async download(bucket, path) {
    if (
      ![
        "guided-tour-drafts",
        "guided-tour-published",
        "guided-tour-audio",
      ].includes(bucket)
    )
      throw new Error("Invalid private bucket.");
    const result = await admin.storage.from(bucket).download(path);
    if (result.error || !result.data)
      throw new Error("Private audio unavailable.");
    return new Uint8Array(await result.data.arrayBuffer());
  },
  async record(kind, payload) {
    const { data, error } = await admin.rpc("guided_tour_record_verification", {
      p_kind: kind,
      p_payload: payload,
    });
    if (error) throw error;
    return data;
  },
  async publishCopy(asset, bytes) {
    const building = asset.storage_path.split("/")[0];
    const extension = asset.media_type === "audio/mpeg" ? "mp3" : "wav";
    const path = `${building}/${asset.tour_id}/${asset.id}/${asset.checksum}.${extension}`;
    const bucket = "guided-tour-published";
    const result = await admin.storage.from(bucket).upload(path, bytes, {
      contentType: asset.media_type,
      upsert: false,
      cacheControl: "0",
    });
    if (result.error) {
      // An idempotent retry may find the immutable copy from the first request.
      const existing = await admin.storage.from(bucket).download(path);
      if (existing.error || !existing.data)
        throw new Error("Private publication copy unavailable.");
      const stored = new Uint8Array(await existing.data.arrayBuffer());
      const digest = [
        ...new Uint8Array(await crypto.subtle.digest("SHA-256", stored)),
      ]
        .map((value) => value.toString(16).padStart(2, "0"))
        .join("");
      if (digest !== asset.checksum)
        throw new Error("Private publication copy checksum mismatch.");
    }
    return { bucket, path };
  },
  async playbackAsset(versionId, assetId) {
    const { data, error } = await caller().rpc("guided_tour_playback_asset", {
      p_version_id: versionId,
      p_asset_id: assetId,
    });
    if (error || !data) return null;
    return data;
  },
  async verifyModel(_scanId, modelId) {
    const tokenId = Deno.env.get("MATTERPORT_API_TOKEN_ID");
    const secret = Deno.env.get("MATTERPORT_API_TOKEN_SECRET");
    if (!tokenId || !secret)
      throw new Error(
        "Matterport verification is not configured. Supply authorized Model API credentials during the reviewed release; no subscription is created automatically.",
      );
    // Official Model API sample: locations(tags:["showcase"]) excludes hidden
    // navigation locations. Never accept a browser-supplied sweep catalogue.
    const response = await fetch(
      "https://api.matterport.com/api/models/graph",
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${tokenId}:${secret}`)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query:
            'query VerifiedTourLocations($modelId: ID!) { model(id: $modelId) { id locations(tags: ["showcase"]) { id } } }',
          variables: { modelId },
        }),
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!response.ok)
      throw new Error(
        "Matterport verification could not access this model. Confirm existing API permissions without purchasing additional services.",
      );
    const result = await response.json();
    const model = result.data?.model;
    if (
      result.errors?.length ||
      !model ||
      model.id !== modelId ||
      !Array.isArray(model.locations)
    )
      throw new Error(
        "Matterport verification returned no authoritative enabled panorama catalogue. Publication remains blocked.",
      );
    const locations: unknown[] = model.locations;
    const ids = locations.flatMap((location) => {
      const id =
        location && typeof location === "object"
          ? (location as { id?: unknown }).id
          : undefined;
      return typeof id === "string" && id.length > 0 ? [id] : [];
    });
    return [...new Set(ids)].map((id) => ({ id, enabled: true as const }));
  },
};
const mediaHandler = createGuidedTourMediaHandler(mediaDependencies);
Deno.serve(mediaHandler);
