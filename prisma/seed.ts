import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const prisma = new PrismaClient();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("Seeding Vikey Video Studio database...");

  // ---- AI models + pricing, sourced from config/models.json -------------
  const modelsConfigRaw = readFileSync(path.resolve(__dirname, "../config/models.json"), "utf-8");
  const modelsConfig = JSON.parse(modelsConfigRaw);

  for (const m of modelsConfig.models) {
    const aiModel = await prisma.aiModel.upsert({
      where: { provider_modelName: { provider: m.provider, modelName: m.model } },
      update: { tier: m.tier, capabilities: m.capabilities, active: true },
      create: {
        provider: m.provider,
        modelName: m.model,
        tier: m.tier,
        capabilities: m.capabilities,
        active: true,
      },
    });

    await prisma.modelPricingHistory.create({
      data: {
        aiModelId: aiModel.id,
        inputPricePerMTok: m.inputPricePerMTok,
        outputPricePerMTok: m.outputPricePerMTok,
      },
    });
  }

  // ---- Workflow version ---------------------------------------------------
  const workflowsConfigRaw = readFileSync(path.resolve(__dirname, "../config/workflows.json"), "utf-8");
  const workflowsConfig = JSON.parse(workflowsConfigRaw);

  for (const [name, def] of Object.entries<any>(workflowsConfig.workflows)) {
    await prisma.workflowVersion.upsert({
      where: { name_version: { name, version: def.version } },
      update: { definition: def, active: true },
      create: { name, version: def.version, definition: def, active: true },
    });
  }

  // ---- Prompt versions ------------------------------------------------
  const agents = ["planner", "research", "script", "production", "review", "repair"];
  for (const agentName of agents) {
    const templatePath = path.resolve(__dirname, `../config/prompts/${agentName}.v1.txt`);
    const template = readFileSync(templatePath, "utf-8");
    await prisma.promptVersion.upsert({
      where: { agentName_version: { agentName, version: "v1" } },
      update: { template, schemaVersion: "1.0", active: true },
      create: { agentName, version: "v1", template, schemaVersion: "1.0", active: true },
    });
  }

  // ---- Human review sampling policy --------------------------------------
  const existingSampling = await prisma.humanReviewSampling.findFirst({
    where: { workflowName: workflowsConfig.defaultWorkflow },
  });
  if (!existingSampling) {
    await prisma.humanReviewSampling.create({
      data: {
        workflowName: workflowsConfig.defaultWorkflow,
        samplingRate: 0.1, // audit 10% of auto-approved videos
        active: true,
      },
    });
  }

  // ---- Demo user ----------------------------------------------------------
  await prisma.user.upsert({
    where: { email: "demo@vikey.studio" },
    update: {},
    create: { email: "demo@vikey.studio", name: "Vikey Demo User" },
  });

  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
