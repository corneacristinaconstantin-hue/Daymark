"use strict";
const CACHE_PREFIX = "daymark-";
const CACHE = CACHE_PREFIX + "v1";
const APP_FILES = ["./", "./index.html", "./style.css", "./script.js", "./manifest.json", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(APP_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
    if (event.request.method !== "GET" || !event.request.url.startsWith(self.registration.scope)) return;
    // Prefer the latest version when online, fall back to saved files offline.
    event.respondWith((async () => {
        try {
            const response = await fetch(event.request);
            if (response.ok) {
                const cache = await caches.open(CACHE);
                await cache.put(event.request, response.clone());
                return response;
            }
            return await caches.match(event.request) || response;
        } catch (error) {
            return await caches.match(event.request) ||
                (event.request.mode === "navigate" ? await caches.match("./index.html") : Response.error()) ||
                Response.error();
        }
    })());
});
