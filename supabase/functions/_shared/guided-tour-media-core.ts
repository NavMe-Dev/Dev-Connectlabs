export type VerifiedAudio = {
  durationMs: number;
  mimeType: "audio/wav" | "audio/mpeg";
  byteLength: number;
};

/** Decode and inspect supported uncompressed WAV frames; metadata alone is insufficient. */
export function verifyWavAudio(bytes: Uint8Array): VerifiedAudio {
  const fail = () => {
    throw new Error(
      "Upload a complete, playable PCM or IEEE-float WAV recording (maximum 30 MB).",
    );
  };
  if (bytes.length < 44 || bytes.length > 30_000_000) return fail();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const label = (offset: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (
    label(0) !== "RIFF" ||
    label(8) !== "WAVE" ||
    view.getUint32(4, true) + 8 !== bytes.length
  )
    return fail();
  let format = 0,
    channels = 0,
    sampleRate = 0,
    byteRate = 0,
    align = 0,
    bits = 0,
    dataOffset = 0,
    dataLength = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + size > bytes.length) return fail();
    if (label(offset) === "fmt ") {
      if (size < 16) return fail();
      format = view.getUint16(start, true);
      channels = view.getUint16(start + 2, true);
      sampleRate = view.getUint32(start + 4, true);
      byteRate = view.getUint32(start + 8, true);
      align = view.getUint16(start + 12, true);
      bits = view.getUint16(start + 14, true);
    }
    if (label(offset) === "data") {
      if (dataLength) return fail();
      dataOffset = start;
      dataLength = size;
    }
    offset = start + size + (size % 2);
  }
  if (
    ![1, 3].includes(format) ||
    ![1, 2].includes(channels) ||
    sampleRate < 8000 ||
    sampleRate > 192000 ||
    ![8, 16, 24, 32].includes(bits) ||
    (format === 3 && bits !== 32) ||
    align !== (channels * bits) / 8 ||
    byteRate !== sampleRate * align ||
    !dataLength ||
    dataLength % align
  )
    return fail();
  let audible = false;
  for (
    let offset = dataOffset;
    offset < dataOffset + dataLength;
    offset += bits / 8
  ) {
    if (format === 3) {
      const sample = view.getFloat32(offset, true);
      if (!Number.isFinite(sample) || Math.abs(sample) > 1.01) return fail();
      if (Math.abs(sample) > 0.00001) audible = true;
    } else if (bits === 8) {
      if (bytes[offset] !== 128) audible = true;
    } else if (
      bytes.subarray(offset, offset + bits / 8).some((value) => value !== 0)
    )
      audible = true;
  }
  if (!audible) return fail();
  const durationMs = Math.round((dataLength / byteRate) * 1000);
  if (durationMs < 100 || durationMs > 30 * 60 * 1000) return fail();
  return { durationMs, mimeType: "audio/wav", byteLength: bytes.length };
}

/**
 * Inspect complete MPEG Layer III frames, rather than trusting an extension or
 * client duration. This is a structural verifier, not an acoustic quality test;
 * an owner still has to listen before approving a generated recording.
 * Metadata is excluded from the returned stream so joining sentence recordings
 * cannot leave an ID3/Xing duration for only the first sentence in the file.
 */
export function mp3AudioFrames(bytes: Uint8Array): {
  audio: Uint8Array;
  durationMs: number;
  sampleRate: number;
  channels: number;
  samples: number;
} {
  const fail = (): never => {
    throw new Error(
      "A complete MPEG Layer III MP3 recording is required (maximum 30 MB).",
    );
  };
  if (bytes.length < 24 || bytes.length > 30_000_000) return fail();
  const label = (offset: number, size: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + size));
  let offset = 0;
  if (label(0, 3) === "ID3") {
    if (
      bytes.length < 10 ||
      ![2, 3, 4].includes(bytes[3]) ||
      bytes.subarray(6, 10).some((value) => value > 127)
    )
      return fail();
    const size = bytes
      .subarray(6, 10)
      .reduce((sum, value) => sum * 128 + value, 0);
    offset = 10 + size + (bytes[3] === 4 && bytes[5] & 16 ? 10 : 0);
    if (offset >= bytes.length) return fail();
  }
  let sampleRate = 0,
    channels = 0,
    version = -1,
    samples = 0;
  const frames: Uint8Array[] = [];
  let total = 0;
  for (; offset < bytes.length;) {
    if (bytes.length - offset === 128 && label(offset, 3) === "TAG") break;
    if (
      offset + 4 > bytes.length ||
      bytes[offset] !== 255 ||
      (bytes[offset + 1] & 224) !== 224
    )
      return fail();
    const currentVersion = (bytes[offset + 1] >> 3) & 3;
    const layer = (bytes[offset + 1] >> 1) & 3;
    const bitrateIndex = bytes[offset + 2] >> 4;
    const rateIndex = (bytes[offset + 2] >> 2) & 3;
    if (
      currentVersion === 1 ||
      layer !== 1 ||
      bitrateIndex === 0 ||
      bitrateIndex === 15 ||
      rateIndex === 3
    )
      return fail();
    const rate =
      [44100, 48000, 32000][rateIndex] /
      (currentVersion === 3 ? 1 : currentVersion === 2 ? 2 : 4);
    const currentChannels = bytes[offset + 3] >> 6 === 3 ? 1 : 2;
    if (
      version !== -1 &&
      (version !== currentVersion ||
        sampleRate !== rate ||
        channels !== currentChannels)
    )
      return fail();
    version = currentVersion;
    sampleRate = rate;
    channels = currentChannels;
    const bitrate = (
      version === 3
        ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
        : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
    )[bitrateIndex];
    const size =
      Math.floor(((version === 3 ? 144000 : 72000) * bitrate) / rate) +
      ((bytes[offset + 2] >> 1) & 1);
    if (size < 24 || offset + size > bytes.length) return fail();
    const crc = bytes[offset + 1] & 1 ? 0 : 2;
    const sideInfo =
      version === 3 ? (channels === 1 ? 17 : 32) : channels === 1 ? 9 : 17;
    const marker = label(offset + 4 + crc + sideInfo, 4);
    const metadata =
      !frames.length &&
      (["Xing", "Info"].includes(marker) || label(offset + 36, 4) === "VBRI");
    if (!metadata) {
      // Every independent segment must start without a bit reservoir dependency.
      if (!frames.length) {
        const start = offset + 4 + crc;
        const reservoir =
          version === 3
            ? (bytes[start] << 1) | (bytes[start + 1] >> 7)
            : bytes[start];
        if (reservoir !== 0) return fail();
      }
      frames.push(bytes.subarray(offset, offset + size));
      total += size;
      samples += version === 3 ? 1152 : 576;
    }
    offset += size;
  }
  const durationMs = Math.round((samples / sampleRate) * 1000);
  if (frames.length < 2 || durationMs < 100 || durationMs > 30 * 60 * 1000)
    return fail();
  const audio = new Uint8Array(total);
  let at = 0;
  for (const frame of frames) {
    audio.set(frame, at);
    at += frame.length;
  }
  return { audio, durationMs, sampleRate, channels, samples };
}

export function verifyMp3Audio(bytes: Uint8Array): VerifiedAudio {
  const result = mp3AudioFrames(bytes);
  return {
    durationMs: result.durationMs,
    mimeType: "audio/mpeg",
    byteLength: bytes.length,
  };
}

export function verifyAudio(
  bytes: Uint8Array,
  mimeType: string,
): VerifiedAudio {
  if (mimeType === "audio/mpeg") return verifyMp3Audio(bytes);
  if (["audio/wav", "audio/x-wav", "audio/wave"].includes(mimeType))
    return verifyWavAudio(bytes);
  throw new Error("Only verified WAV or MP3 recordings are supported.");
}

export function verifyTimedCaptions(
  value: unknown,
  durationMs: number,
): boolean {
  if (!Array.isArray(value) || !value.length || value.length > 5000)
    return false;
  return value.every(
    (caption, index) =>
      caption &&
      typeof caption.text === "string" &&
      caption.text.trim() &&
      Number.isFinite(caption.startMs) &&
      Number.isFinite(caption.endMs) &&
      caption.startMs >= 0 &&
      caption.endMs > caption.startMs &&
      caption.endMs <= durationMs &&
      (!index || caption.startMs >= value[index - 1].endMs),
  );
}

export async function audioSha256(bytes: Uint8Array): Promise<string> {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", bytes as BufferSource),
    ),
  ]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}
