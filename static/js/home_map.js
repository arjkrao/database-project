(function () {
  const mapElement = document.getElementById("spotsMap");
  const searchForm = document.querySelector(".home-left .search");
  const searchInput = document.querySelector(".home-left .search-input");

  if (!mapElement || !window.L) {
    return;
  }

  const defaultCenter = [38.0356, -78.5034];
  const defaultZoom = 14;
  const map = L.map(mapElement, {
    zoomControl: true,
  }).setView(defaultCenter, defaultZoom);

  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  const markerLayer = L.layerGroup().addTo(map);
  let allSpots = [];
  let markersBySpotId = new Map();
  let placementMode = false;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => {
      const entities = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };
      return entities[character];
    });
  }

  function getVisibleSpots() {
    const query = (searchInput?.value || "").trim().toLowerCase();

    if (!query) {
      return allSpots;
    }

    return allSpots.filter((spot) => {
      const tags = Array.isArray(spot.tags) ? spot.tags.join(" ") : "";
      return `${spot.name} ${spot.description} ${spot.price} ${spot.status} ${tags}`
        .toLowerCase()
        .includes(query);
    });
  }

  function formatStatus(status) {
    const cleanedStatus = String(status || "").trim();
    if (!cleanedStatus) {
      return "";
    }

    return cleanedStatus.charAt(0).toUpperCase() + cleanedStatus.slice(1).toLowerCase();
  }

  // Navy pins for public spots, orange for private / pending ones (styled in style.css).
  function pinIcon(spot) {
    const isPublic = String(spot.status || "").toLowerCase() === "public";
    return L.divIcon({
      className: isPublic ? "spot-pin" : "spot-pin spot-pin--mine",
      html: '<span class="spot-pin__dot"></span>',
      iconSize: [28, 28],
      iconAnchor: [14, 27],
      popupAnchor: [0, -28],
    });
  }

  function createPopupMarkup(spot) {
    const tags = Array.isArray(spot.tags) && spot.tags.length
      ? spot.tags.map(escapeHtml).join(", ")
      : "No tags";
    const status = formatStatus(spot.status);

    return `
      <div class="spots-map-popup">
        <strong>${escapeHtml(spot.name)}</strong>
        <div>${escapeHtml([spot.price, status].filter(Boolean).join(" | ") || "No price")}</div>
        <p>${escapeHtml(spot.description || "No description provided.")}</p>
        <small>${tags}</small>
      </div>
    `;
  }

  function renderSpots(options = {}) {
    const { focusSpotId = null, fitBounds = true } = options;
    const visibleSpots = getVisibleSpots();
    const bounds = [];

    markerLayer.clearLayers();
    markersBySpotId = new Map();

    visibleSpots.forEach((spot) => {
      const latitude = Number(spot.latitude);
      const longitude = Number(spot.longitude);

      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return;
      }

      const marker = L.marker([latitude, longitude], {
        icon: pinIcon(spot),
        title: spot.name || "",
      }).addTo(markerLayer);
      marker.bindPopup(createPopupMarkup(spot));
      markersBySpotId.set(String(spot.id), marker);
      bounds.push([latitude, longitude]);
    });

    if (!bounds.length) {
      map.setView(defaultCenter, defaultZoom);
      return;
    }

    if (focusSpotId !== null) {
      const focusedMarker = markersBySpotId.get(String(focusSpotId));
      if (focusedMarker) {
        map.setView(focusedMarker.getLatLng(), 16);
        focusedMarker.openPopup();
        return;
      }
    }

    if (!fitBounds) {
      return;
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 16);
    } else {
      map.fitBounds(bounds, { padding: [48, 48] });
    }
  }

  // Fly to a spot's pin and open its popup (used when a spot card is clicked).
  function focusSpotOnMap(spotId) {
    const marker = markersBySpotId.get(String(spotId));
    if (!marker) {
      return;
    }

    const zoom = Math.max(map.getZoom(), 16);
    // Aim a little above the pin so its popup clears the search bar at the top of the map.
    const center = map.unproject(
      map.project(marker.getLatLng(), zoom).subtract([0, 110]),
      zoom,
    );
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduceMotion) {
      map.setView(center, zoom);
      marker.openPopup();
      return;
    }

    map.flyTo(center, zoom, { duration: 0.6 });
    map.once("moveend", () => marker.openPopup());
  }

  async function reloadSpotsMap(options = {}) {
    const response = await fetch("/api/spots", {
      headers: {
        Accept: "application/json",
      },
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Spots could not be loaded.");
    }

    allSpots = Array.isArray(data.spots) ? data.spots : [];
    renderSpots(options);
  }

  function addSpotToMap(spot) {
    if (!spot) {
      return reloadSpotsMap();
    }

    allSpots = allSpots.filter((existingSpot) => String(existingSpot.id) !== String(spot.id));
    allSpots.push(spot);
    renderSpots({ focusSpotId: spot.id });
  }

  const addSpotButton = document.getElementById("addSpotButton");

  function renderAddSpotButton() {
    if (!addSpotButton) {
      return;
    }

    addSpotButton.classList.toggle("button--primary", placementMode);
    addSpotButton.classList.toggle("button--secondary", !placementMode);
    addSpotButton.setAttribute("aria-pressed", String(placementMode));
    addSpotButton.innerHTML = placementMode
      ? 'Click the map to place <i class="fa-solid fa-xmark"></i>'
      : 'Add Spot <i class="fa-solid fa-plus"></i>';
  }

  function beginSpotPlacement() {
    placementMode = true;
    mapElement.classList.add("spots-map--placing");
    mapElement.focus({ preventScroll: true });
    renderAddSpotButton();
  }

  function endSpotPlacement() {
    placementMode = false;
    mapElement.classList.remove("spots-map--placing");
    renderAddSpotButton();
  }

  searchForm?.addEventListener("submit", (event) => {
    event.preventDefault();
  });

  searchInput?.addEventListener("input", () => {
    renderSpots({ fitBounds: false });
  });

  // Only open the New Spot form after the user has pressed "Add Spot";
  // ordinary clicks on the map (panning, closing marker popups) do nothing.
  map.on("click", (event) => {
    if (!placementMode) {
      return;
    }

    endSpotPlacement();

    if (window.openAddSpotPopupAtCoordinates) {
      window.openAddSpotPopupAtCoordinates(event.latlng.lat, event.latlng.lng);
    }
  });

  map.on("mouseout", () => {
    if (!placementMode) {
      mapElement.classList.remove("spots-map--placing");
    }
  });

  window.reloadSpotsMap = reloadSpotsMap;
  window.addSpotToMap = addSpotToMap;
  window.beginSpotPlacement = beginSpotPlacement;
  window.endSpotPlacement = endSpotPlacement;
  window.focusSpotOnMap = focusSpotOnMap;
  window.isPlacingSpot = () => placementMode;

  window.setTimeout(() => {
    map.invalidateSize();
    reloadSpotsMap().catch((error) => {
      console.error("Failed to load spots map:", error);
    });
  }, 0);
})();
