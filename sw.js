// 智能穿搭管家 - 简易 Service Worker，便于手机「添加到主屏幕」安装为 App
self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
