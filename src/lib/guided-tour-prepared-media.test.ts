import { describe, it, expect, vi } from "vitest";
import toneUrl from "../../tests/fixtures/narration-tone.mp3?inline";
import {
  importPreparedGuidedTourNarration,
  type PreparedMediaDependencies,
} from "../../supabase/functions/_shared/guided-tour-prepared-media";
import {
  audioSha256,
  verifyAudio,
} from "../../supabase/functions/_shared/guided-tour-media-core";
const audio = Uint8Array.from(atob(toneUrl.split(",")[1]), (c) =>
  c.charCodeAt(0),
);
const encode = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value));
async function fixture() {
  const duration = verifyAudio(audio, "audio/mpeg").durationMs;
  const checksum = await audioSha256(audio),
    rows: Record<string, any>[] = [];
  const assets = await Promise.all(
    ["C-3", "paintaing", "R705"].map(async (stop_id, i) => {
      const prefix = `building/tour/prepared/release/${i}`,
        captions = [
          { startMs: 0, endMs: duration, text: `Saved ${stop_id} narration.` },
        ];
      return {
        stop_id,
        language: "en-US",
        voice: "female",
        provider: "local-chatterbox",
        storage_bucket: "guided-tour-drafts",
        storage_path: prefix + ".mp3",
        mime_type: "audio/mpeg",
        duration_ms: duration,
        checksum,
        script_sha256: await audioSha256(
          new TextEncoder().encode(captions[0].text),
        ),
        captions,
        license: {
          status: "permitted",
          provider: "Licensed stock profile",
          evidence: "Primary stock-voice commercial licence documented.",
          captions_storage_path: prefix + ".vtt",
          captions_json_storage_path: prefix + ".json",
        },
      };
    }),
  );
  const manifest = {
    version: 1,
    tour_id: "tour",
    building_id: "building",
    assets,
  };
  const document = {
    resolved_stops: assets.map((a) => ({
      id: a.stop_id,
      tracks: { "en-US": { narration: a.captions[0].text } },
    })),
  };
  const deps: PreparedMediaDependencies = {
    tour: vi.fn(async (_id, token) => {
      if (token !== "owner") throw new Error("Owner required.");
      return { id: "tour", building_id: "building", document };
    }),
    manifest: vi.fn(async () => encode(manifest)),
    download: vi.fn(async (_bucket, path) => {
      const asset = assets.find((a) =>
        [
          a.storage_path,
          a.license.captions_storage_path,
          a.license.captions_json_storage_path,
        ].includes(path),
      )!;
      if (path.endsWith(".mp3")) return audio;
      if (path.endsWith(".json")) return encode(asset.captions);
      const end = `00:00:00.${String(duration).padStart(3, "0")}`;
      return new TextEncoder().encode(
        `WEBVTT\n\n1\n00:00:00.000 --> ${end}\n${asset.captions[0].text}\n`,
      );
    }),
    list: vi.fn(async () => rows),
    register: vi.fn(async (id, asset) => {
      const { stop_id, language, voice, mime_type, ...rest } = asset;
      const row = {
        ...rest,
        id: "asset-" + rows.length,
        tour_id: id,
        stable_stop_id: stop_id,
        language_code: language,
        voice_profile: voice,
        media_type: mime_type,
      };
      rows.push(row);
      return row;
    }),
    verify: vi.fn(async (id) => {
      const row = rows.find((r) => r.id === id)!;
      row.file_verified_at = "now";
      row.playback_validated_at = "now";
    }),
  };
  return { deps, manifest, document, rows, assets };
}
describe("owner import of prepared English female narration", () => {
  it("rejects duplicate manifest audio paths before reading recordings or listing/registering rows", async () => {
    const f = await fixture();
    f.assets[1].storage_path = f.assets[0].storage_path;
    await expect(
      importPreparedGuidedTourNarration("tour", "owner", f.deps),
    ).rejects.toThrow("distinct generated audio paths");
    expect(f.deps.download).not.toHaveBeenCalled();
    expect(f.deps.list).not.toHaveBeenCalled();
    expect(f.deps.register).not.toHaveBeenCalled();
  });
  it("requires the same complete raw media-row identity when reusing an immutable path", async () => {
    for (const [field, value] of [
      ["stable_stop_id", "other-stop"],
      ["language_code", "es-US"],
      ["voice_profile", "male"],
      ["tour_id", "other-tour"],
      ["storage_bucket", "other-bucket"],
      ["media_type", "audio/wav"],
      ["provider", "other-provider"],
    ]) {
      const f = await fixture();
      await importPreparedGuidedTourNarration("tour", "owner", f.deps);
      f.rows[0][field] = value;
      await expect(
        importPreparedGuidedTourNarration("tour", "owner", f.deps),
      ).rejects.toThrow("differs or was rejected");
      expect(f.deps.register).toHaveBeenCalledTimes(3);
    }
  });
  it("does not recover a unique-path race registered for a different voice", async () => {
    const f = await fixture(),
      register = f.deps.register;
    f.deps.register = vi.fn(async (id, asset, token) => {
      const row = await register(id, asset, token);
      row.voice_profile = "male";
      throw new Error("duplicate key violates unique path");
    });
    await expect(
      importPreparedGuidedTourNarration("tour", "owner", f.deps),
    ).rejects.toThrow("duplicate key");
    expect(f.deps.verify).not.toHaveBeenCalled();
  });
  it("rejects encoded traversal, URL syntax, controls and non-generated segments before privileged downloads", async () => {
    const prefix = "building/tour/prepared/release/";
    const badKeys = [
      "building/tour/%2e%2e/%2e%2e/victim/clip",
      prefix + "%252e%252e/clip",
      prefix + "clip?download=other",
      prefix + "clip#fragment",
      prefix + "clip\nname",
      prefix + "clip\u0000name",
      prefix + "nested//clip",
      prefix + "./clip",
      prefix + "../clip",
      prefix + "nested\\clip",
      prefix + "clip name",
      prefix + "%2fclip",
    ];
    for (const field of [
      "storage_path",
      "captions_storage_path",
      "captions_json_storage_path",
    ]) {
      const extension =
        field === "storage_path"
          ? ".mp3"
          : field === "captions_storage_path"
            ? ".vtt"
            : ".json";
      for (const key of badKeys) {
        const f = await fixture();
        if (field === "storage_path")
          f.assets[0].storage_path = key + extension;
        else
          (f.assets[0].license as Record<string, string>)[field] =
            key + extension;
        await expect(
          importPreparedGuidedTourNarration("tour", "owner", f.deps),
        ).rejects.toThrow("current building");
        expect(f.deps.download).not.toHaveBeenCalled();
        expect(f.deps.register).not.toHaveBeenCalled();
      }
    }
  });
  it("recovers an immutable-path race from another owner tab without duplicate records", async () => {
    const f = await fixture();
    const register = f.deps.register;
    let first = true;
    f.deps.register = vi.fn(async (id, asset, token) => {
      const row = await register(id, asset, token);
      if (first) {
        first = false;
        throw new Error("duplicate key violates unique path");
      }
      return row;
    });
    expect(
      (await importPreparedGuidedTourNarration("tour", "owner", f.deps)).assets,
    ).toHaveLength(3);
    expect(f.rows).toHaveLength(3);
    expect(f.deps.verify).toHaveBeenCalledTimes(3);
  });
  it("uses actual owner registration and verification, stays idempotent, and never creates listening approval", async () => {
    const f = await fixture();
    const result = await importPreparedGuidedTourNarration(
      "tour",
      "owner",
      f.deps,
    );
    expect(result.assets).toHaveLength(3);
    expect(f.deps.register).toHaveBeenCalledTimes(3);
    expect(f.deps.verify).toHaveBeenCalledTimes(3);
    f.rows[0].approval_status = "approved";
    await importPreparedGuidedTourNarration("tour", "owner", f.deps);
    expect(f.deps.register).toHaveBeenCalledTimes(3);
    expect(f.deps.verify).toHaveBeenCalledTimes(3);
    expect(f.rows[0].approval_status).toBe("approved");
    expect(f.rows.slice(1).every((r) => !r.approved_by && !r.approved_at)).toBe(
      true,
    );
  });
  it("rejects unauthorized requests before reading private files and treats a missing manifest as benign", async () => {
    const f = await fixture();
    await expect(
      importPreparedGuidedTourNarration("tour", "outsider", f.deps),
    ).rejects.toThrow("Owner required");
    expect(f.deps.manifest).not.toHaveBeenCalled();
    f.deps.manifest = vi.fn(async () => null);
    expect(
      await importPreparedGuidedTourNarration("tour", "owner", f.deps),
    ).toEqual({ prepared: false, assets: [] });
  });
  it("preflights every script before saving any records and rejects another building path", async () => {
    const f = await fixture();
    f.document.resolved_stops[2].tracks["en-US"].narration = "Changed script";
    await expect(
      importPreparedGuidedTourNarration("tour", "owner", f.deps),
    ).rejects.toThrow("script changed");
    expect(f.deps.register).not.toHaveBeenCalled();
    const g = await fixture();
    g.assets[0].storage_path = "another-building/tour/audio.mp3";
    await expect(
      importPreparedGuidedTourNarration("tour", "owner", g.deps),
    ).rejects.toThrow("current building");
    expect(g.deps.register).not.toHaveBeenCalled();
  });
  it("requires permitted usage evidence and matching raw WebVTT/JSON/audio integrity", async () => {
    const f = await fixture();
    f.assets[0].license.status = "review_required";
    await expect(
      importPreparedGuidedTourNarration("tour", "owner", f.deps),
    ).rejects.toThrow("usage evidence");
    expect(f.deps.register).not.toHaveBeenCalled();
    const g = await fixture();
    g.deps.download = vi.fn(async () => new Uint8Array([0]));
    await expect(
      importPreparedGuidedTourNarration("tour", "owner", g.deps),
    ).rejects.toThrow();
    expect(g.deps.register).not.toHaveBeenCalled();
    const h = await fixture();
    const read = h.deps.download;
    h.deps.download = vi.fn(async (b, p) =>
      p.endsWith(".vtt")
        ? new TextEncoder().encode("WEBVTT\n\nwrong")
        : read(b, p),
    );
    await expect(
      importPreparedGuidedTourNarration("tour", "owner", h.deps),
    ).rejects.toThrow("WebVTT");
    expect(h.deps.register).not.toHaveBeenCalled();
  });
});
