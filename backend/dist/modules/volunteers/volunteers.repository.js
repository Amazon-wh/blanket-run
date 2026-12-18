"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VolunteersRepository = void 0;
const dynamodb_1 = require("../../config/dynamodb");
function mapVolunteerProfile(item) {
    return {
        volunteerId: String(item.volunteerId ?? ''),
        name: String(item.name ?? ''),
        location: String(item.location ?? ''),
        latitude: Number(item.latitude ?? 0),
        longitude: Number(item.longitude ?? 0),
        geohash: String(item.geohash ?? ''),
        availability: item.availability ?? 'OFFLINE',
        vehicleType: item.vehicleType ?? 'FOOT',
        carryingCapacity: Number(item.carryingCapacity ?? 0),
        createdAt: String(item.createdAt ?? ''),
        updatedAt: String(item.updatedAt ?? ''),
    };
}
class VolunteersRepository {
    db;
    constructor(db = new dynamodb_1.DynamoRepository()) {
        this.db = db;
    }
    async getProfile(volunteerId) {
        const item = await this.db.getItem(dynamodb_1.KeyBuilder.volunteer(volunteerId));
        return item ? mapVolunteerProfile(item) : null;
    }
    async upsertProfile(profile) {
        const key = dynamodb_1.KeyBuilder.volunteer(profile.volunteerId);
        const setGsi3 = profile.availability === 'AVAILABLE';
        await this.db.putItem({
            ...key,
            entityType: 'VOLUNTEER',
            GSI2PK: `GEO#${profile.geohash}`,
            GSI2SK: `VOLUNTEER#${profile.volunteerId}`,
            ...(setGsi3
                ? {
                    GSI3PK: 'VOLUNTEER#AVAILABLE',
                    GSI3SK: `${profile.geohash}#${profile.volunteerId}`,
                }
                : {}),
            ...profile,
        });
        return profile;
    }
    async updateAvailability(params) {
        const key = dynamodb_1.KeyBuilder.volunteer(params.volunteerId);
        const setParts = [
            'entityType = if_not_exists(entityType, :entityType)',
            'volunteerId = if_not_exists(volunteerId, :volunteerId)',
            '#name = if_not_exists(#name, :defaultName)',
            '#location = if_not_exists(#location, :defaultLocation)',
            'vehicleType = if_not_exists(vehicleType, :defaultVehicleType)',
            'carryingCapacity = if_not_exists(carryingCapacity, :defaultCapacity)',
            'createdAt = if_not_exists(createdAt, :updatedAt)',
            'availability = :availability',
            'updatedAt = :updatedAt',
        ];
        const exprValues = {
            ':entityType': 'VOLUNTEER',
            ':volunteerId': params.volunteerId,
            ':defaultName': 'Volunteer',
            ':defaultLocation': '',
            ':defaultVehicleType': 'FOOT',
            ':defaultCapacity': 10,
            ':availability': params.status,
            ':updatedAt': params.updatedAt,
        };
        const exprNames = {
            '#name': 'name',
            '#location': 'location',
        };
        if (params.latitude !== undefined &&
            params.longitude !== undefined &&
            params.geohash !== undefined) {
            setParts.push('latitude = :lat', 'longitude = :lon', 'geohash = :geohash', 'GSI2PK = :gsi2pk', 'GSI2SK = :gsi2sk');
            exprValues[':lat'] = params.latitude;
            exprValues[':lon'] = params.longitude;
            exprValues[':geohash'] = params.geohash;
            exprValues[':gsi2pk'] = `GEO#${params.geohash}`;
            exprValues[':gsi2sk'] = `VOLUNTEER#${params.volunteerId}`;
        }
        let updateExpression;
        if (params.status === 'AVAILABLE') {
            if (!params.geohash) {
                throw new Error('geohash is required when setting volunteer status to AVAILABLE');
            }
            setParts.push('GSI3PK = :gsi3pk', 'GSI3SK = :gsi3sk');
            exprValues[':gsi3pk'] = 'VOLUNTEER#AVAILABLE';
            exprValues[':gsi3sk'] = `${params.geohash}#${params.volunteerId}`;
            updateExpression = `SET ${setParts.join(', ')}`;
        }
        else {
            updateExpression = `SET ${setParts.join(', ')} REMOVE GSI3PK, GSI3SK`;
        }
        const result = await this.db.updateItem(key, {
            UpdateExpression: updateExpression,
            ExpressionAttributeNames: exprNames,
            ExpressionAttributeValues: exprValues,
            ReturnValues: 'ALL_NEW',
        });
        return mapVolunteerProfile(result.Attributes ?? {});
    }
}
exports.VolunteersRepository = VolunteersRepository;
//# sourceMappingURL=volunteers.repository.js.map