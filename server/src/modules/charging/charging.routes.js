import { Router } from 'express';

export const chargingRoutes = Router();

chargingRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default chargingRoutes;
