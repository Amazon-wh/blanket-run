import { Router } from 'express';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { InventoryService } from './inventory.service';
export declare function createCentresRouter(tokenVerifier?: TokenVerifier, inventoryService?: InventoryService): Router;
