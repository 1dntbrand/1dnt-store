import { requireSetting } from "./setting-error";

// DATABASE_URL goes through the Neon pooler (runtime);
// DATABASE_URL_UNPOOLED is a direct connection (migrations).
export const databaseUrl = (
  variable: "DATABASE_URL" | "DATABASE_URL_UNPOOLED",
): string => {
  const url = new URL(requireSetting(variable));
  // pg 8 already treats sslmode=require as verify-full. Pin it so the
  // libpq semantics coming in pg 9 do not quietly weaken the check.
  url.searchParams.set("sslmode", "verify-full");
  return url.toString();
};
