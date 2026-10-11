import { Request, Response, NextFunction } from 'express';
import { UserService, userService as defaultUserService } from './user.service.js';

export class UserController {
  constructor(private readonly userService: UserService = defaultUserService) {}

  createStaff = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password, fullName, role, managedHubId, phoneNumber } = req.body;
      const newStaff = await this.userService.createStaffAccount({
        email,
        password,
        fullName,
        role,
        managedHubId,
        phoneNumber,
      });

      res.status(201).json({
        success: true,
        message: 'Staff account created successfully',
        data: newStaff,
      });
    } catch (error: any) {
      next(error);
    }
  };

  getAllUsers = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const users = await this.userService.getAllUsers();
      res.status(200).json({
        success: true,
        data: users,
      });
    } catch (error: any) {
      next(error);
    }
  };

  getUserById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = req.params.id as string;
      const user = await this.userService.getUserById(id);

      res.status(200).json({
        success: true,
        data: user,
      });
    } catch (error: any) {
      next(error);
    }
  };
}

export const userController = new UserController();
