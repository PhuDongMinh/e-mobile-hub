import express from "express";

export function startServer(devices, port = 7071) {
    const app = express();
    app.use(express.json());

    app.get("/health", (req, res) => {
        res.send("OK");
    });

    app.get("/devices", (req, res) => {
        res.json(devices);
    });

    app.listen(port, () => {
        console.log(`Server đang chạy tại http://localhost:${port}`);
    });
}
