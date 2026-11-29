export function isTourPreview(search = window.location.search) {
  return new URLSearchParams(search).get("tourPreview") !== "0";
}

export function tourStopDuration(
  description: string,
  pace: "relaxed" | "standard" = "standard",
) {
  const words = description.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(
    120_000,
    Math.max(pace === "relaxed" ? 36_000 : 18_000, words * 350 + 8_000),
  );
}

export function tourTime(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
