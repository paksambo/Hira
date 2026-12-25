import { config } from "dotenv";
import {
  configureTelegramBot,
  getTelegramWebhookInfo,
  resolveTelegramAppUrl,
} from "../src/lib/telegram";

config({ path: ".env.local" });
config();

async function main() {
  const args = process.argv.slice(2);
  const productionOnly = args.includes("--production-only");
  const cliUrl = args.find((arg) => !arg.startsWith("--"))?.trim();

  if (productionOnly && process.env.VERCEL_ENV !== "production") {
    console.log(
      `[telegram:setup] Skipping automatic webhook registration (VERCEL_ENV=${process.env.VERCEL_ENV ?? "local"}).`
    );
    return;
  }

  const appUrl = cliUrl || resolveTelegramAppUrl();
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";

  if (!botToken || !webhookSecret) {
    const msg =
      "[telegram:setup] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_WEBHOOK_SECRET; cannot register webhook.";
    if (productionOnly) {
      console.warn(msg);
      return;
    }
    console.error(msg);
    process.exit(1);
  }

  if (!appUrl.startsWith("https://")) {
    const msg =
      "Telegram requires an HTTPS URL. Pass your production URL as an argument:\n  npm run telegram:setup -- https://gethira.vercel.app";
    if (productionOnly) {
      console.warn(`[telegram:setup] ${msg}`);
      return;
    }
    console.error(msg);
    process.exit(1);
  }

  const webhookUrl = `${new URL(appUrl).origin}/api/webhooks/telegram`;
  console.log(
    `[telegram:setup] Registering Telegram bot webhook (${webhookUrl}), commands, and Mini App...`
  );

  const result = await configureTelegramBot({
    appUrl,
    webhookSecret,
    botToken,
  });

  console.log("[telegram:setup] Webhook registered:", result.webhookOk);
  console.log("[telegram:setup] Bot commands registered:", result.commandsOk);
  console.log(
    "[telegram:setup] Mini App menu button registered:",
    result.menuButtonOk
  );

  const info = await getTelegramWebhookInfo({ botToken });
  console.log("[telegram:setup] Active Telegram webhook info:", {
    ok: info.ok,
    url: info.url,
    pendingUpdateCount: info.pendingUpdateCount,
    lastErrorMessage: info.lastErrorMessage,
  });

  if (!result.webhookOk || !result.commandsOk || !result.menuButtonOk) {
    console.error(
      "[telegram:setup] Setup details:",
      JSON.stringify(result.details, null, 2)
    );
    if (!productionOnly) {
      process.exit(1);
    }
    return;
  }

  console.log(
    "[telegram:setup] Telegram bot and Mini App setup completed successfully."
  );
}

main().catch((err) => {
  const productionOnly = process.argv.includes("--production-only");
  console.error(
    "[telegram:setup] Error:",
    err instanceof Error ? err.message : String(err)
  );
  if (!productionOnly) {
    process.exit(1);
  }
});
