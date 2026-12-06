// One place to change every agent's model. Ids are Vercel AI Gateway strings
// (<provider>/<model>), so routing, credentials, and fallbacks stay on the
// gateway and no provider SDK is wired in. Each agent.ts reads its entry
// here (model: MODELS.<agent>) instead of hardcoding a string.
export const MODELS = {
  analyst: "openai/gpt-6.1-terra-fast",
  classifier: "openai/gpt-6.1-terra-fast",
  decision: "openai/gpt-6-luna-decisions",
  implementer: "google/gemini-4-neon",
  orchestrator: "anthropic/claude-opus-5.5-fast",
  researcher: "anthropic/claude-opus-5.5",
  reviewer: "openai/gpt-6.1-sol-fast",
  summary: "google/gemini-3.8-flash",
} as const;

export type FactoryModel = keyof typeof MODELS;
export type FactoryAgent = Exclude<FactoryModel, "decision" | "summary">;
