// The Mac worker and administration Edge API use the same queue implementation.
export {
  createLocalNarrationQueue,
  NARRATION_LANGUAGES,
} from "../../supabase/functions/_shared/guided-tour-local-queue.mjs";
