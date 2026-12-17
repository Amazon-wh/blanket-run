import type { RequestHandler } from 'express';
import type { UserRole } from '../types/common.types';
/**
 * Enforces role-based access control on an already-authenticated request.
 * Must be registered after `authenticate()`.
 */
export declare function authorize(...allowedRoles: UserRole[]): RequestHandler;
