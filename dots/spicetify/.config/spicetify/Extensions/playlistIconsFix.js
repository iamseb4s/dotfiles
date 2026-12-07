// NAME: Playlist Icons (1.3.x)
// DESCRIPTION: Shows each playlist's cover inside the "Add to playlist" submenu (cached, no delay).

(function playlistIconsFix() {
  let cache = new Map();
  let loadedAt = 0;
  let busy = false;

  const toHttps = (url) => {
    if (!url) return null;
    if (url.startsWith("spotify:image:")) return "https://i.scdn.co/image/" + url.split(":")[2];
    return url;
  };

  async function loadMap() {
    if (busy) return;
    busy = true;
    try {
      const contents = await Spicetify.Platform.RootlistAPI.getContents();
      const map = new Map();
      (contents.items || []).forEach((x) => {
        if (!x || !x.name) return;
        const img = toHttps(x.images && x.images[0] && x.images[0].url);
        if (img) map.set(x.name.trim(), img);
      });
      if (map.size) {
        cache = map;
        loadedAt = Date.now();
      }
    } catch (e) {
      /* RootlistAPI may not be ready yet; the retry interval will call again */
    } finally {
      busy = false;
      if (cache.size) decorate();
    }
  }

  function submenu() {
    const menus = [...document.querySelectorAll('[role="menu"]')];
    for (const menu of menus) {
      const items = [...menu.querySelectorAll('[role="menuitem"]')];
      if (items.some((i) => /^(new playlist|nueva playlist|crear playlist)$/i.test((i.textContent || "").trim()))) {
        return menu;
      }
    }
    return null;
  }

  function decorate() {
    const menu = submenu();
    if (!menu) return;
    if (!cache.size) {
      loadMap();
      return;
    }

    menu.querySelectorAll('[role="menuitem"]').forEach((item) => {
      if (item.dataset.sleekIcon === "1") return;
      const name = (item.textContent || "").trim();
      if (!name || /^(new playlist|nueva playlist|crear playlist)$/i.test(name)) return;
      const src = cache.get(name);
      if (!src) return;

      const slot = item.firstElementChild;
      if (!slot || slot.querySelector("img")) return;

      slot.style.width = "22px";
      slot.style.height = "22px";
      slot.style.overflow = "visible";
      slot.style.display = "flex";
      slot.style.alignItems = "center";
      slot.style.justifyContent = "center";
      slot.style.flex = "0 0 22px";
      slot.style.marginInlineEnd = "8px";

      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      img.style.cssText = "width:22px;height:22px;border-radius:4px;object-fit:cover;display:block;";
      slot.appendChild(img);
      item.dataset.sleekIcon = "1";
    });
  }

  // precarga al iniciar, reintenta si RootlistAPI no estaba listo y refresca cada minuto
  loadMap();
  setInterval(() => {
    if (!cache.size) loadMap();
  }, 2000);
  setInterval(loadMap, 60000);

  // decora en cuanto aparece el submenú
  let scheduled = false;
  const obs = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      decorate();
    }, 30);
  });
  obs.observe(document.body, { childList: true, subtree: true });

  decorate();
})();
