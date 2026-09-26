import { Router } from 'express';

export const parkingRoutes = Router();

parkingRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default parkingRoutes;
