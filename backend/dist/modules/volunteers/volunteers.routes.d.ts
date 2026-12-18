import { Router } from 'express';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { VolunteersService } from './volunteers.service';
export declare function createVolunteersRouter(tokenVerifier?: TokenVerifier, volunteersService?: VolunteersService): Router;
