import { updateIntakeTicket } from "@/lib/intake";
import { intakePost } from "@/lib/intake-api";

export const POST = intakePost("ticket/update", updateIntakeTicket);
