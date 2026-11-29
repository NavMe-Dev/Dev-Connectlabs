import { mkdir, readFile, writeFile, stat, rename } from "node:fs/promises";
import { resolve, dirname, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function storageFile(root, bucket, path) {
  if (
    !["guided-tour-drafts", "guided-tour-published"].includes(bucket) ||
    !path ||
    path.split("/").some((part) => !part || part === "." || part === "..") ||
    path.includes("\\")
  )
    throw new Error("Invalid narration storage path.");
  const base = resolve(root, bucket),
    file = resolve(base, path);
  if (!file.startsWith(base + sep))
    throw new Error("Invalid narration storage path.");
  return file;
}
/** Local Storage transport with real bytes and the existing storage metadata
 * schema. It is not the hosted Supabase Storage service. */
export function createDiskNarrationStorage({ root, db }) {
  return {
    async upload(bucket, path, bytes, mime) {
      const file = storageFile(root, bucket, path),
        checksum = sha(bytes);
      const config = (
        await db.query(
          "select allowed_mime_types,file_size_limit from storage.buckets where id=$1",
          [bucket],
        )
      ).rows[0];
      if (!config || !config.allowed_mime_types.includes(mime))
        throw new Error(
          `Existing ${bucket} bucket must allow ${mime} before generation.`,
        );
      if (bytes.length > Number(config.file_size_limit))
        throw new Error("Generated asset exceeds existing bucket limit.");
      await mkdir(dirname(file), { recursive: true });
      try {
        const prior = await readFile(file);
        if (sha(prior) !== checksum)
          throw new Error("Immutable stored narration checksum differs.");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const temporary = file + "." + randomUUID() + ".tmp";
        await writeFile(temporary, bytes, { flag: "wx" });
        await rename(temporary, file);
      }
      const metadata = JSON.stringify({
        mimetype: mime,
        size: bytes.length,
        sha256: checksum,
      });
      await db.query(
        `insert into storage.objects(bucket_id,name,metadata)
        select $1,$2,$3::jsonb where not exists(select 1 from storage.objects where bucket_id=$1 and name=$2)`,
        [bucket, path, metadata],
      );
      if ((await stat(file)).size !== bytes.length)
        throw new Error("Narration upload verification failed.");
    },
    async read(bucket, path) {
      return readFile(storageFile(root, bucket, path));
    },
  };
}

/** Production-capable upload path, only used after explicit remote approval.
 * Bucket MIME configuration is checked; it is never changed automatically. */
export function createSupabaseNarrationStorage(admin) {
  let checked = false;
  return {
    async upload(bucket, path, bytes, mime) {
      if (!checked) {
        const { data, error } =
          await admin.storage.getBucket("guided-tour-drafts");
        if (error || !data.allowed_mime_types?.includes("text/vtt"))
          throw new Error(
            "Approve text/vtt in the existing draft bucket configuration before remote generation.",
          );
        checked = true;
      }
      const existing = await admin.storage.from(bucket).download(path);
      if (!existing.error && existing.data) {
        if (
          sha(new Uint8Array(await existing.data.arrayBuffer())) !== sha(bytes)
        )
          throw new Error("Immutable narration object differs.");
        return;
      }
      const result = await admin.storage
        .from(bucket)
        .upload(path, bytes, {
          contentType: mime,
          cacheControl: "3600",
          upsert: false,
        });
      if (result.error) throw new Error("Narration Storage upload failed.");
      const stored = await admin.storage.from(bucket).download(path);
      if (
        stored.error ||
        !stored.data ||
        sha(new Uint8Array(await stored.data.arrayBuffer())) !== sha(bytes)
      )
        throw new Error("Narration Storage verification failed.");
    },
  };
}
