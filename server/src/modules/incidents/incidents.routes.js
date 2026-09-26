import { Router } from 'express';

export const incidentsRoutes = Router();

incidentsRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default incidentsRoutes;
