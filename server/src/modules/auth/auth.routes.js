import { Router } from 'express';
import { loginDemoUser } from './auth.controller.js';

export const authRoutes = Router();

authRoutes.post('/demo-login', loginDemoUser);

export default authRoutes;
