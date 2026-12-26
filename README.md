# ArcGIS Outdoors 3D

This is a separate, development-only ArcGIS app foundation. The original Firn application remains in `D:\GitHub\firn`. This Outdoor3D app is not suitable for route planning or avalanche decisions.

## Run

With Node.js and npm installed:

```powershell
cd D:\GitHub\Outdoor3D
npm install
npm run dev
```

Open http://127.0.0.1:5173/. Vite fails to start if port 5173 is already in use instead of choosing another port. Use **Places** to navigate to a named location, and the map's zoom and home controls to change or reset the view. Open **Daylight and shadows** on the map to turn shadows on or off and adjust the simulated sunlight. Use **Layers** to toggle the hosted buildings and trees. **Diagnostics** shows layer initialization status. Run `npm run typecheck` and `npm test` for targeted checks. `npm run build:prototype` builds this app, not the original application.

The left touring panel opens on **Routes**. Its **Places** tab contains named locations to fly to, with loading status and navigation errors. **Routes** and **Snow** are empty for now. **Layers** contains a slope-steepness overlay, lifts and railways, Base map switches for terrain and imagery, plus Display switches for place names, hosted buildings and trees. Development tools contains **Options** for underground inspection and scene brightness, plus **Diagnostics**; place navigation and map-layer switches are in the touring panel only.

Mobile layout is enabled when the viewport is at most 760 pixels wide, or the primary input has no hover and a coarse pointer. React and CSS use the same media query, so touch-first phones and tablets retain mobile controls in landscape without user-agent detection. Narrow desktop windows also retain the compact layout; wide devices with a fine, hover-capable primary pointer use desktop controls.

In **Layers → Base map**, toggle **Terrain** and **Imagery** independently to compare navigation performance. Both start enabled, and their settings are retained when switching between 2D and 3D. Terrain off flattens the ground and disables surface elevation readouts; buildings and trees may float above it. Imagery off hides the winter relief layer but leaves Esri World Hillshade and other layers unchanged. Re-enable each switch to restore it. These settings last until reload; actual performance improvements depend on the device and scene.

The separate **Custom fade** switch disables the generated navy background-fade tiles while leaving terrain, imagery and hillshade unchanged. It defaults off on mobile and on for desktop, retains its setting across 2D/3D switches, and resets on reload or when crossing the mobile/desktop breakpoint. You can override it with the switch. Disable it to test whether custom tile generation contributes to navigation stutters.

On mobile, both panels overlay the scene without resizing it. Close Touring to reveal the hamburger on the left and developer access on the right. Either panel opens with a header close control; closing Development tools restores the collapsed navigation controls. Tall panel content scrolls.

Use the fullscreen button in the header on desktop or mobile to expand the whole app, including its panels and HUD. In fullscreen the title bar disappears and the display fills the screen; an exit button floats at the top-center of the map, clear of the development controls. Click it again to exit; the browser's fullscreen exit control or **Escape** also restores the normal layout and title. Fullscreen requires browser support (iOS Safari may not support it). Unsupported or denied requests display an error beneath the fullscreen button and in the Activity log.

The bottom-left **2D / 3D** button smoothly switches the existing scene to an overhead view with buildings/trees hidden. Both directions preserve the current map rotation and terrain/imagery settings. Surface elevation readouts continue to work when terrain is enabled. Pan, zoom and rotation remain available: right-drag on desktop or twist with two fingers on mobile to rotate. Tilting, sight mode, and the building/tree switches are disabled in 2D. Places also navigate overhead and preserve the current rotation. Returning to 3D keeps the location and scale explored in 2D, restores the previous 3D tilt, and restores building/tree visibility and underground settings. Exit sight mode before switching. The mobile toggle sits beside the compact HUD.

The semi-transparent bottom-right compass shows north and the current heading in degrees clockwise from north in both 2D and 3D, on desktop and mobile. It sits beside the compact HUD. Click or tap it to face north. Its numeric heading updates at most ten times per second without surface picking or React rerenders.

**Development tools → Diagnostics** shows a scrollable **Activity log** with timestamps for startup, layer status, navigation, settings, panel controls, map pointer interactions and reported errors. It retains the latest 200 entries in chronological order until reload. It is an in-app event history, not a capture of every SDK/network or browser-console message.

Routine diagnostic messages and Activity logging are off by default. Enable **Development tools → Diagnostics → Diagnostic messages** to record activity and show routine status messages, including tree loading and zoom messages. Disabling them removes the tree-status scale watcher; identical messages never trigger repeated status updates. Errors, attribution, safety warnings and essential indicators such as **Updating…** remain visible regardless of this option. The setting resets on reload; existing log entries remain in the history.

Disable **Development tools → Options → Coordinate updates** to test navigation without mobile HUD or desktop coordinate-readout work. This stops their surface picks, projection work, camera watchers and update timers, including in sight mode. Values show dashes and an **Updates off** indication rather than stale numbers. The compass and click/tap object selection remain active. Re-enable the option to resume updates. It starts enabled, remains unchanged across 2D/3D switches, and resets on reload.

The slope overlay uses swisstopo's public `ch.swisstopo.hangneigung-ueber_30` WMTS imagery and the original app's legend and opacity control. It covers the service's limited geographic area and requires network access. The original app's aspect and SLF critical-slope views are not implemented here. Neither this prototype nor the overlay is intended for avalanche decisions.

**Lifts & railways** shows the Jungfrau snapshot from Firn, with separate switches for cable cars, gondolas, chairlifts, drag lifts and railways. Colored aerial-lift overview lines follow estimated 3D cables above the terrain; drag lifts and railways follow the ground, and tunnel sections are omitted. While elevation data loads, or if it fails, aerial lines follow the ground; failures are reported in Layers and can be retried by turning lifts off and on. In 2D or with terrain disabled, all overview lines follow the ground. Select a line or model to inspect its name and type. Nearby lifts also show approximate pylons, cables and moving cabins or T-bars in 3D, generated from the source line and Esri World Elevation rather than surveyed structures. For performance, at most the four nearest lifts less than 750 m from the camera are modeled in detail, with up to 16 vehicles per lift. Colored lift lines are hidden closer than 400 m only after the corresponding 3D detail is ready; lines remain visible when detail is loading, unavailable, or excluded by the four-lift limit. Railway lines remain visible. Distances are measured in 3D to each estimated cable, including camera altitude. Detail is hidden and colored lift lines remain visible in 2D or when terrain is disabled. Vehicle movement updates on browser animation frames and pauses when reduced motion is requested or the tab is hidden. Model positioning, terrain alignment and lift operation are not verified; this is not live operational data.

Selecting a lift line or model shows terrain-estimated bottom/top elevations, vertical rise, horizontal route length, average gradient, a schematic elevation diagram and **Zoom to lift**. These figures describe the selected source section, not necessarily an entire multi-section lift. Railway cards omit length and gradient because parallel tracks and sidings can make those figures misleading. Elevation failures are shown explicitly; terrain must be enabled to calculate the figures. Zoom is disabled in sight mode and 2D. Building and tree attribute selection is unchanged.

On desktop, hovering over a visible lift or railway overview line thickens it in its original color and shows its name and estimated bottom/top elevations beside the pointer. This reuses the existing surface hit test and caches elevations while the pointer readout is active. Moving off the line or leaving the map removes hover emphasis. Selecting a line keeps it thick until deselection, independently of hover; selection closes the hover tooltip. Hover is disabled on mobile, in sight mode and when Coordinate updates is off. Loading and elevation errors appear in the tooltip.

The bundled `src/assets/lifts.json` was copied from Firn (snapshot date 2026-12-18). Cable cars, gondolas, chairlifts and drag lifts are © swisstopo swissTLM3D; funicular and rack-railway sections are © OpenStreetMap contributors (ODbL). Run `npm run data:lifts` to refresh it using geo.admin.ch and OpenStreetMap Overpass. The script filters to the Jungfrau region and retains the previous railway sections if Overpass is unavailable. The bundled GLB models were copied from Firn. Check source licensing and attribution obligations before redistribution.

**Place names** uses the original app's locally extracted swisstopo vector-tile names and curated towns and touring hubs. The snapshot covers the Jungfrau region, not the whole world. Summit and pass heights come from the extracted data rather than scene terrain; data age, coverage, and vertical references may differ. River and lake lines are represented by point labels rather than curved text, and labels behind terrain are hidden. The names data is bundled locally; ArcGIS fonts and other map services may still require network access. To update the snapshot, regenerate `public/data/names.json` in the original app using its `scripts/fetch-names.mjs` workflow and copy it to `src/assets/swisstopo-names.json`, subject to swisstopo's terms and attribution.

Place-name labels use their existing importance tiers in both 2D and 3D. Tier 1 (major names) remains eligible at every scale; tier 2 appears at 1:100,000 or closer, and tier 3 at 1:40,000 or closer. Zooming out hides the smaller tiers again. Native SDK label-class scale ranges handle this without an app-level camera watcher; overlap and terrain occlusion can still hide eligible labels.

In **Development tools → Options**, enable **Underground inspection** to allow navigation below the surface and make the ground translucent. Disable it to restore normal terrain opacity and navigation; use the map's Home control to return above ground.

The **Scene brightness** slider is available only in **Development tools → Options** and defaults to 100% on mobile and 120% on desktop. These defaults are reapplied on reload or when crossing the mobile/desktop breakpoint; you can override them with the slider. It brightens the displayed scene, including the sky and snow, without changing its simulated lighting. At 100% the filter is disabled. Browser filtering may affect performance and does not change SDK-generated screenshots.

The desktop readout is a compact, bottom-centered two-row HUD that sizes to its centered contents while leaving room for the surrounding controls. Its first row shows WGS84 latitude/longitude, absolute surface elevation beneath the mouse and the source layer; the second shows Swiss LV95 easting/northing and camera altitude/heading (clockwise from north). Long source names are ellipsized. The HUD does not intercept map interaction; selected-object cards remain separate. It selects the nearest rendered terrain, building or tree intersection. A roof or wall reading includes its elevation above the terrain: the SDK already returns absolute scene elevation, so ground height is not added again. Tree readings describe the approximate displayed models, not measured canopy heights. Coordinates refer to the same surface intersection; pointing at empty sky or leaving the map clears them. Updates are event-driven and capped at ten per second, with at most one hit test in flight; obsolete asynchronous results are discarded. LV95 uses the SDK's client-side, equation-based projection to EPSG:2056, not survey-grade grid transformations. Heights retain the scene's vertical reference and are not converted to Swiss national heights or height above ground; accuracy and vertical alignment remain unverified.

Left-click a building or tree to highlight it in cyan and replace the readout with its attributes. Close the attribute panel, click the same object again, or click terrain/empty sky, to clear the selection and restore the elevation display. Clicking another object replaces the selection. The attribute panel scrolls and allows copying text; pointer elevation picking pauses while it is open. Layers load all available cached fields for inspection, and attribute queries run only on selection through the layer view, without new service credentials. Null values display as a dash. Building roofs and bodies are separate selectable objects in the source data.

On mobile, aim the center crosshair at a building, tree or lift, then tap anywhere in the map to select the target under the crosshair, not the tapped location. Dragging still navigates without selecting, and UI controls retain their own actions. The scrollable attribute dialog opens centered over the crosshair, covering it, with loading/errors and a close button. Desktop left-click continues to select beneath the mouse pointer.

Tap the mobile crosshair to enter the same 4x sight used by **Z**, without requiring mouse pointer lock. Drag the scene with one finger or the left mouse button to sweep the sight from a fixed camera position. Tap anywhere in the map, including outside the circular scope, to fire the tracer toward its center and select the object under the center, not the tapped position; dragging and canceled touches do not fire. Beneath the scope, **+**, **Close**, and **−** respectively zoom in, exit, and zoom out, with the help text below the buttons. Closing restores the original camera position and field of view. Desktop **Z** retains its mouse-lock controls.

The mobile crosshair HUD uses the same nearest-surface calculation as the mouse-pointer elevation readout, including building roofs/walls and trees. It omits projected LV95 coordinates and building/tree type prefixes. Its coordinates and absolute elevation refer to the nearest rendered surface, not a feature's source geometry or terrain behind it. Empty sky clears surface information; picking failures are shown in the HUD. Surface picking pauses during normal navigation and resumes about 200 ms after movement settles. Scope aiming keeps surface updates at most once every 350 ms, with at most one hit test in flight. Heading and pitch update independently, at most ten times per second. Unchanged displayed values do not rerender the HUD, and the hidden desktop readout does not pick on mobile.

The mobile HUD's first row shows the crosshairs icon, latitude and longitude in decimal degrees (°) with exactly four decimal places, surface elevation and the source layer in brackets. Long source names are ellipsized; the full source remains available in the elevation's tooltip and accessible label. Coordinate labels remain available to assistive technology and in tooltips. The second row shows camera heading and pitch; camera altitude and roll are omitted. Missing surface values show dashes so both data rows remain present. Updating and error notices appear above the compact HUD.

While surface values are being refreshed, the mobile HUD shows **Updating…** and dims the previous values. This includes navigation and the settling delay; fresh values appear once the existing surface pick completes. The desktop readout updates normally without this indicator or dimming. This indicator does not add surface picks or change their throttling.

Both HUDs use the original elevation box's system font, muted labels, translucent dark background and rounded border. Desktop uses a mouse-pointer icon; mobile retains the crosshairs icon. The mobile HUD is centered and sizes to its contents, capped by the space between the 2D/3D button and compass; variable-length source names truncate when necessary. It remains 44 pixels tall like the button, all aligned along the bottom of the display above attribution.

The desktop elevation HUD's source name identifies the layer supplying the nearest surface intersection, or **Terrain (Esri World Elevation)** for ground hits. It clears with the surface coordinates over empty sky or when the pointer leaves the map.

Map clicks fire a short, gold screen-space bullet/tracer from the bottom center toward the clicked location. The SDK's nearest surface hit determines whether an impact flash appears; sky misses have no impact. Selection/highlighting and attribute loading happen after the shot finishes. New clicks cancel any unfinished shot and its pending selection. This is a cosmetic overlay, not a physical projectile or damage simulation, and does not change scene rendering quality or add a render loop. The effect is skipped when the browser requests reduced motion.

Press **Z** to toggle a centered monocular sight with a circular vignette and crosshair. It starts at 4x optical-style magnification using the SDK camera's field of view, not a stretched screenshot or a second scene. The browser captures the mouse while scoped: move it to aim by rotating at a fixed camera position, without dragging, panning, orbiting or flying. Scroll the **mouse wheel** to zoom in/out optically, from the original 1x field of view down to the SDK's minimum 1-degree field of view; the live magnification is displayed inside the scope. Normal mouse/keyboard/gamepad navigation is disabled in this mode. Left-click fires through the center crosshair; the surface readout also follows the crosshair rather than the hidden cursor. **Z** or **Escape** releases the mouse and restores the starting position, altitude and field of view while keeping the direction aimed. Losing mouse capture or window focus, or tabbing to other controls, also exits safely. Exit to scroll/copy the selected object's attributes. If the browser refuses mouse capture, the app reports the error and does not enter sight mode. Each session saves a fresh starting position. Home or another programmatic field-of-view change exits sight mode using that control's destination instead. Held-key repeats, modified shortcuts, and typing in editable controls do not toggle the sight.

## Hosted trees

Choose **Places → Grindelwald**, enable **Layers → Trees (hosted)**, then zoom in. At 1:40,000 or closer, the ArcGIS Online point scene layer streams trees as needed and adjusts detail with the view. The published layer is already a 50% sample; the app does not halve it again. The layer starts off. Tree points sit on Esri ground; heights are in metres, not absolute elevations.

The source is configured in `src/layerConfig.ts` as `trees.url`. It must be an accessible point scene layer with cached `F__OBJECTID`, `kind` and `height` fields matching the published tree data. Unavailable or incompatible data is reported in **Layers**; toggle the layer off and on to retry. The app requires network access to this service and no longer requires locally extracted tree points. The existing `trees:extract` script remains available for preparing the original local data, but its output is not used by the app.

The native ArcGIS symbols require network access, not a separate sign-in. Spruce and larch use Norway spruce and European larch from Esri's public [3D Vegetation - Realistic Adult Spring beta](https://www.arcgis.com/home/item.html?id=5dd5accbcd5d470483f34d033ced26a7); broadleaf trees use Esri's Generic Dead Tree with a muted brown-grey tint as a leafless approximation. These are visual approximations, not verified species. Esri may change the beta style.

## Hosted buildings

The building layer uses the anonymously accessible [Swiss buildings Firn web scene service](https://services6.arcgis.com/oQnbmhWcCuy4gMUa/arcgis/rest/services/Swiss__buildings_firn_wm/SceneServer). It loads directly in the browser, so this app does not require ArcGIS sign-in, OAuth credentials, or a local service proxy. The roof field is matched case-insensitively (`Dach` in the current service): building bodies (0) use a dark timber-brown color and roofs (1) use a muted blue-grey snow color; other values retain the service's original symbol. These are stylized approximations, not actual building materials. Building attribution appears in the Display group when buildings are enabled. The former local and remote integrated-mesh building layers are not displayed, because they render in front of terrain.

Native ArcGIS [snow cover](https://developers.arcgis.com/javascript/latest/references/core/views/3d/environment/SnowyWeather/) is disabled because it has no supported color or brightness control. The muted roof material approximates snow without the native surface-cover effect or a snow-depth simulation. Falling snow and cloud cover remain off; terrain, tree materials and overall brightness are unchanged.

Set `buildings.url` in `src/layerConfig.ts` to an anonymously accessible ArcGIS 3D object SceneServer layer URL, including `/layers/<number>`. Requests go directly from the browser to the service, which must permit anonymous access and browser cross-origin requests. No credentials or proxy configuration are read by the app. Set `buildings.copyright` to the appropriate attribution. Set `buildings.styling` to `service` to use the service's renderer; `swiss` applies the custom roof/wall colors only when the layer has a `DACH` field and a compatible mesh renderer, otherwise the app reports that it retained the service styling.

The scene and layer lifecycle is in `src/useScene.ts`, the workspace UI in `src/App.tsx`, and named places in `src/places.ts`. Routes and elevation profiles are not yet app features.

The `public` directory is ignored by Git because it contains copied generated assets, including backup winter relief. Preserve the assets needed by optional local imagery when moving this prototype, or copy them from the original project's `public` directory.

The global scene uses Web Mercator (WKID 102100, latest WKID 3857); camera and sampling positions are supplied as WGS 84 longitude and latitude (WKID 4326). Esri World Elevation reports orthometric heights in metres; its vertical reference has not been reconciled with the swisstopo terrain or 3D tiles.

The basemap stacks Esri World Hillshade, a dark navy distance fade, and hosted winter relief. Hosted imagery has no app-imposed scale visibility limits; at close range its detail is still limited by the service's cached tiles. The fade approximates Firn's hillshade brightness and veil; Firn's additional contrast adjustment is not reproduced. The imagery and surrounding hillshade require network access. Hillshade coverage and detail vary by location and scale. The scene displays the service's attribution; deployments must comply with its terms of use.

## Imagery configuration

Edit `src/layerConfig.ts` to change the imagery source. `imagery.hosted.url` must point to a compatible ArcGIS cached MapServer. Set `imagery.active` to `local` to use the original backup tiles instead, and back to `hosted` to use the service. The local URL template is a root-relative path to the original Web Mercator tile layout, normally `public/tiles/relief-winter/{level}/{col}/{row}.webp`; its coverage and zoom levels are fixed to the original tiles. There is no automatic failover. Reload the development app after changing the file; rebuild and redeploy for a production build.

The configuration is bundled into the browser application: do not put credentials or tokens in it. The hosted service must be accessible to the app's audience and permit browser requests. Check **Diagnostics** for layer initialization failures; successful initialization alone does not confirm that individual tiles render.

## Generate winter relief tiles

The prototype includes Firn's offline relief-generation scripts. Generation is separate from application startup. It downloads swisstopo elevation and land-cover data and writes Web Mercator tiles to `public/tiles/relief-winter`. These commands can overwrite existing relief tiles; back them up first if needed. The downloads and rendering require substantial disk space and memory.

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
| Winter relief | The hosted raster layer is configured above Esri World Hillshade and a dark surrounding fade. Its visual alignment and tile coverage require verification. The original local tiles remain available as a configured backup. |
| Esri World Elevation | The layer loaded, and its elevation tile requests succeeded. Terrain alignment and vertical references remain unverified. |
| Buildings | The previous local and remote 3D Tiles used an integrated mesh and rendered in front of terrain. The hosted 3D object scene layer loads anonymously. In a Grindelwald check, buildings appeared above terrain and disappeared when temporarily moved 1,000 m below it; visual alignment and feature parity remain unverified. |
| Trees | The SDK rejected the original GLBs' required GPU instancing extension. A hosted point scene layer renders with native 3D vegetation symbols; availability and performance depend on the service and view. |

Access, licensing and attribution requirements for any future ArcGIS service or deployment remain undecided. The current service and other public map services are accessed without app authentication.

## References

- [ArcGIS JavaScript SDK React integration](https://developers.arcgis.com/javascript/latest/react/)
- [Scene component](https://developers.arcgis.com/javascript/latest/references/map-components/components/arcgis-scene/)
- [Terrain rendering](https://developers.arcgis.com/javascript/latest/visualization/3d-visualization/terrain-rendering/)
- [Esri World Elevation service](https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer)
- [3D point symbols](https://developers.arcgis.com/javascript/latest/visualization/3d-visualization/visualizing-points-3d/)
