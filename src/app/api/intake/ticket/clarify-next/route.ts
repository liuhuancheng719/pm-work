import { runIntakeClarifyNext } from "@/lib/intake";
import { intakePost } from "@/lib/intake-api";

export const POST = intakePost("ticket/clarify-next", runIntakeClarifyNext);
