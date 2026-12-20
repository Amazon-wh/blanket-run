import { GeoPlacesClient, GeocodeCommand } from '@aws-sdk/client-geo-places';
import { getEnv } from '../../config/env';
import { ApiError } from '../../utils/ApiError';

export async function searchPickupLocations(query: string, language: 'en' | 'hi') {
  const client = new GeoPlacesClient({ region: getEnv().AWS_REGION, maxAttempts: 1 });
  try {
    const result = await client.send(new GeocodeCommand({
      QueryText: query, Language: language, MaxResults: 5, IntendedUse: 'Storage',
      BiasPosition: [85.1376, 25.5941], Filter: { IncludeCountries: ['IND'] },
    }), { abortSignal: AbortSignal.timeout(7_000) });
    return (result.ResultItems ?? []).flatMap(({ Title, Address, Position }) => {
      const [longitude, latitude] = Position ?? [];
      const label = Address?.Label ?? Title;
      return label && Number.isFinite(latitude) && Number.isFinite(longitude)
        ? [{ label, location: { latitude, longitude } }] : [];
    });
  } catch {
    throw ApiError.serviceUnavailable('Pickup search is unavailable. You can still place a pin on the map.');
  } finally {
    client.destroy();
  }
}
