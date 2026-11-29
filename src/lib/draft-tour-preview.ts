// Draft scripts and device voices must never become visible on the public
// experience through a query string alone. An authenticated admin can preview
// their device-local draft without publishing it.
export function draftTourPreviewEnabled(
  search: string,
  development: boolean,
  authorizedAdmin = false,
) {
  return (
    (development || authorizedAdmin) &&
    new URLSearchParams(search).get("guidedTourPreview") === "1"
  );
}
