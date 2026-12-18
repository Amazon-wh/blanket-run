import { DynamoRepository, KeyBuilder, isConditionalCheckFailure } from '../config/dynamodb';
import type { ItemType, VehicleType, VolunteerAvailability } from '../types/common.types';
import { encodeGeohash } from '../utils/geohash';
import { assertLocalDynamoDbEndpoint } from './dynamodb-safety';

const SEED_TIMESTAMP = '2026-12-18T00:00:00.000Z';
const REMOTE_CONFIRMATION_TOKEN = 'I_UNDERSTAND_THIS_WRITES_TO_AWS';

export interface SeedSafetyOptions {
  nodeEnv?: string;
  dynamoDbEndpoint?: string;
  tableName?: string;
  argv?: string[];
  allowRemoteSeed?: string;
}

const PRODUCTION_TABLE_PATTERN = /(^|[-_])prod(uction)?($|[-_])|prod/i;

export function assertSeedSafety(options: SeedSafetyOptions): { mode: 'local' | 'remote' } {
  if (options.nodeEnv === 'production') {
    throw new Error('Seed script is forbidden when NODE_ENV=production.');
  }

  if (options.tableName && PRODUCTION_TABLE_PATTERN.test(options.tableName)) {
    throw new Error(
      `Refusing to seed production-named table "${options.tableName}".`,
    );
  }

  const allowRemoteFlag = options.argv?.includes('--allow-remote') ?? false;
  const hasRemoteConfirmation = options.allowRemoteSeed === REMOTE_CONFIRMATION_TOKEN;

  if (!options.dynamoDbEndpoint) {
    if (allowRemoteFlag && hasRemoteConfirmation) {
      if (options.nodeEnv !== 'development') {
        throw new Error(
          'Remote seeding requires NODE_ENV=development in addition to explicit opt-in flags.',
        );
      }
      return { mode: 'remote' };
    }
    throw new Error(
      'Refusing to seed remote AWS DynamoDB by default. Set DYNAMODB_ENDPOINT=http://localhost:8000 for local seeding, or pass --allow-remote with ALLOW_REMOTE_SEED=I_UNDERSTAND_THIS_WRITES_TO_AWS and NODE_ENV=development.',
    );
  }

  assertLocalDynamoDbEndpoint(options.dynamoDbEndpoint);
  return { mode: 'local' };
}

interface CentreSeedSpec {
  centerId: string;
  name: string;
  location: string;
  latitude: number;
  longitude: number;
  operatorUserIds: string[];
  stock: Record<ItemType, number>;
}

interface ShelterSeedSpec {
  shelterId: string;
  name: string;
  location: string;
  latitude: number;
  longitude: number;
  phone: string;
  email: string;
}

interface VolunteerSeedSpec {
  volunteerId: string;
  name: string;
  location: string;
  latitude: number;
  longitude: number;
  availability: VolunteerAvailability;
  vehicleType: VehicleType;
  carryingCapacity: number;
}

const CENTRE_SEEDS: readonly CentreSeedSpec[] = [
  {
    centerId: 'C101',
    name: 'Patna Junction Relief Hub (Sample)',
    location: 'Station Road, Patna Junction, Patna',
    latitude: 25.6039,
    longitude: 85.1372,
    operatorUserIds: ['seed-centre-operator', 'op-c101'],
    stock: { BLANKET: 80, JACKET: 45 },
  },
  {
    centerId: 'C102',
    name: 'Kankarbagh Winter Depot (Sample)',
    location: 'Main Road, Kankarbagh, Patna',
    latitude: 25.5988,
    longitude: 85.1614,
    operatorUserIds: ['seed-centre-operator', 'op-c102'],
    stock: { BLANKET: 60, JACKET: 30 },
  },
  {
    centerId: 'C103',
    name: 'Boring Road Collection Centre (Sample)',
    location: 'Boring Canal Road, Patna',
    latitude: 25.6152,
    longitude: 85.1145,
    operatorUserIds: ['seed-centre-operator', 'op-c103'],
    stock: { BLANKET: 40, JACKET: 25 },
  },
  {
    centerId: 'C104',
    name: 'Danapur Community Warehouse (Sample)',
    location: 'Bailey Road, Danapur, Patna',
    latitude: 25.6208,
    longitude: 85.0504,
    operatorUserIds: ['seed-centre-operator', 'op-c104'],
    stock: { BLANKET: 50, JACKET: 20 },
  },
];

const SHELTER_SEEDS: readonly ShelterSeedSpec[] = [
  {
    shelterId: 'S101',
    name: 'Gandhi Maidan Night Shelter (Sample)',
    location: 'Gandhi Maidan North, Patna',
    latitude: 25.6155,
    longitude: 85.1415,
    phone: '+91-00000-10101',
    email: 'shelter-s101@example.test',
  },
  {
    shelterId: 'S102',
    name: 'Rajendra Nagar Rain Basera (Sample)',
    location: 'Rajendra Nagar Terminal Road, Patna',
    latitude: 25.6012,
    longitude: 85.1641,
    phone: '+91-00000-10102',
    email: 'shelter-s102@example.test',
  },
  {
    shelterId: 'S103',
    name: 'Patliputra Winter Refuge (Sample)',
    location: 'Patliputra Colony Sector 2, Patna',
    latitude: 25.6275,
    longitude: 85.1088,
    phone: '+91-00000-10103',
    email: 'shelter-s103@example.test',
  },
  {
    shelterId: 'S104',
    name: 'Phulwari Sharif Care Shelter (Sample)',
    location: 'Phulwari Sharif Main Road, Patna',
    latitude: 25.5748,
    longitude: 85.0752,
    phone: '+91-00000-10104',
    email: 'shelter-s104@example.test',
  },
];

const VOLUNTEER_SEEDS: readonly VolunteerSeedSpec[] = [
  {
    volunteerId: 'V101',
    name: 'Sample Volunteer Aarav',
    location: 'Frazer Road, Patna',
    latitude: 25.6095,
    longitude: 85.1389,
    availability: 'AVAILABLE',
    vehicleType: 'CAR',
    carryingCapacity: 40,
  },
  {
    volunteerId: 'V102',
    name: 'Sample Volunteer Meera',
    location: 'Kankarbagh Colony, Patna',
    latitude: 25.5961,
    longitude: 85.1582,
    availability: 'AVAILABLE',
    vehicleType: 'VAN',
    carryingCapacity: 80,
  },
  {
    volunteerId: 'V103',
    name: 'Sample Volunteer Kabir',
    location: 'Boring Road Crossing, Patna',
    latitude: 25.6143,
    longitude: 85.1187,
    availability: 'AVAILABLE',
    vehicleType: 'MOTORCYCLE',
    carryingCapacity: 15,
  },
  {
    volunteerId: 'V104',
    name: 'Sample Volunteer Diya',
    location: 'Ashok Rajpath, Patna',
    latitude: 25.6211,
    longitude: 85.1599,
    availability: 'AVAILABLE',
    vehicleType: 'TRUCK',
    carryingCapacity: 150,
  },
  {
    volunteerId: 'V105',
    name: 'Sample Volunteer Rohan',
    location: 'Bailey Road, Patna',
    latitude: 25.6122,
    longitude: 85.0844,
    availability: 'OFFLINE',
    vehicleType: 'CAR',
    carryingCapacity: 35,
  },
];

export function buildSeedItems(timestamp = SEED_TIMESTAMP): Array<Record<string, unknown>> {
  const items: Array<Record<string, unknown>> = [];

  for (const centre of CENTRE_SEEDS) {
    const geohash = encodeGeohash(centre.latitude, centre.longitude, 5);
    items.push({
      ...KeyBuilder.centre(centre.centerId),
      entityType: 'CENTER',
      GSI1PK: 'CENTER#ACTIVE',
      GSI1SK: `CENTER#${centre.centerId}`,
      GSI2PK: `GEO#${geohash}`,
      GSI2SK: `CENTER#${centre.centerId}`,
      centerId: centre.centerId,
      name: centre.name,
      location: centre.location,
      latitude: centre.latitude,
      longitude: centre.longitude,
      geohash,
      status: 'ACTIVE',
      operatorUserIds: centre.operatorUserIds,
      updatedAt: timestamp,
    });

    for (const itemType of ['BLANKET', 'JACKET'] as const) {
      const qty = centre.stock[itemType];
      items.push({
        ...KeyBuilder.centreStock(centre.centerId, itemType),
        entityType: 'CENTER_STOCK',
        centerId: centre.centerId,
        itemType,
        totalReceived: qty,
        available: qty,
        bundledQuantity: 0,
        reserved: 0,
        pickedUp: 0,
        delivered: 0,
        updatedAt: timestamp,
      });
    }
  }

  for (const shelter of SHELTER_SEEDS) {
    const geohash = encodeGeohash(shelter.latitude, shelter.longitude, 5);
    items.push({
      ...KeyBuilder.shelter(shelter.shelterId),
      entityType: 'SHELTER',
        GSI1PK: 'SHELTER#ACTIVE',
        GSI1SK: `SHELTER#${shelter.shelterId}`,
      GSI2PK: `GEO#${geohash}`,
      GSI2SK: `SHELTER#${shelter.shelterId}`,
      shelterId: shelter.shelterId,
      operatorUserId: 'seed-shelter-operator',
      name: shelter.name,
      location: shelter.location,
      latitude: shelter.latitude,
      longitude: shelter.longitude,
      geohash,
      contact: {
        phone: shelter.phone,
        email: shelter.email,
      },
      status: 'ACTIVE',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  for (const volunteer of VOLUNTEER_SEEDS) {
    const geohash = encodeGeohash(volunteer.latitude, volunteer.longitude, 5);
    items.push({
      ...KeyBuilder.volunteer(volunteer.volunteerId),
      entityType: 'VOLUNTEER',
      GSI2PK: `GEO#${geohash}`,
      GSI2SK: `VOLUNTEER#${volunteer.volunteerId}`,
      ...(volunteer.availability === 'AVAILABLE'
        ? {
            GSI3PK: 'VOLUNTEER#AVAILABLE',
            GSI3SK: `${geohash}#${volunteer.volunteerId}`,
          }
        : {}),
      volunteerId: volunteer.volunteerId,
      name: volunteer.name,
      location: volunteer.location,
      latitude: volunteer.latitude,
      longitude: volunteer.longitude,
      geohash,
      availability: volunteer.availability,
      vehicleType: volunteer.vehicleType,
      carryingCapacity: volunteer.carryingCapacity,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return items;
}

export interface SeedSummary {
  total: number;
  created: number;
  skipped: number;
}

export async function seedDatabase(
  repo: Pick<DynamoRepository, 'putItem'>,
  timestamp = SEED_TIMESTAMP,
): Promise<SeedSummary> {
  const items = buildSeedItems(timestamp);
  let created = 0;
  let skipped = 0;

  for (const item of items) {
    try {
      await repo.putItem(item, {
        ConditionExpression: 'attribute_not_exists(PK)',
      });
      created += 1;
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }

  return {
    total: items.length,
    created,
    skipped,
  };
}
