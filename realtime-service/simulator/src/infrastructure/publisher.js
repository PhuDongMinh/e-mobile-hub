import { printEventTable } from "./console.printer.js";

/**
 * Mỗi tick: world -> events -> Azure Event Hub; Azure lỗi thì chuyển sang fake-azure và tạm bỏ qua Azure trong cooldownMs.
 * @param {{
 *   toEvents: (world: object, meta: { observedAt: string }) => object[],
 *   eventHub?: { send: (events: object[], options: { partitionKey: string }) => Promise<unknown> } | null,
 *   fakeAzure?: ((events: object[]) => Promise<void>) | null,
 *   partitionKey: string,
 *   printTable?: boolean,
 *   cooldownMs?: number,
 *   now?: () => number,
 *   logger?: Pick<Console, "log" | "warn">,
 *   printer?: (events: object[]) => void,
 * }} deps
 */
export function createPublisher({
  toEvents,
  eventHub = null,
  fakeAzure = null,
  partitionKey,
  printTable = false,
  cooldownMs = 60_000,
  now = Date.now,
  logger = console,
  printer = printEventTable,
}) {
  const print = printTable || (!eventHub && !fakeAzure);
  let azureBlockedUntil = 0;
  let azureDown = false;

  return async function publish(world, { ts }) {
    const events = toEvents(world, { observedAt: ts });
    if (print) printer(events);

    let pending = events;
    if (eventHub && now() >= azureBlockedUntil) {
      try {
        await eventHub.send(events, { partitionKey });
        if (azureDown) logger.log("Azure Event Hub đã kết nối lại");
        azureDown = false;
        azureBlockedUntil = 0;
        return { messages: events, sink: "azure" };
      } catch (err) {
        azureDown = true;
        azureBlockedUntil = now() + cooldownMs;
        pending = events.slice(err.sentCount ?? 0);
        logger.warn(`${err.message}; dùng fake-azure trong ${cooldownMs / 1000}s rồi thử lại Azure`);
      }
    }

    if (fakeAzure) {
      await fakeAzure(pending);
      return { messages: pending, sink: "fake-azure" };
    }
    if (eventHub) throw new Error(`Azure lỗi và không có FAKE_AZURE_URL: bỏ ${pending.length} event`);
    return { messages: events, sink: "console" };
  };
}
