import { config } from "dotenv";
import { and, eq, isNotNull } from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "../src/db/schema";
import {
  auditEncryptionKeyConfig,
  buildMilestoneHandoverAad,
  buildSubmissionMasterAad,
  reencryptHandover,
} from "../src/lib/crypto";

config({ path: ".env.local" });
config({ path: ".env" });

function extractCiphertextVersion(ciphertext: string): string {
  const idx = ciphertext.indexOf(":");
  if (idx <= 0) return "LEGACY_UNVERSIONED";
  return ciphertext.slice(0, idx);
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");

  const keyAudit = auditEncryptionKeyConfig();
  if (!keyAudit.ok || !keyAudit.activeVersion) {
    console.error("[crypto:rotate] Invalid encryption key configuration:", {
      errors: keyAudit.errors,
      warnings: keyAudit.warnings,
    });
    process.exit(1);
  }

  const targetVersion = keyAudit.activeVersion;
  const databaseUrl =
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured.");
  }

  console.log(
    `[crypto:rotate] Mode: ${apply ? "APPLY" : "DRY-RUN"} | Target active key version: ${targetVersion} | Loaded versions: ${keyAudit.versions.join(", ")}`
  );

  const pool = new Pool({ connectionString: databaseUrl });
  const db = drizzle(pool, { schema });

  try {
    const milestoneRows = await db
      .select({
        id: schema.milestones.id,
        handoverCiphertext: schema.milestones.handoverCiphertext,
        handoverIv: schema.milestones.handoverIv,
        handoverAuthTag: schema.milestones.handoverAuthTag,
      })
      .from(schema.milestones)
      .where(
        and(
          isNotNull(schema.milestones.handoverCiphertext),
          isNotNull(schema.milestones.handoverIv),
          isNotNull(schema.milestones.handoverAuthTag)
        )
      );

    const submissionRows = await db
      .select({
        id: schema.submissions.id,
        masterCiphertext: schema.submissions.masterCiphertext,
        masterIv: schema.submissions.masterIv,
        masterAuthTag: schema.submissions.masterAuthTag,
      })
      .from(schema.submissions);

    const staleMilestones = milestoneRows.filter(
      (row) =>
        extractCiphertextVersion(row.handoverCiphertext!) !== targetVersion
    );
    const staleSubmissions = submissionRows.filter(
      (row) => extractCiphertextVersion(row.masterCiphertext) !== targetVersion
    );

    console.log(
      `[crypto:rotate] Encrypted milestones: ${milestoneRows.length} total, ${staleMilestones.length} needing rotation to ${targetVersion}`
    );
    console.log(
      `[crypto:rotate] Encrypted submissions: ${submissionRows.length} total, ${staleSubmissions.length} needing rotation to ${targetVersion}`
    );

    if (!apply) {
      console.log(
        "[crypto:rotate] Dry-run complete. Re-run with --apply to re-encrypt rows in place."
      );
      return;
    }

    let rotatedMilestones = 0;
    let rotatedSubmissions = 0;

    await db.transaction(async (tx) => {
      for (const row of staleMilestones) {
        const aad = buildMilestoneHandoverAad(row.id);
        const reencrypted = reencryptHandover(
          {
            ciphertext: row.handoverCiphertext!,
            iv: row.handoverIv!,
            authTag: row.handoverAuthTag!,
          },
          { aad, allowLegacyUnbound: true },
          { aad, keyVersion: targetVersion }
        );
        await tx
          .update(schema.milestones)
          .set({
            handoverCiphertext: reencrypted.ciphertext,
            handoverIv: reencrypted.iv,
            handoverAuthTag: reencrypted.authTag,
          })
          .where(eq(schema.milestones.id, row.id));
        rotatedMilestones += 1;
      }

      for (const row of staleSubmissions) {
        const aad = buildSubmissionMasterAad(row.id);
        const reencrypted = reencryptHandover(
          {
            ciphertext: row.masterCiphertext,
            iv: row.masterIv,
            authTag: row.masterAuthTag,
          },
          { aad, allowLegacyUnbound: true },
          { aad, keyVersion: targetVersion }
        );
        await tx
          .update(schema.submissions)
          .set({
            masterCiphertext: reencrypted.ciphertext,
            masterIv: reencrypted.iv,
            masterAuthTag: reencrypted.authTag,
          })
          .where(eq(schema.submissions.id, row.id));
        rotatedSubmissions += 1;
      }
    });

    console.log(
      `[crypto:rotate] Rotation committed successfully: ${rotatedMilestones} milestones, ${rotatedSubmissions} submissions upgraded to ${targetVersion}.`
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[crypto:rotate] Failed:", err);
  process.exit(1);
});
