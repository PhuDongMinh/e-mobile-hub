import { Router } from 'express';
import { AnalyticsController, analyticsController as defaultController } from './analytics.controller.js';

export function createAnalyticsRoutes(controller: AnalyticsController = defaultController): Router {
  const router = Router();

  router.get('/hub-demand', controller.getHubDemand);
  router.post('/attempts', controller.recordAttempt);
  router.post('/simulate-burst', controller.simulateBurst);
  router.post('/seed-history', controller.resetSyntheticHistory);

  return router;
}

export const analyticsRoutes = createAnalyticsRoutes();
export default analyticsRoutes;
