import { Request, Response, NextFunction } from 'express';
import { AuthService, authService as defaultAuthService } from './auth.service.js';

export class AuthController {
  constructor(private readonly authService: AuthService = defaultAuthService) {}

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password, fullName, studentId, phoneNumber } = req.body;
      const user = await this.authService.registerStudent({
        email,
        password,
        fullName,
        studentId,
        phoneNumber,
      });

      res.status(201).json({
        success: true,
        message: 'Student account registered successfully',
        data: user,
      });
    } catch (error: any) {
      next(error);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password } = req.body;
      const result = await this.authService.login({ email, password });

      res.status(200).json({
        success: true,
        message: 'Login successful',
        data: result,
      });
    } catch (error: any) {
      next(error);
    }
  };

  getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(200).json({
        success: true,
        data: req.user,
      });
    } catch (error: any) {
      next(error);
    }
  };

  loginDemoUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { role } = req.body ?? {};
      const result = await this.authService.loginDemoUser(role);

      res.status(200).json({
        success: true,
        message: 'Demo login successful',
        data: result,
      });
    } catch (error: any) {
      next(error);
    }
  };
}

export const authController = new AuthController();
