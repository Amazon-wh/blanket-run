import { Router } from 'express';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { SheltersService } from './shelters.service';
export declare function createSheltersRouter(tokenVerifier?: TokenVerifier, sheltersService?: SheltersService): Router;
export declare function createRequestsRouter(tokenVerifier?: TokenVerifier, sheltersService?: SheltersService): Router;
