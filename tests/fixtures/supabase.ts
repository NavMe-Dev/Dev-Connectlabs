import { loadEnv } from "vite";

const { VITE_SUPABASE_URL: supabaseUrl } = loadEnv(
  "development",
  process.cwd(),
  "VITE_SUPABASE_URL",
);

if (!supabaseUrl)
  throw new Error(
    "VITE_SUPABASE_URL is required for authenticated UI fixtures.",
  );

export const supabaseAuthStorageKey = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
