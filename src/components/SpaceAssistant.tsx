import { t, useTranslation } from "../i18n";
import { useEffect, useRef, useState } from "react";
import {
  Bot,
  ChevronDown,
  MapPin,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  askSpaceAssistant,
  type AssistantHistoryMessage,
  type AssistantMode,
  type AssistantReply,
  type AssistantRoom,
} from "../lib/space-assistant";
import BrandLogo from "./BrandLogo";
import { occupancyStatusLabel } from "../lib/occupancy";
import { spaceTypeLabel } from "../lib/data";

type ChatMessage = AssistantHistoryMessage & {
  id: string;
  rooms?: AssistantRoom[];
  checkedAt?: string;
  error?: boolean;
};

const suggestions = [
  "Show occupancy summary",
  "Find available spaces",
  "Show available labs",
  "Explore the floor",
  "Find a room",
];

const welcome: ChatMessage = {
  id: "welcome",
  role: "assistant",
  content:
    "Welcome to ConnectLabs. I can check current space availability and help you navigate the workspace.",
};

function statusClass(status: AssistantRoom["status"]) {
  return `assistant-status assistant-status-${status.toLowerCase()}`;
}

export default function SpaceAssistant({
  mode,
  buildingId,
  floorId,
  scanId,
  onViewRoom,
}: {
  mode: AssistantMode;
  buildingId: string;
  floorId: string;
  scanId?: string;
  onViewRoom: (roomId: string) => void;
}) {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([welcome]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastQuestion, setLastQuestion] = useState("");
  const controller = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [messages, busy, minimized]);
  useEffect(() => {
    window.dispatchEvent(new Event("connectlabs:assistant-layout"));
  }, [open, minimized, messages.length, busy]);
  useEffect(() => () => controller.current?.abort(), []);

  async function submit(question: string) {
    const content = question.trim().slice(0, 500);
    if (!content || busy) return;
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content,
    };
    const history = [...messages, userMessage]
      .filter((message) => !message.error)
      .slice(-10)
      .map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, userMessage]);
    setInput("");
    setBusy(true);
    setLastQuestion(content);
    controller.current?.abort();
    controller.current = new AbortController();
    try {
      const reply: AssistantReply = await askSpaceAssistant(
        { mode, buildingId, floorId, scanId, messages: history },
        controller.current.signal,
      );
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: reply.answer,
          rooms: reply.rooms,
          checkedAt: reply.checkedAt,
        },
      ]);
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content:
            error instanceof Error
              ? error.message
              : "The assistant could not answer right now.",
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <button
        className="assistant-launcher"
        onClick={() => setOpen(true)}
        aria-label={t("Ask ConnectLabs")}
      >
        <span className="assistant-launcher-icon" aria-hidden="true">
          <Sparkles size={17} strokeWidth={2} />
        </span>
        <span className="assistant-launcher-label">{t("Ask ConnectLabs")}</span>
      </button>
    );

  return (
    <section
      className="space-assistant"
      data-minimized={minimized}
      aria-label={t("ConnectLabs Assistant")}
      role="dialog"
      aria-modal="false"
    >
      <header>
        <div>
          <span className="assistant-mark">
            <Bot size={18} />
          </span>
          <span>
            <span className="assistant-brand">
              <BrandLogo />
              <small>{t("Space Assistant")}</small>
            </span>
            <small>
              {mode === "admin" ? t("Private admin mode") : t("Visitor mode")}
            </small>
          </span>
        </div>
        <div className="actions">
          <button
            className="icon-button"
            aria-label={
              minimized ? t("Restore assistant") : t("Minimize assistant")
            }
            onClick={() => setMinimized((value) => !value)}
          >
            <ChevronDown size={18} />
          </button>
          <button
            className="icon-button"
            aria-label={t("Close assistant")}
            onClick={() => {
              controller.current?.abort();
              setOpen(false);
            }}
          >
            <X size={18} />
          </button>
        </div>
      </header>
      {!minimized && (
        <>
          <div className="assistant-log" ref={log} aria-live="polite">
            {messages.map((message) => (
              <article
                className={`assistant-message ${message.role}${message.error ? " error" : ""}`}
                key={message.id}
              >
                <p>
                  {message.role === "assistant"
                    ? t(message.content)
                    : message.content}
                </p>
                {message.checkedAt && (
                  <small>
                    {t("Checked")}{" "}
                    {new Date(message.checkedAt).toLocaleTimeString(
                      i18n.language,
                      {
                        hour: "2-digit",
                        minute: "2-digit",
                      },
                    )}
                  </small>
                )}
                {message.rooms?.map((room) => (
                  <div className="assistant-room-card" key={room.id}>
                    <div>
                      <strong>{room.roomNumber}</strong>
                      <span>{t(spaceTypeLabel(room.type))}</span>
                    </div>
                    <span className={statusClass(room.status)}>
                      {t(occupancyStatusLabel(room.status))}
                    </span>
                    {room.area !== null && (
                      <small>
                        {room.area.toLocaleString(i18n.language)}
                        {t("SF")}
                      </small>
                    )}
                    {room.description && <p>{t(room.description)}</p>}
                    {room.company && <small>{room.company}</small>}
                    <button
                      className="button secondary small"
                      aria-label={
                        room.hasViewpoint
                          ? t("View space")
                          : t("No saved viewpoint")
                      }
                      disabled={!room.hasViewpoint}
                      onClick={() => {
                        onViewRoom(room.id);
                        setMinimized(true);
                      }}
                    >
                      <MapPin size={15} />
                      {room.hasViewpoint
                        ? t("View Space")
                        : t("No Saved Viewpoint")}
                    </button>
                  </div>
                ))}
                {message.error && message.content && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => void submit(lastQuestion)}
                  >
                    <RotateCcw size={14} />
                    {t("Retry")}
                  </button>
                )}
              </article>
            ))}
            {messages.length === 1 && (
              <div className="assistant-suggestions">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => void submit(t(suggestion))}
                  >
                    {t(suggestion)}
                  </button>
                ))}
              </div>
            )}
            {busy && (
              <p className="assistant-typing" role="status">
                <i /> <i /> <i />
                {t("Checking current spaces…")}
              </p>
            )}
          </div>
          <form
            className="assistant-compose"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(input);
            }}
          >
            <label className="sr-only" htmlFor="connectlabs-assistant-input">
              {t("Ask ConnectLabs")}
            </label>
            <input
              id="connectlabs-assistant-input"
              value={input}
              maxLength={500}
              placeholder={t("Ask about spaces or navigation…")}
              onChange={(event) => setInput(event.target.value)}
              disabled={busy}
            />
            <button
              className="icon-button"
              aria-label={t("Send question")}
              disabled={busy || !input.trim()}
            >
              <Send size={18} />
            </button>
          </form>
          <footer>
            <button
              className="text-button"
              onClick={() => {
                controller.current?.abort();
                setMessages([welcome]);
                setBusy(false);
              }}
            >
              <Trash2 size={14} />
              {t("Clear conversation")}
            </button>
            <small>
              {t("Availability is informational, not a booking promise.")}
            </small>
          </footer>
        </>
      )}
    </section>
  );
}
