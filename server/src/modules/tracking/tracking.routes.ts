import { Router } from 'express';
import { trackingController } from './tracking.controller.js';

export const trackingRoutes = Router();

// Dữ liệu IoT do fake-azure chuyển về; xác thực bằng header x-ingest-key thay cho JWT.
trackingRoutes.post('/ingest', trackingController.ingest);

// Chưa gắn verifyToken: client hiện chưa gửi token cho các API của dashboard.
trackingRoutes.get('/trips', trackingController.listActiveTrips);
trackingRoutes.get('/trips/:tripId/route', trackingController.getTripRoute);

export default trackingRoutes;
