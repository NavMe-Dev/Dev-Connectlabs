import { CompactSpaceRow } from "./CompactSpaceRow";
import type { Row } from "../lib/types";
import { t, useTranslation } from "../i18n";
import { spaceTypeLabel } from "../lib/data";
import { spaceAreaLabel } from "../lib/space-area";
import {
  publishedOccupancyColors,
  publishedOccupancyStatus,
} from "../lib/occupancy";
import { sharedDeskCounts } from "../lib/shared-desks";

export function PublicSpaceSummary({
  space,
  desks = [],
}: {
  space: Row;
  desks?: Row[];
}) {
  useTranslation();
  const status = publishedOccupancyStatus(space.published_status);
  const roomDesks = desks.filter((d) => d.space_id === space.id);
  const counts = sharedDeskCounts(roomDesks);
  return (
    <>
      <CompactSpaceRow
        room={String(space.office_number || space.name || "")}
        company={
          space.published_company || space.inventory_member_label
            ? String(space.published_company || space.inventory_member_label)
            : undefined
        }
        area={spaceAreaLabel(space)}
        color={publishedOccupancyColors[status]}
        status={
          ["Available", "Occupied", "Reserved"].includes(status)
            ? status
            : undefined
        }
        alwaysShowStatus
        trailing={
          roomDesks.length ? (
            <span className="shared-space-badge">
              {counts.total} {t("desks")} · {counts.Available} {t("available")}{" "}
              · {counts.Occupied} {t("occupied")}
              {counts.Reserved > 0 && (
                <>
                  {" "}
                  · {counts.Reserved} {t("Reserved")}
                </>
              )}
              {counts.Unconfirmed > 0 && (
                <>
                  {" "}
                  · {counts.Unconfirmed} {t("Awaiting confirmation")}
                </>
              )}
            </span>
          ) : undefined
        }
      />
      {Boolean(space.type) && (
        <span className="discovery-amenity-type">
          {t(spaceTypeLabel(space.type))}
        </span>
      )}
    </>
  );
}
