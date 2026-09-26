import { Router } from 'express';

export const simulationRoutes = Router();

simulationRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default simulationRoutes;
