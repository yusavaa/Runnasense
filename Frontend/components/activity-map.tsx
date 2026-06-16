"use client";

import { useEffect, useMemo } from "react";

import { MapContainer, Polyline, TileLayer, useMap } from "react-leaflet";

type ActivityMapProps = {
  polyline?: string | null;
  containerClassName?: string;
  mapClassName?: string;
  overlayClassName?: string;
  routeWeight?: number;
  fitPadding?: [number, number];
};

function FitBounds({
  positions,
  fitPadding,
}: {
  positions: Array<[number, number]>;
  fitPadding: [number, number];
}) {
  const map = useMap();

  useEffect(() => {
    if (positions.length > 0) {
      map.fitBounds(positions, { padding: fitPadding });
    }
  }, [fitPadding, map, positions]);

  return null;
}

export function ActivityMap({
  polyline,
  containerClassName,
  mapClassName,
  overlayClassName,
  routeWeight = 4,
  fitPadding = [16, 16],
}: ActivityMapProps) {
  const positions = useMemo(() => decodePolyline(polyline), [polyline]);
  const defaultCenter: [number, number] = positions[0] ?? [-6.2, 106.8];
  const resolvedContainerClassName =
    containerClassName ??
    "relative z-0 isolate h-[260px] w-full overflow-hidden rounded-[1.75rem] border border-zinc-800 bg-zinc-900/80";
  const resolvedMapClassName =
    mapClassName ??
    "z-0 [&_.leaflet-tile]:brightness-[0.2] [&_.leaflet-tile]:contrast-[1.15] [&_.leaflet-tile]:grayscale [&_.leaflet-tile]:saturate-[0.5]";
  const resolvedOverlayClassName =
    overlayClassName ??
    "pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(250,204,21,0.08),transparent_42%),linear-gradient(180deg,rgba(9,9,11,0.06),rgba(9,9,11,0.22))]";

  return (
    <div className={resolvedContainerClassName}>
      <MapContainer
        center={defaultCenter}
        className={resolvedMapClassName}
        zoomControl={false}
        dragging={false}
        scrollWheelZoom={false}
        doubleClickZoom={false}
        touchZoom={false}
        boxZoom={false}
        keyboard={false}
        zoom={13}
        attributionControl={false}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />

        {positions.length > 0 ? (
          <>
            <Polyline
              positions={positions}
              pathOptions={{
                color: "#60a5fa",
                lineCap: "round",
                lineJoin: "round",
                opacity: 1,
                weight: routeWeight,
              }}
            />
            <FitBounds positions={positions} fitPadding={fitPadding} />
          </>
        ) : null}
      </MapContainer>
      <div className={resolvedOverlayClassName} />
    </div>
  );
}

function decodePolyline(polyline?: string | null): Array<[number, number]> {
  if (!polyline) {
    return [];
  }

  const coordinates: Array<[number, number]> = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  while (index < polyline.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;

    do {
      byte = polyline.charCodeAt(index) - 63;
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index <= polyline.length);

    const latitudeDelta = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    latitude += latitudeDelta;

    shift = 0;
    result = 0;

    do {
      byte = polyline.charCodeAt(index) - 63;
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index <= polyline.length);

    const longitudeDelta = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    longitude += longitudeDelta;

    coordinates.push([latitude / 1e5, longitude / 1e5]);
  }

  return coordinates;
}
