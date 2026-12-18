import { Router } from 'express';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { DonationsService } from './donations.service';
export declare function createDonationsRouter(tokenVerifier?: TokenVerifier, donationsService?: DonationsService): Router;
