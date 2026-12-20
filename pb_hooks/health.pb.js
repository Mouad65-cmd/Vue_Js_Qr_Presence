/// <reference path="../pb_data/types.d.ts" />

// Minimal health endpoint for server monitoring (P1-D09)
routerAdd("GET", "/api/presence/health", (e) => {
  return e.json(200, {
    status: "ok",
    service: "PrésenceQR",
    serverTime: new Date().toISOString(),
  });
});
