(function () {
  "use strict";

  const API_BASE = (window.MYNATIO_CONFIG && window.MYNATIO_CONFIG.API_BASE || "").replace(/\/+$/, "");
  const ID_PROP = "prov_istat_code_num"; // ID numerico salvato nel database
  const ITALY_CENTER = [42.5, 12.5];

  // Tessere OpenStreetMap, rese grigie e chiare via CSS (.leaflet-tile-pane) così le province colorate risaltano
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

  // Colori suggeriti nel modulo: ben distinguibili tra loro
  const PRESET_COLORS = ["#e6194b", "#f58231", "#ffe119", "#3cb44b", "#42d4f4",
                         "#4363d8", "#911eb4", "#f032e6", "#9a6324"];

  // Accetta solo "#rrggbb": il valore finisce negli attributi style, quindi niente altro passa
  function validColor(c) {
    return typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
  }

  // Avatar di chi gestisce una nazione, sul colore della nazione; uno neutro se non sono stati scelti
  const AVATARS = window.MYNATIO_AVATARS;
  const MAX_AVATARS = 5;
  function avatarsHtml(s, color) {
    const known = (Array.isArray(s.avatars) ? s.avatars : [])
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= AVATARS.count).slice(0, MAX_AVATARS);
    return '<span class="avatars" style="--nation:' + color + '">' +
      (known.length ? known : [0]).map((n) => '<span class="avatar">' + AVATARS.svg(n) + "</span>").join("") + "</span>";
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

  // Fonde più province in un'unica area e ne restituisce i contorni, come anelli [lat, lng].
  // In province.geojson due province vicine hanno sul confine gli stessi identici vertici, percorsi
  // in senso opposto: i lati presenti nei due versi sono quindi confini interni e si eliminano.
  function mergeProvinces(features) {
    const edges = new Map(); // "a|b" -> [a, b]
    new Set(features).forEach(({ geometry: g }) => {
      const polygons = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      polygons.forEach((rings) => rings.forEach((ring) => {
        for (let i = 1; i < ring.length; i++) {
          const a = ring[i - 1], b = ring[i];
          const ka = a.join(), kb = b.join();
          if (ka !== kb && !edges.delete(kb + "|" + ka)) edges.set(ka + "|" + kb, [a, b]);
        }
      }));
    });

    // Ricompone i lati rimasti in anelli chiusi
    const next = new Map(); // vertice -> vertici successivi
    edges.forEach(([a, b]) => {
      const k = a.join();
      if (next.has(k)) next.get(k).push(b); else next.set(k, [b]);
    });
    const outlines = [];
    next.forEach((ends) => {
      while (ends.length) {
        const ring = [];
        let out = ends;
        while (out && out.length) {
          const p = out.pop();
          ring.push([p[1], p[0]]);
          out = next.get(p.join());
        }
        outlines.push(ring);
      }
    });
    return outlines;
  }

  // Collegamenti via mare: coppie di province (ID ISTAT) considerate confinanti
  const SEA_LINKS = [
    ["83", "80"], // Messina - Reggio di Calabria (Stretto)
    ["90", "49"], // Sassari - Livorno
    ["90", "58"]  // Sassari - Roma (Olbia - Civitavecchia)
  ];

  // Province confinanti: id -> insieme degli id con cui condividono un tratto di confine
  // (stesso principio di mergeProvinces: lo stesso lato percorso nei due versi)
  function buildNeighbors(features) {
    const neighbors = new Map();
    const owner = new Map(); // "a|b" -> id della provincia che ha quel lato
    features.forEach(({ geometry: g, properties }) => {
      const id = String(properties[ID_PROP]);
      neighbors.set(id, new Set());
      const polygons = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      polygons.forEach((rings) => rings.forEach((ring) => {
        const keys = ring.map((p) => p.join());
        for (let i = 1; i < keys.length; i++) {
          const other = owner.get(keys[i] + "|" + keys[i - 1]);
          if (other !== undefined && other !== id) {
            neighbors.get(id).add(other);
            neighbors.get(other).add(id);
          }
          owner.set(keys[i - 1] + "|" + keys[i], id);
        }
      }));
    });
    SEA_LINKS.forEach(([a, b]) => { neighbors.get(a).add(b); neighbors.get(b).add(a); });
    return neighbors;
  }

  // Divide un elenco di id in gruppi di province contigue
  function contiguousGroups(ids, neighbors) {
    const left = new Set(ids);
    const groups = [];
    left.forEach((start) => {
      left.delete(start);
      const group = [start];
      for (const id of group) { // l'elenco cresce mentre lo si percorre
        neighbors.get(id).forEach((n) => { if (left.delete(n)) group.push(n); });
      }
      groups.push(group);
    });
    return groups;
  }

  // Un solo poligono con tutti i contorni: la regola "evenodd" di Leaflet lascia vuoti i buchi
  function nationLayer(features, options) {
    return L.polygon(mergeProvinces(features), options);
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
    const map = L.map(mapEl, { boxZoom: false, scrollWheelZoom: false, touchZoom: false, zoomSnap: 0.25 })
      .setView(ITALY_CENTER, 6);
    addTiles(map);

    // zoom con rotellina solo dopo un click sulla mappa
    map.on("click", () => { map.scrollWheelZoom.enable(); map.touchZoom.enable(); });
    map.on("mouseout", () => { map.scrollWheelZoom.disable(); map.touchZoom.disable(); });

    const selected = new Map(); // id -> layer
    let geoLayer = null;
    let neighbors = null; // id -> id delle province confinanti

    const baseStyle = { color: "#5f7382", weight: 0.8, fillColor: "#ffffff", fillOpacity: 0.75 };

    // --- colore della nazione: suggeriti + selettore libero; le province selezionate lo mostrano in anteprima
    const colorInput = $("color");
    const presetsEl = $("colorPresets");
    PRESET_COLORS.forEach((c) => {
      const b = document.createElement("button");
      b.type = "button";
      b.style.background = c;
      b.dataset.color = c;
      b.title = c;
      b.setAttribute("aria-label", "Colore " + c);
      b.addEventListener("click", () => setColor(c));
      presetsEl.appendChild(b);
    });
    function currentColor() { return validColor(colorInput.value) || PRESET_COLORS[0]; }
    function setColor(c) {
      colorInput.value = c;
      onColorChange();
    }
    function onColorChange() {
      const c = currentColor();
      presetsEl.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.color === c)));
      colorInput.classList.toggle("custom", !PRESET_COLORS.includes(c));
      selected.forEach((layer) => layer.setStyle({ fillColor: c }));
      $("avatarPicker").style.setProperty("--nation", c);
    }
    function randomPreset() { return PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)]; }
    colorInput.addEventListener("input", onColorChange);
    setColor(randomPreset());

    // --- avatar di chi gestisce la nazione
    const pickedAvatars = new Set();
    const avatarButtons = [];
    for (let n = 1; n <= AVATARS.count; n++) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "avatar";
      b.innerHTML = AVATARS.svg(n);
      b.title = AVATARS.label(n);
      b.setAttribute("aria-label", "Avatar: " + AVATARS.label(n));
      b.addEventListener("click", () => {
        if (!pickedAvatars.delete(n)) pickedAvatars.add(n);
        updateAvatars();
      });
      avatarButtons.push(b);
      $("avatarPicker").appendChild(b);
    }
    function updateAvatars() {
      avatarButtons.forEach((b, i) => {
        const picked = pickedAvatars.has(i + 1);
        b.setAttribute("aria-pressed", String(picked));
        b.disabled = !picked && pickedAvatars.size >= MAX_AVATARS;
      });
    }
    updateAvatars();

    function idOf(layer) { return String(layer.feature.properties[ID_PROP]); }

    function select(layer) {
      selected.set(idOf(layer), layer);
      layer.setStyle({ fillColor: currentColor() });
    }
    function deselect(layer) {
      selected.delete(idOf(layer));
      layer.setStyle({ fillColor: baseStyle.fillColor });
    }
    function clearAll() {
      selected.forEach((layer) => layer.setStyle({ fillColor: baseStyle.fillColor }));
      selected.clear();
    }
    // Avviso sulla mappa quando una scelta non rispetta la regola delle province confinanti
    function warn(latlng, text) {
      L.popup({ className: "map-warning" }).setLatLng(latlng).setContent(esc(text)).openOn(map);
    }

    // La selezione resta sempre un'unica area di province confinanti
    function toggle(layer, latlng) {
      const id = idOf(layer);
      const name = layer.feature.properties.prov_name;
      if (selected.has(id)) {
        const rest = [...selected.keys()].filter((k) => k !== id);
        if (contiguousGroups(rest, neighbors).length > 1) {
          warn(latlng, "Senza " + name + " la nazione resterebbe divisa in più parti. Togli prima le province più esterne.");
          return;
        }
        deselect(layer);
      } else {
        if (selected.size && ![...neighbors.get(id)].some((n) => selected.has(n))) {
          warn(latlng, name + " non confina con le province già selezionate.");
          return;
        }
        select(layer);
      }
    }

    function updateCount() {
      $("selectedCount").textContent = selected.size === 0 ? "Nessuna provincia selezionata"
        : selected.size + (selected.size === 1 ? " provincia selezionata" : " province selezionate");
      const names = [...selected.values()].map((l) => l.feature.properties.prov_name).sort();
      $("selectedNames").textContent = names.join(", ");
    }

    loadGeojson().then(({ data }) => {
      setStatus(mapEl, null);
      neighbors = buildNeighbors(data.features);
      geoLayer = L.geoJSON(data, {
        style: () => baseStyle,
        onEachFeature: (feature, layer) => {
          layer.bindTooltip(feature.properties.prov_name, { sticky: true });
          layer.on("click", (e) => {
            if (e.originalEvent.shiftKey) return; // gestito dal rettangolo
            toggle(layer, e.latlng);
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
      const candidates = new Map();
      geoLayer.eachLayer((layer) => {
        if (!selected.has(idOf(layer)) && bounds.intersects(layer.getBounds())) candidates.set(idOf(layer), layer);
      });
      // si tiene il gruppo che contiene la selezione esistente oppure, se non c'è, il più numeroso
      const groups = contiguousGroups([...selected.keys(), ...candidates.keys()], neighbors);
      const kept = selected.size ? groups[0] : groups.sort((a, b) => b.length - a.length)[0] || [];
      let added = 0;
      kept.forEach((id) => { if (candidates.has(id)) { select(candidates.get(id)); added++; } });
      const skipped = candidates.size - added;
      if (skipped) {
        // dopo il click che chiude il trascinamento, altrimenti Leaflet chiuderebbe subito l'avviso
        setTimeout(() => warn(bounds.getCenter(), (skipped === 1 ? "1 provincia esclusa" : skipped + " province escluse") +
          " perché non confinant" + (skipped === 1 ? "e" : "i") + " con il resto della nazione."), 0);
      }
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
            color: currentColor(),
            avatars: [...pickedAvatars],
            website: $("website").value // honeypot
          })
        });
        showMsg("Nazione salvata! La trovi nella Galleria.", true);
        form.reset();
        clearAll(); updateCount();
        setColor(randomPreset());
        pickedAvatars.clear(); updateAvatars();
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
    aggMap = L.map($("map-aggregata"), { scrollWheelZoom: false, zoomSnap: 0.25 }).setView(ITALY_CENTER, 5);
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

  // Colore di una nazione: quello scelto da chi l'ha creata, se valido; altrimenti
  // un colore fisso ricavato dal suo ID, con tonalità distanziate con l'angolo aureo,
  // così nazioni con ID vicini hanno colori ben diversi.
  function nationColor(s) {
    const chosen = validColor(s.color);
    if (chosen) return chosen;
    const n = Number(s.id) || 0;
    const hue = Math.round((n * 137.508) % 360);
    const light = [45, 38, 52][n % 3];
    return "hsl(" + hue + ", 70%, " + light + "%)";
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
      aggData = { data, byId, selezioni };
      renderAggregate();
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

  // Modalità della mappa aggregata: "nazioni" (un colore per nazione) o "densita"
  let aggMode = "nazioni";
  let aggData = null; // { data, byId, selezioni }
  let aggFitted = false;
  const hiddenNations = new Set(); // id delle nazioni nascoste cliccando sull'elenco

  document.querySelectorAll(".segmented button").forEach((b) => {
    b.addEventListener("click", () => {
      aggMode = b.dataset.mode;
      document.querySelectorAll(".segmented button").forEach((x) => x.classList.toggle("active", x === b));
      if (aggData) renderAggregate();
    });
  });

  function renderAggregate() {
    const { data, byId, selezioni } = aggData;
    const nations = {}; // id provincia -> [selezioni che la includono]
    selezioni.forEach((s) => parseIds(s.province_ids).forEach((id) => {
      (nations[id] = nations[id] || []).push(s);
    }));
    const max = Math.max(0, ...Object.values(nations).map((a) => a.length));
    const byNation = aggMode === "nazioni";

    $("aggHint").textContent = byNation
      ? "Ogni nazione ha il suo colore; dove si sovrappongono i colori si mescolano. Clicca un nome nell'elenco per mostrarla o nasconderla."
      : "Più è scura una provincia, più nazioni la includono.";

    const isVisible = (s) => !hiddenNations.has(String(s.id));
    const baseStyle = (f) => {
      const list = nations[String(f.properties[ID_PROP])] || [];
      const n = byNation ? list.filter(isVisible).length : list.length;
      if (byNation || !n) {
        // dentro le nazioni visibili niente confini provinciali: lì si vede solo il contorno della nazione
        return { stroke: !n, fillColor: "#ffffff", fillOpacity: n ? 0 : 0.6, color: "#9aabb7", weight: 0.7 };
      }
      return { fillColor: colorFor(n, max), fillOpacity: 0.85, color: "#fff", weight: 1 };
    };
    const nationLayers = new Map(); // id nazione -> livello colorato

    if (aggLayer) aggMap.removeLayer(aggLayer);
    aggLayer = L.featureGroup().addTo(aggMap);

    // Strato di base: tutte le province, con il popup che elenca le nazioni
    const baseLayer = L.geoJSON(data, {
      style: baseStyle,
      onEachFeature: (f, layer) => {
        const list = nations[String(f.properties[ID_PROP])] || [];
        let html = "<h4>" + esc(f.properties.prov_name) + " (" + esc(f.properties.prov_acr) + ")</h4>";
        if (list.length) {
          html += "<strong>In " + list.length + " nazion" + (list.length === 1 ? "e" : "i") + ":</strong><ul>";
          list.slice(0, 15).forEach((s) => {
            html += "<li>" + avatarsHtml(s, nationColor(s)) + "<span>" + esc(s.name) + "</span></li>";
          });
          if (list.length > 15) html += "<li>… e altre " + (list.length - 15) + "</li>";
          html += "</ul>";
        } else {
          html += "<em>Non inclusa in nessuna nazione.</em>";
        }
        layer.bindPopup(html);
      }
    }).addTo(aggLayer);

    // Un livello colorato per ogni nazione, semitrasparente, sotto lo strato dei popup
    if (byNation) {
      const opacity = Math.max(0.25, 0.65 / Math.sqrt(Math.max(1, max)));
      selezioni.slice().reverse().forEach((s) => {
        const features = parseIds(s.province_ids).map((id) => byId.get(id)).filter(Boolean);
        if (!features.length) return;
        const c = nationColor(s);
        const visible = isVisible(s);
        nationLayers.set(String(s.id), nationLayer(features, {
          interactive: false, stroke: visible, fill: visible,
          fillColor: c, fillOpacity: opacity, color: c, weight: 1.5
        }).addTo(aggLayer));
      });
    }

    // Mostra o nasconde una nazione. Si cambia solo lo stile, così l'ordine dei livelli resta uguale
    function toggleNation(id) {
      const visible = hiddenNations.delete(id);
      if (!visible) hiddenNations.add(id);
      const layer = nationLayers.get(id);
      if (layer) layer.setStyle({ stroke: visible, fill: visible });
      baseLayer.setStyle(baseStyle);
      return visible;
    }

    // invalidateSize: la mappa può essere nata mentre la scheda cambiava, con dimensioni non aggiornate
    if (!aggFitted) { aggMap.invalidateSize(); aggMap.fitBounds(aggLayer.getBounds()); aggFitted = true; }

    if (aggLegend) aggMap.removeControl(aggLegend);
    aggLegend = L.control({ position: "bottomright" });
    aggLegend.onAdd = () => {
      const div = L.DomUtil.create("div", "legend");
      let html;
      if (byNation) {
        html = "<strong>Nazioni</strong>";
        selezioni.forEach((s) => {
          html += '<button type="button" class="legend-nation" data-id="' + esc(s.id) + '" aria-pressed="' + isVisible(s) +
            '" title="Mostra o nascondi sulla mappa">' + avatarsHtml(s, nationColor(s)) + "<span>" + esc(s.name) + "</span></button>";
        });
        if (!selezioni.length) html += "<em>nessuna</em>";
      } else {
        html = "<strong>N. nazioni</strong><br>";
        if (max > 0) {
          const step = max / SCALE.length;
          SCALE.forEach((c, i) => {
            const from = Math.floor(i * step) + 1;
            const to = Math.floor((i + 1) * step);
            if (to < from) return;
            html += '<i style="background:' + c + '"></i>' + (from === to ? from : from + "–" + to) + "<br>";
          });
        }
        html += '<i style="background:#ffffff"></i>0';
      }
      div.innerHTML = html;
      div.addEventListener("click", (e) => {
        const b = e.target.closest(".legend-nation");
        if (b) b.setAttribute("aria-pressed", String(toggleNation(b.dataset.id)));
      });
      // click e rotellina sull'elenco non devono agire sulla mappa sottostante
      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.disableScrollPropagation(div);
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
        drawMiniMap(entry.target, entry.target._features, entry.target._color);
      });
    }, { rootMargin: "200px" });

    selezioni.forEach((s) => {
      const features = parseIds(s.province_ids).map((id) => byId.get(id)).filter(Boolean);
      const date = s.created_at ? new Date(s.created_at.replace(" ", "T")) : null;
      const card = document.createElement("article");
      const color = nationColor(s);
      card.className = "gallery-card";
      card.style.setProperty("--nation", color);
      card.innerHTML =
        '<div class="body">' +
          "<h3>" + esc(s.name) + "</h3>" +
          '<div class="meta"><span>' + features.length + " provinc" + (features.length === 1 ? "ia" : "e") + "</span>" +
            (date && !isNaN(date) ? "<span>" + date.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }) + "</span>" : "") + "</div>" +
          '<p class="comment">' + esc(s.comment) + "</p>" +
        "</div>" +
        '<div class="map map-small"></div>';
      gallery.appendChild(card);
      const mapEl = card.querySelector(".map");
      mapEl._features = features;
      mapEl._color = color;
      observer.observe(mapEl);
    });
  }

  function drawMiniMap(el, features, color) {
    const map = L.map(el, { scrollWheelZoom: false, zoomControl: false, attributionControl: true });
    miniMaps.push(map);
    addTiles(map);
    if (!features.length) {
      map.setView(ITALY_CENTER, 5);
      setStatus(el, "Nessuna provincia valida in questa nazione.");
      return;
    }
    nationLayer(features, {
      interactive: false, fillColor: color, fillOpacity: 0.75, color: color, weight: 1.5
    }).addTo(map);
    // Province invisibili sopra l'area unita: servono solo a mostrare il nome al passaggio del mouse
    const layer = L.geoJSON({ type: "FeatureCollection", features }, {
      style: { stroke: false, fillOpacity: 0 },
      onEachFeature: (f, l) => l.bindTooltip(esc(f.properties.prov_name))
    }).addTo(map);
    map.fitBounds(layer.getBounds(), { padding: [10, 10] });
  }

  // ---------------------------------------------------------------- avvio
  showView();
})();
