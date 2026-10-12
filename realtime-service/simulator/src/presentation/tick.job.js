export function startTickJob({ simulation, intervalSeconds, logger = console }) {
  let timer = null;
  let stopped = false;

  async function run() {
    try {
      const { tickId, messages, sink } = await simulation.tick();
      logger.log(`tick ${tickId}: đã gửi ${messages.length} event → ${sink}`);
    } catch (err) {
      logger.error(`tick lỗi: ${err.message}`);
    }
    if (!stopped) timer = setTimeout(run, intervalSeconds * 1000);
  }

  run();
  return function stop() {
    stopped = true;
    clearTimeout(timer);
  };
}
