import { config } from "dotenv";
import { configureTelegramBot, resolveTelegramAppUrl } from "../src/lib/telegram";

config({ path: ".env.local" });
config();

async function main() {
  const cliUrl = process.argv[2]?.trim();
  const appUrl = cliUrl || resolveTelegramAppUrl();
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";

  if (!appUrl.startsWith("https://")) {
    console.error(
      `Telegram requires an HTTPS URL. Pass your production URL as an argument:\n  npm run telegram:setup -- https://your-domain.vercel.app`
    );
    process.exit(1);
  }

  console.log(`Registering Telegram bot webhook, commands, and Mini App for ${appUrl}...`);
  const result = await configureTelegramBot({
    appUrl,
    webhookSecret,
  });

  console.log("Webhook registered:", result.webhookOk);
  console.log("Bot commands registered:", result.commandsOk);
  console.log("Mini App menu button registered:", result.menuButtonOk);

  if (!result.webhookOk || !result.commandsOk || !result.menuButtonOk) {
    console.error("Setup details:", JSON.stringify(result.details, null, 2));
    process.exit(1);
  }

  console.log("Telegram bot and Mini App setup completed successfully.");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
