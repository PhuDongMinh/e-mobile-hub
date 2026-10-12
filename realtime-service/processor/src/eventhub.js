// src/eventhub.js
// Đọc output của ASA từ Event Hub `telemetry-out` (policy `processor-listen`).
// Không checkpoint (store ở RAM): khởi động lại thì đọc từ `startPosition`.
import { EventHubConsumerClient, earliestEventPosition, latestEventPosition } from "@azure/event-hubs";

// ASA ghi JSON "Line separated": 1 message Event Hub có thể chứa nhiều dòng JSON.
// SDK tự JSON.parse được khi chỉ có 1 dòng (ra object), nhiều dòng thì trả Buffer.
export function parseBody(body) {
  if (body == null) return [];
  if (Array.isArray(body)) return body;
  if (body instanceof Uint8Array) body = Buffer.from(body).toString("utf8");
  if (typeof body !== "string") return [body];

  const text = body.trim();
  if (text.startsWith("[")) return JSON.parse(text); // output dạng "Array"
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

export function startEventHubSource({
  connectionString,
  eventHubName = null,
  consumerGroup = "$Default",
  startPosition = "latest",
  onMessages,
  logger = console,
}) {
  const client = eventHubName
    ? new EventHubConsumerClient(consumerGroup, connectionString, eventHubName)
    : new EventHubConsumerClient(consumerGroup, connectionString);

  const subscription = client.subscribe(
    {
      processEvents: async (events) => {
        const messages = [];
        for (const e of events) {
          try {
            messages.push(...parseBody(e.body));
          } catch (err) {
            logger.warn(`telemetry-out: bỏ 1 message không đọc được JSON (${err.message})`);
          }
        }
        if (messages.length) onMessages(messages);
      },
      processError: async (err, ctx) => {
        logger.error(`telemetry-out (partition ${ctx.partitionId ?? "?"}): ${err.message}`);
      },
    },
    {
      startPosition: startPosition === "earliest" ? earliestEventPosition : latestEventPosition,
      maxBatchSize: 100,
      maxWaitTimeInSeconds: 1,
    },
  );

  return {
    close: async () => {
      await subscription.close();
      await client.close();
    },
  };
}
