const configuredPublicUrl = String(
  import.meta.env.VITE_PUBLIC_EXPERIENCE_URL || "",
).trim();

export function publicExperienceUrl() {
  const fallback = new URL("/experience", window.location.origin).href;
  if (!configuredPublicUrl) return fallback;
  try {
    const configured = new URL(configuredPublicUrl);
    if (
      configured.protocol !== "https:" &&
      configured.hostname !== "localhost" &&
      configured.hostname !== "127.0.0.1"
    )
      return fallback;
    return new URL("/experience", configured).href;
  } catch {
    return fallback;
  }
}
