import { submitExternalDemand } from "@/lib/intake";
import { intakePost } from "@/lib/intake-api";

export const POST = intakePost("ticket/create", (body) =>
  submitExternalDemand({
    ...body,
    module: "",
    source: "手动创建",
    submitter: typeof body.submitter === "string" && body.submitter.trim() ? body.submitter : "产品经理",
  })
);
