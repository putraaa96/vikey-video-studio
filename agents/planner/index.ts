import { runAgent } from "../../core/orchestrator/run-agent.js";
import { PlannerOutputSchema, PlannerOutput } from "../../core/validator/schemas.js";

export interface PlannerInput {
  videoJobId: string;
  topic: string;
  audience?: string;
  durationTarget?: string;
}

/** Planner Agent: topic -> workflow selection + high level content goal.
 * v2: audiens menjadi opsional. Kalau kosong, blok {{#audience}} di prompt
 * hilang total, sehingga prompt persis seperti v1.
 */
export async function runPlannerAgent(input: PlannerInput): Promise<PlannerOutput> {
  const { output } = await runAgent<PlannerOutput>({
    videoJobId: input.videoJobId,
    agentName: "planner",
    promptVersion: "v2",
    input: {
      topic: input.topic,
      ...(input.audience ? { audience: input.audience } : {}),
      durationTarget: input.durationTarget ?? "auto",
    },
    schema: PlannerOutputSchema,
  });
  return output;
}
