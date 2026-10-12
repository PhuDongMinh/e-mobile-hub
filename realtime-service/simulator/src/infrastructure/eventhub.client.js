import { EventHubProducerClient } from "@azure/event-hubs";

export class EventHubSendError extends Error {
  /**
   * @param {string} message
   * @param {{ sentCount: number, cause: unknown }} details  sentCount: số event đầu danh sách đã gửi xong
   */
  constructor(message, { sentCount, cause }) {
    super(message, { cause });
    this.name = "EventHubSendError";
    this.sentCount = sentCount;
  }
}

/**
 * @param {{ connectionString: string, eventHubName?: string | null, retryOptions?: object, logger?: Pick<Console, "warn"> }} options
 */
export function createEventHubClient({
  connectionString,
  eventHubName = null,
  retryOptions = { maxRetries: 1, timeoutInMs: 10_000 },
  logger = console,
}) {
  const clientOptions = { retryOptions };
  const producer = eventHubName
    ? new EventHubProducerClient(connectionString, eventHubName, clientOptions)
    : new EventHubProducerClient(connectionString, clientOptions);

  /**
   * @param {object[]} events
   * @param {{ partitionKey: string }} options
   */
  async function send(events, { partitionKey }) {
    let confirmed = 0;
    try {
      let batch = await producer.createBatch({ partitionKey });
      for (let i = 0; i < events.length; i++) {
        if (batch.tryAdd({ body: events[i] })) continue;

        if (batch.count === 0) {
          logger.warn(`event ${events[i].eventId} lớn hơn 1 batch, bỏ qua`);
          confirmed = i + 1;
          continue;
        }
        await producer.sendBatch(batch);
        confirmed = i;
        batch = await producer.createBatch({ partitionKey });
        i--;
      }
      if (batch.count > 0) await producer.sendBatch(batch);
      return { sent: events.length };
    } catch (err) {
      throw new EventHubSendError(`gửi Event Hub lỗi: ${err.message}`, { sentCount: confirmed, cause: err });
    }
  }

  return { send, close: () => producer.close() };
}
