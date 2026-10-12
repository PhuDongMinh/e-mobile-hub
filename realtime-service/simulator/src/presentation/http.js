import express from "express";

export function startHttpServer({ getState, port }) {
  const app = express();
  app.use(express.json());

  app.get("/health", (req, res) => {
    res.send("OK");
  });

  app.get("/state", (req, res) => {
    res.json(getState());
  });

  return app.listen(port, (err) => {
    if (err) {
      console.error(`Không mở được cổng ${port}: ${err.code ?? err.message}. Có simulator khác đang chạy (vd. container Docker)?`);
      process.exit(1);
    }
    console.log(`Simulator HTTP: http://localhost:${port} (GET /state)`);
  });
}
