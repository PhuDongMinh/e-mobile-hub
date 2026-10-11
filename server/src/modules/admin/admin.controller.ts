import { Request, Response, NextFunction } from 'express';
import { AdminService } from './admin.service.js';
import { AppConfig } from '../../core/configs/config.js';
import { BadRequestError, ForbiddenError } from '../../core/errors/app.error.js';
import { AdminErrorCode } from '@e-mobile-hub/shared/domain/error-codes';

export class AdminController {
  constructor(
    private adminService: AdminService,
    private appConfig: AppConfig 
  ) {}

  createSystemOperator = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { 
        adminAccount, 
        adminPassword, 
        sysOpEmail, 
        sysOpPassword, 
        sysOpName 
      } = req.body;

      if (!adminAccount || !adminPassword || !sysOpEmail || !sysOpPassword || !sysOpName) {
        throw new BadRequestError(
          'Missing required fields: adminAccount, adminPassword, sysOpEmail, sysOpPassword, sysOpName',
          AdminErrorCode.MISSING_REQUIRED_FIELDS
        );
      }

      // 1. Xác thực quyền Admin từ config tĩnh
      if (adminAccount !== this.appConfig.rootAdmin.account || adminPassword !== this.appConfig.rootAdmin.password) {
        throw new ForbiddenError(
          'Incorrect Credential for Admin',
          AdminErrorCode.INVALID_ADMIN_CREDENTIALS
        );
      }

      // 2. Gọi Service để thực hiện nghiệp vụ lưu trữ
      const newOperator = await this.adminService.createSysOp(
        sysOpEmail, 
        sysOpPassword, 
        sysOpName
      );

      // 3. Trả về kết quả (ẩn passwordHash để bảo mật)
      const { passwordHash, ...safeOperatorData } = newOperator;
      res.status(201).json({
        success: true,
        message: 'System Operator created successfully',
        data: safeOperatorData
      });
      
    } catch (error: any) {
      next(error);
    }
  };
}