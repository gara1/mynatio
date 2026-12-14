(function () {
  "use strict";

  const API_BASE = (window.MYNATIO_CONFIG && window.MYNATIO_CONFIG.API_BASE || "").replace(/\/+$/, "");
  const ID_PROP = "prov_istat_code_num"; // ID numerico salvato nel database
  const ITALY_CENTER = [42.5, 12.5];

  const TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

  // ---------------------------------------------------------------- utilità
  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function setStatus(el, text, isError) {
    let p = el.querySelector(".map-status");
    if (!text) { if (p) p.remove(); return; }
    if (!p) { p = document.createElement("p"); p.className = "map-status"; el.appendChild(p); }
    p.textContent = text;
    p.classList.toggle("error", !!isError);
  }

  function addTiles(map) {
    L.tileLayer(TILE_URL, { attribution: TILE_ATTR, maxZoom: 18 }).addTo(map);
  }

  // GeoJSON caricato una sola volta e condiviso da tutte le mappe
  let geojsonPromise = null;
  function loadGeojson() {
    if (!geojsonPromise) {
      geojsonPromise = fetch("province.geojson")
        .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then((data) => {
          const byId = new Map();
          data.features.forEach((f) => byId.set(String(f.properties[ID_PROP]), f));
          return { data, byId };
        })
        .catch((e) => { geojsonPromise = null; throw e; });
    }
    return geojsonPromise;
  }

  async function api(path, options) {
    if (!API_BASE) throw new Error("API_BASE non configurato in config.js");
    const res = await fetch(API_BASE + "/" + path, options);
    let body = null;
    try { body = await res.json(); } catch (_) { /* risposta non JSON */ }
    if (!res.ok || !body || body.error) {
      throw new Error((body && body.error) || "Errore del server (HTTP " + res.status + ")");
    }
    return body;
  }

  // ---------------------------------------------------------------- navigazione a schede
  const initialized = {};
  const views = { crea: initCrea, galleria: initGalleria };

  function showView() {
    const name = (location.hash || "#crea").slice(1);
    const tab = views[name] ? name : "crea";
    document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== "view-" + tab; });
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
    if (!initialized[tab]) { initialized[tab] = true; views[tab](); }
    else if (tab === "galleria" && galleryDirty) { refreshGallery(); }
    window.dispatchEvent(new Event("resize")); // le mappe Leaflet ricalcolano le dimensioni
  }
  window.addEventListener("hashchange", showView);

  // ================================================================ CREA
  let galleryDirty = false;

  function initCrea() {
    const mapEl = $("map-crea");
    const map = L.map(mapEl, { boxZoom: false, scrollWheelZoom: false, touchZoom: false })
      .setView(ITALY_CENTER, 6);
    addTiles(map);

    // zoom con rotellina solo dopo un click sulla mappa
    map.on("click", () => { map.scrollWheelZoom.enable(); map.touchZoom.enable(); });
    map.on("mouseout", () => { map.scrollWheelZoom.disable(); map.touchZoom.disable(); });

    const selected = new Map(); // id -> layer
    let geoLayer = null;

    const baseStyle = { color: "#000", weight: 1, fillColor: "#ffffff", fillOpacity: 0.7 };
    const selStyle = { fillColor: "#ff0000" };

    function idOf(layer) { return String(layer.feature.properties[ID_PROP]); }

    function select(layer) {
      selected.set(idOf(layer), layer);
      layer.setStyle(selStyle);
    }
    function deselect(layer) {
      selected.delete(idOf(layer));
      layer.setStyle({ fillColor: baseStyle.fillColor });
    }
    function clearAll() {
      selected.forEach((layer) => layer.setStyle({ fillColor: baseStyle.fillColor }));
      selected.clear();
    }
    function updateCount() {
      $("selectedCount").textContent = "Province selezionate: " + selected.size;
      const names = [...selected.values()].map((l) => l.feature.properties.prov_name).sort();
      $("selectedNames").textContent = names.join(", ");
    }

    loadGeojson().then(({ data }) => {
      setStatus(mapEl, null);
      geoLayer = L.geoJSON(data, {
        style: () => baseStyle,
        onEachFeature: (feature, layer) => {
          layer.bindTooltip(feature.properties.prov_name, { sticky: true });
          layer.on("click", (e) => {
            if (e.originalEvent.shiftKey) return; // gestito dal rettangolo
            selected.has(idOf(layer)) ? deselect(layer) : select(layer);
            updateCount();
          });
        }
      }).addTo(map);
      map.fitBounds(geoLayer.getBounds());
    }).catch((e) => setStatus(mapEl, "Impossibile caricare le province: " + e.message, true));

    // --- selezione a rettangolo con Shift (+ Ctrl per aggiungere)
    let dragStart = null, box = null;
    map.on("mousedown", (e) => {
      if (!geoLayer || !e.originalEvent.shiftKey) return;
      map.dragging.disable();
      dragStart = e.latlng;
      if (!e.originalEvent.ctrlKey && !e.originalEvent.metaKey) clearAll();
      box = L.rectangle(L.latLngBounds(dragStart, dragStart),
        { color: "#3388ff", weight: 1, fillOpacity: 0.2, interactive: false }).addTo(map);
    });
    map.on("mousemove", (e) => {
      if (dragStart && box) box.setBounds(L.latLngBounds(dragStart, e.latlng));
    });
    function endBox(e) {
      if (!dragStart) return;
      const bounds = L.latLngBounds(dragStart, e.latlng || dragStart);
      geoLayer.eachLayer((layer) => { if (bounds.intersects(layer.getBounds())) select(layer); });
      if (box) map.removeLayer(box);
      box = null; dragStart = null;
      map.dragging.enable();
      updateCount();
    }
    map.on("mouseup", endBox);
    document.addEventListener("mouseup", () => { if (dragStart) endBox({}); });

    $("clearButton").addEventListener("click", () => { clearAll(); updateCount(); });

    // --- invio del modulo
    const form = $("saveForm");
    const msg = $("formMessage");
    function showMsg(text, ok) { msg.textContent = text; msg.className = "form-message " + (ok ? "ok" : "err"); }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (selected.size === 0) { showMsg("Seleziona almeno una provincia sulla mappa.", false); return; }
      if (!form.checkValidity()) { form.reportValidity(); return; }

      const btn = $("submitButton");
      btn.disabled = true;
      showMsg("Invio in corso…", true);
      try {
        await api("save_provinces.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            province_ids: [...selected.keys()].map(Number),
            name: $("name").value.trim(),
            email: $("email").value.trim(),
            comment: $("comment").value.trim(),
            website: $("website").value // honeypot
          })
        });
        showMsg("Nazione salvata! La trovi nella Galleria.", true);
        form.reset();
        clearAll(); updateCount();
        galleryDirty = true;
      } catch (err) {
        showMsg("Salvataggio non riuscito: " + err.message, false);
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ================================================================ GALLERIA
  let aggMap = null, aggLayer = null, aggLegend = null;
  let miniMaps = [];
  let observer = null;

  function initGalleria() {
    aggMap = L.map($("map-aggregata"), { scrollWheelZoom: false }).setView(ITALY_CENTER, 5);
    addTiles(aggMap);
    aggMap.on("click", () => aggMap.scrollWheelZoom.enable());
    aggMap.on("mouseout", () => aggMap.scrollWheelZoom.disable());
    $("refreshButton").addEventListener("click", refreshGallery);
    refreshGallery();
  }

  function parseIds(str) {
    return String(str || "").split(",").map((s) => s.trim()).filter(Boolean);
  }

  const SCALE = ["#deebf7", "#9ecae1", "#6baed6", "#3182bd", "#08519c"];
  function colorFor(count, max) {
    if (!count) return null;
    // stessa suddivisione usata nella legenda: classe i = (i*max/5, (i+1)*max/5]
    const idx = Math.min(SCALE.length - 1, Math.ceil((count / Math.max(1, max)) * SCALE.length) - 1);
    return SCALE[idx];
  }

  async function refreshGallery() {
    galleryDirty = false;
    const gallery = $("gallery");
    const aggEl = $("map-aggregata");
    const btn = $("refreshButton");
    btn.disabled = true;
    gallery.innerHTML = '<p class="empty">Caricamento…</p>';
    setStatus(aggEl, "Caricamento…");

    try {
      const [{ data, byId }, res] = await Promise.all([loadGeojson(), api("get_selezioni.php")]);
      const selezioni = res.selezioni || [];
      renderAggregate(data, selezioni);
      renderCards(selezioni, byId);
      setStatus(aggEl, null);
    } catch (err) {
      setStatus(aggEl, "Impossibile caricare i dati: " + err.message, true);
      gallery.innerHTML = '<p class="empty">Impossibile caricare la galleria: ' + esc(err.message) + "</p>";
      $("galleryCount").textContent = "";
    } finally {
      btn.disabled = false;
    }
  }

  function renderAggregate(data, selezioni) {
    const counts = {}; // id -> [nomi delle nazioni]
    selezioni.forEach((s) => parseIds(s.province_ids).forEach((id) => {
      (counts[id] = counts[id] || []).push(s.name);
    }));
    const max = Math.max(0, ...Object.values(counts).map((a) => a.length));

    if (aggLayer) aggMap.removeLayer(aggLayer);
    aggLayer = L.geoJSON(data, {
      style: (f) => {
        const n = (counts[String(f.properties[ID_PROP])] || []).length;
        const c = colorFor(n, max);
        return c
          ? { fillColor: c, fillOpacity: 0.85, color: "#fff", weight: 1 }
          : { fillColor: "#d3d3d3", fillOpacity: 0.25, color: "#bbb", weight: 1 };
      },
      onEachFeature: (f, layer) => {
        const names = counts[String(f.properties[ID_PROP])] || [];
        let html = "<h4>" + esc(f.properties.prov_name) + " (" + esc(f.properties.prov_acr) + ")</h4>";
        if (names.length) {
          html += "<strong>In " + names.length + " nazion" + (names.length === 1 ? "e" : "i") + ":</strong><ul>";
          names.slice(0, 15).forEach((n) => { html += "<li>" + esc(n) + "</li>"; });
          if (names.length > 15) html += "<li>… e altre " + (names.length - 15) + "</li>";
          html += "</ul>";
        } else {
          html += "<em>Non inclusa in nessuna nazione.</em>";
        }
        layer.bindPopup(html);
      }
    }).addTo(aggMap);
    aggMap.fitBounds(aggLayer.getBounds());

    if (aggLegend) aggMap.removeControl(aggLegend);
    aggLegend = L.control({ position: "bottomright" });
    aggLegend.onAdd = () => {
      const div = L.DomUtil.create("div", "legend");
      let html = "<strong>N. nazioni</strong><br>";
      if (max > 0) {
        const step = max / SCALE.length;
        SCALE.forEach((c, i) => {
          const from = Math.floor(i * step) + 1;
          const to = Math.floor((i + 1) * step);
          if (to < from) return;
          html += '<i style="background:' + c + '"></i>' + (from === to ? from : from + "–" + to) + "<br>";
        });
      }
      html += '<i style="background:#d3d3d3"></i>0';
      div.innerHTML = html;
      return div;
    };
    aggLegend.addTo(aggMap);
  }

  function renderCards(selezioni, byId) {
    const gallery = $("gallery");
    miniMaps.forEach((m) => m.remove());
    miniMaps = [];
    if (observer) observer.disconnect();

    $("galleryCount").textContent = "(" + selezioni.length + ")";
    if (!selezioni.length) {
      gallery.innerHTML = '<p class="empty">Nessuna nazione ancora. Creane una dalla scheda “Crea”!</p>';
      return;
    }

    gallery.innerHTML = "";
    observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        drawMiniMap(entry.target, entry.target._features);
      });
    }, { rootMargin: "200px" });

    selezioni.forEach((s) => {
      const features = parseIds(s.province_ids).map((id) => byId.get(id)).filter(Boolean);
      const date = s.created_at ? new Date(s.created_at.replace(" ", "T")) : null;
      const card = document.createElement("article");
      card.className = "card gallery-card";
      card.innerHTML =
        '<div class="body">' +
          "<h3>" + esc(s.name) + "</h3>" +
          '<div class="meta">' + features.length + " provinc" + (features.length === 1 ? "ia" : "e") +
            (date && !isNaN(date) ? " · " + date.toLocaleDateString("it-IT") : "") + "</div>" +
          '<p class="comment">' + esc(s.comment) + "</p>" +
        "</div>" +
        '<div class="map map-small"></div>';
      gallery.appendChild(card);
      const mapEl = card.querySelector(".map");
      mapEl._features = features;
      observer.observe(mapEl);
    });
  }

  function drawMiniMap(el, features) {
    const map = L.map(el, { scrollWheelZoom: false, attributionControl: true });
    miniMaps.push(map);
    addTiles(map);
    if (!features.length) {
      map.setView(ITALY_CENTER, 5);
      setStatus(el, "Nessuna provincia valida in questa nazione.");
      return;
    }
    const layer = L.geoJSON({ type: "FeatureCollection", features }, {
      style: { fillColor: "#3388ff", fillOpacity: 0.7, color: "#fff", weight: 2 },
      onEachFeature: (f, l) => l.bindTooltip(esc(f.properties.prov_name))
    }).addTo(map);
    map.fitBounds(layer.getBounds(), { padding: [10, 10] });
  }

  // ---------------------------------------------------------------- avvio
  showView();
})();
