import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { ITEM_TYPES } from '../../types/common.types';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiError } from '../../utils/ApiError';
import { coordinatesSchema, idParamSchema, paginationQuerySchema } from '../../utils/validation';
import { idempotencyKey } from '../dispatch/dispatch.routes';
import type { AdminDispatchService } from './admin-dispatch.service';
import { mapLayers, type AdminMapService } from './admin-map.service';
import type { RoutingService } from './routing';

const id = idParamSchema.shape.id;
const reason = z.string().trim().min(1).max(500);
const leg = z.object({
  requestId: id, centerId: id, volunteerId: id, quantity: z.number().int().min(1).max(10000),
  itemType: z.enum(ITEM_TYPES), bundleId: id.optional(),
}).strict();
const assign = z.union([
  leg.extend({ overrideReason: reason.optional() }),
  z.object({ assignments: z.array(leg).min(1).max(5), overrideReason: reason.optional() }).strict(),
]);
const reassign = z.union([
  z.object({ deliveryId: id, volunteerId: id, reason }).strict(),
  z.object({ deliveryId: id, requestId: id, reason }).strict(),
]);
const routing = z.object({
  origin: coordinatesSchema,
  stops: z.array(z.object({ stopId: id, label: z.string().trim().min(1).max(150), location: coordinatesSchema }).strict()).min(1).max(8),
  roundTrip: z.boolean().default(false), preserveOrder: z.boolean().optional(),
}).strict().refine(({ stops }) => new Set(stops.map(({ stopId }) => stopId)).size === stops.length, 'Route stop IDs must be unique.');
const mapQuery = paginationQuerySchema.extend({ layer: z.enum(mapLayers).optional() });

export function createAdminRouter(service: AdminDispatchService, map: AdminMapService, routerProvider: RoutingService, verifier?: TokenVerifier) {
  const router = Router();
  const auth = authenticate(verifier);
  const admin = authorize('ADMIN');

  router.post('/dispatch/assign', auth, admin, validate({ body: assign }), asyncHandler(async (req, res) => {
    const { overrideReason, ...body } = req.body as z.output<typeof assign>;
    const assignments = 'assignments' in body ? body.assignments : [body];
    res.status(201).json({ data: await service.assign(req.user!, assignments, overrideReason, idempotencyKey(req)) });
  }));
  router.post('/dispatch/reassign', auth, admin, validate({ body: reassign }), asyncHandler(async (req, res) => {
    res.json({ data: await service.reassign(req.user!, req.body, idempotencyKey(req)) });
  }));
  router.get('/dispatch/reallocation/:id', auth, admin, validate({ params: idParamSchema }), asyncHandler(async (req, res) => {
    res.json({ data: await service.destinations(String(req.params.id)) });
  }));
  router.post('/admin/emergency', auth, admin, validate({ body: z.object({ requestId: id, reason }).strict() }), asyncHandler(async (req, res) => {
    res.json({ data: await service.emergency(req.user!, req.body.requestId, req.body.reason) });
  }));
  router.get('/admin/map-data', auth, admin, validate({ query: mapQuery }), asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.output<typeof mapQuery>;
    if (query.layer) {
      res.json(await map.page(query.layer, query.limit, query.cursor));
      return;
    }
    if (query.cursor) throw ApiError.badRequest('Choose a map layer before passing a cursor.');
    const pages = await Promise.all(mapLayers.map(async (layer) => [layer, await map.page(layer, query.limit)] as const));
    res.json({ data: Object.fromEntries(pages.map(([layer, page]) => [layer, page.data])),
      nextCursors: Object.fromEntries(pages.filter(([, page]) => page.nextCursor).map(([layer, page]) => [layer, page.nextCursor])) });
  }));
  router.get('/admin/requests/:id/audit', auth, admin, validate({ params: idParamSchema, query: paginationQuerySchema }), asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.output<typeof paginationQuerySchema>;
    res.json(await map.audit(String(req.params.id), query.limit, query.cursor));
  }));
  router.post('/routes/optimize', auth, authorize('ADMIN', 'VOLUNTEER'), validate({ body: routing }), asyncHandler(async (req, res) => {
    res.json({ data: await routerProvider.optimize(req.body) });
  }));
  return router;
}
