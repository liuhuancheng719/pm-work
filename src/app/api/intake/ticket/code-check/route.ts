import { runIntakeCodeCheck } from "@/lib/intake";
import { intakePost } from "@/lib/intake-api";

export const POST = intakePost("ticket/code-check", body => runIntakeCodeCheck(body.id));
