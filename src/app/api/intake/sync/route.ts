import { syncFromHelpdesk } from "@/lib/intake";
import { intakePost } from "@/lib/intake-api";

export const POST = intakePost("sync", syncFromHelpdesk);
