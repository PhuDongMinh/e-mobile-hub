import { Router } from 'express';

export const dashboardRoutes = Router();

dashboardRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default dashboardRoutes;
