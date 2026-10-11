import { Router } from 'express';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { state } from '../../state/memory/state.js';
import { config } from '../../core/configs/config.js';

const router = Router();

const adminService = new AdminService(state.users);
const adminController = new AdminController(adminService, config); 

/**
 * @openapi
 * tags:
 *   name: Admin
 *   description: Root System Admin operations (v1)
 */

/**
 * @openapi
 * /admins/create-sysop:
 *   post:
 *     summary: Root Admin creates a new System Operator
 *     tags: [Admin]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - adminAccount
 *               - adminPassword
 *               - sysOpEmail
 *               - sysOpPassword
 *               - sysOpName
 *             properties:
 *               adminAccount:
 *                 type: string
 *                 example: admin
 *               adminPassword:
 *                 type: string
 *                 example: "123456"
 *               sysOpEmail:
 *                 type: string
 *                 example: sysop@e-mobile-hub.com
 *               sysOpPassword:
 *                 type: string
 *                 example: SysOpPassword123!
 *               sysOpName:
 *                 type: string
 *                 example: Nguyen Van Operator
 *     responses:
 *       201:
 *         description: System Operator created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string, example: System Operator created successfully }
 *                 data: { $ref: '#/components/schemas/User' }
 *       400:
 *         description: Missing required fields
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               missingFields:
 *                 summary: Missing required fields
 *                 value:
 *                   success: false
 *                   code: MISSING_REQUIRED_FIELDS
 *                   message: "Missing required fields: adminAccount, adminPassword, sysOpEmail, sysOpPassword, sysOpName"
 *       403:
 *         description: Incorrect Admin credentials
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               incorrectAdminCredentials:
 *                 summary: Wrong credentials
 *                 value:
 *                   success: false
 *                   code: INVALID_ADMIN_CREDENTIALS
 *                   message: "Incorrect Credential for Admin"
 *       409:
 *         description: Email already exists
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               emailExists:
 *                 summary: Email already exists
 *                 value:
 *                   success: false
 *                   code: EMAIL_ALREADY_EXISTS
 *                   message: "An account with this email already exists"
 */
router.post('/create-sysop', adminController.createSystemOperator);

export default router;