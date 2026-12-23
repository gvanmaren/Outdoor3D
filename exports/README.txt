Firn tree points - stable 50% sample
Exported UTC: 2026-12-22T14:51:09.001467+00:00
Features: 804,583 from 1,609,461 source trees in 542 tiles.
CRS: WGS 84, EPSG:4326. X = longitude; Y = latitude, in degrees.
Geometry: 2D point at the source tree location; no terrain Z is stored.

Selection: the same MOD(__OBJECTID, 2) = 0 filter used by the app.
GeoJSONLayer assigns 1-based IDs within each source tile; this was
checked against the running ArcGIS app before export.
All source tiles are included, without camera-distance thinning.
Odd tile counts mean the retained fraction is slightly below 50%.

Fields:
TREE_ID: unique ID within this exported dataset.
TILE_ID: source GeoJSON tile identifier.
__OBJECTID: original ArcGIS object ID, unique within TILE_ID only.
kind: original tree category (spruce, larch, broadleaf).
height: original model/tree height in metres, not ground elevation.

Counts by kind: {"broadleaf": 96622, "larch": 100779, "spruce": 607182}
Bounds [west, south, east, north]: [7.7514966, 46.5060266, 8.1581961, 46.7437162]

Source: the application's public/tree-points/index.json and GeoJSON tiles.
Source attribution used by the app: (c) swisstopo.
Refer to the original data provider's terms for redistribution.

Unzip all files together, then open the .shp in ArcGIS or other GIS software.
Keep .shp, .shx, .dbf, .prj and .cpg together under the same base name.
Every exported point and attribute record was read back and checked
against its source before packaging; ZIP CRC checks were also performed.
