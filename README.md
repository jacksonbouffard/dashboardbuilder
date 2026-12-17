# Watershed Dashboards

Penn State Agriculture and Environment Center tools for sharing watershed project maps with external partners.

| Folder | Who uses it | What it does |
|--------|-------------|--------------|
| [`builder/`](builder/) | AEC technical staff | Build a dashboard from project points and a watershed boundary, then export it |
| [`viewer/`](viewer/) | Partners | Open a dashboard file (`.wsdash`) and view the map |

Both are static pages with no backend. The site root (`index.html`) redirects to the viewer.

## Sharing confidential project data

Project data can't be posted on a public website, so dashboards are shared as files:

1. Staff build the dashboard in the **builder** and export a **viewer file** (`.wsdash`), optionally with a password.
2. The file is sent to partners privately (email, file share). If it has a password, send that separately, e.g. by phone.
3. Partners go to the hosted **viewer** page and open the file. The map is built in their browser; the file is never uploaded and nothing is stored once the page is closed.

The viewer page itself holds no data, so it can be hosted publicly (e.g. GitHub Pages).

- **Viewer file contents:** all layers (project points, watershed, streams, municipalities, parcels), photos, and the display settings (title, field mappings, symbology, legend/attribution options). It contains data only, no code; the viewer generates the dashboard with the same code as the builder's export, so viewer fixes also apply to files already sent out.
- **Password protection:** AES-256-GCM encryption with a key derived from the password (PBKDF2-SHA256, 600,000 iterations). A forgotten password cannot be recovered; export the file again.
- **Standalone ZIP:** still available in the export dialog for partners who need the map fully offline. Extract and open `index.html`.

## Hosting

Publish the repository root as a static site (e.g. GitHub Pages, branch root). Then:

- Builder: `https://<site>/builder/`
- Viewer: `https://<site>/viewer/` (shown in the builder's export dialog)

The viewer uses the builder's dashboard code (`builder/js/`), so publish both folders together. Opening `viewer/index.html` from disk also works for testing.

## Builder workflow

1. **Upload files**
   - **Project Points**: point GeoJSON, or a **ZIP bundle** with `points.geojson`, optional `images/` (photos) and optional `watershed.geojson` (fills the Watershed Boundary slot too), all at the ZIP root. Build the ZIP in ArcGIS Pro with `builder/tools/export_projects_zip.py` (feature class with attachments + watershed boundary). Large photos are scaled to 2560 px at high JPEG quality.
   - **Watershed Boundary**: polygon GeoJSON (not needed if it's in the ZIP).
   - Streams and municipalities are **auto-fetched** from PA DEP and PennDOT and clipped to the watershed.
   - **Parcels** (optional): local GeoJSON, or up to 3 county parcel REST service links. Every parcel intersecting the watershed is fetched by object ID, in batches the service allows.
2. **Map fields** to the dashboard fields (`ID`, `Project_Type`, `Landowner`, `Address`, `Project_Description`, `Notes`, `Municipality`, `Watershed_Name`, `Photos`, `Priority`).
   - **Save Settings / Load Settings**: save field mappings, title, description, symbology and parcel links to a `.json` file and load it later to re-export without redoing setup. Load it before or after the data; mappings are applied once project points are uploaded.
3. **Preview** the dashboard and adjust symbology. The preview runs the same generated dashboard as the export and the viewer, so what you see is what partners get.
4. **Export**: a viewer file (`.wsdash`) or a standalone ZIP.

## Dashboard features

- Base maps (Google Satellite, Esri World Imagery, USGS Imagery Topo, USGS Topo, OpenStreetMap) and overlays (roads, place names & boundaries)
- Filtering sidebar (project type, municipality, watershed, priority, ID and landowner search, has photos)
- Project panel: sortable list of visible projects (click to zoom) and a summary of counts by type, municipality, watershed and priority (click to filter)
- Popups with photo carousel
- Measure distance and area; scale bar and coordinates readout (right-click the map to copy lat, long)
- Print / save as PDF: one page, Letter or Tabloid, landscape or portrait, with optional title, subtitle, date, legend, scale bar and north arrow, and attribution
- Feature counter with download of visible projects
- Map libraries are included (viewer: `viewer/lib/`; standalone ZIP: packed in), so only basemap tiles need internet. The Excel download loads SheetJS from its CDN.

## Project structure

```
├── index.html                 # Redirects to viewer/
├── builder/
│   ├── index.html             # Builder page
│   ├── css/                   # builder.css, preview.css
│   ├── js/
│   │   ├── builder-core.js        # Uploads, state, stream/municipality/parcel fetching
│   │   ├── settings-io.js         # Save/load builder settings
│   │   ├── photo-store.js         # Photos from the project ZIP (also used by the viewer)
│   │   ├── preview-mode.js        # Preview: the generated dashboard + builder toolbar
│   │   ├── export-dashboard.js    # Dashboard generator + export (also used by the viewer)
│   │   ├── dashboard-frame.js     # Renders the generated dashboard in an iframe (preview + viewer)
│   │   ├── map-tools.js           # Measure tool, draggable panels (copied into dashboards)
│   │   └── dashboard-package.js   # .wsdash format and encryption (also used by the viewer)
│   ├── tools/
│   │   └── export_projects_zip.py # ArcGIS Pro: points + attachments + watershed -> upload ZIP
│   ├── resources/             # proj4 and icons for the builder page
│   └── webfonts/
└── viewer/
    ├── index.html             # Partner-facing viewer
    ├── viewer.js, viewer.css
    └── lib/                   # Library versions used by dashboards (see lib/README.md)
```

## Requirements

- Modern browser (Chrome, Edge, Firefox, Safari)
- Internet connection for basemap tiles, and in the builder for stream/municipality/parcel services
