import type { AuthenticatedUser } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import type { InventoryService } from '../inventory/inventory.service';
import type { SheltersService } from '../shelters/shelters.service';
import type { AdminMapDataResponse, MapCentreMarker, MapRequestMarker } from './admin.types';

export class AdminService {
  private readonly inventoryService: InventoryService;
  private readonly sheltersService: SheltersService;

  constructor(inventoryService: InventoryService, sheltersService: SheltersService) {
    this.inventoryService = inventoryService;
    this.sheltersService = sheltersService;
  }

  async getMapData(user: AuthenticatedUser): Promise<AdminMapDataResponse> {
    if (user.role !== 'ADMIN') {
      throw ApiError.forbidden('Only administrators can access operational map data');
    }

    const [centresResult, openRequestsResult] = await Promise.all([
      this.inventoryService.listCentres(50),
      this.sheltersService.listOpenRequests({ limit: 50 }),
    ]);

    const centres: MapCentreMarker[] = await Promise.all(
      centresResult.items.map(async (centre) => {
        const inv = await this.inventoryService.getCentreInventory(user, centre.centerId);
        return {
          centerId: centre.centerId,
          name: centre.name,
          location: centre.location,
          latitude: centre.latitude,
          longitude: centre.longitude,
          geohash: centre.geohash,
          status: centre.status,
          inventory: inv.items.map((stock) => ({
            itemType: stock.itemType,
            available: stock.available,
            reserved: stock.reserved,
            pickedUp: stock.pickedUp,
            delivered: stock.delivered,
            totalReceived: stock.totalReceived,
          })),
        };
      }),
    );

    const openRequests: MapRequestMarker[] = openRequestsResult.items.map((req) => ({
      requestId: req.requestId,
      shelterId: req.shelterId,
      urgency: req.urgency,
      status: req.status,
      items: req.items,
      createdAt: req.createdAt,
    }));

    return {
      centres,
      openRequests,
      generatedAt: new Date().toISOString(),
    };
  }
}
