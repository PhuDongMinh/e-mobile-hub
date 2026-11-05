import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { verifyToken, requireRole } from '../../core/auth/auth.middleware.js';
import { chargingController } from './charging.controller.js';

export const chargingRoutes = Router();

chargingRoutes.use('/policies', verifyToken, requireRole([Role.SYSTEM_OPERATOR]));

chargingRoutes.get('/policies', chargingController.listPolicies);
chargingRoutes.post('/policies', chargingController.createPolicy);
chargingRoutes.get('/policies/:policyId', chargingController.getPolicy);
chargingRoutes.patch('/policies/:policyId', chargingController.updatePolicy);
chargingRoutes.post('/policies/:policyId/activate', chargingController.activatePolicy);
chargingRoutes.post('/policies/:policyId/deactivate', chargingController.deactivatePolicy);

export default chargingRoutes;
