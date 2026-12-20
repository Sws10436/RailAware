import { useEffect, useRef, useState } from 'react';
import { MapPin, Navigation } from 'lucide-react';
import type { AlternativeOption, JourneyLeg, PassengerLocation, Station } from '../types';

declare global {
  interface Window {
    google?: {
      maps?: {
        Map: new (el: HTMLElement, opts: Record<string, unknown>) => unknown;
        Marker: new (opts: Record<string, unknown>) => unknown;
        Polyline: new (opts: Record<string, unknown>) => unknown;
        LatLngBounds: new () => {
          extend: (pos: { lat: number; lng: number }) => void;
        };
      };
    };
  }
}

export function JourneyMap({
  legs,
  stations,
  passengerLocation,
  selectedAlternative,
}: {
  legs: JourneyLeg[];
  stations: Station[];
  passengerLocation?: PassengerLocation;
  selectedAlternative?: AlternativeOption | null;
}) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const apiKey = import.meta.env.VITE_DEMO_MODE === 'true' ? undefined : (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined);
  const [mapsReady, setMapsReady] = useState(false);

  const stationMap = new Map(stations.map((s) => [s.stationCode.toUpperCase(), s]));

  // Ordered sequence of station codes & names from the actual legs
  const orderedNodes: Array<{
    stationCode: string;
    stationName: string;
    latitude: number;
    longitude: number;
    hasCoords: boolean;
  }> = [];

  for (const leg of legs) {
    const pushNode = (code: string, name: string) => {
      const upper = code.toUpperCase();
      if (orderedNodes.some((n) => n.stationCode === upper)) return;
      const st = stationMap.get(upper);
      const hasCoords = Boolean(st && (st.latitude !== 0 || st.longitude !== 0));
      orderedNodes.push({
        stationCode: upper,
        stationName: st?.stationName || name,
        latitude: st?.latitude ?? 0,
        longitude: st?.longitude ?? 0,
        hasCoords,
      });
    };
    pushNode(leg.boardingStationCode, leg.boardingStationName);
    pushNode(leg.destinationStationCode, leg.destinationStationName);
  }

  const geoNodes = orderedNodes.filter((n) => n.hasCoords);
  const hasFullGeoCorridor = geoNodes.length >= 2;

  useEffect(() => {
    if (!apiKey || !mapRef.current || !hasFullGeoCorridor) return;

    const initMap = () => {
      const gm = window.google?.maps;
      if (!gm || !mapRef.current) return;

      const center = geoNodes[0]
        ? { lat: geoNodes[0].latitude, lng: geoNodes[0].longitude }
        : { lat: 21.15, lng: 79.08 };

      const map = new gm.Map(mapRef.current, {
        center,
        zoom: 6,
        mapTypeControl: false,
        streetViewControl: false,
      });

      const bounds = new gm.LatLngBounds();
      const railPath: Array<{ lat: number; lng: number }> = [];

      geoNodes.forEach((st) => {
        const pos = { lat: st.latitude, lng: st.longitude };
        railPath.push(pos);
        bounds.extend(pos);
        new gm.Marker({
          position: pos,
          map,
          title: `${st.stationName} (${st.stationCode})`,
        });
      });

      if (railPath.length >= 2) {
        new gm.Polyline({
          path: railPath,
          geodesic: true,
          strokeColor: '#4338CA',
          strokeOpacity: 0.95,
          strokeWeight: 4,
          map,
        });
      }

      if (passengerLocation) {
        const pPos = { lat: passengerLocation.latitude, lng: passengerLocation.longitude };
        bounds.extend(pPos);
        new gm.Marker({
          position: pPos,
          map,
          title: 'Live Passenger GPS Location',
        });
      }

      if (selectedAlternative?.metadata?.polylinePoints?.length) {
        new gm.Polyline({
          path: selectedAlternative.metadata.polylinePoints,
          geodesic: true,
          strokeColor: '#EA580C',
          strokeOpacity: 0.95,
          strokeWeight: 4,
          map,
        });
      }
    };

    if (window.google?.maps) {
      setMapsReady(true);
      initMap();
      return;
    }

    const scriptId = 'fogmode-gmaps-script';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}`;
      script.async = true;
      script.onload = () => {
        setMapsReady(true);
        initMap();
      };
      document.head.appendChild(script);
    }
  }, [apiKey, hasFullGeoCorridor, legs, passengerLocation, selectedAlternative]);

  // SVG Coordinate projection when geo coordinates are present, else clean schematic corridor
  const allGeoPoints = [
    ...geoNodes.map((s) => ({
      lat: s.latitude,
      lng: s.longitude,
    })),
    ...(passengerLocation
      ? [{ lat: passengerLocation.latitude, lng: passengerLocation.longitude }]
      : []),
  ];

  const lats = allGeoPoints.map((p) => p.lat);
  const lngs = allGeoPoints.map((p) => p.lng);
  const minLat = lats.length ? Math.min(...lats) - 0.8 : 12;
  const maxLat = lats.length ? Math.max(...lats) + 0.8 : 26;
  const minLng = lngs.length ? Math.min(...lngs) - 0.8 : 74;
  const maxLng = lngs.length ? Math.max(...lngs) + 0.8 : 86;

  const projectGeo = (lat: number, lng: number) => {
    const x = ((lng - minLng) / Math.max(0.1, maxLng - minLng)) * 500 + 50;
    const y = 250 - ((lat - minLat) / Math.max(0.1, maxLat - minLat)) * 200;
    return { x, y };
  };

  // Schematic positions evenly distributed left-to-right for stations without lat/lng
  const projectSchematic = (idx: number, total: number) => {
    const x = total <= 1 ? 300 : 70 + (idx / (total - 1)) * 460;
    const y = 145;
    return { x, y };
  };

  const renderedNodes = hasFullGeoCorridor
    ? geoNodes.map((n) => ({ ...n, ...projectGeo(n.latitude, n.longitude) }))
    : orderedNodes.map((n, idx) => ({ ...n, ...projectSchematic(idx, orderedNodes.length) }));

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Navigation className="w-4 h-4 text-[#4338CA]" />
          <h3 className="text-sm font-semibold text-[#0F172A]">{import.meta.env.VITE_DEMO_MODE === 'true' ? 'Illustrative Journey Route' : 'Route & Live Location Map'}</h3>
        </div>
        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#4338CA]">
          {apiKey && mapsReady && hasFullGeoCorridor
            ? 'Google Maps Live'
            : hasFullGeoCorridor
              ? 'Corridor Coordinate Map'
              : 'Schematic Route View'}
        </span>
      </div>

      {apiKey && hasFullGeoCorridor ? (
        <div ref={mapRef} className="w-full h-72 bg-[#F8FAFC]" />
      ) : (
        <div className="relative bg-[#F8FAFC] p-3">
          <svg viewBox="0 0 600 300" className="w-full h-64 rounded-xl bg-white border border-slate-200">
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#f1f5f9" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="600" height="300" fill="url(#grid)" />

            {/* Active Rail Route Path (Electric Indigo #4338CA) */}
            {renderedNodes.length >= 2 && (
              <polyline
                fill="none"
                stroke="#4338CA"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={renderedNodes.map((n) => `${n.x},${n.y}`).join(' ')}
              />
            )}

            {/* Selected Alternative Road/Transit Polyline */}
            {hasFullGeoCorridor &&
              selectedAlternative?.metadata?.polylinePoints &&
              selectedAlternative.metadata.polylinePoints.length >= 2 && (
                <polyline
                  fill="none"
                  stroke="#EA580C"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  points={selectedAlternative.metadata.polylinePoints
                    .map((pt) => {
                      const { x, y } = projectGeo(pt.lat, pt.lng);
                      return `${x},${y}`;
                    })
                    .join(' ')}
                />
              )}

            {/* Station Nodes */}
            {renderedNodes.map((st, idx) => {
              const isEndpoint = idx === 0 || idx === renderedNodes.length - 1;
              return (
                <g key={st.stationCode}>
                  <circle
                    cx={st.x}
                    cy={st.y}
                    r={isEndpoint ? 8 : 6.5}
                    fill={isEndpoint ? '#0F172A' : '#4338CA'}
                    stroke="#ffffff"
                    strokeWidth="2.5"
                  />
                  <text
                    x={st.x}
                    y={st.y - 14}
                    textAnchor="middle"
                    className="fill-[#0F172A] text-[12px] font-bold"
                  >
                    {st.stationCode}
                  </text>
                  {!hasFullGeoCorridor && (
                    <text
                      x={st.x}
                      y={st.y + 22}
                      textAnchor="middle"
                      className="fill-slate-500 text-[9px] font-medium"
                    >
                      {st.stationName.slice(0, 16)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Live Passenger GPS Pin (Kinetic Mint #10B981) */}
            {passengerLocation && hasFullGeoCorridor && (
              <g>
                {(() => {
                  const { x, y } = projectGeo(
                    passengerLocation.latitude,
                    passengerLocation.longitude,
                  );
                  return (
                    <>
                      <circle cx={x} cy={y} r="14" fill="#10B981" fillOpacity="0.22" />
                      <circle cx={x} cy={y} r="7" fill="#10B981" stroke="#fff" strokeWidth="2.5" />
                      <text
                        x={x}
                        y={y + 21}
                        textAnchor="middle"
                        className="fill-[#0F172A] text-[10px] font-bold"
                      >
                        LIVE GPS
                      </text>
                    </>
                  );
                })()}
              </g>
            )}
          </svg>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 px-1">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#0F172A]">
                <span className="w-3.5 h-1 rounded bg-[#4338CA] inline-block" /> Active Rail Path
              </span>
              {selectedAlternative && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-1 rounded bg-orange-600 inline-block" /> Alternative Route
                </span>
              )}
              {passengerLocation && (
                <span className="inline-flex items-center gap-1.5 text-[#10B981] font-semibold">
                  <MapPin className="w-3.5 h-3.5" /> Passenger GPS (
                  {passengerLocation.remainingDistanceKm} km to{' '}
                  {passengerLocation.destinationStationCode})
                </span>
              )}
            </div>
            {!apiKey && (
              <span className="text-[11px] text-slate-400">
                {import.meta.env.VITE_DEMO_MODE === 'true' ? 'Illustrative route only; not live navigation.' : 'Set VITE_GOOGLE_MAPS_API_KEY for live map tiles'}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
