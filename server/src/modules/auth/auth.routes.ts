import { Router, type NextFunction, type Request, type Response } from 'express';
import { SystemErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { AuthController } from './auth.controller.js';
import { verifyToken } from '../../core/auth/auth.middleware.js';
import { ForbiddenError } from '../../core/errors/app.error.js';

/** Demo login issues a token for any role without a password: public servers set ALLOW_DEMO_LOGIN=false. */
function requireDemoLoginEnabled(_req: Request, _res: Response, next: NextFunction): void {
  if (process.env.ALLOW_DEMO_LOGIN === 'false') {
    next(new ForbiddenError('Demo login is disabled on this server.', SystemErrorCode.FORBIDDEN));
    return;
  }
  next();
}

export function createAuthRoutes(authController: AuthController): Router {
  const authRoutes = Router();

/**
 * @openapi
 * tags:
 *   name: Auth
 *   description: Authentication & Authorization APIs (v1)
 */

/**
 * @openapi
 * /auth/register:
 *   post:
 *     summary: Register a new Student account
 *     tags: [Auth]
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
 *               - studentId
 *             properties:
 *               email:
 *                 type: string
 *                 example: student@hcmut.edu.vn
 *                 description: Must match university domain (@hcmut.edu.vn or @hcmussh.edu.vn)
 *               password:
 *                 type: string
 *                 example: StudentPassword123!
 *               fullName:
 *                 type: string
 *                 example: Nguyễn Văn Sinh Viên
 *               studentId:
 *                 type: string
 *                 example: "2110001"
 *               phoneNumber:
 *                 type: string
 *                 example: "0901234567"
 *     responses:
 *       201:
 *         description: Student account registered successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string, example: Student account registered successfully }
 *                 data: { $ref: '#/components/schemas/User' }
 *       400:
 *         description: Validation Error
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             examples:
 *               missingFields:
 *                 summary: Missing required fields
 *                 value:
 *                   success: false
 *                   code: MISSING_REQUIRED_FIELDS
 *                   message: "Missing required registration fields: email, password, fullName, studentId"
 *               invalidDomain:
 *                 summary: Invalid university email
 *                 value:
 *                   success: false
 *                   code: INVALID_EMAIL
 *                   message: "Email must belong to a recognized university domain (@hcmut.edu.vn or @hcmussh.edu.vn)"
 *       409:
 *         description: Email already exists
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               emailAlreadyExists:
 *                 summary: Email already exists
 *                 value:
 *                   success: false
 *                   code: EMAIL_ALREADY_EXISTS
 *                   message: "An account with this email already exists"
 */
authRoutes.post('/register', authController.register);

/**
 * @openapi
 * /auth/login:
 *   post:
 *     summary: Login with email and password
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 example: student@hcmut.edu.vn
 *               password:
 *                 type: string
 *                 example: StudentPassword123!
 *     responses:
 *       200:
 *         description: Login successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string, example: Login successful }
 *                 data:
 *                   type: object
 *                   properties:
 *                     token: { type: string, example: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9... }
 *                     user: { $ref: '#/components/schemas/User' }
 *       400:
 *         description: Missing credentials
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               missingCredentials:
 *                 summary: Missing email or password
 *                 value:
 *                   success: false
 *                   code: MISSING_REQUIRED_FIELDS
 *                   message: "Email and password are required"
 *       401:
 *         description: Invalid credentials
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               invalidCredentials:
 *                 value:
 *                   success: false
 *                   code: INVALID_CREDENTIALS
 *                   message: "Invalid email or password"
 *       403:
 *         description: Account unavailable
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               accountInactive:
 *                 value:
 *                   success: false
 *                   code: ACCOUNT_UNAVAILABLE
 *                   message: "Account is currently SUSPENDED or INACTIVE. Please contact administrator."
 */
authRoutes.post('/login', authController.login);

/**
 * @openapi
 * /auth/demo-login:
 *   post:
 *     summary: Quick role switch for testing and demonstration
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - role
 *             properties:
 *               role:
 *                 type: string
 *                 enum:
 *                   - STUDENT
 *                   - SYSTEM_OPERATOR
 *                   - HUB_OPERATOR
 *                   - MAINTENANCE_STAFF
 *                 example: STUDENT
 *                 description: "Select one of the valid demo roles"
 *     responses:
 *       200:
 *         description: Demo login successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string, example: Demo login successful }
 *                 data:
 *                   type: object
 *                   properties:
 *                     token: { type: string, example: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9... }
 *                     user: { $ref: '#/components/schemas/User' }
 *       401:
 *         description: Invalid demo role
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *             example:
 *               invalidDemoRole:
 *                 value:
 *                   success: false
 *                   code: INVALID_DEMO_ROLE
 *                   message: "Invalid demo account role"
 *       403:
 *         description: Demo login is disabled on this server (ALLOW_DEMO_LOGIN=false)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
authRoutes.post('/demo-login', requireDemoLoginEnabled, authController.loginDemoUser);

/**
 * @openapi
 * /auth/me:
 *   get:
 *     summary: Get current authenticated user profile
 *     description: Used on page refresh to verify JWT token and restore user session
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Current user payload extracted from JWT token
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     id: { type: string, example: "d3b07384-d113-401f-bf3a-cd73b53f6843" }
 *                     email: { type: string, example: "student@hcmut.edu.vn" }
 *                     role: { type: string, example: "STUDENT" }
 *                     fullName: { type: string, example: "Nguyễn Văn Sinh Viên" }
 *                     managedHubId: { type: string, nullable: true, example: null }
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
 */
  authRoutes.get('/me', verifyToken, authController.getMe);

  return authRoutes;
}
