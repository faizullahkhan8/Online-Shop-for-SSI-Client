import { validPosition } from "../utils/location.js";
import { toast } from "react-toastify";
import { useState, useEffect, useRef } from "react";
import { MapContainer, TileLayer, Marker, Circle, useMapEvents, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { Locate } from "lucide-react";

// Explicitly define the default marker icon using reliable unpkg URLs
// This avoids React prototype pollution where the icon changes or breaks across different pages
const defaultIcon = new L.Icon({
    iconUrl: "https://unpkg.com/leaflet@1.7.1/dist/images/marker-icon.png",
    iconRetinaUrl: "https://unpkg.com/leaflet@1.7.1/dist/images/marker-icon-2x.png",
    shadowUrl: "https://unpkg.com/leaflet@1.7.1/dist/images/marker-shadow.png",
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    shadowSize: [41, 41]
});

const LocateControl = ({ setPosition, label }) => {
    const map = useMap();
    const [locating, setLocating] = useState(false);

    const handleLocate = () => {
        setLocating(true);
        if ("geolocation" in navigator) {
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    const newPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                    setPosition(newPos);
                    map.flyTo([newPos.lat, newPos.lng], 15, { animate: true, duration: 1 });
                    setLocating(false);
                },
                (err) => {
                    const instruction = label ? "Enter your address manually or place a pin on the map." : "Select your location on the map.";
                    toast.error(`${err.code === 1 ? "Location permission denied." : "Unable to find your location."} ${instruction}`);
                    setLocating(false);
                }, { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true }
            );
        } else {
            toast.error(label ? "Location is unavailable. Enter your address manually." : "Location is unavailable. Select your location on the map.");
            setLocating(false);
        }
    };

    return (
        <div className="leaflet-bottom leaflet-right" style={{ marginBottom: '20px', marginRight: '10px' }}>
            <div className="leaflet-control leaflet-bar">
                <button 
                    type="button"
                    className={`bg-white hover:bg-gray-50 flex items-center justify-center gap-2 transition-colors shadow-sm ${label ? "min-h-11 px-3 text-sm font-semibold" : "size-[34px]"}`}
                    style={{ cursor: locating ? 'wait' : 'pointer' }}
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleLocate();
                    }}
                    disabled={locating}
                    aria-label={label ? undefined : "Use my current location"}
                    title="Focus on my location"
                >
                    <Locate aria-hidden="true" size={18} className={locating ? "animate-pulse text-blue-500" : "text-gray-700"} />
                    {label && <span>{locating ? "Locating…" : label}</span>}
                </button>
            </div>
        </div>
    );
};

const LocationMarker = ({ position, setPosition }) => {
    const markerRef = useRef(null);
    
    useMapEvents({
        click(e) {
            setPosition(e.latlng);
        },
        dblclick(e) {
            setPosition(e.latlng);
        }
    });

    return !position || position.lat === undefined ? null : (
        <Marker 
            draggable={true}
            eventHandlers={{
                dragend() {
                    const marker = markerRef.current;
                    if (marker != null) {
                        setPosition(marker.getLatLng());
                    }
                },
            }}
            position={position} 
            ref={markerRef}
            icon={defaultIcon}
        />
    );
};

const fitDeliveryRadius = (map, position, radiusKm) => {
    if (position && radiusKm > 0 && map.getContainer().clientWidth > 0) {
        map.fitBounds(L.latLng(position.lat, position.lng).toBounds(radiusKm * 2000), { padding: [24, 24], maxZoom: 14, animate: false });
    }
};

const MapSizeObserver = ({ position, radiusKm }) => {
    const map = useMap();
    useEffect(() => {
        const container = map.getContainer();
        const observer = new ResizeObserver(() => {
            if (container.isConnected && container.clientWidth > 0) {
                map.invalidateSize({ pan: false });
                fitDeliveryRadius(map, position, radiusKm);
            }
        });
        observer.observe(container);
        return () => observer.disconnect();
    }, [map, position?.lat, position?.lng, radiusKm]);
    return null;
};

const Recenter = ({ position, radiusKm }) => {
    const map = useMap();
    useEffect(() => {
        if (!position) return;
        if (radiusKm > 0) {
            fitDeliveryRadius(map, position, radiusKm);
        } else map.setView([position.lat, position.lng], Math.max(map.getZoom(), 14));
    }, [map, position?.lat, position?.lng, radiusKm]);
    return null;
};

const LocationPicker = ({ position, setPosition, className = "h-64", radiusKm = 0, locateLabel }) => {
    position = validPosition(position);
    radiusKm = Number.isFinite(radiusKm) && radiusKm >= 0.01 ? radiusKm : 0;
    const defaultCenter = [33.6844, 73.0479]; // Islamabad as default

    return (
        <div className={`w-full ${className} bg-gray-100 rounded-lg overflow-hidden border border-gray-200 z-0 relative`}>
            <MapContainer
                center={position ? [position.lat, position.lng] : defaultCenter}
                zoom={12}
                scrollWheelZoom={true}
                doubleClickZoom={false}
                style={{ height: "100%", width: "100%", zIndex: 0 }}
            >
                <TileLayer
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    attribution='&copy; OpenStreetMap contributors'
                />
                {position && radiusKm > 0 && <Circle center={[position.lat, position.lng]} radius={radiusKm * 1000}
                    pathOptions={{ color: "#4d8d3a", fillColor: "#4d8d3a", fillOpacity: 0.12, weight: 2 }} interactive={false} />}
                <LocationMarker position={position} setPosition={setPosition} />
                <LocateControl setPosition={setPosition} label={locateLabel} />
                <MapSizeObserver position={position} radiusKm={radiusKm} />
                <Recenter position={position} radiusKm={radiusKm} />
            </MapContainer>
        </div>
    );
};

export default LocationPicker;
