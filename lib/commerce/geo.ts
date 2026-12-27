export const CITIES: Record<string, { lat: number; lng: number; area: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, area: "MG Road" },
  Mumbai: { lat: 19.076, lng: 72.8777, area: "Bandra Kurla Complex" },
  Delhi: { lat: 28.6139, lng: 77.209, area: "Connaught Place" },
  Hyderabad: { lat: 17.385, lng: 78.4867, area: "Abids" },
  Chennai: { lat: 13.0827, lng: 80.2707, area: "Egmore" },
  Pune: { lat: 18.5204, lng: 73.8567, area: "Shivajinagar" },
};

const CITY_ALIASES: Record<string, string> = {
  bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai",
};

export function normaliseCity(input: string): string | null {
  const key = input.trim().toLowerCase();
  return CITY_ALIASES[key]
    ?? Object.keys(CITIES).find((city) => city.toLowerCase() === key)
    ?? null;
}

type Point = { lat: number; lng: number };

/** Straight-line distance on a sphere (the haversine formula). */
export function distanceKm(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const SPEED_KMPH = 25;                     // a scooter in Indian city traffic

export function travelMinutes(from: Point, to: Point): number {
  return Math.ceil((distanceKm(from, to) / SPEED_KMPH) * 60);
}

