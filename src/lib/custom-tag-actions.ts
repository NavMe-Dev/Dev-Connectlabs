import type { MpSdk } from "@matterport/sdk";

export async function configureCustomTag(sdk: Pick<MpSdk, "Tag">, id: string) {
  if (!sdk.Tag.allowAction || !sdk.Tag.data)
    throw new Error(
      "Custom popup control is unavailable in this SDK. Use the space list.",
    );
  // Tag.add may resolve before the player has registered the new ID for actions.
  await new Promise<void>((resolve, reject) => {
    let done = false;
    let sub: { cancel: () => void } | undefined;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub?.cancel();
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(
      () => finish(new Error("The custom tag did not register in time.")),
      10000,
    );
    try {
      sub = sdk.Tag.data.subscribe({
        onAdded: (_, tag) => {
          if (tag.id === id) finish();
        },
        onCollectionUpdated: (collection) => {
          if (Object.values(collection).some((tag) => tag.id === id)) finish();
        },
      });
      if (done) sub.cancel();
    } catch (error) {
      finish(error instanceof Error ? error : new Error(String(error)));
    }
  });
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await sdk.Tag.allowAction(id, {
        opening: false,
        navigating: false,
        docking: false,
        sharing: false,
      });
      return;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (attempt === 3 || !text.includes("does not map to a valid tag"))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt));
    }
  }
}
