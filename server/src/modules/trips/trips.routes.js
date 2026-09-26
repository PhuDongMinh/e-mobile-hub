import { Router } from 'express';

export const tripsRoutes = Router();

tripsRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default tripsRoutes;
