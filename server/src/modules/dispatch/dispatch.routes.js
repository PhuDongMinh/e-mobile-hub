import { Router } from 'express';

export const dispatchRoutes = Router();

dispatchRoutes.get('/', (req, res) => {
  res.json({ success: true, data: [] });
});

export default dispatchRoutes;
