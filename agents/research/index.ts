import { runAgent } from "../../core/orchestrator/run-agent.js";
import { ResearchOutputSchema, ResearchOutput } from "../../core/validator/schemas.js";

export interface ResearchInput {
  videoJobId: string;
  topic: string;
  contentGoal: string;
  /* Audiens opsional (kolom top-level job). Kosong -> blok {{#audience}}
     di prompt v2 hilang total (prompt sama seperti v1). */
  audience?: string;
}

/** Research Agent: produces content angle, hooks, and key points.
 * v2: audiens opsional memengaruhi angle/hooks/keyPoints. */
export async function runResearchAgent(input: ResearchInput): Promise<ResearchOutput> {
  const { output } = await runAgent<ResearchOutput>({
    videoJobId: input.videoJobId,
    agentName: "research",
    promptVersion: "v2",
    input: {
      topic: input.topic,
      contentGoal: input.contentGoal,
      ...(input.audience ? { audience: input.audience } : {}),
    },
    schema: ResearchOutputSchema,
  });
  return output;
}
