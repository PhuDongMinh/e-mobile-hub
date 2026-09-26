import { Router } from 'express';

export const maintenanceRoutes = Router();

maintenanceRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default maintenanceRoutes;
