# Firn ArcGIS development app

This is a separate, development-only ArcGIS app foundation. The original Firn application remains in `D:\GitHub\firn`. This app is not suitable for route planning or avalanche decisions.

## Run

With Node.js and npm installed:

```powershell
cd D:\GitHub\firn_esri
npm install
npm run dev
```

Open http://127.0.0.1:5173/. Vite fails to start if port 5173 is already in use instead of choosing another port. Use **Places** to navigate to a named location, and the map's zoom and home controls to change or reset the view. Open **Daylight and shadows** on the map to turn shadows on or off and adjust the simulated sunlight. Use **Layers** to toggle the hosted Swiss buildings and local trees. **Diagnostics** retains the compatibility checks and **Run comparison** compares the original Cesium swisstopo terrain with Esri World Elevation. Run `npm run typecheck` and `npm test` for targeted checks. `npm run build:prototype` builds this app, not the original application.

In **Layers**, enable **Underground inspection** to allow navigation below the surface and make the ground translucent. Disable it to restore normal terrain opacity and navigation; use the map's Home control to return above ground.

The **Scene brightness** slider in **Layers** brightens the displayed scene, including the sky and snow, without changing its simulated lighting. At 100% the filter is disabled. Browser filtering may affect performance and does not change SDK-generated screenshots.

The map's lower-right readout mirrors the original Firn display: absolute surface elevation beneath the mouse, Swiss LV95 easting/northing, WGS84 latitude/longitude, and camera altitude/heading (clockwise from north). It selects the nearest rendered terrain, building or tree intersection. A roof or wall reading includes its elevation above the terrain: the SDK already returns absolute scene elevation, so ground height is not added again. Tree readings describe the approximate displayed models, not measured canopy heights. Coordinates refer to the same surface intersection; pointing at empty sky or leaving the map clears them. Updates are event-driven and capped at ten per second, with at most one hit test in flight; obsolete asynchronous results are discarded. LV95 uses the SDK's client-side, equation-based projection to EPSG:2056, not survey-grade grid transformations. Heights retain the scene's vertical reference and are not converted to Swiss national heights or height above ground; accuracy and vertical alignment remain unverified.

Left-click a building or tree to highlight it in cyan and replace the readout with its attributes. Click the same object again, or click terrain/empty sky, to clear the selection and restore the elevation display. Clicking another object replaces the selection. The attribute panel scrolls and allows copying text; pointer elevation picking pauses while it is open. Layers load all available cached fields for inspection, and attribute queries run only on selection through the layer view, without new service credentials. Null values display as a dash. Building roofs and bodies are separate selectable objects in the source data.

Map clicks fire a short, gold screen-space bullet/tracer from the bottom center toward the clicked location. The SDK's nearest surface hit determines whether an impact flash appears; sky misses have no impact. Selection/highlighting and attribute loading happen after the shot finishes. New clicks cancel any unfinished shot and its pending selection. This is a cosmetic overlay, not a physical projectile or damage simulation, and does not change scene rendering quality or add a render loop. The effect is skipped when the browser requests reduced motion.

Press **Z** to toggle a centered monocular sight with a circular vignette and crosshair. It starts at 4x optical-style magnification using the SDK camera's field of view, not a stretched screenshot or a second scene. The browser captures the mouse while scoped: move it to aim by rotating at a fixed camera position, without dragging, panning, orbiting or flying. Scroll the **mouse wheel** to zoom in/out optically, from the original 1x field of view down to the SDK's minimum 1-degree field of view; the live magnification is displayed inside the scope. Normal mouse/keyboard/gamepad navigation is disabled in this mode. Left-click fires through the center crosshair; the surface readout also follows the crosshair rather than the hidden cursor. **Z** or **Escape** releases the mouse and restores the starting position, altitude and field of view while keeping the direction aimed. Losing mouse capture or window focus, or tabbing to other controls, also exits safely. Exit to scroll/copy the selected object's attributes. If the browser refuses mouse capture, the app reports the error and does not enter sight mode. Each session saves a fresh starting position. Home or another programmatic field-of-view change exits sight mode using that control's destination instead. Held-key repeats, modified shortcuts, and typing in editable controls do not toggle the sight.

## Local trees

Choose **Places → Grindelwald**, enable **Layers → Local trees**, then zoom in. At 1:40,000 or closer, the app progressively loads tree data around the view center, including while navigating. A stable 50% sample appears close to the center and thins gradually out to 3 km; staggered distances and preloading help make kilometre tile boundaries less noticeable. Trees retain varied, stable rotations and darker green symbols; the original tree data is unchanged. The layer starts off. Tree points sit on Esri ground; heights are in metres, not absolute elevations.

Run `npm run trees:extract` after copying or replacing Firn's `public/tiles/trees` folder. This offline step writes `public/tree-points` (GeoJSON tiles and an index). It reads only the original far-model GLBs because near tiles repeat the same trees. It depends on Firn's specific shared model layout, not Cesium. The generated files are ignored by Git; regenerate them on a fresh checkout before enabling trees.

The native ArcGIS symbols require network access, not a separate sign-in. Spruce and larch use Norway spruce and European larch from Esri's public [3D Vegetation - Realistic Adult Spring beta](https://www.arcgis.com/home/item.html?id=5dd5accbcd5d470483f34d033ced26a7); broadleaf trees use Esri's Generic Dead Tree with a darker brown-grey tint as a leafless approximation. These are visual approximations, not verified species. Esri may change the beta style.

## Hosted buildings for local development

The proxy retries a rejected cached token once. If **Layers** shows error 498 or 499 after refresh, check the OAuth app's allowed referrers against the exact Vite origin (including port) and verify access to the Swiss building service.

The building layer uses Esri's [3D Buildings Switzerland](https://www.arcgis.com/home/item.html?id=a714a2ca145446b79d97aaa7b895ff95) scene service, based on swissBUILDINGS3D 3.0. Building bodies (`DACH = 0`) use a dark timber-brown color inspired by Grindelwald chalets; separate roofs (`DACH = 1`) use a muted blue-grey snow color. Other attribute values retain the service's original symbol. These are stylized approximations, not the actual colors or materials of each building. Its item states that an eligible ArcGIS account is required. The former local and remote integrated-mesh building layers are not displayed, because they render in front of terrain.

Native ArcGIS [snow cover](https://developers.arcgis.com/javascript/latest/references/core/views/3d/environment/SnowyWeather/) is disabled because it has no supported color or brightness control. The muted roof material approximates snow without the native surface-cover effect or a snow-depth simulation. Falling snow and cloud cover remain off; terrain, tree materials and overall brightness are unchanged.

Create `.env.local` in this project folder with your ArcGIS OAuth app credentials:

```text
ARCGIS_CLIENT_ID="your-client-id"
ARCGIS_CLIENT_SECRET="your-client-secret"
```

Keep this file private; it is ignored by Git. Never put the secret in client code or share it in chat. Restart Vite after configuring it. If the credentials use referrer restrictions, register `http://127.0.0.1:5173` as an allowed referrer.

The local Vite server keeps the credentials and access token server-side and proxies only this building service. It is for local development, not a production or public-facing backend. An appropriately secured deployment backend and service-access validation are still required. If the layer is unavailable, its status is shown in **Layers**; credential settings and access to the service may need verification.

The scene and layer lifecycle is in `src/useScene.ts`, the workspace UI in `src/App.tsx`, named places in `src/places.ts`, and the on-demand terrain comparison in `src/terrainComparison.ts`. The next development priority is routes and elevation profiles; these are not yet app features. The diagnostic samples a short route segment only to compare terrain sources.

The `public` directory is ignored by Git because it contains copied generated assets: the original winter relief, local building and tree 3D Tiles, SAC route data, and Cesium worker assets. Preserve it when moving this prototype, or copy those directories from the original project's `public` directory. No source data is converted.

The global scene uses Web Mercator (WKID 102100, latest WKID 3857); camera and sampling positions are supplied as WGS 84 longitude and latitude (WKID 4326). Esri World Elevation reports orthometric heights in metres; its vertical reference has not been reconciled with the swisstopo terrain or 3D tiles.

The basemap stacks swisstopo hillshade, a dark navy distance fade, and the original local winter relief. The fade approximates Firn's hillshade brightness and veil; Firn's additional contrast adjustment is not reproduced. The surrounding hillshade requires network access to swisstopo. During navigation, tiles requested outside its coverage can return errors.

## Generate winter relief tiles

The prototype includes Firn's offline relief-generation scripts. Generation is separate from application startup and does not use Cesium. It downloads swisstopo elevation and land-cover data and writes Web Mercator tiles to `public/tiles/relief-winter`. These commands can overwrite existing relief tiles; back them up first if needed. The downloads and rendering require substantial disk space and memory.

```powershell
npm run relief:fetch
npm run relief:tiles
```

For optional fine detail from swisstopo aerial photos, run these after rendering:

```powershell
npm run relief:photo-maps
npm run relief:photo-fetch
npm run relief:photo-bake
```

The photo step needs the 2 m and 0.5 m elevation data fetched above. It caches the untextured tiles in `data/relief17-base/relief-winter`, so repeated bakes do not stack texture. After re-rendering relief, the old cache is marked outdated; move or remove that specific cache directory before baking again. Generated inputs and caches live in `data/` and are ignored by Git. A failed or interrupted generation may leave partial output, so rerun the affected step before using it.

## Initial observations

These are observations from the local prototype, not guarantees about other environments:

| Capability | Result |
| --- | --- |
| Winter relief | Original local raster tiles render above swisstopo hillshade and a dark surrounding fade. Tile requests outside the original coverage can report errors. |
| Esri World Elevation | The layer loaded, and its elevation tile requests succeeded. Terrain alignment and vertical references remain unverified. |
| Original terrain | The `ElevationLayer` request to the original Cesium terrain endpoint returned HTTP 403 when ArcGIS requested `?f=json`. The original source remains in use for the Cesium comparison baseline. |
| Buildings | The previous local and remote 3D Tiles used an integrated mesh and rendered in front of terrain. The hosted 3D object scene layer loaded with local app credentials. In a Grindelwald check, buildings appeared above terrain and disappeared when temporarily moved 1,000 m below it; visual alignment and feature parity remain unverified. |
| Trees | The SDK rejected the original GLBs' required GPU instancing extension. Extracted points rendered with native 3D vegetation symbols near Grindelwald. |
| Comparison | Both sources sampled successfully. In one run, 17 points had an absolute elevation difference of 0.80 m mean and 1.65 m maximum; the sampled area and vertical references are insufficient to establish accuracy or equivalence. |

For a reproducible baseline, the comparison samples Interlaken, First, Eiger, Jungfrau and the first segment of the first SAC route. Points use the original point measurement's finest available terrain and 10 m nine-point Horn stencil; the route uses level 16 and the original 10 m five-point profile stencil. Missing heights fail the calculation instead of being replaced by zero. The output includes the full baseline route segment. Resolution and vertical references must be verified before interpreting differences.

One local Cesium run returned 567.8 m at Interlaken, 2169.0 m at First, 3966.9 m at Eiger and 4158.4 m at Jungfrau. The sampled SAC route segment contained 13 profile points over approximately 123 m. These are comparison baselines, not accuracy guarantees.

Access, licensing and attribution requirements for any future ArcGIS service or deployment remain undecided. Do not commit credentials or expose confidential tokens.

## References

- [ArcGIS JavaScript SDK React integration](https://developers.arcgis.com/javascript/latest/react/)
- [Scene component](https://developers.arcgis.com/javascript/latest/references/map-components/components/arcgis-scene/)
- [Terrain rendering](https://developers.arcgis.com/javascript/latest/visualization/3d-visualization/terrain-rendering/)
- [Esri World Elevation service](https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer)
- [3D point symbols](https://developers.arcgis.com/javascript/latest/visualization/3d-visualization/visualizing-points-3d/)
