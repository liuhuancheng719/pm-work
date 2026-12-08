import { pushIntakeTicketToWorkbench } from "@/lib/intake";
import { intakePost } from "@/lib/intake-api";

export const POST = intakePost("ticket/push-to-workbench", pushIntakeTicketToWorkbench);
