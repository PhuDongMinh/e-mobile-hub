import 'dotenv/config';
import { createApp } from './app.js';

const { app, httpServer } = createApp();

const PORT = Number(process.env.PORT || 4000);

httpServer.listen(PORT, () => {
  console.log(`E-Mobile Hub server listening on http://localhost:${PORT}`);
});

export { app };
