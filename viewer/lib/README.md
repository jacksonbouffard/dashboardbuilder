# Viewer libraries

Copies of the exact library versions the exported dashboards use, served by
the viewer so dashboards don't depend on CDNs. Licenses are in `licenses/`.

| File | Library | Version | License |
|------|---------|---------|---------|
| ol.js, ol.css | OpenLayers | 7.4.0 | BSD-2-Clause |
| ol-layerswitcher.js/.css | ol-layerswitcher | 4.1.1 | MIT |
| proj4.js | proj4js | 2.9.0 | MIT |
| turf.min.js | Turf | 6.5.0 | MIT |
| jszip.min.js | JSZip | 3.10.1 | MIT (dual MIT / GPL-3.0) |
| fontawesome/ | Font Awesome Free | 6.4.0 | CC-BY-4.0 / OFL-1.1 / MIT |

SheetJS (Excel download) is loaded from cdn.sheetjs.com because current
versions are not published to npm.
