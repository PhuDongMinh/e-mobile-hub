import { Router } from 'express';
import { UserController } from './user.controller.js';
import { verifyToken, requireRole } from '../../core/auth/auth.middleware.js';
import { Role } from '@e-mobile-hub/shared/domain/enum';

export function createUserRoutes(userController: UserController): Router {
  const userRoutes = Router();

/**
 * @openapi
 * tags:
 *   name: Users
 *   description: User management & Staff provisioning (v1)
 */

/**
 * @openapi
 * /users/staff:
 *   post:
 *     summary: System Operator creates a Hub Operator or Maintenance Staff
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *               - fullName
 *               - role
 *             properties:
 *               email:
 *                 type: string
 *                 example: hubop1@e-mobile-hub.com
 *               password:
 *                 type: string
 *                 example: StaffPassword123!
 *               fullName:
 *                 type: string
 *                 example: Tran Quan Ly Hub
 *               role:
 *                 type: string
 *                 enum:
 *                   - HUB_OPERATOR
 *                   - MAINTENANCE_STAFF
 *                 example: HUB_OPERATOR
 *               managedHubId:
 *                 type: string
 *                 nullable: true
 *                 example: hub-1
 *                 description: "Required if role is HUB_OPERATOR"
 *               phoneNumber:
 *                 type: string
 *                 nullable: true
 *                 example: "0912345678"
 *     responses:
 *       201:
 *         description: Staff account created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string, example: Staff account created successfully }
 *                 data: { $ref: '#/components/schemas/User' }
 *       400:
 *         description: Validation error
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             examples:
 *               missingFields:
 *                 summary: Missing required fields
 *                 value:
 *                   success: false
 *                   code: MISSING_REQUIRED_FIELDS
 *                   message: "Missing required staff fields: email, password, fullName, role"
 *               invalidRole:
 *                 summary: Invalid staff role
 *                 value:
 *                   success: false
 *                   code: INVALID_STAFF_ROLE
 *                   message: "Staff role must be either HUB_OPERATOR or MAINTENANCE_STAFF"
 *               missingHubId:
 *                 summary: Missing managedHubId
 *                 value:
 *                   success: false
 *                   code: MISSING_MANAGED_HUB_ID
 *                   message: "HubId is required when creating a HUB_OPERATOR"
 *       401:
 *         description: Unauthorized (Token is missing, invalid, or expired)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             examples:
 *               invalidToken:
 *                 summary: Access token is missing, invalid, or expired
 *                 value:
 *                   success: false
 *                   code: INVALID_TOKEN
 *                   message: "Access token is missing or invalid format (Bearer token required)"
 *       403:
 *         description: Insufficient permissions
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               forbidden:
 *                 value:
 *                   success: false
 *                   code: FORBIDDEN
 *                   message: "Role must be SYSTEM_OPERATOR to perform this action"
 *       409:
 *         description: Email already exists
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               emailExists:
 *                 value:
 *                   success: false
 *                   code: EMAIL_ALREADY_EXISTS
 *                   message: "An account with this email already exists"
 */
userRoutes.post('/staff', verifyToken, requireRole([Role.SYSTEM_OPERATOR]), userController.createStaff);

/**
 * @openapi
 * /users:
 *   get:
 *     summary: Get list of all users
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of users in the system
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/User' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               invalidToken:
 *                 value:
 *                   success: false
 *                   code: INVALID_TOKEN
 *                   message: "Access token is missing or invalid"
 *       403:
 *         description: Insufficient permissions
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               forbidden:
 *                 value:
 *                   success: false
 *                   code: FORBIDDEN
 *                   message: "Role must be SYSTEM_OPERATOR to perform this action"
 */
userRoutes.get('/', verifyToken, requireRole([Role.SYSTEM_OPERATOR]), userController.getAllUsers);

/**
 * @openapi
 * /users/{id}:
 *   get:
 *     summary: Get user details by ID
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         example: user-student-1
 *     responses:
 *       200:
 *         description: User found
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data: { $ref: '#/components/schemas/User' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               invalidToken:
 *                 value:
 *                   success: false
 *                   code: INVALID_TOKEN
 *                   message: "Access token is missing or invalid"
 *       404:
 *         description: User not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             examples:
 *               userNotFound:
 *                 summary: User not found
 *                 value:
 *                   success: false
 *                   code: USER_NOT_FOUND
 *                   message: "User not found"
 */
  userRoutes.get('/:id', verifyToken, userController.getUserById);

  return userRoutes;
}
