import path from 'node:path';
import { fileURLToPath } from 'node:url';
import swaggerJsDoc, { Options } from 'swagger-jsdoc';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const modulesGlobBase = path.resolve(currentDir, '../../modules').replace(/\\/g, '/');

export const swaggerOptions: Options = {
  failOnErrors: false,
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'E-Mobile Hub API',
      version: '1.0.0',
      description: 'API Documentation for E-Mobile Hub (Smart Campus Electric Vehicle & Hub Management System)',
    },
    servers: [
      {
        url: 'http://localhost:4000/api/v1',
        description: 'Local Development Server (API v1)',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Enter your JWT Bearer token here to access protected endpoints',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            success: {
              type: 'boolean',
              example: false,
            },
            code: {
              type: 'string',
              example: 'INVALID_CREDENTIALS',
            },
            message: {
              type: 'string',
              example: 'Invalid email or password',
            },
          },
        },
        User: {
          type: 'object',
          properties: {
            id: { type: 'string', example: 'd3b07384-d113-401f-bf3a-cd73b53f6843' },
            email: { type: 'string', example: 'student@hcmut.edu.vn' },
            fullName: { type: 'string', example: 'Nguyen Van A' },
            role: {
              type: 'string',
              enum: ['STUDENT', 'SYSTEM_OPERATOR', 'HUB_OPERATOR', 'MAINTENANCE_STAFF'],
              example: 'STUDENT',
            },
            status: {
              type: 'string',
              enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE'],
              example: 'ACTIVE',
            },
            studentId: { type: 'string', nullable: true, example: '2110001' },
            managedHubId: { type: 'string', nullable: true, example: null },
            phoneNumber: { type: 'string', nullable: true, example: '0901234567' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
      },
    },
  },
  apis: [
    `${modulesGlobBase}/**/*.routes.ts`,
    `${modulesGlobBase}/**/*.routes.js`,
    `${modulesGlobBase}/**/*.dto.ts`,
  ],
};

export const swaggerSpec = swaggerJsDoc(swaggerOptions);
