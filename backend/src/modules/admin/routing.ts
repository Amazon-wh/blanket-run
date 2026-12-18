import {
  CalculateRouteMatrixCommand, CalculateRoutesCommand, GeoRoutesClient, OptimizeWaypointsCommand,
} from '@aws-sdk/client-geo-routes';
import { haversineDistanceKm, type GeoPoint } from '../../utils/geo';

export interface RouteStop { stopId: string; label: string; location: GeoPoint }
export interface RouteInput { origin: GeoPoint; stops: RouteStop[]; roundTrip: boolean; preserveOrder?: boolean }
interface RouteResult {
  orderedStops: Array<RouteStop & { sequence: number; legDistanceKm: number; legDurationMinutes: number }>;
  totalDistanceKm: number;
  totalDurationMinutes: number;
  source: 'AMAZON_LOCATION' | 'HAVERSINE_ESTIMATE';
  geometry: Array<[number, number]> | null;
}
export interface RouteProvider { route(input: RouteInput, signal: AbortSignal): Promise<RouteResult> }

function buildResult(stops: RouteStop[], legs: Array<{ distance: number; minutes: number }>, source: RouteResult['source'], geometry: RouteResult['geometry']): RouteResult {
  return {
    orderedStops: stops.map((stop, i) => ({
      ...stop, sequence: i + 1, legDistanceKm: legs[i].distance, legDurationMinutes: legs[i].minutes,
    })),
    totalDistanceKm: legs.reduce((total, leg) => total + leg.distance, 0),
    totalDurationMinutes: legs.reduce((total, leg) => total + leg.minutes, 0),
    source, geometry,
  };
}

const position = ({ latitude, longitude }: GeoPoint) => [longitude, latitude];
class AmazonRouteProvider implements RouteProvider {
  private readonly client = new GeoRoutesClient({ maxAttempts: 1 });

  async route(input: RouteInput, abortSignal: AbortSignal) {
    let stops = [...input.stops];
    if (!input.preserveOrder && (stops.length > 2 || (input.roundTrip && stops.length > 1))) {
      const waypoints = input.roundTrip ? stops : stops.slice(0, -1);
      const destination = input.roundTrip ? input.origin : stops[stops.length - 1].location;
      const response = await this.client.send(new OptimizeWaypointsCommand({
        Origin: position(input.origin), Destination: position(destination), TravelMode: 'Car',
        Waypoints: waypoints.map(({ stopId, location }) => ({ Id: stopId, Position: position(location) })),
      }), { abortSignal });
      const ordered = (response.OptimizedWaypoints ?? []).flatMap(({ Id }) => {
        const stop = waypoints.find(({ stopId }) => stopId === Id);
        return stop ? [stop] : [];
      });
      if (new Set(ordered.map(({ stopId }) => stopId)).size !== waypoints.length) throw new Error('Incomplete waypoint response');
      stops = input.roundTrip ? ordered : [...ordered, stops[stops.length - 1]];
    }
    const endpoints = input.roundTrip ? [...stops.map(({ location }) => location), input.origin] : stops.map(({ location }) => location);
    const origins = [input.origin, ...endpoints.slice(0, -1)];
    const [matrix, path] = await Promise.all([
      this.client.send(new CalculateRouteMatrixCommand({
        Origins: origins.map((point) => ({ Position: position(point) })),
        Destinations: endpoints.map((point) => ({ Position: position(point) })), TravelMode: 'Car',
      }), { abortSignal }),
      this.client.send(new CalculateRoutesCommand({
        Origin: position(input.origin), Destination: position(endpoints[endpoints.length - 1]),
        Waypoints: endpoints.slice(0, -1).map((point) => ({ Position: position(point) })),
        TravelMode: 'Car', LegGeometryFormat: 'Simple',
      }), { abortSignal }),
    ]);
    const legs = endpoints.map((_, index) => {
      const leg = matrix.RouteMatrix?.[index]?.[index];
      if (leg?.Distance === undefined || leg.Duration === undefined) throw new Error('Incomplete route matrix');
      return { distance: leg.Distance / 1000, minutes: leg.Duration / 60 };
    });
    const routeLegs = path.Routes?.[0]?.Legs;
    if (!routeLegs?.length || routeLegs.some((leg) => !leg.Geometry?.LineString?.length)) throw new Error('Route lacks geometry');
    const geometry = routeLegs.flatMap((leg) =>
      leg.Geometry!.LineString!.map(([longitude, latitude]): [number, number] => [latitude, longitude]));
    return buildResult(stops, legs, 'AMAZON_LOCATION', geometry);
  }
}

export class RoutingService {
  constructor(private readonly provider?: RouteProvider) {}

  async optimize(input: RouteInput): Promise<RouteResult> {
    if (this.provider) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          this.provider.route(input, controller.signal),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => { controller.abort(); reject(new Error('Route provider timeout')); }, 3000);
          }),
        ]);
      } catch {
        // Route estimates remain available if the provider rejects the route.
      } finally {
        clearTimeout(timer);
      }
    }

    const remaining = [...input.stops];
    const last = !input.roundTrip && !input.preserveOrder ? remaining.pop() : undefined;
    const ordered: RouteStop[] = [];
    const legs: Array<{ distance: number; minutes: number }> = [];
    let origin = input.origin;
    function append(point: GeoPoint) {
      const distance = haversineDistanceKm(origin, point);
      legs.push({ distance, minutes: distance * 2.4 });
      origin = point;
    }
    while (remaining.length > 0) {
      if (!input.preserveOrder) remaining.sort((a, b) => haversineDistanceKm(origin, a.location) - haversineDistanceKm(origin, b.location));
      const stop = remaining.shift()!;
      ordered.push(stop);
      append(stop.location);
    }
    if (last) {
      ordered.push(last);
      append(last.location);
    }
    if (input.roundTrip) append(input.origin);
    return buildResult(ordered, legs, 'HAVERSINE_ESTIMATE', null);
  }
}

export function createRoutingService() {
  return new RoutingService(process.env.ROUTE_PROVIDER === 'amazon' ? new AmazonRouteProvider() : undefined);
}
