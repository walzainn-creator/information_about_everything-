/* كل يوم معلومة — Service Worker | Design: Wail Elzain */
const VERSION = "v1.0.0";
const APP_CACHE = "daily-fact-app-" + VERSION;
const RUNTIME = "daily-fact-runtime";
const META = "daily-fact-meta";
const APP_FILES = [
  "./",
  "./index.html",
  "./facts.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/badge-96.png",
  "./icons/favicon-32.png"
];

importScripts("./facts.js");

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("daily-fact-app-") && k !== APP_CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // عدّادات الزوار والإعجاب: من الشبكة فقط (الصفحة تحفظ آخر رقم بنفسها)
  if (url.hostname.includes("abacus")) return;

  // الخطوط: من التخزين أولاً
  if (url.hostname.includes("fonts.googleapis.com") || url.hostname.includes("fonts.gstatic.com")) {
    e.respondWith(
      caches.open(RUNTIME).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        try { const res = await fetch(req); c.put(req, res.clone()); return res; }
        catch (err) { return new Response("", { status: 504 }); }
      })
    );
    return;
  }

  if (url.origin !== location.origin) return;

  // صفحات التطبيق: الشبكة أولاً ثم النسخة المحفوظة (يعمل بدون إنترنت)
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(APP_CACHE).then((c) => c.put("./index.html", copy));
        return res;
      }).catch(() => caches.match("./index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  // بقية الملفات: من المحفوظ فوراً مع تحديث في الخلفية
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const net = fetch(req).then((res) => {
        if (res && res.ok) caches.open(APP_CACHE).then((c) => c.put(req, res.clone()));
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});

/* ===== إعدادات الإشعار ===== */
async function getMeta() {
  try {
    const c = await caches.open(META);
    const r = await c.match("./__meta");
    return r ? await r.json() : { on: false, hour: 8, last: "" };
  } catch (e) { return { on: false, hour: 8, last: "" }; }
}
async function setMeta(m) {
  const c = await caches.open(META);
  await c.put("./__meta", new Response(JSON.stringify(m), { headers: { "Content-Type": "application/json" } }));
}

async function showToday(force) {
  const m = await getMeta();
  if (!m.on && !force) return;
  const now = new Date();
  const dk = dateKey(now);
  if (!force && m.last === dk) return;
  if (!force && now.getHours() < (m.hour == null ? 8 : m.hour)) return;
  const id = factIdForDay(dayNumber(now));
  const f = FACTS[id];
  const cat = CATS[f[0]] || { e: "💡", n: "" };
  await self.registration.showNotification("💡 معلومة اليوم • " + cat.e + " " + cat.n, {
    body: f[1],
    icon: "./icons/icon-192.png",
    badge: "./icons/badge-96.png",
    tag: "daily-fact",
    renotify: true,
    dir: "rtl",
    lang: "ar",
    data: { url: "./?f=" + id }
  });
  m.last = dk;
  await setMeta(m);
}

// يعمل يومياً على أندرويد/كروم عند تثبيت التطبيق
self.addEventListener("periodicsync", (e) => {
  if (e.tag === "daily-fact") e.waitUntil(showToday(false));
});

// جاهز لأي خدمة إشعارات (Push) تضيفها لاحقاً: أي إشعار فارغ يعرض معلومة اليوم
self.addEventListener("push", (e) => {
  let data = null;
  try { data = e.data ? e.data.json() : null; } catch (err) {}
  if (data && data.title) {
    e.waitUntil(self.registration.showNotification(data.title, {
      body: data.body || "", icon: "./icons/icon-192.png", badge: "./icons/badge-96.png", dir: "rtl", lang: "ar",
      data: { url: data.url || "./" }
    }));
  } else {
    e.waitUntil(showToday(true));
  }
});

self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "settings") {
    e.waitUntil(getMeta().then((m) => setMeta(Object.assign(m, { on: !!d.on, hour: d.hour }))));
  } else if (d.type === "seen") {
    e.waitUntil(getMeta().then((m) => { m.last = dateKey(new Date()); return setMeta(m); }));
  } else if (d.type === "test") {
    e.waitUntil(showToday(true));
  }
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && "focus" in c) {
          c.postMessage({ type: "open", url: target });
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
