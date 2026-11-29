import { client } from "./client";
import { parseGuidedTourDraftExport } from "./guided-tour-draft";
import type { TourLanguage } from "./narrated-tour";
import type { GuidedTourServerDocument } from "./guided-tour-readiness";
import type { GuidedTourVariant } from "./guided-tour-media";
import type { PublishedGuidedTourManifest } from "./published-guided-tour";
import {
  isTourPointOfInterest,
  type TourPointOfInterest,
} from "./guided-tour-locations";
export type { GuidedTourServerDocument } from "./guided-tour-readiness";

/** Contract derived from the additive guided-tour synchronization migration. */
export type GuidedTourSummary = {
  id: string;
  title: string;
  description?: string;
  is_default: boolean;
  updated_at?: string;
  draft_revision?: number;
  published_version_id?: string | null;
  stop_count?: number;
  ready_stop_count?: number;
  script_languages?: TourLanguage[];
  archived?: boolean;
};
export type GuidedTourSnapshot = {
  tour_id: string | null;
  revision: number;
  updated_at: string | null;
  updated_by: string | null;
  document: GuidedTourServerDocument | null;
  published_version_id: string | null;
  checksum?: string | null;
  tours: GuidedTourSummary[];
  poi_library?: Record<string, TourPointOfInterest>;
};
export type GuidedTourMutation = {
  status: "saved" | "conflict";
  request_id: string;
  replayed: boolean;
  snapshot: GuidedTourSnapshot;
};
export type GuidedTourPublicationBlocker = {
  stop_id?: string;
  language?: TourLanguage;
  voice?: "female" | "male";
  code: string;
  message: string;
};
export type GuidedTourValidation = {
  revision: number;
  ready: boolean;
  blockers: GuidedTourPublicationBlocker[];
  validated_variant_count?: number;
  [key: string]: unknown;
};
export type GuidedTourPublishedVersion = {
  id: string;
  version_id: string;
  version_number: number;
  source_revision: number;
  published_at: string;
  variants: GuidedTourVariant[];
  revoked_at: string | null;
  revoked_reason: string | null;
  status: "published" | "revoked";
  is_current: boolean;
};
export type GuidedTourPublicationResult = {
  status: "published" | "rolled_back" | "blocked" | "conflict";
  revision?: number;
  version_id?: string;
  version_number?: number;
  manifest?: PublishedGuidedTourManifest;
  blockers?: GuidedTourPublicationBlocker[];
};
type PublicationArgs = {
  p_tour_id: string;
  p_expected_revision: number;
  p_variants?: GuidedTourVariant[] | null;
  p_phased?: boolean;
};
type ScopeArgs = { p_scan_id: string; p_model_id: string; p_tour_id?: string };
type SaveArgs = {
  p_tour_id: string;
  p_expected_revision: number;
  p_document: GuidedTourServerDocument;
  p_request_id: string;
};
export type GuidedTourRpcContract = {
  guided_tour_get_draft: { Args: ScopeArgs; Returns: GuidedTourSnapshot };
  guided_tour_create: {
    Args: Omit<ScopeArgs, "p_tour_id"> & {
      p_title: string;
      p_request_id: string;
      p_description?: string;
    };
    Returns: GuidedTourSnapshot;
  };
  guided_tour_save_draft: { Args: SaveArgs; Returns: GuidedTourMutation };
  guided_tour_import_draft: {
    Args: SaveArgs & {
      p_source_export: string;
      p_expected_active: number;
      p_expected_deleted: number;
    };
    Returns: GuidedTourMutation;
  };
  guided_tour_validate: {
    Args: PublicationArgs;
    Returns: GuidedTourValidation;
  };
  guided_tour_publish: {
    Args: PublicationArgs;
    Returns: GuidedTourPublicationResult;
  };
  guided_tour_history: {
    Args: { p_tour_id: string };
    Returns: GuidedTourPublishedVersion[];
  };
  guided_tour_unpublish: {
    Args: { p_tour_id: string; p_expected_revision: number };
    Returns: {
      status: "unpublished" | "conflict";
      revision?: number;
      previous_version_id?: string | null;
    };
  };
  guided_tour_rollback: {
    Args: {
      p_tour_id: string;
      p_version_id: string;
      p_expected_revision: number;
    };
    Returns: GuidedTourPublicationResult;
  };
  guided_tour_published: {
    Args: {
      p_scan_id: string;
      p_model_id: string;
      p_version_id?: string | null;
      p_tour_id?: string | null;
    };
    Returns: PublishedGuidedTourManifest | null;
  };
  guided_tour_public_list: {
    Args: { p_scan_id: string; p_model_id: string };
    Returns: {
      tourId: string;
      title: string;
      description: string;
      versionId: string;
      stopCount: number;
    }[];
  };
  guided_tour_revoke_version: {
    Args: { p_tour_id: string; p_version_id: string; p_reason: string };
    Returns: { status: "revoked"; version_id: string };
  };
  guided_tour_public_status: {
    Args: { p_version_id: string };
    Returns: { available: boolean };
  };
  guided_tour_save_poi: {
    Args: {
      p_scan_id: string;
      p_model_id: string;
      p_poi_id: string;
      p_payload: TourPointOfInterest;
      p_expected_revision: number;
    };
    Returns: {
      status: "saved" | "conflict";
      revision: number;
      payload: TourPointOfInterest | null;
    };
  };
};
export type GuidedTourRpcTransport = (
  name: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: unknown }>;

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function canonicalTourJson(value: unknown): string {
  if (Array.isArray(value))
    return `[${value.map((item) => canonicalTourJson(item ?? null)).join(",")}]`;
  if (object(value))
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalTourJson(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export function parseGuidedTourServerDocument(
  value: unknown,
  scanId: string,
  modelId: string,
): GuidedTourServerDocument {
  if (
    !object(value) ||
    value.format !== "connectlabs-guided-tour-server-draft" ||
    value.version !== 1 ||
    !Array.isArray(value.resolved_stops) ||
    value.resolved_stops.some(
      (stop) =>
        !object(stop) ||
        typeof stop.id !== "string" ||
        stop.scanId !== scanId ||
        stop.modelId !== modelId,
    )
  )
    throw new Error(
      "The server tour document is invalid or belongs to another scan.",
    );
  parseGuidedTourDraftExport(
    JSON.stringify({
      format: "connectlabs-guided-tour-draft",
      version: 1,
      scanId,
      modelId,
      draft: value.draft,
    }),
    scanId,
    modelId,
  );
  return value as GuidedTourServerDocument;
}

export function parseGuidedTourSnapshot(
  value: unknown,
  scanId: string,
  modelId: string,
): GuidedTourSnapshot {
  if (
    !object(value) ||
    !(value.tour_id === null || typeof value.tour_id === "string") ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 0 ||
    !(value.document === null || object(value.document)) ||
    (value.document !== null && (!value.tour_id || Number(value.revision) < 1))
  )
    throw new Error("The server did not return a valid tour revision.");
  if (value.document !== null)
    parseGuidedTourServerDocument(value.document, scanId, modelId);
  if (
    value.tours !== undefined &&
    (!Array.isArray(value.tours) ||
      value.tours.some(
        (tour) =>
          !object(tour) ||
          typeof tour.id !== "string" ||
          typeof tour.title !== "string" ||
          typeof tour.is_default !== "boolean",
      ))
  )
    throw new Error("The server tour list is invalid.");
  if (
    value.poi_library !== undefined &&
    (!object(value.poi_library) ||
      Object.entries(value.poi_library).some(
        ([id, poi]) =>
          !isTourPointOfInterest(poi) ||
          poi.id !== id ||
          poi.scanId !== scanId ||
          poi.modelId !== modelId,
      ))
  )
    throw new Error(
      "The shared Point of Interest library is invalid or belongs to another scan.",
    );
  return { tours: [], ...value } as unknown as GuidedTourSnapshot;
}

export function createGuidedTourRpc(transport?: GuidedTourRpcTransport) {
  const send: GuidedTourRpcTransport =
    transport ?? ((name, args) => client().rpc(name, args));
  return {
    async call<Name extends keyof GuidedTourRpcContract>(
      name: Name,
      args: GuidedTourRpcContract[Name]["Args"],
    ): Promise<GuidedTourRpcContract[Name]["Returns"]> {
      const { data, error } = await send(name, args);
      if (error) throw error;
      return data as GuidedTourRpcContract[Name]["Returns"];
    },
  };
}
export type GuidedTourRpc = ReturnType<typeof createGuidedTourRpc>;

export async function guidedTourSha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("");
}
