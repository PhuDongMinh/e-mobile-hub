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

    // Express 5 truyền lỗi (vd. cổng đã bị chiếm) vào callback -> phải kiểm tra, không thì tưởng đang chạy
    app.listen(port, (err) => {
        if (err) {
            console.error(`Không mở được cổng ${port}: ${err.code ?? err.message}. Có simulator khác đang chạy (vd. container Docker)?`);
            process.exit(1);
        }
        console.log(`Server đang chạy tại http://localhost:${port}`);
    });
}
