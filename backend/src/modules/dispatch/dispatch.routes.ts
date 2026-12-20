import { Router, type Request } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { ITEM_TYPES } from '../../types/common.types';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiError } from '../../utils/ApiError';
import { idParamSchema, paginationQuerySchema } from '../../utils/validation';
import { DispatchService } from './dispatch.service';
import { DEFAULT_RADIUS_KM } from './dispatch.types';
import { MatchingService } from './matching.service';

const id = idParamSchema.shape.id;
const qty = z.number().int().min(1).max(10000);
const claimSchema = z.object({
  centerId: id, requestId: id, itemType: z.enum(ITEM_TYPES), quantity: qty, bundleId: id.optional(), volunteerId: id.optional(),
}).strict();
const tokenSchema = z.object({ qrTokenId: id }).strict();
const receiptSchema = z.object({
  deliveredQuantity: z.number().int().min(0).max(10000), receiptId: id.optional(), notes: z.string().trim().min(1).max(500).optional(),
}).strict();
const matchingSchema = z.object({
  requestId: id, itemType: z.enum(ITEM_TYPES).optional(), maxRadiusKm: z.number().positive().max(DEFAULT_RADIUS_KM).default(DEFAULT_RADIUS_KM),
  limit: z.number().int().min(1).max(20).default(5), allowSplitAllocation: z.boolean().optional(),
}).strict();

export function idempotencyKey(req: Request): string {
  const key = req.get('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9_-]{1,128}$/.test(key)) throw ApiError.badRequest('A valid Idempotency-Key header is required.');
  return key;
}

export function createDispatchRouter(service: DispatchService, matching: MatchingService, verifier?: TokenVerifier) {
  const router = Router();
  const auth = authenticate(verifier);

  router.post('/reservations', auth, authorize('VOLUNTEER', 'ADMIN'), validate({ body: claimSchema }), asyncHandler(async (req, res) => {
    res.status(201).json({ data: await service.claim(req.user!, req.body, idempotencyKey(req)) });
  }));
  router.post('/reservations/:id/confirm', auth, authorize('VOLUNTEER', 'ADMIN'), validate({ params: idParamSchema }), asyncHandler(async (req, res) => {
    res.json({ data: await service.confirm(req.user!, String(req.params.id)) });
  }));
  router.post('/reservations/:id/cancel', auth, authorize('VOLUNTEER', 'ADMIN'), validate({ params: idParamSchema }), asyncHandler(async (req, res) => {
    res.json({ data: await service.release(String(req.params.id), req.user!) });
  }));
  router.post('/deliveries/:id/pickup', auth, authorize('VOLUNTEER'), validate({ params: idParamSchema, body: tokenSchema }), asyncHandler(async (req, res) => {
    res.json({ data: await service.pickup(req.user!, String(req.params.id), req.body.qrTokenId) });
  }));
  router.post('/deliveries/:id/complete', auth, authorize('VOLUNTEER', 'SHELTER_OPERATOR'), validate({ params: idParamSchema, body: receiptSchema }), asyncHandler(async (req, res) => {
    res.json({ data: await service.complete(req.user!, String(req.params.id), req.body, idempotencyKey(req)) });
  }));
  router.get('/deliveries/:id', auth, authorize('VOLUNTEER'), validate({ params: idParamSchema }), asyncHandler(async (req, res) => {
    const delivery = await service.delivery(String(req.params.id));
    if (delivery.volunteerId !== req.user!.userId) throw ApiError.forbidden();
    res.json({ data: { ...delivery, ...await service.deliveryRoute(delivery) } });
  }));
  router.get('/volunteers/tasks', auth, authorize('VOLUNTEER'), validate({ query: paginationQuerySchema }), asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.output<typeof paginationQuerySchema>;
    res.json(await service.tasks(req.user!, query.limit, query.cursor));
  }));
  router.get('/volunteers/offers', auth, authorize('VOLUNTEER'), validate({ query: paginationQuerySchema }), asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.output<typeof paginationQuerySchema>;
    res.json(await matching.offers(req.user!.userId, query.limit, query.cursor));
  }));
  router.get('/shelters/receipts', auth, authorize('SHELTER_OPERATOR'), validate({ query: paginationQuerySchema }), asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.output<typeof paginationQuerySchema>;
    res.json(await service.tasks(req.user!, query.limit, query.cursor));
  }));
  router.post('/matching/recommend', auth, authorize('ADMIN'), validate({ body: matchingSchema }), asyncHandler(async (req, res) => {
    res.json({ data: await matching.recommend(req.body) });
  }));
  return router;
}
