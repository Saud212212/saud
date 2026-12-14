import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { answerQuestion } from "@autocomply/ai";
import type { AppContext } from "../app.js";

/**
 * AI brain: grounded Arabic assistant and the insights feed (anomalies, predictions, savings).
 * العقل الذكي: مساعد عربي مؤسس على المصادر، وتغذية بالأخطاء والتنبؤات وفرص التوفير.
 */
export const aiRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const use = [ctx.requires("ai:use"), ctx.entitled("ai_assistant")];

  app.post("/chat", { preHandler: use, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req) => {
    const b = z.object({
      question: z.string().trim().min(2).max(1_000),
      history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(2_000) })).max(10).default([]),
    }).strict().parse(req.body);
    const tid = req.auth!.tenantId;
    const facts = await ctx.insights.facts(tid, ctx.now());
    return answerQuestion(b.question, { lines: facts }, ctx.chatModel ?? null, b.history);
  });

  app.get("/insights", { preHandler: use }, async (req) => ctx.insights.insights(req.auth!.tenantId, ctx.now()));
};
