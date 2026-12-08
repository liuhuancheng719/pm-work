import { NextResponse } from "next/server";
import { readIntakePool } from "@/lib/intake";
import { withApiLogging } from "@/lib/logger";

export const GET = withApiLogging("intake/pool", async () =>
  NextResponse.json(await readIntakePool())
);
