import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import { authService } from './auth.service';
import type { AuthMeResponse } from './auth.types';

export function getMeHandler(req: Request, res: Response<AuthMeResponse>): void {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication required');
  }

  const profile = authService.getCurrentUserProfile(req.user);
  res.status(200).json({
    success: true,
    data: profile,
  });
}
