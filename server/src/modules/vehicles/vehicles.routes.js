import { Router } from 'express';

export const vehiclesRoutes = Router();

vehiclesRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default vehiclesRoutes;
