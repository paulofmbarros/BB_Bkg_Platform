import { initBotId } from "botid/client/core";

if (process.env.NEXT_PUBLIC_SUPABASE_URL?.startsWith("https://")) {
  initBotId({ protect: [{ path: "/api/booking", method: "POST" }] });
}
