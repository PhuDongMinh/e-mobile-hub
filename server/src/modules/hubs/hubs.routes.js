import { Router } from 'express';

export const hubsRoutes = Router();

hubsRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default hubsRoutes;
