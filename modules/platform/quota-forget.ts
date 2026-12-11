// A deleted or merged account's AI quota (modules/ai/quota.ts): its usage
// stays in the instance's totals without a person; its own rule goes. Out
// of the quota file so the account deletion (modules/platform/metrics.ts)
// does not import the whole quota. In platform, with the two usage tables
// (platform/db-schema/ai-quota-usage.ts, ai-quota-after-usage.ts), so the
// platform's metrics clean-up needs nothing of the AI module.
import { and, eq, sql } from "drizzle-orm";
import { orm } from "@/modules/platform/orm";
import { aiQuotaAfterUsageTable } from "@/modules/platform/db-schema/ai-quota-after-usage";
import { aiQuotaUsageTable } from "@/modules/platform/db-schema/ai-quota-usage";
import { aiModelRulesTable } from "@/modules/platform/db-schema/ai-model-rules";
import { aiQuotaRulesTable } from "@/modules/platform/db-schema/ai-quota-rules";

const usage = aiQuotaUsageTable;
const afterUsage = aiQuotaAfterUsageTable;
const quotaRulesT = aiQuotaRulesTable;
const excluded = (column: string) => sql.raw(`excluded."${column}"`);

// A deleted or merged account (modules/platform/metrics.ts forgetAiPerson): its usage
// stays in the instance's totals without a person; its own rule goes.
export async function forgetQuotaPerson(userId: string) {
  await orm
    .insert(usage)
    .select(
      orm
        .select({ day: usage.day, user_id: sql<string>`''`.as("user_id"), model: usage.model, kind: usage.kind, requests: usage.requests, tokens_in: usage.tokens_in, tokens_out: usage.tokens_out })
        .from(usage)
        .where(eq(usage.user_id, userId)),
    )
    .onConflictDoUpdate({
      target: [usage.day, usage.user_id, usage.model, usage.kind],
      set: {
        requests: sql`${usage.requests} + ${excluded("requests")}`,
        tokens_in: sql`${usage.tokens_in} + ${excluded("tokens_in")}`,
        tokens_out: sql`${usage.tokens_out} + ${excluded("tokens_out")}`,
      },
    });
  await orm.delete(usage).where(eq(usage.user_id, userId));
  await orm.delete(afterUsage).where(eq(afterUsage.user_id, userId));
  await orm.delete(quotaRulesT).where(and(eq(quotaRulesT.scope, "user"), eq(quotaRulesT.target, userId)));
  await orm.delete(aiModelRulesTable).where(and(eq(aiModelRulesTable.scope, "user"), eq(aiModelRulesTable.target, userId)));
}
