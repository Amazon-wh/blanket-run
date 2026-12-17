import type { Request, Response } from 'express';
import type { AuthMeResponse } from './auth.types';
export declare function getMeHandler(req: Request, res: Response<AuthMeResponse>): void;
