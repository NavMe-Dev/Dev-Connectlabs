import type { Page } from "@playwright/test";

export async function openViewerTools(page: Page) {
  const launcher = page.getByRole("button", {
    name: "Open viewer tools",
    exact: true,
  });
  if (await launcher.isVisible()) await launcher.click();
}

export async function openSpaceDetailsIfCollapsed(page: Page, space: string) {
  const launcher = page.getByRole("button", {
    name: `${space} · Space details`,
    exact: true,
  });
  if (await launcher.isVisible()) await launcher.click();
}
