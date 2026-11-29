import { client } from "./client";

export type AssistantMode = "public" | "admin";

export type AssistantRoom = {
  id: string;
  roomNumber: string;
  type: string;
  area: number | null;
  status: "Available" | "Occupied" | "Reserved";
  description: string;
  company: string;
  hasViewpoint: boolean;
};

export type AssistantReply = {
  answer: string;
  rooms: AssistantRoom[];
  checkedAt: string;
  canRetry?: boolean;
};

export type AssistantHistoryMessage = {
  role: "user" | "assistant";
  content: string;
};

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export async function askSpaceAssistant(
  request: {
    mode: AssistantMode;
    buildingId: string;
    floorId: string;
    scanId?: string;
    messages: AssistantHistoryMessage[];
  },
  signal?: AbortSignal,
): Promise<AssistantReply> {
  if (!url || !key) throw new Error("The assistant is not configured.");
  let authorization = key;
  if (request.mode === "admin") {
    const { data, error } = await client().auth.getSession();
    if (error || !data.session)
      throw new Error("Admin authorization is required.");
    authorization = data.session.access_token;
  }
  const response = await fetch(`${url}/functions/v1/space-assistant`, {
    method: "POST",
    signal,
    headers: {
      apikey: key,
      Authorization: `Bearer ${authorization}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const retryAfter = response.headers.get("Retry-After");
    throw new Error(
      response.status === 429
        ? `Too many questions. Try again in ${retryAfter || "60"} seconds.`
        : String(body.error || "The assistant could not answer right now."),
    );
  }
  return body as AssistantReply;
}
