/* ===========================================
   Watershed Dashboard Builder - Export Module
   =========================================== */

/**
 * Export Dashboard Module
 */
const ExportDashboard = {
    
    /**
     * Third-party libraries used by exported dashboards. At export time each
     * is downloaded and packed into the ZIP so the dashboard works without
     * these CDNs (offline, blocked networks, or after a CDN moves a file).
     * A library that can't be downloaded falls back to its CDN URL.
     */
    LIBRARIES: [
        { key: 'olCss', url: 'https://cdn.jsdelivr.net/npm/ol@v7.4.0/ol.css', path: 'resources/lib/ol.css' },
        { key: 'layerSwitcherCss', url: 'https://unpkg.com/ol-layerswitcher@4.1.1/dist/ol-layerswitcher.css', path: 'resources/lib/ol-layerswitcher.css' },
        {
            key: 'fontAwesomeCss',
            url: 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
            path: 'resources/lib/fontawesome/css/all.min.css',
            // all.min.css loads fonts from ../webfonts/
            assets: ['fa-solid-900.woff2', 'fa-regular-400.woff2', 'fa-brands-400.woff2', 'fa-v4compatibility.woff2'].map(font => ({
                url: `https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/${font}`,
                path: `resources/lib/fontawesome/webfonts/${font}`
            }))
        },
        { key: 'xlsx', url: 'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js', path: 'resources/lib/xlsx.full.min.js' },
        { key: 'proj4', url: 'https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.9.0/proj4.min.js', path: 'resources/lib/proj4.min.js' },
        { key: 'ol', url: 'https://cdn.jsdelivr.net/npm/ol@v7.4.0/dist/ol.js', path: 'resources/lib/ol.js' },
        { key: 'layerSwitcher', url: 'https://unpkg.com/ol-layerswitcher@4.1.1/dist/ol-layerswitcher.js', path: 'resources/lib/ol-layerswitcher.js' },
        { key: 'turf', url: 'https://cdn.jsdelivr.net/npm/@turf/turf@6/turf.min.js', path: 'resources/lib/turf.min.js', parcelsOnly: true }
    ],
    
    // key -> local path for libraries packed into the current export
    _bundledLibs: {},
    
    /**
     * URL for a library in the exported index.html: local copy if bundled, else CDN
     */
    libSrc: function(key) {
        if (this._bundledLibs[key]) return this._bundledLibs[key];
        const lib = this.LIBRARIES.find(l => l.key === key);
        return lib ? lib.url : '';
    },
    
    /**
     * Download libraries and add them to the dashboard folder of the ZIP.
     * @returns {Promise<string[]>} keys of libraries that could not be bundled
     */
    bundleLibraries: async function(dashboardFolder, hasParcels) {
        this._bundledLibs = {};
        const fetchBlob = async (url) => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 30000);
            try {
                const response = await fetch(url, { signal: controller.signal });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return await response.blob();
            } finally {
                clearTimeout(timer);
            }
        };
        
        const libs = this.LIBRARIES.filter(lib => !lib.parcelsOnly || hasParcels);
        const failed = [];
        await Promise.all(libs.map(async (lib) => {
            try {
                const files = [lib].concat(lib.assets || []);
                const blobs = await Promise.all(files.map(f => fetchBlob(f.url)));
                // Only add once every file of the library downloaded
                files.forEach((f, i) => dashboardFolder.file(f.path, blobs[i]));
                this._bundledLibs[lib.key] = lib.path;
            } catch (error) {
                console.warn(`Could not bundle ${lib.url}; dashboard will load it from the CDN.`, error);
                failed.push(lib.key);
            }
        }));
        return failed;
    },
    
    /**
     * Show export modal
     */
    showModal: function() {
        const modal = document.getElementById('export-modal');
        modal.classList.remove('hidden');
        
        // Set default filename
        const filename = document.getElementById('export-filename');
        const title = BuilderState.dashboardConfig.title || 'watershed_dashboard';
        filename.value = title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        
        const viewerUrl = document.getElementById('export-viewer-url');
        if (viewerUrl) viewerUrl.textContent = this.getViewerUrl();
        this.updateFormatOptions();
        
        // Bind modal events
        this.bindModalEvents();
    },
    
    /**
     * Hide export modal
     */
    hideModal: function() {
        if (this._exporting) return;
        const modal = document.getElementById('export-modal');
        modal.classList.add('hidden');
        this.hideProgress();
    },
    
    /**
     * Bind modal events
     */
    bindModalEvents: function() {
        const closeBtn = document.getElementById('export-modal-close');
        const cancelBtn = document.getElementById('export-cancel-btn');
        const confirmBtn = document.getElementById('export-confirm-btn');
        const modal = document.getElementById('export-modal');
        
        closeBtn.onclick = () => this.hideModal();
        cancelBtn.onclick = () => this.hideModal();
        confirmBtn.onclick = () => this.startExport();
        document.querySelectorAll('input[name="export-format"]').forEach(radio => {
            radio.onchange = () => this.updateFormatOptions();
        });
        
        // No closing on backdrop clicks: a drag that ends outside the dialog
        // (e.g. selecting the file name) used to close it. Esc still closes.
        modal.onclick = null;
        if (!this._escBound) {
            this._escBound = true;
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && !modal.classList.contains('hidden') && !this._exporting) {
                    this.hideModal();
                }
            });
        }
    },
    
    /**
     * Show options for the selected export format
     */
    updateFormatOptions: function() {
        const isViewer = this.getExportFormat() === 'viewer';
        const viewerOptions = document.getElementById('export-viewer-options');
        const zipInfo = document.getElementById('export-zip-info');
        const confirmBtn = document.getElementById('export-confirm-btn');
        if (viewerOptions) viewerOptions.style.display = isViewer ? 'block' : 'none';
        if (zipInfo) zipInfo.style.display = isViewer ? 'none' : 'block';
        if (confirmBtn) {
            confirmBtn.innerHTML = isViewer
                ? '<i class="fas fa-download"></i> Download Viewer File'
                : '<i class="fas fa-download"></i> Download ZIP';
        }
    },
    
    /**
     * Show progress bar
     */
    // Lock the dialog while an export runs
    setExporting: function(exporting) {
        this._exporting = exporting;
        ['export-modal-close', 'export-cancel-btn', 'export-confirm-btn'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.disabled = exporting;
        });
    },
    
    showProgress: function(text) {
        const progress = document.getElementById('export-progress');
        const progressText = document.getElementById('progress-text');
        progress.classList.remove('hidden');
        progressText.textContent = text || 'Preparing files...';
    },
    
    /**
     * Update progress bar
     */
    updateProgress: function(percent, text) {
        const progressFill = document.getElementById('progress-fill');
        const progressText = document.getElementById('progress-text');
        progressFill.style.width = `${percent}%`;
        if (text) progressText.textContent = text;
    },
    
    /**
     * Hide progress bar
     */
    hideProgress: function() {
        const progress = document.getElementById('export-progress');
        const progressFill = document.getElementById('progress-fill');
        progress.classList.add('hidden');
        progressFill.style.width = '0%';
    },
    
    /**
     * Start the export process
     */
    /**
     * Show the "Powered by" attribution? (viewer passes it via renderOptions)
     */
    getShowMapLegend: function() {
        if (this.renderOptions && typeof this.renderOptions.showMapLegend === 'boolean') {
            return this.renderOptions.showMapLegend;
        }
        const checkbox = document.getElementById('show-map-legend');
        return checkbox ? checkbox.checked : false;
    },
    
    getShowAttribution: function() {
        if (this.renderOptions && typeof this.renderOptions.showAttribution === 'boolean') {
            return this.renderOptions.showAttribution;
        }
        const checkbox = document.getElementById('show-attribution');
        return checkbox ? checkbox.checked : true;
    },
    
    /**
     * Write all dashboard files (HTML, CSS, JS, layers, styles, images) into
     * target, a JSZip folder or anything with file(path, content).
     * Used by the standalone ZIP export and by the hosted viewer.
     * @returns {{hasPhotos: boolean, imageCount: number}}
     */
    buildDashboardFiles: function(target, onProgress, options) {
        const progress = onProgress || function() {};
        // options.layerFile lets the preview/viewer reuse already-built layer files
        const layerFile = (options && options.layerFile) || ((name, data) => this.generateLayerJS(name, data));
        const hasMunicipalities = BuilderState.municipalityData && BuilderState.municipalityData.features.length > 0;
        const hasParcels = BuilderState.parcelData && BuilderState.parcelData.features.length > 0;
        
        progress(10, 'Generating layer files...');
        target.file('layers/project_points.js', layerFile('project_points', BuilderState.projectsData));
        target.file('layers/streams.js', layerFile('streams', BuilderState.streamsData));
        target.file('layers/watershed_boundary.js', layerFile('watershed_boundary', BuilderState.watershedData));
        if (hasMunicipalities) {
            target.file('layers/municipalities.js', layerFile('municipalities', BuilderState.municipalityData));
        }
        if (hasParcels) {
            target.file('layers/parcels.js', layerFile('parcels', BuilderState.parcelData));
        }
        target.file('layers/layers.js', this.generateLayersConfig());
        
        progress(35, 'Adding style files...');
        target.file('styles/project_points_style.js', this.generateProjectStyle());
        target.file('styles/streams_style.js', this.generateStreamsStyle());
        target.file('styles/watershed_boundary_style.js', this.generateWatershedStyle());
        if (hasMunicipalities) {
            target.file('styles/municipalities_style.js', this.generateMunicipalityStyle());
        }
        if (hasParcels) {
            target.file('styles/parcels_style.js', this.generateParcelStyle());
        }
        
        progress(50, 'Creating dashboard HTML...');
        const hasPhotos = typeof PhotoStore !== 'undefined' && PhotoStore.hasPhotos();
        const referencedImages = hasPhotos ? this.collectReferencedImages() : [];
        
        target.file('index.html', this.generateIndexHTML(hasPhotos));
        target.file('css/dashboard.css', this.generateDashboardCSS(this.getShowAttribution(), hasPhotos));
        target.file('resources/dashboard.js', this.generateDashboardJS(hasPhotos));
        target.file('resources/functions.js', this.getFunctionsJS());
        
        let imageCount = 0;
        if (hasPhotos && referencedImages.length > 0) {
            progress(75, 'Adding images...');
            for (const imagePath of referencedImages) {
                const blob = PhotoStore.getBlob(imagePath);
                if (blob) {
                    // "images/142_1.jpg" -> images/142_1.jpg (flattened)
                    target.file('images/' + imagePath.split('/').pop(), blob);
                    imageCount++;
                }
            }
        }
        
        target.file('README.txt', this.generateReadme(hasPhotos));
        return { hasPhotos, imageCount };
    },
    
    /**
     * Selected export format: 'viewer' (.wsdash for the hosted viewer) or 'zip'
     */
    getExportFormat: function() {
        const checked = document.querySelector('input[name="export-format"]:checked');
        return checked ? checked.value : 'zip';
    },
    
    /**
     * Start the export process
     */
    startExport: async function() {
        const filename = document.getElementById('export-filename').value.trim();
        if (!filename) {
            alert('Please enter a package name.');
            return;
        }
        if (this.getExportFormat() === 'viewer') {
            return this.exportViewerFile(filename);
        }
        
        this.showProgress('Creating dashboard package...');
        this.setExporting(true);
        
        try {
            const zip = new JSZip();
            const dashboard = zip.folder(filename);
            
            // Pack libraries into the ZIP so the dashboard works offline
            this.updateProgress(5, 'Bundling map libraries for offline use...');
            const hasParcelData = BuilderState.parcelData && BuilderState.parcelData.features.length > 0;
            const failedLibs = await this.bundleLibraries(dashboard, hasParcelData);
            
            const result = this.buildDashboardFiles(dashboard, (pct, text) => this.updateProgress(pct, text));
            
            this.updateProgress(95, 'Creating ZIP file...');
            const content = await zip.generateAsync({ type: 'blob' });
            this.updateProgress(100, 'Download starting...');
            this.downloadBlob(content, `${filename}.zip`);
            
            this.setExporting(false);
            setTimeout(() => {
                this.hideModal();
                const photoMsg = result.imageCount > 0 ? ` Includes ${result.imageCount} photos.` : '';
                const libMsg = failedLibs.length
                    ? ` Note: ${failedLibs.length} map librar${failedLibs.length === 1 ? 'y' : 'ies'} could not be downloaded and will load from the internet.`
                    : '';
                alert(`Dashboard exported successfully!${photoMsg}${libMsg} Extract the ZIP and open index.html in a browser.`);
            }, 500);
            
        } catch (error) {
            console.error('Export error:', error);
            this.setExporting(false);
            alert('Error exporting dashboard: ' + error.message);
            this.hideProgress();
        }
    },
    
    /**
     * Export a data-only .wsdash file for the hosted viewer, optionally
     * password-protected
     */
    exportViewerFile: async function(filename) {
        const password = document.getElementById('export-password').value;
        const confirmPassword = document.getElementById('export-password-confirm').value;
        if (password !== confirmPassword) {
            alert('The passwords do not match.');
            return;
        }
        if (password && password.length < 8) {
            alert('Use a password of at least 8 characters.');
            return;
        }
        
        this.showProgress('Creating viewer file...');
        this.setExporting(true);
        try {
            const showLegend = document.getElementById('show-map-legend');
            const dashboard = {
                dashboardConfig: BuilderState.dashboardConfig,
                fieldMappings: BuilderState.fieldMappings,
                symbology: BuilderState.symbology,
                options: {
                    showAttribution: this.getShowAttribution(),
                    showMapLegend: showLegend ? showLegend.checked : false
                },
                layers: {
                    projects: BuilderState.projectsData,
                    streams: BuilderState.streamsData,
                    watershed: BuilderState.watershedData,
                    municipalities: BuilderState.municipalityData,
                    parcels: BuilderState.parcelData
                }
            };
            
            const hasPhotos = typeof PhotoStore !== 'undefined' && PhotoStore.hasPhotos();
            const images = (hasPhotos ? this.collectReferencedImages() : [])
                .map(path => ({ path: path, blob: PhotoStore.getBlob(path) }))
                .filter(img => img.blob);
            
            this.updateProgress(30, 'Packing data and photos...');
            let bytes = await DashboardPackage.build(dashboard, images);
            
            if (password) {
                this.updateProgress(70, 'Encrypting...');
                bytes = await DashboardPackage.encrypt(bytes, password);
            }
            
            this.updateProgress(100, 'Download starting...');
            this.downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }),
                filename + DashboardPackage.EXTENSION);
            
            this.setExporting(false);
            setTimeout(() => {
                this.hideModal();
                const photoMsg = images.length > 0 ? ` Includes ${images.length} photos.` : '';
                const pwMsg = password ? ' It is password-protected: share the password separately.' : '';
                alert(`Viewer file created.${photoMsg}${pwMsg} Partners open it at:\n${this.getViewerUrl()}`);
            }, 500);
        } catch (error) {
            console.error('Viewer export error:', error);
            this.setExporting(false);
            alert('Error creating viewer file: ' + error.message);
            this.hideProgress();
        }
    },
    
    escapeHtmlText: function(text) {
        return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    
    /**
     * URL of the hosted viewer (site/viewer/, next to site/builder/)
     */
    getViewerUrl: function() {
        return new URL('../viewer/', window.location.href).href;
    },
    
    downloadBlob: function(blob, name) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    },
    
    /**
     * Collect image paths that are referenced by visible (non-filtered) features
     * Used for export filtering - only include images actually used
     */
    collectReferencedImages: function() {
        const referencedPaths = new Set();
        
        if (!BuilderState.projectsData || !BuilderState.projectsData.features) {
            return [];
        }
        
        // Check each feature in project data
        for (const feature of BuilderState.projectsData.features) {
            // Skip hidden/filtered features (check for _hidden flag if present)
            // Note: During export, we use the raw data which doesn't have _hidden,
            // but the features in the layer might. For now, include all features.
            
            const props = feature.properties;
            // Check for both lowercase and capitalized photos property
            if (!props || (!props.photos && !props.Photos)) continue;
            
            // Parse the photos property
            const photoPaths = PhotoStore.parsePhotosProperty(props);
            
            // Add each path that exists in the PhotoStore
            for (const path of photoPaths) {
                if (PhotoStore.getBlob(path)) {
                    referencedPaths.add(path);
                }
            }
        }
        
        return Array.from(referencedPaths);
    },
    
    /**
     * Generate layer JS file content
     */
    generateLayerJS: function(varName, data) {
        return `var json_${varName} = ${JSON.stringify(data, null, 2)};`;
    },
    
    /**
     * Generate layers.js configuration
     */
    generateLayersConfig: function() {
        const hasMunicipalities = BuilderState.municipalityData && BuilderState.municipalityData.features.length > 0;
        const hasParcels = BuilderState.parcelData && BuilderState.parcelData.features.length > 0;
        
        let layersJS = `/* Layers Configuration */

// Register proj4
if (typeof ol.proj.proj4 !== 'undefined' && typeof proj4 !== 'undefined') {
    ol.proj.proj4.register(proj4);
}

var wms_layers = [];

// ========================================
// BASE MAP LAYERS
// ========================================

// Base maps are exclusive (type 'base': one at a time in the layer list)
var lyr_OpenStreetMap = new ol.layer.Tile({
    'title': 'OpenStreetMap',
    type: 'base',
    'opacity': 1.000000,
    visible: false,
    source: new ol.source.XYZ({
        attributions: ' ',
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
    })
});

var lyr_GoogleSatellite = new ol.layer.Tile({
    'title': 'Google Satellite',
    type: 'base',
    'opacity': 1.000000,
    visible: true,
    source: new ol.source.XYZ({
        attributions: ' ',
        url: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'
    })
});

var lyr_EsriWorldImagery = new ol.layer.Tile({
    'title': 'Esri World Imagery',
    type: 'base',
    'opacity': 1.000000,
    visible: false,
    source: new ol.source.XYZ({
        attributions: 'Tiles © Esri',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
    })
});

// USGS National Map (public domain); tiles go to zoom 16, then scale up
var lyr_USGSTopo = new ol.layer.Tile({
    'title': 'USGS Topo',
    type: 'base',
    visible: false,
    source: new ol.source.XYZ({
        attributions: 'USGS The National Map',
        maxZoom: 16,
        url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}'
    })
});

var lyr_USGSImageryTopo = new ol.layer.Tile({
    'title': 'USGS Imagery Topo',
    type: 'base',
    visible: false,
    source: new ol.source.XYZ({
        attributions: 'USGS The National Map',
        maxZoom: 16,
        url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryTopo/MapServer/tile/{z}/{y}/{x}'
    })
});

// Overlays (can be combined with any base map). zIndex 100 draws them
// above the watershed data; measurements (10000) stay on top.
var lyr_ReferenceLayer = new ol.layer.Tile({
    'title': 'Roads',
    'opacity': 1.000000,
    visible: false,
    zIndex: 100,
    source: new ol.source.XYZ({
        attributions: 'Tiles © Esri',
        url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'
    })
});

var lyr_PlaceLabels = new ol.layer.Tile({
    'title': 'Place Names & Boundaries',
    visible: false,
    zIndex: 100,
    source: new ol.source.XYZ({
        attributions: 'Tiles © Esri',
        url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
    })
});

// ========================================
// DATA LAYERS
// ========================================

// Watershed Boundary Layer
var format_watershed_boundary = new ol.format.GeoJSON();
var features_watershed_boundary = format_watershed_boundary.readFeatures(json_watershed_boundary, 
            {dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857'});
var jsonSource_watershed_boundary = new ol.source.Vector({
    attributions: ' ',
});
jsonSource_watershed_boundary.addFeatures(features_watershed_boundary);
var lyr_watershed_boundary = new ol.layer.Vector({
    declutter: false,
    source: jsonSource_watershed_boundary, 
    style: style_watershed_boundary,
    title: 'Watershed Boundary',
    zIndex: 1
});
`;

        // Add municipalities layer if available
        if (hasMunicipalities) {
            layersJS += `
// Municipalities Layer
var format_municipalities = new ol.format.GeoJSON();
var features_municipalities = format_municipalities.readFeatures(json_municipalities, 
            {dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857'});
var jsonSource_municipalities = new ol.source.Vector({
    attributions: ' ',
});
jsonSource_municipalities.addFeatures(features_municipalities);
var lyr_municipalities = new ol.layer.Vector({
    declutter: false,
    source: jsonSource_municipalities, 
    style: style_municipalities,
    title: 'Municipalities',
    zIndex: 2
});
`;
        }

        // Add parcels layer if available
        if (hasParcels) {
            layersJS += `
// Parcels Layer
var format_parcels = new ol.format.GeoJSON();
var features_parcels = format_parcels.readFeatures(json_parcels, 
            {dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857'});
var jsonSource_parcels = new ol.source.Vector({
    attributions: ' ',
});
jsonSource_parcels.addFeatures(features_parcels);
var lyr_parcels = new ol.layer.Vector({
    declutter: false,
    source: jsonSource_parcels, 
    style: style_parcels,
    title: 'Parcels',
    zIndex: 2.5
});
`;
        }

        layersJS += `
// Streams Layer
var format_streams = new ol.format.GeoJSON();
var features_streams = format_streams.readFeatures(json_streams, 
            {dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857'});
var jsonSource_streams = new ol.source.Vector({
    attributions: ' ',
});
jsonSource_streams.addFeatures(features_streams);
var lyr_streams = new ol.layer.Vector({
    declutter: false,
    source: jsonSource_streams, 
    style: style_streams,
    title: 'Streams',
    zIndex: 3
});

// Project Points Layer
var format_project_points = new ol.format.GeoJSON();
var features_project_points = format_project_points.readFeatures(json_project_points, 
            {dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857'});
var jsonSource_project_points = new ol.source.Vector({
    attributions: ' ',
});
jsonSource_project_points.addFeatures(features_project_points);
var lyr_project_points = new ol.layer.Vector({
    declutter: false,
    source: jsonSource_project_points, 
    style: style_project_points,
    interactive: true,
    title: 'Project Points',
    zIndex: 10
});

// ========================================
// LAYER VISIBILITY
// ========================================

lyr_OpenStreetMap.setVisible(false);
lyr_GoogleSatellite.setVisible(true);
lyr_EsriWorldImagery.setVisible(false);
lyr_ReferenceLayer.setVisible(false);
lyr_watershed_boundary.setVisible(true);
`;

        if (hasMunicipalities) {
            layersJS += `lyr_municipalities.setVisible(true);
`;
        }

        if (hasParcels) {
            layersJS += `lyr_parcels.setVisible(false);
`;
        }

        layersJS += `lyr_streams.setVisible(true);
lyr_project_points.setVisible(true);

// ========================================
// LAYER GROUPS
// ========================================

var basemapGroup = new ol.layer.Group({
    title: 'Base Maps',
    layers: [lyr_OpenStreetMap, lyr_USGSTopo, lyr_USGSImageryTopo, lyr_EsriWorldImagery, lyr_GoogleSatellite]
});

var overlayGroup = new ol.layer.Group({
    title: 'Overlays',
    fold: 'open',
    layers: [lyr_ReferenceLayer, lyr_PlaceLabels]
});
`;

        // Add parcel highlight layer if parcels exist
        if (hasParcels) {
            layersJS += `
// Parcel Highlight Layer (for selected point)
var parcelHighlightSource = new ol.source.Vector();
var lyr_parcel_highlight = new ol.layer.Vector({
    source: parcelHighlightSource,
    style: new ol.style.Style({
        stroke: new ol.style.Stroke({
            color: '#FFD700',
            width: 3
        }),
        fill: new ol.style.Fill({
            color: 'rgba(255, 255, 0, 0.35)'
        })
    }),
    zIndex: 9
});
`;
        }

        layersJS += `
var watershedGroup = new ol.layer.Group({
    title: 'Watershed Data',
    fold: 'open',
    layers: [lyr_streams, lyr_watershed_boundary, ${hasMunicipalities ? 'lyr_municipalities, ' : ''}${hasParcels ? 'lyr_parcels, lyr_parcel_highlight, ' : ''}lyr_project_points]
});

// Overlays last so they list first in the layer switcher (it shows top layers first)
var layersList = [basemapGroup, watershedGroup, overlayGroup];

// ========================================
// FIELD CONFIGURATION
// ========================================

lyr_project_points.set('fieldAliases', {
    'Project_Type': 'Project Type',
    'Landowner': 'Landowner',
    'Address': 'Address',
    'Project_Description': 'Description',
    'Notes': 'Notes',
    'Municipality': 'Municipality',
    'Watershed_Name': 'Watershed'
});
`;
        return layersJS;
    },
    
    /**
     * Generate project points style
     */
    generateProjectStyle: function() {
        const sym = BuilderState.symbology.points;
        const baseRadius = sym.radius || 6;
        
        if (sym.mode === 'plain') {
            // Plain single color mode
            return `/* Project Points Style - Plain Color */

var style_project_points = function(feature, resolution) {
    // Check if feature is hidden by filter
    if (feature.get('_hidden')) {
        return null;
    }
    
    // Dynamic radius based on zoom
    var baseRadius = ${baseRadius};
    var radius = baseRadius;
    if (resolution < 5) {
        radius = baseRadius + 4;
    } else if (resolution < 20) {
        radius = baseRadius + 2;
    } else if (resolution < 50) {
        radius = baseRadius + 1;
    }
    
    return new ol.style.Style({
        image: new ol.style.Circle({
            radius: radius,
            fill: new ol.style.Fill({ color: '${sym.plainColor}' }),
            stroke: new ol.style.Stroke({
                color: '${sym.strokeColor}',
                width: ${sym.strokeWidth}
            })
        })
    });
};
`;
        } else {
            // Color by field mode
            const colorMapJson = JSON.stringify(sym.colorMap || {});
            return `/* Project Points Style - Color by Field */

var projectColorMap = ${colorMapJson};

var style_project_points = function(feature, resolution) {
    // Check if feature is hidden by filter
    if (feature.get('_hidden')) {
        return null;
    }
    
    // Dynamic radius based on zoom
    var baseRadius = ${baseRadius};
    var radius = baseRadius;
    if (resolution < 5) {
        radius = baseRadius + 4;
    } else if (resolution < 20) {
        radius = baseRadius + 2;
    } else if (resolution < 50) {
        radius = baseRadius + 1;
    }
    
    // Get field value for color
    var fieldValue = feature.get('${sym.colorField}') || 'Unknown';
    var color = projectColorMap[fieldValue] || getProjectTypeColor(fieldValue);
    
    return new ol.style.Style({
        image: new ol.style.Circle({
            radius: radius,
            fill: new ol.style.Fill({ color: color }),
            stroke: new ol.style.Stroke({
                color: '${sym.strokeColor}',
                width: ${sym.strokeWidth}
            })
        })
    });
};

function getProjectTypeColor(type) {
    if (!type || type === '' || type === 'Unknown') {
        return '#5a9fd4';
    }
    
    // Generate consistent color based on type string
    var hash = 0;
    for (var i = 0; i < type.length; i++) {
        hash = type.charCodeAt(i) + ((hash << 5) - hash);
    }
    var h = Math.abs(hash % 360);
    return 'hsl(' + h + ', 60%, 50%)';
}
`;
        }
    },
    
    /**
     * Generate streams style
     */
    generateStreamsStyle: function() {
        const sym = BuilderState.symbology.streams;
        const lineDash = sym.lineDash === 'dashed' ? '[8, 8]' : 
                         sym.lineDash === 'dotted' ? '[2, 4]' : 'undefined';
        
        // Check if using color-by-field mode
        if (sym.mode === 'byField' && sym.colorField && sym.colorMap && Object.keys(sym.colorMap).length > 0) {
            // Generate color map object
            const colorMapStr = JSON.stringify(sym.colorMap);
            
            return `/* Streams Style - Color by Field */

var streamsColorField = '${sym.colorField}';
var streamsColorMap = ${colorMapStr};
var streamsDefaultColor = '${sym.strokeColor}';
var streamsStrokeWidth = ${sym.strokeWidth};
var streamsLineDash = ${lineDash};

function style_streams_func(feature, resolution) {
    var value = feature.get(streamsColorField);
    if (value === null || value === undefined || value === '') {
        value = '(Null/Empty)';
    } else {
        value = String(value);
    }
    var color = streamsColorMap[value] || streamsDefaultColor;
    
    return new ol.style.Style({
        stroke: new ol.style.Stroke({
            color: color,
            width: streamsStrokeWidth${lineDash !== 'undefined' ? `,
            lineDash: streamsLineDash` : ''}
        })
    });
}

var style_streams = style_streams_func;
`;
        }
        
        // Plain color mode
        return `/* Streams Style */

var style_streams = new ol.style.Style({
    stroke: new ol.style.Stroke({
        color: '${sym.strokeColor}',
        width: ${sym.strokeWidth}${lineDash !== 'undefined' ? `,
        lineDash: ${lineDash}` : ''}
    })
});
`;
    },
    
    /**
     * Generate watershed boundary style
     */
    generateWatershedStyle: function() {
        const sym = BuilderState.symbology.watershed;
        const lineDash = sym.lineDash === 'dashed' ? '[8, 8]' : 
                         sym.lineDash === 'dotted' ? '[2, 4]' : 'undefined';
        
        return `/* Watershed Boundary Style */

var style_watershed_boundary = new ol.style.Style({
    stroke: new ol.style.Stroke({
        color: '${sym.strokeColor}',
        width: ${sym.strokeWidth}${lineDash !== 'undefined' ? `,
        lineDash: ${lineDash}` : ''}
    }),
    fill: new ol.style.Fill({
        color: '${sym.fillColor}'
    })
});
`;
    },
    
    /**
     * Generate municipalities style
     */
    generateMunicipalityStyle: function() {
        const sym = BuilderState.symbology.municipalities;
        const lineDash = sym.lineDash === 'dashed' ? '[4, 4]' : 
                         sym.lineDash === 'dotted' ? '[2, 4]' : 'undefined';
        
        return `/* Municipalities Style */

var style_municipalities = new ol.style.Style({
    stroke: new ol.style.Stroke({
        color: '${sym.strokeColor}',
        width: ${sym.strokeWidth}${lineDash !== 'undefined' ? `,
        lineDash: ${lineDash}` : ''}
    }),
    fill: new ol.style.Fill({
        color: '${sym.fillColor}'
    })
});
`;
    },
    
    /**
     * Generate parcels style
     */
    generateParcelStyle: function() {
        const sym = BuilderState.symbology.parcels;
        const lineDash = sym.lineDash === 'dashed' ? '[4, 4]' : 
                         sym.lineDash === 'dotted' ? '[2, 4]' : 'undefined';
        
        return `/* Parcels Style */

var style_parcels = new ol.style.Style({
    stroke: new ol.style.Stroke({
        color: '${sym.strokeColor}',
        width: ${sym.strokeWidth}${lineDash !== 'undefined' ? `,
        lineDash: ${lineDash}` : ''}
    }),
    fill: new ol.style.Fill({
        color: '${sym.fillColor}'
    })
});
`;
    },
    
    /**
     * Generate main index.html
     * @param {boolean} hasPhotos - Whether photos are included in the export
     */
    generateIndexHTML: function(hasPhotos = false) {
        const title = this.escapeHtmlText(BuilderState.dashboardConfig.title || 'Watershed Dashboard');
        const description = BuilderState.dashboardConfig.description || '';
        const hasMunicipalities = BuilderState.municipalityData && BuilderState.municipalityData.features.length > 0;
        const hasParcels = BuilderState.parcelData && BuilderState.parcelData.features.length > 0;
        
        // Check if attribution should be shown
        const showAttribution = this.getShowAttribution();
        
        // Check if municipality and watershed fields are mapped
        const hasMunicipalityField = BuilderState.fieldMappings && 
                                      BuilderState.fieldMappings.Municipality && 
                                      BuilderState.fieldMappings.Municipality !== '';
        const hasWatershedField = BuilderState.fieldMappings && 
                                   BuilderState.fieldMappings.Watershed_Name && 
                                   BuilderState.fieldMappings.Watershed_Name !== '';
        const hasPriorityField = BuilderState.fieldMappings && 
                                  BuilderState.fieldMappings.Priority && 
                                  BuilderState.fieldMappings.Priority !== '';
        
        // Build municipality script tags conditionally
        const municipalityLayerScript = hasMunicipalities ? '<script src="layers/municipalities.js"></script>\n        ' : '';
        const municipalityStyleScript = hasMunicipalities ? '<script src="styles/municipalities_style.js"></script>\n        ' : '';
        
        // Build parcel script tags conditionally
        const parcelLayerScript = hasParcels ? '<script src="layers/parcels.js"></script>\n        ' : '';
        const parcelStyleScript = hasParcels ? '<script src="styles/parcels_style.js"></script>\n        ' : '';
        
        // Build conditional filter HTML
        const municipalityFilterHTML = hasMunicipalityField ? `
                <div class="filter-group" id="municipality-filter-group">
                    <label class="collapsible-label" data-target="filter-municipality">
                        <span>Municipality:</span>
                        <span class="collapse-icon collapsed">▼</span>
                    </label>
                    <div class="checkbox-group collapsed" id="filter-municipality">
                        <!-- Populated dynamically -->
                    </div>
                </div>` : '';
        
        const watershedFilterHTML = hasWatershedField ? `
                <div class="filter-group" id="watershed-filter-group">
                    <label class="collapsible-label" data-target="filter-watershed">
                        <span>Watershed:</span>
                        <span class="collapse-icon collapsed">▼</span>
                    </label>
                    <div class="checkbox-group collapsed" id="filter-watershed">
                        <!-- Populated dynamically -->
                    </div>
                </div>` : '';
        
        const priorityFilterHTML = hasPriorityField ? `
                <div class="filter-group" id="priority-filter-group">
                    <label class="collapsible-label" data-target="filter-priority">
                        <span>Priority:</span>
                        <span class="collapse-icon collapsed">▼</span>
                    </label>
                    <div class="checkbox-group collapsed" id="filter-priority">
                        <!-- Populated dynamically -->
                    </div>
                </div>` : '';
        
        // Build Has Photos filter HTML conditionally
        const hasPhotosFilterHTML = hasPhotos ? `
                <div class="filter-group filter-toggle-group" id="filter-has-photos-group">
                    <label class="toggle-label">
                        <span>Has Photos:</span>
                        <label class="toggle-switch">
                            <input type="checkbox" id="filter-has-photos">
                            <span class="toggle-slider"></span>
                        </label>
                    </label>
                </div>` : '';
        
        // Build attribution HTML conditionally
        const attributionHTML = showAttribution ? `
        <!-- Attribution Box -->
        <div id="attribution-box" class="attribution-box">
            <button id="attribution-toggle" class="attribution-toggle" title="Toggle attribution">
                <i class="fas fa-info-circle"></i>
            </button>
            <p class="attribution-text">Produced by the Penn State Agriculture and Environment Center | Jackson Bouffard, GIS Technician</p>
        </div>` : '';
        
        // Build lightbox HTML conditionally (for photos)
        const lightboxHTML = hasPhotos ? `
            
            <!-- Photo Lightbox -->
            <div id="photo-lightbox" class="photo-lightbox hidden">
                <div class="lightbox-overlay"></div>
                <div class="lightbox-content">
                    <button class="lightbox-close" title="Close">&times;</button>
                    <img id="lightbox-image" src="" alt="Full size photo">
                </div>
            </div>` : '';
        
        return `<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8">
        <meta http-equiv="X-UA-Compatible" content="IE=edge">
        <meta name="viewport" content="initial-scale=1,user-scalable=no,maximum-scale=1,width=device-width">
        <meta name="mobile-web-app-capable" content="yes">
        <meta name="apple-mobile-web-app-capable" content="yes">
        <title>${title}</title>
        
        <!-- OpenLayers CSS -->
        <link rel="stylesheet" href="${this.libSrc('olCss')}">
        
        <!-- Layer Switcher CSS -->
        <link rel="stylesheet" href="${this.libSrc('layerSwitcherCss')}">
        
        <!-- FontAwesome -->
        <link rel="stylesheet" href="${this.libSrc('fontAwesomeCss')}">
        
        <!-- SheetJS for Excel export -->
        <script src="${this.libSrc('xlsx')}"></script>
        
        <!-- Dashboard CSS -->
        <link rel="stylesheet" href="css/dashboard.css">
    </head>
    <body>
        <div id="map">
            <div id="popup" class="ol-popup">
                <a href="#" id="popup-closer" class="ol-popup-closer"></a>
                <div id="popup-content"></div>
            </div>
            ${lightboxHTML}
            <!-- Dynamic Map Legend -->
            <div id="map-legend" class="map-legend hidden">
                <div class="map-legend-header">
                    <span class="map-legend-title">Legend</span>
                    <button id="map-legend-close" class="map-legend-close">&times;</button>
                </div>
                <div id="map-legend-content" class="map-legend-content">
                    <!-- Populated dynamically -->
                </div>
            </div>
            
            <!-- Project list -->
            <div id="project-panel" class="project-panel hidden" role="dialog" aria-labelledby="project-panel-title">
                <div class="project-panel-header">
                    <span id="project-panel-title" class="project-panel-title">Projects</span>
                    <span id="project-panel-count" class="project-panel-count"></span>
                    <button id="project-panel-close" class="project-panel-close" aria-label="Close">&times;</button>
                </div>
                <div class="project-panel-tabs" role="tablist">
                    <button type="button" role="tab" class="project-tab active" data-view="list" aria-selected="true" aria-controls="project-list">List</button>
                    <button type="button" role="tab" class="project-tab" data-view="summary" aria-selected="false" aria-controls="project-summary">Summary</button>
                </div>
                <div class="project-panel-body">
                    <div id="project-list" class="project-list" role="tabpanel"></div>
                    <div id="project-summary" class="project-summary" role="tabpanel" hidden></div>
                </div>
            </div>
        </div>
        
        <!-- Feature Counter -->
        <div id="feature-counter">
            <div class="counter-content">
                <div class="counter-title">${title}</div>
                <div id="project-counter" class="counter-row"></div>
                <div class="counter-actions">
                    <button id="download-btn" class="download-btn" title="Download filtered data">
                        <i class="fas fa-download"></i> Download
                    </button>
                </div>
            </div>
        </div>
        ${attributionHTML}
        
        <!-- Download Modal -->
        <div id="download-modal" class="modal hidden">
            <div class="modal-content">
                <div class="modal-header">
                    <h3>Download Project Points</h3>
                    <button class="modal-close">&times;</button>
                </div>
                <div class="modal-body">
                    <p>Download the currently filtered project points.</p>
                    <div class="download-config">
                        <label for="download-filename">File Name:</label>
                        <input type="text" id="download-filename" class="download-input" value="projects">
                    </div>
                    <div class="download-config">
                        <label for="download-format">Format:</label>
                        <select id="download-format" class="download-select">
                            <option value="xlsx">Excel Spreadsheet (.xlsx)</option>
                            <option value="csv">CSV - Comma Separated Values</option>
                            <option value="geojson">GeoJSON - Geographic JSON</option>
                        </select>
                    </div>
                </div>
                <div class="modal-footer">
                    <button id="download-cancel-btn" class="modal-btn cancel-btn">Cancel</button>
                    <button id="download-confirm-btn" class="modal-btn confirm-btn"><i class="fas fa-download"></i> Download</button>
                </div>
            </div>
        </div>
        
        <!-- Print options -->
        <div id="print-modal" class="modal hidden" role="dialog" aria-labelledby="print-modal-title">
            <div class="modal-content print-modal-content">
                <div class="modal-header">
                    <h3 id="print-modal-title">Print or Save as PDF</h3>
                    <button class="modal-close" aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="download-config">
                        <label for="print-title">Title:</label>
                        <input type="text" id="print-title" class="download-input">
                    </div>
                    <div class="download-config">
                        <label for="print-subtitle">Subtitle (optional):</label>
                        <input type="text" id="print-subtitle" class="download-input" placeholder="e.g. Prepared for the township board">
                    </div>
                    <div class="print-options-row">
                        <div class="download-config">
                            <label for="print-paper">Paper:</label>
                            <select id="print-paper" class="download-select">
                                <option value="letter">Letter (8.5 x 11 in)</option>
                                <option value="tabloid">Tabloid (11 x 17 in)</option>
                            </select>
                        </div>
                        <div class="download-config">
                            <label for="print-orientation">Orientation:</label>
                            <select id="print-orientation" class="download-select">
                                <option value="landscape">Landscape</option>
                                <option value="portrait">Portrait</option>
                            </select>
                        </div>
                    </div>
                    <fieldset class="print-checks">
                        <legend>Include</legend>
                        <label><input type="checkbox" id="print-legend" checked> Legend</label>
                        <label><input type="checkbox" id="print-scale" checked> Scale bar and north arrow</label>
                        <label><input type="checkbox" id="print-date" checked> Date</label>
                        <label><input type="checkbox" id="print-attribution" checked> Attribution</label>
                    </fieldset>
                    <p class="print-hint">The map prints as currently shown, sized to one page. Choose "Save as PDF" in the print dialog for a PDF.</p>
                </div>
                <div class="modal-footer">
                    <button id="print-cancel-btn" class="modal-btn cancel-btn">Cancel</button>
                    <button id="print-confirm-btn" class="modal-btn confirm-btn"><i class="fas fa-print"></i> Print</button>
                </div>
            </div>
        </div>
        
        <!-- Filter Sidebar -->
        <div id="utility-bar" class="utility-bar collapsed">
            <div class="utility-bar-header">
                <button id="clear-all-filters-btn" class="clear-all-filters-btn" title="Reset all filters">
                    <i class="fas fa-undo"></i> Clear Filters
                </button>
                <button id="zoom-to-filtered-btn" class="zoom-btn" title="Zoom to filtered features">
                    <i class="fas fa-search-plus"></i> Zoom
                </button>
                <button id="reset-extent-btn" class="reset-extent-btn" title="Reset map to default extent">
                    <i class="fas fa-expand"></i> Reset
                </button>
            </div>
            
            <!-- Close button (lip) -->
            <button id="utility-bar-close" class="utility-bar-close" title="Close sidebar">&times;</button>
            
            <div class="utility-bar-section">
                <h3>Project Filters</h3>
                
                <div class="filter-group">
                    <label class="collapsible-label" data-target="filter-project-type">
                        <span>Project Type:</span>
                        <span class="collapse-icon">▼</span>
                    </label>
                    <div class="checkbox-group" id="filter-project-type">
                        <!-- Populated dynamically -->
                    </div>
                </div>
                ${municipalityFilterHTML}${watershedFilterHTML}${priorityFilterHTML}
                <div class="filter-group">
                    <label for="filter-id-search">ID Search:</label>
                    <input type="text" id="filter-id-search" class="filter-input" placeholder="Search by ID...">
                </div>
                <div class="filter-group landowner-search-container">
                    <label for="filter-search">Landowner Search:</label>
                    <input type="text" id="filter-search" class="filter-input" placeholder="Search by landowner name...">
                    <div id="landowner-search-results" class="landowner-search-results"></div>
                </div>${hasPhotosFilterHTML}
            </div>
        </div>
        
        <!-- Sidebar Toggle -->
        <div id="sidebar-controls" class="sidebar-controls">
            <div class="control-btn-wrapper">
                <button id="sidebar-toggle-btn" class="utility-bar-toggle" title="Toggle filters"><i class="fas fa-bars"></i></button>
            </div>
            <div class="control-btn-wrapper">
                <button id="legend-toggle-btn" class="utility-bar-toggle" title="Toggle legend"><i class="fas fa-list-alt"></i></button>
            </div>
            <div class="control-btn-wrapper">
                <button id="project-panel-btn" class="utility-bar-toggle" title="Project list and summary" aria-controls="project-panel"><i class="fas fa-table"></i></button>
            </div>
        </div>
        
        <!-- Scripts -->
        <script src="${this.libSrc('proj4')}"></script>
        <script>proj4.defs('EPSG:3857','+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs');</script>
        <script src="${this.libSrc('ol')}"></script>
        <script src="${this.libSrc('layerSwitcher')}"></script>
        ${hasParcels ? `<script src="${this.libSrc('turf')}"></script>` : ''}
        
        <!-- Functions -->
        <script src="resources/functions.js"></script>
        
        <!-- Layer Data -->
        <script src="layers/project_points.js"></script>
        <script src="layers/streams.js"></script>
        <script src="layers/watershed_boundary.js"></script>
        ${municipalityLayerScript}${parcelLayerScript}
        <!-- Styles -->
        <script src="styles/project_points_style.js"></script>
        <script src="styles/streams_style.js"></script>
        <script src="styles/watershed_boundary_style.js"></script>
        ${municipalityStyleScript}${parcelStyleScript}
        
        <!-- Layer Configuration -->
        <script src="layers/layers.js"></script>
        
        <!-- Dashboard JS -->
        <script src="resources/dashboard.js"></script>
    </body>
</html>`;
    },
    
    /**
     * Generate dashboard CSS
     * @param {boolean} showAttribution - Whether to show attribution
     * @param {boolean} hasPhotos - Whether photos are included
     */
    generateDashboardCSS: function(showAttribution = true, hasPhotos = false) {
        const featureCounterBottom = showAttribution ? '50px' : '15px';
        let css = `/* ===========================================
   Watershed Dashboard Styles
   =========================================== */

* {
    box-sizing: border-box;
}

html, body, #map {
    width: 100%;
    height: 100%;
    padding: 0;
    margin: 0;
    font-family: sans-serif;
    font-size: small;
}

/* ===========================================
   Popup Styles
   =========================================== */

.ol-popup {
    position: absolute;
    background-color: white;
    padding: 15px 20px;
    border-radius: 8px;
    border: 2px solid #0056b3;
    bottom: 12px;
    left: -50%;
    box-shadow: 0 3px 14px rgba(0,0,0,0.15);
    width: 340px;
    max-height: 90vh;
    overflow-y: auto;
    z-index: 100;
}

.ol-popup:after, .ol-popup:before {
    bottom: 100%;
    border: solid transparent;
    content: " ";
    position: absolute;
    left: 50%;
}

.ol-popup:after {
    border-bottom-color: white;
    border-width: 10px;
    margin-left: -10px;
}

.ol-popup:before {
    border-bottom-color: #0056b3;
    border-width: 11px;
    margin-left: -11px;
}

.ol-popup-closer {
    text-decoration: none;
    position: absolute;
    top: 4px;
    right: 4px;
    text-align: center;
    width: 19px;
    color: #999;
    font-family: cursive;
    font-weight: bold;
}

.ol-popup-closer:hover {
    color: #333;
}

.ol-popup-closer:after {
    content: "\\00d7";
}

#popup-content {
    font-size: small;
    line-height: 1.5;
    color: #555;
}

#popup-content h4 {
    margin: 0 0 8px;
    color: #333;
    font-size: 14px;
    font-weight: 600;
    border-bottom: 1px solid #ddd;
    padding-bottom: 6px;
}

#popup-content .popup-row {
    margin: 4px 0;
}

#popup-content .popup-label {
    font-weight: 600;
    color: #333;
}

/* ===========================================
   Feature Counter
   =========================================== */

#feature-counter {
    position: fixed;
    bottom: ${featureCounterBottom};
    left: 15px;
    background: white;
    border-radius: 4px;
    border: 2px solid #0056b3;
    box-shadow: 0 3px 14px rgba(0, 0, 0, 0.15);
    padding: 12px;
    min-width: 180px;
    z-index: 1000;
    transition: left 0.3s ease;
}

#feature-counter.sidebar-open {
    left: 330px;
}

/* Attribution Box */
.attribution-box {
    position: fixed;
    bottom: 10px;
    left: 15px;
    background: rgba(248, 249, 250, 0.95);
    border: 1px solid #dee2e6;
    border-radius: 4px;
    padding: 4px 10px;
    z-index: 999;
    transition: left 0.3s ease, padding 0.3s ease;
    display: flex;
    align-items: center;
    gap: 6px;
}

.attribution-box.sidebar-open {
    left: 330px;
}

.attribution-box.collapsed {
    padding: 0;
    background: transparent;
    border: none;
}

.attribution-toggle {
    background: #0056b3;
    color: white;
    border: none;
    border-radius: 3px;
    width: 22px;
    height: 22px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    transition: background 0.2s ease;
    flex-shrink: 0;
}

.attribution-toggle:hover {
    background: #004494;
}

.attribution-text {
    margin: 0;
    font-size: 10px;
    font-weight: 600;
    color: #333;
    text-align: center;
    white-space: nowrap;
    transition: opacity 0.3s ease, max-width 0.3s ease;
    overflow: hidden;
}

.attribution-box.collapsed .attribution-text {
    max-width: 0;
    opacity: 0;
    padding: 0;
}

.counter-content {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.counter-title {
    font-size: 13px;
    font-weight: 600;
    color: #333;
    border-bottom: 1px solid #ddd;
    padding-bottom: 6px;
}

.counter-row {
    font-size: 12px;
    color: #555;
}

.counter-row .count {
    font-weight: 700;
    color: #0056b3;
    font-size: 16px;
}

.counter-actions {
    padding-top: 8px;
    border-top: 1px solid #ddd;
}

.download-btn {
    width: 100%;
    padding: 8px 12px;
    background: #5a9fd4;
    color: white;
    border: 1px solid #4a8fc4;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
}

.download-btn:hover {
    background: #4a8fc4;
}

/* ===========================================
   Modal Styles
   =========================================== */

.modal {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10000;
}

.modal.hidden {
    display: none;
}

.modal-content {
    background: white;
    border-radius: 8px;
    border: 2px solid #0056b3;
    max-width: 400px;
    width: 90%;
    box-shadow: 0 3px 14px rgba(0, 0, 0, 0.3);
}

.modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 12px 16px;
    background: #5a9fd4;
    color: white;
    border-radius: 6px 6px 0 0;
}

.modal-header h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
}

.modal-close {
    background: none;
    border: none;
    font-size: 20px;
    color: white;
    cursor: pointer;
    line-height: 1;
    padding: 0;
}

.modal-body {
    padding: 16px;
}

.modal-body p {
    margin: 0 0 12px;
    color: #555;
    font-size: 12px;
}

.modal-footer {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    padding: 12px 16px;
    border-top: 1px solid #ddd;
    background: #f8f9fa;
    border-radius: 0 0 6px 6px;
}

.modal-btn {
    padding: 6px 14px;
    border: 1px solid;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
}

.cancel-btn {
    background: #6c757d;
    color: white;
    border-color: #5a6268;
}

.confirm-btn {
    background: #5a9fd4;
    color: white;
    border-color: #4a8fc4;
}

.download-config {
    margin-bottom: 10px;
}

.download-config label {
    display: block;
    font-size: 12px;
    color: #333;
    font-weight: 500;
    margin-bottom: 4px;
}

.download-input,
.download-select {
    width: 100%;
    padding: 6px 10px;
    border: 1px solid #ccc;
    border-radius: 4px;
    font-size: 12px;
}

/* ===========================================
   Filter Sidebar
   =========================================== */

.utility-bar {
    position: fixed;
    top: 0;
    left: 0;
    height: 100vh;
    width: 320px;
    background: #f8f9fa;
    border-right: 2px solid #0056b3;
    box-shadow: 2px 0 10px rgba(0, 0, 0, 0.1);
    z-index: 2000;
    transition: transform 0.3s ease;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
}

.utility-bar.collapsed {
    transform: translateX(-100%);
}

.utility-bar-header {
    padding: 12px 16px;
    background: #ffffff;
    border-bottom: 2px solid #0056b3;
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    position: sticky;
    top: 0;
    z-index: 10;
    justify-content: space-between;
}

.clear-all-filters-btn,
.zoom-btn,
.reset-extent-btn {
    flex: 1;
    padding: 10px 16px;
    border: 1px solid #4a8fc4;
    border-radius: 4px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.2s ease;
    font-family: sans-serif;
    text-align: center;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
}

.clear-all-filters-btn {
    background-color: #5a9fd4;
    color: white;
}

.clear-all-filters-btn:hover {
    background-color: #4a8fc4;
}

.zoom-btn {
    background-color: #5a9fd4;
    color: white;
}

.zoom-btn:hover {
    background-color: #4a8fc4;
}

.reset-extent-btn {
    background-color: #5a9fd4;
    color: white;
}

.reset-extent-btn:hover {
    background-color: #4a8fc4;
}

.utility-bar-section {
    padding: 18px 16px 12px 16px;
    border-bottom: 1px solid #0056b3;
}

.utility-bar-section h3 {
    margin: 0 0 12px 0;
    font-size: 20px;
    font-weight: 700;
    color: #1a1a1a;
}

.filter-group {
    margin-bottom: 14px;
}

.filter-group label {
    display: block;
    font-size: 15px;
    font-weight: 600;
    color: #222;
    margin-bottom: 4px;
}

/* Collapsible Labels */
.collapsible-label {
    display: flex;
    justify-content: space-between;
    align-items: center;
    cursor: pointer;
    user-select: none;
    padding: 6px 0;
    font-size: 15px;
    font-weight: 600;
    color: #1a1a1a;
}

.collapse-icon {
    font-size: 11px;
    transition: transform 0.3s ease;
    color: #333;
}

.collapse-icon.collapsed {
    transform: rotate(-90deg);
}

/* Checkbox Groups */
.checkbox-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
    max-height: 200px;
    overflow-y: auto;
    padding: 8px;
    border: 1px solid #ddd;
    border-radius: 4px;
    background: #fafafa;
    transition: max-height 0.3s ease, padding 0.3s ease;
}

.checkbox-group.collapsed {
    max-height: 0;
    padding: 0;
    border: none;
    overflow: hidden;
}

.checkbox-group label {
    display: flex;
    align-items: center;
    font-weight: 500;
    font-size: 14px;
    color: #222;
    margin: 0;
    cursor: pointer;
    padding: 4px 2px;
}

.checkbox-group label:hover {
    background: #e8e8e8;
    border-radius: 2px;
}

.checkbox-group input[type="checkbox"] {
    margin-right: 8px;
    cursor: pointer;
    width: 16px;
    height: 16px;
}

.filter-select,
.filter-input {
    width: 100%;
    padding: 10px 12px;
    border: 1px solid #ccc;
    border-radius: 4px;
    font-size: 15px;
    background: white;
    color: #1a1a1a;
    font-weight: 500;
}

.filter-select:focus,
.filter-input:focus {
    outline: none;
    border-color: #0056b3;
}

/* Landowner Search Autocomplete */
.landowner-search-container {
    position: relative;
}

.landowner-search-results {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    background: white;
    border: 1px solid #0056b3;
    border-top: none;
    border-radius: 0 0 4px 4px;
    box-shadow: 0 4px 8px rgba(0,0,0,0.15);
    z-index: 100;
    max-height: 250px;
    overflow-y: auto;
    display: none;
}

.landowner-search-results.visible {
    display: block;
}

.landowner-result-item {
    padding: 10px 12px;
    cursor: pointer;
    border-bottom: 1px solid #eee;
    font-size: 14px;
    color: #222;
}

.landowner-result-item:last-child {
    border-bottom: none;
}

.landowner-result-item:hover {
    background: #e8f4fc;
}

.landowner-result-item .result-name {
    font-weight: 600;
    color: #1a1a1a;
}

.landowner-result-item .result-source {
    font-size: 11px;
    color: #666;
    margin-left: 8px;
    font-style: italic;
}

.landowner-result-item .result-detail {
    font-size: 12px;
    color: #555;
    margin-top: 2px;
}

/* ===========================================
   Sidebar Close Button (Lip)
   =========================================== */

.utility-bar-close {
    position: fixed;
    top: 75%;
    left: 320px;
    transform: translateY(-50%);
    width: 36px;
    height: 50px;
    background: #ffffff;
    color: #333333;
    border-radius: 0 12px 12px 0;
    border: 2px solid #0056b3;
    border-left: none;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 10000;
    font-size: 24px;
    font-weight: bold;
    box-shadow: 3px 0 10px rgba(0,0,0,0.3);
    outline: none;
    /* Rides along with the sidebar's own 0.3s slide (it is inside the bar) */
    transition: width 0.2s ease, box-shadow 0.2s ease, transform 0.3s ease, opacity 0.3s ease;
    pointer-events: auto;
    opacity: 1;
}

.utility-bar-close:hover {
    background: #ffffff;
    color: #333333;
    width: 42px;
    box-shadow: 4px 0 14px rgba(0,0,0,0.35);
}

/* Tuck the tab behind the bar's edge as the bar slides away */
.utility-bar.collapsed .utility-bar-close {
    transform: translateY(-50%) translateX(-40px);
    opacity: 0;
    pointer-events: none;
}

/* ===========================================
   Sidebar Controls (Toggle)
   =========================================== */

.sidebar-controls {
    position: fixed;
    top: 10px;
    left: 10px;
    z-index: 1500;
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: left 0.3s ease;
}

.sidebar-controls.sidebar-open {
    left: 330px;
}

/* Control button wrapper - matches OL control style */
.control-btn-wrapper {
    background: rgba(255,255,255,0.4) !important;
    padding: 2px !important;
    border: 2px solid #0056b3 !important;
    border-radius: 4px !important;
}

.utility-bar-toggle {
    width: 40px !important;
    height: 40px !important;
    background-color: #f8f8f8 !important;
    color: #444444 !important;
    border: none !important;
    border-radius: 0px !important;
    cursor: pointer !important;
    outline: none !important;
    font-size: 20px !important;
    line-height: 40px !important;
    text-align: center !important;
    padding: 0 !important;
    margin: 0 !important;
    box-sizing: border-box !important;
    display: block !important;
}

.utility-bar-toggle:hover {
    background-color: rgba(248, 248, 248, 0.7) !important;
}

.utility-bar-toggle.active {
    background-color: #0056b3 !important;
    color: white !important;
}

/* ===========================================
   OpenLayers Control Overrides
   =========================================== */

.ol-control {
    clear: both;
    box-shadow: 0 3px 14px rgba(0, 0, 0, 0.4);
}

.ol-zoom {
    background: rgba(255,255,255,0.4) !important;
    padding: 2px !important;
    top: 10px;
    left: auto;
    right: 10px;
    border: 2px solid #0056b3 !important;
    border-radius: 4px !important;
}

.ol-zoom button {
    width: 40px !important;
    height: 40px !important;
    font-size: 20px !important;
    background-color: #f8f8f8 !important;
    color: #444444 !important;
    border: none !important;
    cursor: pointer !important;
    border-radius: 0px !important;
    margin: 0 !important;
    padding: 0 !important;
    display: block !important;
}

.ol-zoom button:hover {
    background-color: rgba(248, 248, 248, 0.7) !important;
}

.ol-attribution {
    display: none !important;
}

/* ===========================================
   Layer Switcher Override
   =========================================== */

.layer-switcher {
    position: absolute;
    top: 3.5em;
    right: 0.5em;
    text-align: left;
}

.layer-switcher .panel {
    margin: 0;
    border: 2px solid #0056b3;
    border-radius: 4px;
    background-color: rgba(248, 249, 250, 0.9);
    display: none;
    max-height: inherit;
    height: 100%;
    box-sizing: border-box;
    overflow-y: auto;
    padding: 12px 8px;
}

/* Layer switcher button - matches zoom control aesthetic */
.layer-switcher button {
    float: right;
    z-index: 1;
    width: 40px;
    height: 40px;
    background-color: #f8f8f8;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23444444' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5'%3E%3Cpath d='m1.75 11 6.25 3.25 6.25-3.25m-12.5-3 6.25 3.25 6.25-3.25m-6.25-6.25-6.25 3.25 6.25 3.25 6.25-3.25z'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: center center;
    background-size: 20px 20px;
    color: transparent;
    border: none;
    border-radius: 0;
    cursor: pointer;
    font-size: 0;
    display: block;
    padding: 0;
    margin: 0;
    line-height: 1;
}

.layer-switcher button:focus,
.layer-switcher button:hover {
    background-color: rgba(248, 248, 248, 0.7);
}

.layer-switcher.shown {
    overflow-y: hidden;
    display: flex;
    flex-direction: column;
    max-height: calc(100% - 5.5em);
}

.layer-switcher.shown.ol-control {
    background-color: transparent;
}

.layer-switcher.shown.ol-control:hover {
    background-color: transparent;
}

.layer-switcher.shown .panel {
    display: block;
    border: 2px solid #0056b3;
}

.layer-switcher.shown > button {
    display: none;
}

.layer-switcher.shown.layer-switcher-activation-mode-click > button {
    display: flex;
    background-color: #f8f8f8;
    background-image: none;
    border: none;
    right: 2px;
    position: absolute;
    margin: 1px;
}

/* Close icon when expanded - handled by JavaScript */

.layer-switcher.shown > button:focus,
.layer-switcher.shown > button:hover {
    background-color: rgba(248, 248, 248, 0.7);
}

.layer-switcher ul {
    list-style: none;
    margin: 1.6em 0.4em;
    padding-left: 0;
}

.layer-switcher ul ul {
    padding-left: 1.2em;
    margin: 0.5em 0 0.5em auto;
    background-color: rgba(255, 255, 255, 1);
    border-radius: 4px;
    padding: 0.5em 0.5em 0.5em 1.5em;
    border: 1px solid #0056b3;
    width: fit-content;
    min-width: 250px;
    margin-left: auto;
    margin-right: 0;
}

.layer-switcher li.group + li.group {
    margin-top: 1em;
    padding-top: 0.8em;
    border-top: 1px solid #0056b3;
}

.layer-switcher li.group {
    position: relative;
    margin-top: 0.5em;
    margin-bottom: 0.3em;
    display: flex;
    align-items: center;
}

.layer-switcher li.group > input {
    position: relative;
    left: 0;
    top: 0;
    height: 1.5em;
    width: 1.5em;
    margin: 0;
    margin-right: 0.5em;
    flex-shrink: 0;
}

.layer-switcher li.group > label {
    font-weight: 600;
    font-size: 18px;
    color: #333;
    text-transform: none;
    letter-spacing: normal;
    padding-bottom: 0;
    padding-left: 0;
    line-height: 1.5em;
    margin: 0;
}

.layer-switcher.layer-switcher-group-select-style-none li.group > label {
    padding-left: 1.2em;
}

.layer-switcher li {
    position: relative;
    margin-top: 0.5em;
    margin-bottom: 0.3em;
}

.layer-switcher li input {
    position: absolute;
    left: 1.2em;
    height: 1.2em;
    width: 1.2em;
    font-size: 1em;
    cursor: pointer;
    accent-color: #0056b3;
    top: 0.1em;
}

.layer-switcher li label {
    padding-left: 2.7em;
    padding-right: 1.2em;
    display: inline-block;
    margin-top: 0px;
    color: #333;
    font-size: 1em;
    font-weight: normal;
    line-height: 1.4;
    cursor: pointer;
    transition: color 0.2s ease;
}

.layer-switcher li label:hover {
    color: #0056b3;
}

.layer-switcher label.disabled {
    opacity: 0.4;
}

.layer-switcher input {
    margin: 0px;
}

.layer-switcher.touch ::-webkit-scrollbar {
    width: 4px;
}

.layer-switcher.touch ::-webkit-scrollbar-track {
    -webkit-box-shadow: inset 0 0 6px rgba(0, 0, 0, 0.3);
    border-radius: 10px;
}

.layer-switcher.touch ::-webkit-scrollbar-thumb {
    border-radius: 10px;
    -webkit-box-shadow: inset 0 0 6px rgba(0, 0, 0, 0.5);
}

li.layer-switcher-base-group > label {
    padding-left: 1.2em;
}

.layer-switcher .group button {
    display: none;
}

.layer-switcher .group button:hover {
    opacity: 1;
}

.layer-switcher .group.layer-switcher-close button {
    transform: rotate(-90deg);
    -webkit-transform: rotate(-90deg);
}

.layer-switcher .group.layer-switcher-fold.layer-switcher-close > ul {
    overflow: hidden;
    height: 0;
}

.layer-switcher.shown.layer-switcher-activation-mode-click {
    padding-left: 34px;
}

.layer-switcher.shown.layer-switcher-activation-mode-click > button {
    left: 0;
    border-right: 0;
}

/* Position and wrapper styling to match zoom control */
.ol-control.layer-switcher {
    top: 100px;
    right: 10px;
    z-index: 1000 !important;
    background: rgba(255,255,255,0.4) !important;
    padding: 2px !important;
    border: 2px solid #0056b3 !important;
    border-radius: 4px !important;
}

.ol-control.layer-switcher:hover {
    background: rgba(255,255,255,0.6) !important;
}

.ol-control.layer-switcher .panel {
    z-index: 1001 !important;
}

.layer-switcher.shown {
    z-index: 1000 !important;
    background: transparent !important;
}

.layer-switcher.shown:hover {
    background: transparent !important;
}

.layer-switcher.shown .panel {
    z-index: 1001 !important;
}

/* ===========================================
   Dynamic Map Legend
   =========================================== */

.map-legend {
    position: absolute;
    bottom: 48px;  /* above the scale bar */
    right: 10px;
    background: white;
    border-radius: 8px;
    box-shadow: 0 3px 15px rgba(0, 0, 0, 0.25);
    border: 2px solid #0056b3;
    z-index: 90;
    min-width: 200px;
    max-width: 320px;
    max-height: 400px;
    overflow: hidden;
}

.map-legend.hidden {
    display: none;
}

.map-legend-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 10px 14px;
    background: #0056b3;
    color: white;
}

.map-legend-title {
    font-weight: 600;
    font-size: 14px;
    color: white;
}

.map-legend-close {
    background: none;
    border: none;
    font-size: 20px;
    color: white;
    cursor: pointer;
    padding: 0;
    line-height: 1;
    opacity: 0.8;
}

.map-legend-close:hover {
    opacity: 1;
}

.map-legend-content {
    padding: 12px 14px;
    max-height: 340px;
    overflow-y: auto;
}

.map-legend-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 5px 0;
    font-size: 13px;
}

.map-legend-item.map-legend-subitem {
    padding-left: 10px;
    font-size: 12px;
}

.map-legend-section-header {
    font-weight: 600;
    font-size: 13px;
    color: #0056b3;
    margin-top: 12px;
    padding-top: 10px;
    padding-bottom: 4px;
    border-top: 2px solid #0056b3;
}

.map-legend-color {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid rgba(0, 0, 0, 0.2);
    flex-shrink: 0;
}

.map-legend-color.map-legend-line {
    width: 24px;
    height: 4px;
    border-radius: 2px;
    border: none;
}

.map-legend-label {
    color: #333;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 400;
}

.map-legend-warning {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px;
    margin: 4px 0;
    background: #fff3cd;
    border: 1px solid #ffc107;
    border-radius: 4px;
    font-size: 11px;
    color: #856404;
}

.map-legend-warning i {
    color: #ffc107;
    flex-shrink: 0;
    margin-top: 2px;
}

/* ===========================================
   Responsive Adjustments
   =========================================== */

@media (max-width: 768px) {
    .utility-bar {
        width: 100%;
    }
    
    #feature-counter.sidebar-open {
        left: 15px;
    }
    
    .sidebar-toggle.sidebar-open {
        left: auto;
        right: 10px;
    }
    
    .map-legend {
        bottom: 10px;
        right: 10px;
        max-width: 180px;
    }
}
`;

        // Add photo CSS if photos are included
        if (hasPhotos) {
            css += `
/* ===========================================
   Photo Gallery Styles
   =========================================== */

.popup-photos {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid #ddd;
}

.popup-photo-single {
    text-align: center;
}

.popup-photo-img {
    max-width: 250px;
    max-height: 200px;
    object-fit: cover;
    border-radius: 4px;
    cursor: pointer;
    transition: opacity 0.2s ease;
    border: 1px solid #ddd;
}

.popup-photo-img:hover {
    opacity: 0.85;
}

.popup-photo-carousel {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
}

.carousel-container {
    flex: 1;
    overflow: hidden;
    position: relative;
    min-height: 150px;
    display: flex;
    justify-content: center;
    align-items: center;
}

.carousel-slide {
    display: none;
    justify-content: center;
    align-items: center;
    width: 100%;
}

.carousel-slide.active {
    display: flex;
}

.carousel-nav {
    background: #0056b3;
    color: white;
    border: none;
    padding: 8px 12px;
    cursor: pointer;
    border-radius: 4px;
    font-size: 16px;
    font-weight: bold;
    transition: background 0.2s ease;
    flex-shrink: 0;
}

.carousel-nav:hover {
    background: #004494;
}

.carousel-counter {
    text-align: center;
    font-size: 11px;
    color: #666;
    margin-top: 6px;
    position: absolute;
    bottom: -20px;
    left: 0;
    right: 0;
}

/* ===========================================
   Toggle Switch for Has Photos Filter
   =========================================== */

.filter-toggle-group {
    padding-top: 10px;
    border-top: 1px solid #ddd;
    margin-top: 10px;
}

.toggle-label {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-weight: 600;
    font-size: 15px;
    color: #222;
}

.toggle-switch {
    position: relative;
    display: inline-block;
    width: 46px;
    height: 24px;
    margin: 0;
}

.toggle-switch input {
    opacity: 0;
    width: 0;
    height: 0;
}

.toggle-slider {
    position: absolute;
    cursor: pointer;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: #ccc;
    transition: 0.3s;
    border-radius: 24px;
}

.toggle-slider:before {
    position: absolute;
    content: "";
    height: 18px;
    width: 18px;
    left: 3px;
    bottom: 3px;
    background-color: white;
    transition: 0.3s;
    border-radius: 50%;
}

.toggle-switch input:checked + .toggle-slider {
    background-color: #0056b3;
}

.toggle-switch input:checked + .toggle-slider:before {
    transform: translateX(22px);
}

.toggle-switch input:focus + .toggle-slider {
    box-shadow: 0 0 1px #0056b3;
}

/* ===========================================
   Photo Lightbox
   =========================================== */

.photo-lightbox {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    z-index: 10000;
    display: flex;
    align-items: center;
    justify-content: center;
}

.photo-lightbox.hidden {
    display: none;
}

.lightbox-overlay {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.85);
    cursor: pointer;
}

.lightbox-content {
    position: relative;
    max-width: 90vw;
    max-height: 90vh;
    z-index: 1;
}

.lightbox-close {
    position: absolute;
    top: -40px;
    right: 0;
    background: transparent;
    border: none;
    color: white;
    font-size: 32px;
    cursor: pointer;
    padding: 5px 10px;
    line-height: 1;
    transition: color 0.2s ease;
}

.lightbox-close:hover {
    color: #ccc;
}

#lightbox-image {
    max-width: 90vw;
    max-height: 85vh;
    object-fit: contain;
    border-radius: 4px;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
}
`;
        }

        css += this.generateMapExtrasCSS();
        return css;
    },
    
    /**
     * Project list columns: ID, type, landowner, municipality (when mapped)
     */
    getProjectListColumns: function() {
        const mapped = key => BuilderState.fieldMappings && BuilderState.fieldMappings[key];
        const columns = [
            { key: 'ID', label: 'ID' },
            { key: 'Project_Type', label: 'Type' },
            { key: 'Landowner', label: 'Landowner' },
            { key: 'Municipality', label: 'Municipality' },
            { key: 'Priority', label: 'Priority' }
        ].filter(col => mapped(col.key));
        return columns.length ? columns : [{ key: 'Project_Type', label: 'Type' }];
    },
    
    /**
     * Summary groups: mapped fields that have a sidebar filter
     */
    getSummaryGroups: function() {
        const mapped = key => BuilderState.fieldMappings && BuilderState.fieldMappings[key];
        return [
            { key: 'Project_Type', label: 'Project type', filterGroup: 'filter-project-type' },
            { key: 'Municipality', label: 'Municipality', filterGroup: 'filter-municipality' },
            { key: 'Watershed_Name', label: 'Watershed', filterGroup: 'filter-watershed' },
            { key: 'Priority', label: 'Priority', filterGroup: 'filter-priority' }
        ].filter(group => group.key === 'Project_Type' || mapped(group.key));
    },
    
    /**
     * Point colors for the summary bars, when points are colored by a field
     */
    getSummaryColors: function() {
        const pts = BuilderState.symbology && BuilderState.symbology.points;
        if (!pts || pts.mode !== 'byField' || !pts.colorField) return { field: null, colors: {} };
        return { field: pts.colorField, colors: pts.colorMap || {} };
    },
    
    /**
     * CSS for map extras: scale bar, coordinates, project panel
     */
    generateMapExtrasCSS: function() {
        return `
/* Scale bar and coordinates (bottom right, under the legend) */
.map-info-bar {
    position: absolute;
    bottom: 8px;
    right: 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 10px;
    background: rgba(255, 255, 255, 0.88);
    border: 1px solid rgba(0, 86, 179, 0.35);
    border-radius: 4px;
    font: 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    color: #333;
    pointer-events: none;
    z-index: 5;
}

.map-info-bar .ol-scale-line {
    position: static;
    background: none;
    padding: 0;
}

.map-info-bar .ol-scale-line-inner {
    border: 2px solid #333;
    border-top: none;
    color: #333;
    font-size: 11px;
    margin: 0;
}

.coord-readout {
    min-width: 170px;
    text-align: center;
    font-variant-numeric: tabular-nums;
}

.coord-readout:empty {
    display: none;
}

/* "Copied" note shown at the cursor after a right-click */
.map-toast {
    position: absolute;
    transform: translate(-50%, calc(-100% - 12px));
    padding: 5px 10px;
    background: rgba(0, 0, 0, 0.8);
    color: #fff;
    border-radius: 4px;
    font: 600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.1s ease;
    z-index: 3000;
}

.map-toast.visible {
    opacity: 1;
}

/* Print button (below the measure tool) */
.print-control {
    position: absolute;
    top: 220px;
    right: 10px;
    background: none;
    padding: 0;
}

.print-control button {
    box-sizing: border-box;
    width: 48px;
    height: 48px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 0;
    background: #f8f8f8;
    color: #444;
    border: 2px solid #0056b3;
    border-radius: 4px;
    font-size: 18px;
    cursor: pointer;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
}

.print-control button:hover {
    background: #e8f1fa;
    color: #0056b3;
}

/* Print options dialog */
.print-modal-content {
    max-width: 460px;
}

.print-options-row {
    display: flex;
    gap: 12px;
}

.print-options-row .download-config {
    flex: 1;
}

.print-checks {
    margin: 4px 0 10px;
    padding: 8px 12px;
    border: 1px solid #dee2e6;
    border-radius: 4px;
}

.print-checks legend {
    padding: 0 4px;
    font-weight: 600;
    font-size: 13px;
}

.print-checks label {
    display: block;
    margin: 4px 0;
    font-size: 13px;
    cursor: pointer;
}

.print-hint {
    margin: 0;
    font-size: 12px;
    color: #666;
}

/* Print layout: the body becomes one page-sized box (size set from the
   options); header and footer take their natural height and the map fills
   the rest, so the sheet always fits on a single page. */
#print-header,
#print-footer {
    display: none;
}

html:has(body.print-mode) {
    height: auto;
    overflow: hidden;
    background: #fff;
}

body.print-mode {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: #fff;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    color: #222;
}

body.print-mode > *:not(#map):not(#print-header):not(#print-footer) {
    display: none !important;
}

body.print-mode #print-header {
    display: flex;
    flex: none;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 6px;
    border-bottom: 3px solid #0056b3;
    margin-bottom: 8px;
}

body.print-mode #print-header.print-empty {
    display: none;
}

.print-title-box {
    min-width: 0;
}

#print-header h1 {
    margin: 0;
    font-size: 20px;
    line-height: 1.2;
    color: #0056b3;
}

#print-header p {
    margin: 2px 0 0;
    font-size: 12px;
    color: #555;
}

#print-header .print-subtitle {
    font-size: 13px;
    color: #333;
}

.print-date {
    flex: none;
    white-space: nowrap;
}

.print-close {
    flex: none;
    padding: 6px 12px;
    border: 1px solid #0056b3;
    border-radius: 4px;
    background: #fff;
    color: #0056b3;
    font-weight: 600;
    cursor: pointer;
}

body.print-mode #map {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    width: 100% !important;
    height: auto !important;
    border: 1px solid #555;
}

body.print-mode #map > *:not(.ol-viewport),
body.print-mode #popup,
body.print-mode .ol-control:not(.map-info-bar),
body.print-mode .coord-readout,
body.print-mode.print-no-scale .map-info-bar {
    display: none !important;
}

body.print-mode #print-footer {
    display: flex;
    flex: none;
    gap: 24px;
    justify-content: space-between;
    align-items: flex-start;
    max-height: 32%;
    overflow: hidden;
    margin-top: 8px;
    font-size: 12px;
}

.print-legend {
    flex: 1;
    min-width: 0;
}

.print-legend h2 {
    margin: 0 0 4px;
    font-size: 13px;
    color: #0056b3;
}

.print-legend-content {
    column-width: 180px;
    column-gap: 24px;
}

.print-legend-content > * {
    break-inside: avoid;
}

.print-legend-more {
    font-style: italic;
    color: #666;
    padding-top: 4px;
}

.print-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
    margin-left: auto;
    text-align: right;
    max-width: 260px;
    color: #555;
}

.print-meta p {
    margin: 0;
    font-size: 11px;
}

@media screen {
    body.print-mode {
        margin: 16px;
        box-shadow: 0 0 0 16px #fff;
    }
}

@media print {
    .print-close {
        display: none !important;
    }
    body.print-mode {
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }
}

/* Project list panel */
.project-panel {
    position: absolute;
    top: 10px;
    left: 70px;
    width: 420px;  /* fitted to the table when the list renders */
    max-width: calc(100vw - 90px);
    transition: transform 0.3s ease;  /* same timing as the filter sidebar */
    max-height: calc(100vh - 200px);
    display: flex;
    flex-direction: column;
    background: #fff;
    border: 2px solid #0056b3;
    border-radius: 8px;
    box-shadow: 0 3px 15px rgba(0, 0, 0, 0.25);
    z-index: 95;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
}

.project-panel.hidden {
    display: none;
}

/* Move clear of the filter sidebar (320px) when it opens */
.project-panel.sidebar-open {
    transform: translateX(320px);
    max-width: calc(100vw - 410px);
}

.project-panel-header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    background: #0056b3;
    color: #fff;
}

.project-panel-title {
    font-weight: 600;
    font-size: 14px;
}

.project-panel-count {
    flex: 1;
    font-size: 12px;
    opacity: 0.85;
}

.project-panel-close {
    background: none;
    border: none;
    font-size: 20px;
    color: #fff;
    cursor: pointer;
    padding: 0;
    line-height: 1;
    opacity: 0.8;
}

.project-panel-close:hover {
    opacity: 1;
}

.project-panel-body {
    overflow: auto;
    flex: 1;
}

.project-list table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
}

.project-list td {
    overflow-wrap: anywhere;
}

.project-list th {
    position: sticky;
    top: 0;
    background: #f1f5f9;
    text-align: left;
    padding: 0;
    border-bottom: 1px solid #d0d7de;
    z-index: 1;
}

.project-list th button {
    width: 100%;
    padding: 8px 10px;
    background: none;
    border: none;
    font: inherit;
    font-weight: 600;
    color: #333;
    text-align: left;
    cursor: pointer;
    white-space: nowrap;
}

.project-list th button:hover {
    background: #e2e8f0;
}

.project-list th button .sort-arrow {
    color: #0056b3;
    margin-left: 4px;
}

.project-list td {
    padding: 7px 10px;
    border-bottom: 1px solid #eef1f4;
    vertical-align: top;
}

.project-list tbody tr {
    cursor: pointer;
}

.project-list tbody tr:hover,
.project-list tbody tr:focus {
    background: #e8f1fa;
    outline: none;
}

.project-list-empty {
    padding: 16px;
    color: #666;
    font-size: 13px;
}

.project-panel-tabs {
    display: flex;
    border-bottom: 1px solid #d0d7de;
    background: #f8fafc;
}

.project-tab {
    flex: 1;
    padding: 8px 10px;
    background: none;
    border: none;
    border-bottom: 3px solid transparent;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    color: #555;
    cursor: pointer;
}

.project-tab:hover {
    background: #eef3f8;
}

.project-tab.active {
    color: #0056b3;
    border-bottom-color: #0056b3;
}

/* Summary */
.project-summary {
    padding: 4px 14px 12px;
    font-size: 13px;
}

.summary-section h4 {
    margin: 12px 0 6px;
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #0056b3;
}

.summary-row {
    display: grid;
    grid-template-columns: minmax(90px, 1.2fr) 2fr auto;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 4px 6px;
    margin: 0 -6px;
    background: none;
    border: none;
    border-radius: 4px;
    font: inherit;
    color: #333;
    text-align: left;
}

button.summary-row {
    cursor: pointer;
}

button.summary-row:hover {
    background: #e8f1fa;
}

.summary-row.selected {
    background: #dbeafe;
}

.summary-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.summary-bar {
    height: 10px;
    background: #eef1f4;
    border-radius: 5px;
    overflow: hidden;
}

.summary-bar span {
    display: block;
    height: 100%;
    border-radius: 5px;
}

.summary-count {
    min-width: 2.5em;
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
}

.summary-note {
    margin: 10px 0 0;
    color: #666;
    font-size: 12px;
}
`;
    },
    
    /**
     * Generate the static legend HTML based on current symbology settings
     */
    generateLegendHTML: function() {
        const sym = BuilderState.symbology;
        let html = '';
        
        // Helper to escape HTML
        const escapeHtml = (text) => {
            const div = document.createElement('div');
            div.textContent = text;
            return div.innerHTML;
        };
        
        // Watershed Boundary
        if (BuilderState.watershedData) {
            html += '<div class="map-legend-item">';
            html += `<div class="map-legend-color map-legend-line" style="background-color: ${sym.watershed.strokeColor}; border-radius: 0; height: 4px;"></div>`;
            html += '<span class="map-legend-label">Watershed Boundary</span>';
            html += '</div>';
        }
        
        // Streams
        if (BuilderState.streamsData) {
            const streamsSym = sym.streams;
            
            if (streamsSym.mode === 'byField' && streamsSym.colorMap && Object.keys(streamsSym.colorMap).length > 0) {
                // Color by field mode - add section header
                html += '<div class="map-legend-section-header">Streams</div>';
                
                const field = streamsSym.colorField;
                
                // Get sorted values (by count, descending)
                const valueCounts = {};
                BuilderState.streamsData.features.forEach(feature => {
                    let value = feature.properties[field];
                    if (value === null || value === undefined || value === '') {
                        value = '(Null/Empty)';
                    } else {
                        value = String(value);
                    }
                    valueCounts[value] = (valueCounts[value] || 0) + 1;
                });
                
                const sortedValues = Object.entries(valueCounts).sort((a, b) => b[1] - a[1]);
                
                // Check if there are too many values
                if (sortedValues.length > 30) {
                    html += '<div class="map-legend-warning">';
                    html += '<i class="fas fa-exclamation-triangle"></i>';
                    html += `<span>Too many values (${sortedValues.length}) to display</span>`;
                    html += '</div>';
                } else {
                    sortedValues.forEach(([value, count]) => {
                        const color = streamsSym.colorMap[value] || '#999999';
                        html += '<div class="map-legend-item map-legend-subitem">';
                        html += `<div class="map-legend-color map-legend-line" style="background-color: ${color}; border-radius: 0; height: 3px;"></div>`;
                        html += `<span class="map-legend-label">${escapeHtml(value)}</span>`;
                        html += '</div>';
                    });
                }
            } else {
                // Single color mode
                html += '<div class="map-legend-item">';
                html += `<div class="map-legend-color map-legend-line" style="background-color: ${streamsSym.strokeColor}; border-radius: 0; height: 3px;"></div>`;
                html += '<span class="map-legend-label">Streams</span>';
                html += '</div>';
            }
        }
        
        // Municipalities
        if (BuilderState.municipalityData && BuilderState.municipalityData.features.length > 0) {
            const muniSym = sym.municipalities;
            const borderStyle = muniSym.lineDash === 'dashed' ? 'border-style: dashed;' : '';
            html += '<div class="map-legend-item">';
            html += `<div class="map-legend-color map-legend-line" style="background-color: ${muniSym.strokeColor}; border-radius: 0; height: 3px; ${borderStyle}"></div>`;
            html += '<span class="map-legend-label">Municipalities</span>';
            html += '</div>';
        }
        
        // Parcels
        if (BuilderState.parcelData && BuilderState.parcelData.features.length > 0) {
            const parcelSym = sym.parcels;
            const borderStyle = parcelSym.lineDash === 'dashed' ? 'border-style: dashed;' : 
                               parcelSym.lineDash === 'dotted' ? 'border-style: dotted;' : '';
            html += '<div class="map-legend-item">';
            html += `<div class="map-legend-color map-legend-line" style="background-color: ${parcelSym.strokeColor}; border-radius: 0; height: 3px; ${borderStyle}"></div>`;
            html += '<span class="map-legend-label">Parcels</span>';
            html += '</div>';
        }
        
        // Project Points section
        if (BuilderState.projectsData) {
            const pointsSym = sym.points;
            
            // Section header
            html += '<div class="map-legend-section-header">Project Points</div>';
            
            if (pointsSym.mode === 'plain') {
                // Single color mode
                html += '<div class="map-legend-item map-legend-subitem">';
                html += `<div class="map-legend-color" style="background-color: ${pointsSym.plainColor}"></div>`;
                html += '<span class="map-legend-label">All Projects</span>';
                html += '</div>';
            } else if (pointsSym.mode === 'byField' && pointsSym.colorMap) {
                // Color by field mode
                const field = pointsSym.colorField;
                
                // Get sorted values (by count, descending)
                const valueCounts = {};
                BuilderState.projectsData.features.forEach(feature => {
                    let value = feature.properties[field];
                    if (value === null || value === undefined || value === '') {
                        value = '(Null/Empty)';
                    } else {
                        value = String(value);
                    }
                    valueCounts[value] = (valueCounts[value] || 0) + 1;
                });
                
                const sortedValues = Object.entries(valueCounts).sort((a, b) => b[1] - a[1]);
                
                // Check if there are too many values
                if (sortedValues.length > 30) {
                    html += '<div class="map-legend-warning">';
                    html += '<i class="fas fa-exclamation-triangle"></i>';
                    html += `<span>Too many values (${sortedValues.length}) to display</span>`;
                    html += '</div>';
                } else {
                    sortedValues.forEach(([value, count]) => {
                        const color = pointsSym.colorMap[value] || '#999999';
                        html += '<div class="map-legend-item map-legend-subitem">';
                        html += `<div class="map-legend-color" style="background-color: ${color}"></div>`;
                        html += `<span class="map-legend-label">${escapeHtml(value)}</span>`;
                        html += '</div>';
                    });
                }
            }
        }
        
        return html;
    },
    
    /**
     * Generate dashboard.js
     * @param {boolean} hasPhotos - Whether photos are included
     */
    generateDashboardJS: function(hasPhotos = false) {
        // Pre-generate legend HTML
        const legendHTMLContent = this.generateLegendHTML().replace(/'/g, "\\'").replace(/\n/g, '');
        const streamsColor = BuilderState.symbology.streams.strokeColor;
        const watershedColor = BuilderState.symbology.watershed.strokeColor;
        const hasParcels = BuilderState.parcelData && BuilderState.parcelData.features.length > 0;
        
        // Generate parcel highlight functions if parcels exist
        const parcelHighlightFunctions = hasParcels ? `

// Highlight parcel at selected point
function highlightParcelAtPoint(pointFeature) {
    clearParcelHighlight();
    
    if (typeof json_parcels === 'undefined' || !json_parcels.features || !json_parcels.features.length) {
        return;
    }
    
    // Get point coordinates in 4326
    var pointGeom = pointFeature.getGeometry();
    var coords3857 = pointGeom.getCoordinates();
    var coords4326 = ol.proj.transform(coords3857, 'EPSG:3857', 'EPSG:4326');
    
    // Create turf point
    var turfPoint = turf.point(coords4326);
    
    // Find intersecting parcel
    var intersectingParcel = null;
    for (var i = 0; i < json_parcels.features.length; i++) {
        var parcel = json_parcels.features[i];
        try {
            if (parcel.geometry && parcel.geometry.type) {
                if (turf.booleanPointInPolygon(turfPoint, parcel)) {
                    intersectingParcel = parcel;
                    break;
                }
            }
        } catch (e) {
            // Skip invalid geometries
        }
    }
    
    if (intersectingParcel) {
        var format = new ol.format.GeoJSON();
        var highlightFeature = format.readFeature(intersectingParcel, {
            dataProjection: 'EPSG:4326',
            featureProjection: 'EPSG:3857'
        });
        parcelHighlightSource.addFeature(highlightFeature);
    }
}

function clearParcelHighlight() {
    if (typeof parcelHighlightSource !== 'undefined') {
        parcelHighlightSource.clear();
    }
}
` : '';

        const parcelHighlightOnClick = hasParcels ? 'highlightParcelAtPoint(feature);' : '';
        const parcelClearOnClose = hasParcels ? 'clearParcelHighlight();' : '';
        
        // Generate photo functions if photos are included
        const photoFunctions = hasPhotos ? `

// Parse photos property from feature (handles JSON-stringified arrays)
function parsePhotosProperty(props) {
    if (!props) return [];
    // Check both lowercase and capitalized versions
    var photosValue = props.photos || props.Photos;
    
    if (!photosValue) return [];
    
    if (Array.isArray(photosValue)) {
        return photosValue.filter(function(p) { return typeof p === 'string' && p.length > 0; });
    }
    
    if (photosValue === null || photosValue === '') return [];
    
    if (typeof photosValue === 'string') {
        try {
            var parsed = JSON.parse(photosValue);
            if (Array.isArray(parsed)) {
                return parsed.filter(function(p) { return typeof p === 'string' && p.length > 0; });
            }
        } catch (e) {
            if (photosValue.indexOf('/') !== -1 || photosValue.indexOf('.') !== -1) {
                return [photosValue];
            }
        }
    }
    return [];
}

// Photo URL: the hosted viewer supplies photos from the data file via
// window.DASHBOARD_IMAGES; the standalone export uses the images/ folder.
function photoSrc(path) {
    var name = String(path).split('/').pop();
    if (window.DASHBOARD_IMAGES && window.DASHBOARD_IMAGES[name]) {
        return window.DASHBOARD_IMAGES[name];
    }
    return 'images/' + encodeURIComponent(name);
}

// Render photos HTML for popup
function renderPopupPhotos(props) {
    var photoPaths = parsePhotosProperty(props);
    if (photoPaths.length === 0) return '';
    
    var html = '<div class="popup-photos">';
    
    if (photoPaths.length === 1) {
        // Single photo
        var imgPath = photoSrc(photoPaths[0]);
        html += '<div class="popup-photo-single">';
        html += '<img src="' + imgPath + '" alt="Site photo" class="popup-photo-img" onclick="openLightbox(this.src)">';
        html += '</div>';
    } else {
        // Multiple photos - carousel
        html += '<div class="popup-photo-carousel">';
        html += '<button class="carousel-nav carousel-prev" onclick="carouselPrev(this)" aria-label="Previous photo">&#10094;</button>';
        html += '<div class="carousel-container">';
        
        for (var i = 0; i < photoPaths.length; i++) {
            var imgPath = photoSrc(photoPaths[i]);
            var activeClass = i === 0 ? ' active' : '';
            html += '<div class="carousel-slide' + activeClass + '" data-index="' + i + '">';
            html += '<img src="' + imgPath + '" alt="Site photo ' + (i+1) + '" class="popup-photo-img" onclick="openLightbox(this.src)">';
            html += '</div>';
        }
        
        html += '</div>';
        html += '<button class="carousel-nav carousel-next" onclick="carouselNext(this)" aria-label="Next photo">&#10095;</button>';
        html += '<div class="carousel-counter"><span class="carousel-current">1</span> / ' + photoPaths.length + '</div>';
        html += '</div>';
    }
    
    html += '</div>';
    return html;
}

// Carousel navigation functions
function carouselPrev(btn) {
    var carousel = btn.closest('.popup-photo-carousel');
    if (!carousel) return;
    var slides = carousel.querySelectorAll('.carousel-slide');
    var current = carousel.querySelector('.carousel-slide.active');
    var currentIndex = parseInt(current.getAttribute('data-index'));
    var newIndex = (currentIndex - 1 + slides.length) % slides.length;
    
    slides.forEach(function(slide, i) {
        slide.classList.toggle('active', i === newIndex);
    });
    
    var counter = carousel.querySelector('.carousel-current');
    if (counter) counter.textContent = newIndex + 1;
}

function carouselNext(btn) {
    var carousel = btn.closest('.popup-photo-carousel');
    if (!carousel) return;
    var slides = carousel.querySelectorAll('.carousel-slide');
    var current = carousel.querySelector('.carousel-slide.active');
    var currentIndex = parseInt(current.getAttribute('data-index'));
    var newIndex = (currentIndex + 1) % slides.length;
    
    slides.forEach(function(slide, i) {
        slide.classList.toggle('active', i === newIndex);
    });
    
    var counter = carousel.querySelector('.carousel-current');
    if (counter) counter.textContent = newIndex + 1;
}

// Lightbox functions
function initLightbox() {
    var lightbox = document.getElementById('photo-lightbox');
    if (!lightbox) return;
    
    var overlay = lightbox.querySelector('.lightbox-overlay');
    var closeBtn = lightbox.querySelector('.lightbox-close');
    
    if (overlay) {
        overlay.addEventListener('click', closeLightbox);
    }
    if (closeBtn) {
        closeBtn.addEventListener('click', closeLightbox);
    }
    
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && !lightbox.classList.contains('hidden')) {
            closeLightbox();
        }
    });
}

function openLightbox(imageUrl) {
    var lightbox = document.getElementById('photo-lightbox');
    var img = document.getElementById('lightbox-image');
    
    if (lightbox && img) {
        img.src = imageUrl;
        lightbox.classList.remove('hidden');
    }
}

function closeLightbox() {
    var lightbox = document.getElementById('photo-lightbox');
    var img = document.getElementById('lightbox-image');
    
    if (lightbox) {
        lightbox.classList.add('hidden');
    }
    if (img) {
        img.src = '';
    }
}
` : '';
        
        const photoInitCall = hasPhotos ? 'initLightbox();' : '';
        const photoRenderCall = hasPhotos ? 'html += renderPopupPhotos(props);' : '';
        
        return `/* ===========================================
   Watershed Dashboard - Main Script
   =========================================== */

document.addEventListener('DOMContentLoaded', function() {
    // Initialize map
    initMap();
});

// Shared map tools (builder/js/map-tools.js)
${installMeasureTool.toString()}

${makePanelDraggable.toString()}

var map;
var popup;
var initialExtent;
var activeFilters = {
    projectTypes: [],
    municipalities: [],
    watersheds: [],
    priorities: [],
    search: '',
    idSearch: '',
    hasPhotos: false
};

function initMap() {
    // Create map
    map = new ol.Map({
        target: 'map',
        layers: layersList,
        view: new ol.View({
            maxZoom: 20,
            minZoom: 5,
            projection: 'EPSG:3857'
        })
    });
    
    // Fit to watershed extent and save it
    var extent = jsonSource_watershed_boundary.getExtent();
    initialExtent = extent;
    map.getView().fit(extent, { padding: [50, 50, 50, 50] });
    
    // Builder preview keeps the view and visible layers when it redraws
    // after a style change
    var initialState = window.DASHBOARD_INITIAL_VIEW;
    if (initialState && initialState.center) {
        map.getView().setCenter(initialState.center);
        map.getView().setZoom(initialState.zoom);
    }
    if (initialState && initialState.layers) {
        map.getLayers().forEach(function walk(layer) {
            var title = layer.get('title');
            if (title && Object.prototype.hasOwnProperty.call(initialState.layers, title)) {
                layer.setVisible(initialState.layers[title]);
            }
            if (layer.getLayers) layer.getLayers().forEach(walk);
        });
    }
    
    // Add layer switcher
    var layerSwitcher = new ol.control.LayerSwitcher({
        tipLabel: 'Layers',
        reverse: true,
        groupSelectStyle: 'group'
    });
    map.addControl(layerSwitcher);
    
    // Initialize popup
    initPopup();
    
    // Initialize lightbox (if photos)
    ${photoInitCall}
    
    // Initialize filters
    initFilters();
    
    // Initialize sidebar toggle
    initSidebarToggle();
    
    // Initialize attribution toggle
    initAttributionToggle();
    
    // Initialize download
    initDownload();
    
    // Initialize legend
    initLegend();
    
    // Scale bar and coordinates
    initMapInfo();
    
    // Project list panel
    initProjectPanel();
    
    // Measure tool, print button and draggable legend
    installMeasureTool(map, { top: '160px' });
    initPrintControl();
    makePanelDraggable(document.getElementById('map-legend'), document.querySelector('#map-legend .map-legend-header'));
    
    // Update feature counter
    updateFeatureCounter();
}

// ========================================
// PROJECT PANEL
// ========================================

// Columns shown: dashboard fields that are mapped in the builder
var PROJECT_COLUMNS = ${JSON.stringify(this.getProjectListColumns())};
var projectSort = { key: PROJECT_COLUMNS[0].key, dir: 1 };
var projectPanelView = 'list';

// Summary groups (mapped fields) and point colors for the field points are colored by
var SUMMARY_GROUPS = ${JSON.stringify(this.getSummaryGroups())};
var SUMMARY_COLORS = ${JSON.stringify(this.getSummaryColors())};
var HAS_PHOTO_FIELD = ${BuilderState.fieldMappings && BuilderState.fieldMappings.Photos ? 'true' : 'false'};

function initProjectPanel() {
    var panel = document.getElementById('project-panel');
    var toggleBtn = document.getElementById('project-panel-btn');
    if (!panel || !toggleBtn) return;
    toggleBtn.addEventListener('click', function() {
        setProjectPanelOpen(panel.classList.contains('hidden'));
    });
    document.getElementById('project-panel-close').addEventListener('click', function() {
        setProjectPanelOpen(false);
    });
    panel.querySelectorAll('.project-tab').forEach(function(tab) {
        tab.addEventListener('click', function() {
            projectPanelView = tab.getAttribute('data-view');
            panel.querySelectorAll('.project-tab').forEach(function(t) {
                var active = t === tab;
                t.classList.toggle('active', active);
                t.setAttribute('aria-selected', active ? 'true' : 'false');
            });
            document.getElementById('project-list').hidden = projectPanelView !== 'list';
            document.getElementById('project-summary').hidden = projectPanelView !== 'summary';
            refreshProjectPanel();
        });
    });
}

function setProjectPanelOpen(open) {
    var panel = document.getElementById('project-panel');
    panel.classList.toggle('hidden', !open);
    document.getElementById('project-panel-btn').classList.toggle('active', open);
    if (open) refreshProjectPanel();
}

function visibleProjects() {
    return lyr_project_points.getSource().getFeatures().filter(function(f) {
        return !f.get('_hidden');
    });
}

function refreshProjectPanel() {
    var panel = document.getElementById('project-panel');
    if (!panel || panel.classList.contains('hidden')) return;
    var features = visibleProjects();
    var total = lyr_project_points.getSource().getFeatures().length;
    document.getElementById('project-panel-count').textContent =
        features.length === total ? total + ' projects' : features.length + ' of ' + total + ' projects';
    if (projectPanelView === 'summary') {
        renderProjectSummary(features);
    } else {
        renderProjectList(features);
    }
}

// Counts per value for each summary group. Clicking a row toggles the
// matching filter in the sidebar.
function renderProjectSummary(features) {
    var container = document.getElementById('project-summary');
    container.innerHTML = '';
    if (features.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'project-list-empty';
        empty.textContent = 'No projects match the current filters.';
        container.appendChild(empty);
        return;
    }
    
    SUMMARY_GROUPS.forEach(function(group) {
        var counts = {};
        features.forEach(function(f) {
            var value = f.get(group.key);
            var label = value === null || value === undefined || value === '' ? '' : String(value);
            counts[label] = (counts[label] || 0) + 1;
        });
        var entries = Object.keys(counts).map(function(label) { return [label, counts[label]]; })
            .sort(function(a, b) { return b[1] - a[1] || compareValues(a[0], b[0]); });
        var max = entries.length ? entries[0][1] : 1;
        
        var section = document.createElement('div');
        section.className = 'summary-section';
        var heading = document.createElement('h4');
        heading.textContent = group.label;
        section.appendChild(heading);
        
        var checkboxes = document.querySelectorAll('#' + group.filterGroup + ' input[type="checkbox"]');
        entries.forEach(function(entry) {
            var label = entry[0], count = entry[1];
            var checkbox = null;
            checkboxes.forEach(function(cb) { if (label !== '' && cb.value === label) checkbox = cb; });
            var row = document.createElement(checkbox ? 'button' : 'div');
            row.className = 'summary-row' + (checkbox && checkbox.checked ? ' selected' : '');
            if (checkbox) {
                row.type = 'button';
                row.title = (checkbox.checked ? 'Remove filter: ' : 'Filter to ') + label;
                row.addEventListener('click', function() { checkbox.click(); });
            }
            var name = document.createElement('span');
            name.className = 'summary-label';
            name.textContent = label === '' ? '(blank)' : label;
            var bar = document.createElement('span');
            bar.className = 'summary-bar';
            var fill = document.createElement('span');
            fill.style.width = Math.max(2, Math.round(count / max * 100)) + '%';
            var color = SUMMARY_COLORS.field === group.key && SUMMARY_COLORS.colors[label];
            fill.style.background = color || '#5a9fd4';
            bar.appendChild(fill);
            var num = document.createElement('span');
            num.className = 'summary-count';
            num.textContent = count;
            row.appendChild(name);
            row.appendChild(bar);
            row.appendChild(num);
            section.appendChild(row);
        });
        container.appendChild(section);
    });
    
    if (HAS_PHOTO_FIELD) {
        var withPhotos = features.filter(function(f) {
            return typeof parsePhotosProperty === 'function' && parsePhotosProperty(f.getProperties()).length > 0;
        }).length;
        var note = document.createElement('p');
        note.className = 'summary-note';
        note.textContent = withPhotos + ' of ' + features.length + ' projects have photos.';
        container.appendChild(note);
    }
}

function compareValues(a, b) {
    var emptyA = a === null || a === undefined || a === '';
    var emptyB = b === null || b === undefined || b === '';
    if (emptyA || emptyB) return emptyA === emptyB ? 0 : (emptyA ? 1 : -1);  // blanks last
    var numA = Number(a), numB = Number(b);
    if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function renderProjectList(features) {
    var container = document.getElementById('project-list');
    container.innerHTML = '';
    if (features.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'project-list-empty';
        empty.textContent = 'No projects match the current filters.';
        container.appendChild(empty);
        return;
    }
    
    var sorted = features.slice().sort(function(fa, fb) {
        var result = compareValues(fa.get(projectSort.key), fb.get(projectSort.key));
        return result * projectSort.dir;
    });
    
    var table = document.createElement('table');
    var head = table.createTHead().insertRow();
    PROJECT_COLUMNS.forEach(function(col) {
        var th = document.createElement('th');
        th.setAttribute('scope', 'col');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = col.label;
        if (projectSort.key === col.key) {
            th.setAttribute('aria-sort', projectSort.dir === 1 ? 'ascending' : 'descending');
            var arrow = document.createElement('span');
            arrow.className = 'sort-arrow';
            arrow.textContent = projectSort.dir === 1 ? '\u25B2' : '\u25BC';
            btn.appendChild(arrow);
        }
        btn.addEventListener('click', function() {
            projectSort = { key: col.key, dir: projectSort.key === col.key ? -projectSort.dir : 1 };
            renderProjectList(features);
        });
        th.appendChild(btn);
        head.appendChild(th);
    });
    
    var body = table.createTBody();
    sorted.forEach(function(feature) {
        var row = body.insertRow();
        row.tabIndex = 0;
        PROJECT_COLUMNS.forEach(function(col) {
            var value = feature.get(col.key);
            row.insertCell().textContent = value === null || value === undefined ? '' : String(value);
        });
        row.addEventListener('click', function() { zoomToProject(feature); });
        row.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                zoomToProject(feature);
            }
        });
    });
    container.appendChild(table);
    fitProjectPanelWidth(table);
}

// Size the panel to the table's full width (within limits; long values
// wrap beyond that) so every column shows without sideways scrolling
function fitProjectPanelWidth(table) {
    var panel = document.getElementById('project-panel');
    var body = panel.querySelector('.project-panel-body');
    table.style.width = 'max-content';
    var natural = table.offsetWidth;
    table.style.width = '';
    var scrollbar = body.offsetWidth - body.clientWidth;
    var sidebarOffset = panel.classList.contains('sidebar-open') ? 320 : 0;
    var max = Math.min(760, window.innerWidth - 90 - sidebarOffset);
    var width = Math.max(340, Math.min(max, natural + scrollbar + 4));
    panel.style.width = width + 'px';
}

// Zoom to a project from the list and center its popup in the open part
// of the map (beside the project panel), both across and down
function zoomToProject(feature) {
    var geometry = feature.getGeometry();
    var coordinate = geometry.getType() === 'Point'
        ? geometry.getCoordinates()
        : ol.extent.getCenter(geometry.getExtent());
    var view = map.getView();
    view.cancelAnimations();
    if (typeof highlightParcelAtPoint === 'function') highlightParcelAtPoint(feature);
    var zoom = Math.max(view.getZoom(), 16);
    
    // Place the popup ourselves: auto-pan would only nudge it on screen
    var autoPan = popup.autoPan;
    popup.autoPan = undefined;
    showPopup(feature, coordinate);
    popup.autoPan = autoPan;
    
    whenPopupImagesReady(function() {
        centerPopupInOpenArea(coordinate, zoom);
    });
}

// The part of the map not covered by the project panel, sidebar, buttons
// or scale bar (in map pixels)
function openMapArea() {
    var mapRect = map.getTargetElement().getBoundingClientRect();
    var area = { left: 10, right: mapRect.width - 70, top: 10, bottom: mapRect.height - 44 };
    ['project-panel', 'utility-bar'].forEach(function(id) {
        var el = document.getElementById(id);
        if (!el || el.classList.contains('hidden') || el.classList.contains('collapsed')) return;
        area.left = Math.max(area.left, el.getBoundingClientRect().right - mapRect.left + 12);
    });
    if (area.right - area.left < 240) {  // panel fills the map: use all of it
        area.left = 10;
        area.right = mapRect.width - 10;
    }
    return area;
}

function centerPopupInOpenArea(coordinate, zoom) {
    var view = map.getView();
    var mapRect = map.getTargetElement().getBoundingClientRect();
    var box = document.getElementById('popup').getBoundingClientRect();
    var point = map.getPixelFromCoordinate(coordinate);
    if (!point || !box.width) {
        view.animate({ center: coordinate, zoom: zoom, duration: 450 });
        return;
    }
    // Popup center relative to its point, in screen pixels (same at any zoom)
    var offsetX = box.left - mapRect.left + box.width / 2 - point[0];
    var offsetY = box.top - mapRect.top + box.height / 2 - point[1];
    
    var area = openMapArea();
    var popupCenterX = (area.left + area.right) / 2;
    var popupCenterY = (area.top + area.bottom) / 2;
    // A popup taller than the area keeps its top visible
    if (box.height > area.bottom - area.top) popupCenterY = area.top + box.height / 2;
    
    // Where the point must land, then the map center that puts it there
    var targetX = popupCenterX - offsetX;
    var targetY = popupCenterY - offsetY;
    var size = map.getSize();
    var resolution = view.getResolutionForZoom(zoom);
    var center = [
        coordinate[0] - (targetX - size[0] / 2) * resolution,
        coordinate[1] + (targetY - size[1] / 2) * resolution
    ];
    view.animate({ center: center, zoom: zoom, duration: 450 });
}

// Photos change the popup's height; measure once they have loaded
function whenPopupImagesReady(callback) {
    var pending = Array.prototype.filter.call(
        document.querySelectorAll('#popup-content img'), function(img) { return !img.complete; });
    var done = false;
    function finish() {
        if (done) return;
        done = true;
        requestAnimationFrame(callback);
    }
    if (pending.length === 0) {
        finish();
        return;
    }
    var remaining = pending.length;
    pending.forEach(function(img) {
        var settle = function() { if (--remaining === 0) finish(); };
        img.addEventListener('load', settle, { once: true });
        img.addEventListener('error', settle, { once: true });
    });
    setTimeout(finish, 500);
}

// ========================================
// PRINT / SAVE AS PDF
// ========================================

// Printable area in inches (paper minus 0.4in margins, less a little slack
// so rounding never spills onto a second page)
var PRINT_PAPER = {
    letter: { width: 11, height: 8.5, label: 'letter' },
    tabloid: { width: 17, height: 11, label: 'ledger' }  // CSS name for 11 x 17
};
var PRINT_MARGIN_IN = 0.4;
var printState = null;

function initPrintControl() {
    var element = document.createElement('div');
    element.className = 'print-control ol-unselectable ol-control';
    element.innerHTML = '<button type="button" title="Print or save as PDF" aria-label="Print or save as PDF">' +
        '<i class="fas fa-print"></i></button>';
    element.querySelector('button').addEventListener('click', openPrintDialog);
    map.addControl(new ol.control.Control({ element: element }));
    
    var modal = document.getElementById('print-modal');
    var titleInput = document.getElementById('print-title');
    var titleEl = document.querySelector('.counter-title');
    titleInput.value = titleEl ? titleEl.textContent : document.title;
    if (!document.querySelector('.attribution-text')) {
        document.getElementById('print-attribution').closest('label').style.display = 'none';
    }
    var close = function() { modal.classList.add('hidden'); };
    modal.querySelector('.modal-close').addEventListener('click', close);
    document.getElementById('print-cancel-btn').addEventListener('click', close);
    document.getElementById('print-confirm-btn').addEventListener('click', function() {
        close();
        printMap({
            title: titleInput.value.trim(),
            subtitle: document.getElementById('print-subtitle').value.trim(),
            paper: document.getElementById('print-paper').value,
            orientation: document.getElementById('print-orientation').value,
            legend: document.getElementById('print-legend').checked,
            scale: document.getElementById('print-scale').checked,
            date: document.getElementById('print-date').checked,
            attribution: document.getElementById('print-attribution').checked
        });
    });
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && !modal.classList.contains('hidden')) close();
    });
}

function openPrintDialog() {
    if (printState) return;
    document.getElementById('print-modal').classList.remove('hidden');
    document.getElementById('print-title').focus();
}

function buildPrintSheet(options) {
    var mapEl = document.getElementById('map');
    var header = document.getElementById('print-header');
    if (!header) {
        header = document.createElement('div');
        header.id = 'print-header';
        document.body.insertBefore(header, document.body.firstChild);
    }
    var footer = document.getElementById('print-footer');
    if (!footer) {
        footer = document.createElement('div');
        footer.id = 'print-footer';
        mapEl.insertAdjacentElement('afterend', footer);
    }
    
    var features = lyr_project_points.getSource().getFeatures();
    var visible = features.filter(function(f) { return !f.get('_hidden'); }).length;
    
    // Header: title, subtitle, filter note | date
    header.innerHTML = '';
    var titleBox = document.createElement('div');
    titleBox.className = 'print-title-box';
    if (options.title) {
        var h1 = document.createElement('h1');
        h1.textContent = options.title;
        titleBox.appendChild(h1);
    }
    if (options.subtitle) {
        var sub = document.createElement('p');
        sub.className = 'print-subtitle';
        sub.textContent = options.subtitle;
        titleBox.appendChild(sub);
    }
    if (visible < features.length) {
        var note = document.createElement('p');
        note.textContent = 'Showing ' + visible + ' of ' + features.length + ' projects (filtered)';
        titleBox.appendChild(note);
    }
    header.appendChild(titleBox);
    if (options.date) {
        var date = document.createElement('p');
        date.className = 'print-date';
        date.textContent = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
        header.appendChild(date);
    }
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'print-close';
    closeBtn.textContent = 'Close print view';
    closeBtn.addEventListener('click', endPrint);
    header.appendChild(closeBtn);
    header.classList.toggle('print-empty', !options.title && !options.subtitle && !options.date && visible === features.length);
    
    // Footer: legend | north arrow, attribution
    footer.innerHTML = '';
    if (options.legend) {
        var legend = document.createElement('div');
        legend.className = 'print-legend';
        legend.innerHTML = '<h2>Legend</h2><div class="print-legend-content">' + legendHTML + '</div>';
        footer.appendChild(legend);
    }
    var attribution = options.attribution ? document.querySelector('.attribution-text') : null;
    if (options.scale || attribution) {
        var meta = document.createElement('div');
        meta.className = 'print-meta';
        if (options.scale) {
            meta.innerHTML = '<svg class="print-north" width="30" height="42" viewBox="0 0 34 46" role="img" aria-label="North">' +
                '<polygon points="17,2 29,34 17,27 5,34" fill="#333"/>' +
                '<text x="17" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#333">N</text></svg>';
        }
        if (attribution) {
            var credit = document.createElement('p');
            credit.textContent = attribution.textContent;
            meta.appendChild(credit);
        }
        footer.appendChild(meta);
    }
    footer.style.display = footer.children.length ? '' : 'none';
}

function printMap(options) {
    if (printState) return;
    var mapEl = document.getElementById('map');
    var view = map.getView();
    printState = { extent: view.calculateExtent(map.getSize()), center: view.getCenter(), zoom: view.getZoom() };
    
    // Page box = printable area; the map fills what the header and footer leave
    var paper = PRINT_PAPER[options.paper] || PRINT_PAPER.letter;
    var landscape = options.orientation !== 'portrait';
    var pageW = (landscape ? paper.width : paper.height) - 2 * PRINT_MARGIN_IN;
    var pageH = (landscape ? paper.height : paper.width) - 2 * PRINT_MARGIN_IN - 0.15;
    var pageStyle = document.getElementById('print-page-style');
    if (!pageStyle) {
        pageStyle = document.createElement('style');
        pageStyle.id = 'print-page-style';
        document.head.appendChild(pageStyle);
    }
    pageStyle.textContent = '@page { size: ' + paper.label + ' ' + (landscape ? 'landscape' : 'portrait') +
        '; margin: ' + PRINT_MARGIN_IN + 'in; }';
    
    buildPrintSheet(options);
    document.body.classList.add('print-mode');
    document.body.classList.toggle('print-no-scale', !options.scale);
    document.body.style.width = pageW + 'in';
    document.body.style.height = pageH + 'in';
    fitPrintFooter();
    
    map.updateSize();
    view.fit(printState.extent, { size: map.getSize() });
    
    // Print once the map (and basemap tiles) have drawn at the page size
    var started = false;
    function startPrint() {
        if (started || !printState) return;
        started = true;
        window.addEventListener('afterprint', endPrint, { once: true });
        window.print();
    }
    map.once('rendercomplete', function() { setTimeout(startPrint, 200); });
    setTimeout(startPrint, 5000);  // slow or offline tiles
    map.render();
}

// Keep the footer to at most 30% of the page: shrink the legend, then leave
// out its last entries (with a note) if it still doesn't fit. Anything taller
// would push part of the page onto a second sheet.
function fitPrintFooter() {
    var footer = document.getElementById('print-footer');
    var content = footer && footer.querySelector('.print-legend-content');
    if (!content) return;
    var maxHeight = document.body.clientHeight * 0.3;
    var zoom = 1;
    while (footer.scrollHeight > maxHeight && zoom > 0.6) {
        zoom = Math.round((zoom - 0.05) * 100) / 100;
        content.style.zoom = zoom;
    }
    var removed = 0;
    var note = null;
    while (footer.scrollHeight > maxHeight && content.children.length > 1) {
        if (note) note.remove();
        content.lastElementChild.remove();
        removed++;
        note = document.createElement('div');
        note.className = 'print-legend-more';
        note.textContent = '+' + removed + ' more legend ' + (removed === 1 ? 'entry' : 'entries');
        content.appendChild(note);
    }
}

function endPrint() {
    if (!printState) return;
    document.body.classList.remove('print-mode', 'print-no-scale');
    document.body.style.width = '';
    document.body.style.height = '';
    map.updateSize();
    map.getView().setCenter(printState.center);
    map.getView().setZoom(printState.zoom);
    printState = null;
}

// Scale bar and coordinates readout (bottom right). The readout follows
// the mouse; on touch screens it shows the last tapped location.
function initMapInfo() {
    var bar = document.createElement('div');
    bar.className = 'map-info-bar ol-unselectable';
    var scaleTarget = document.createElement('div');
    var readout = document.createElement('div');
    readout.className = 'coord-readout';
    readout.setAttribute('aria-live', 'off');
    bar.appendChild(scaleTarget);
    bar.appendChild(readout);
    map.addControl(new ol.control.Control({ element: bar }));
    map.addControl(new ol.control.ScaleLine({ units: 'us', target: scaleTarget, minWidth: 80 }));
    
    function show(coordinate) {
        var lonLat = ol.proj.toLonLat(coordinate);
        var lat = lonLat[1], lon = lonLat[0];
        readout.textContent = Math.abs(lat).toFixed(5) + '\u00b0 ' + (lat >= 0 ? 'N' : 'S') + ', ' +
            Math.abs(lon).toFixed(5) + '\u00b0 ' + (lon >= 0 ? 'E' : 'W');
    }
    map.on('pointermove', function(evt) {
        if (evt.originalEvent && evt.originalEvent.pointerType === 'mouse') show(evt.coordinate);
    });
    map.on('singleclick', function(evt) { show(evt.coordinate); });
    map.getViewport().addEventListener('mouseleave', function() { readout.textContent = ''; });
    
    // Right-click (or long-press on Android) copies "lat, lon"
    map.getViewport().addEventListener('contextmenu', function(e) {
        e.preventDefault();
        var coordinate = map.getEventCoordinate(e);
        var lonLat = ol.proj.toLonLat(coordinate);
        var text = lonLat[1].toFixed(6) + ', ' + lonLat[0].toFixed(6);
        show(coordinate);
        var pixel = map.getEventPixel(e);
        copyText(text).then(function() {
            showMapToast('Copied ' + text, pixel);
        }, function() {
            showMapToast(text + ' (copy blocked by the browser)', pixel);
        });
    });
}

function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
        return navigator.clipboard.writeText(text).catch(function() { return legacyCopy(text); });
    }
    return legacyCopy(text);
}

function legacyCopy(text) {
    return new Promise(function(resolve, reject) {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        area.remove();
        if (ok) { resolve(); } else { reject(); }
    });
}

var mapToastTimer = null;
function showMapToast(message, pixel) {
    var toast = document.getElementById('map-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'map-toast';
        toast.className = 'map-toast';
        toast.setAttribute('role', 'status');
        document.getElementById('map').appendChild(toast);
    }
    toast.textContent = message;
    toast.style.left = pixel[0] + 'px';
    toast.style.top = pixel[1] + 'px';
    toast.classList.add('visible');
    clearTimeout(mapToastTimer);
    mapToastTimer = setTimeout(function() { toast.classList.remove('visible'); }, 1800);
}

function initPopup() {
    var container = document.getElementById('popup');
    var content = document.getElementById('popup-content');
    var closer = document.getElementById('popup-closer');
    
    popup = new ol.Overlay({
        element: container,
        autoPan: true,
        autoPanAnimation: { duration: 250 }
    });
    
    map.addOverlay(popup);
    
    closer.onclick = function() {
        popup.setPosition(undefined);
        ${parcelClearOnClose}
        closer.blur();
        return false;
    };
    
    map.on('singleclick', function(evt) {
        if (map.get('measuring')) return;
        var feature = map.forEachFeatureAtPixel(evt.pixel, function(feature, layer) {
            if (layer === lyr_project_points) {
                return feature;
            }
        });
        
        if (feature && !feature.get('_hidden')) {
            showPopup(feature, evt.coordinate);
            ${parcelHighlightOnClick}
        } else {
            popup.setPosition(undefined);
            ${parcelClearOnClose}
        }
    });
    
    map.on('pointermove', function(evt) {
        if (evt.dragging) return;
        
        var hit = map.forEachFeatureAtPixel(evt.pixel, function(feature, layer) {
            return layer === lyr_project_points && !feature.get('_hidden');
        });
        
        map.getTargetElement().style.cursor = hit ? 'pointer' : '';
    });
}

function showPopup(feature, coordinate) {
    var props = feature.getProperties();
    var content = document.getElementById('popup-content');
    
    var idPart = props.ID ? 'ID: ' + escapeHtml(String(props.ID)) + ', ' : '';
    var html = '<h4>' + idPart + escapeHtml(String(props.Project_Type || 'Project')) + '</h4>';
    
    var fields = [
        { key: 'Landowner', label: 'Landowner' },
        { key: 'Address', label: 'Address' },
        { key: 'Project_Description', label: 'Description' },
        { key: 'Notes', label: 'Notes' },
        { key: 'Municipality', label: 'Municipality' },
        { key: 'Watershed_Name', label: 'Watershed' },
        { key: 'Priority', label: 'Priority' }
    ];
    
    fields.forEach(function(field) {
        if (props[field.key] && props[field.key] !== '') {
            html += '<div class="popup-row"><span class="popup-label">' + field.label + ':</span> ' + escapeHtml(String(props[field.key])) + '</div>';
        }
    });
    
    ${photoRenderCall}
    
    content.innerHTML = html;
    popup.setPosition(coordinate);
}
${photoFunctions}
function initFilters() {
    populateCheckboxGroup('filter-project-type', 'Project_Type');
    if (document.getElementById('filter-municipality')) {
        populateCheckboxGroup('filter-municipality', 'Municipality');
    }
    if (document.getElementById('filter-watershed')) {
        populateCheckboxGroup('filter-watershed', 'Watershed_Name');
    }
    if (document.getElementById('filter-priority')) {
        populateCheckboxGroup('filter-priority', 'Priority');
    }
    
    // Setup collapsible labels
    initCollapsibleLabels();
    
    // Initialize landowner search with autocomplete
    initLandownerSearch();
    
    // Initialize ID search
    initIdSearch();
    
    // Initialize has photos toggle
    initHasPhotosToggle();
    
    document.getElementById('clear-all-filters-btn').addEventListener('click', clearFilters);
    document.getElementById('zoom-to-filtered-btn').addEventListener('click', zoomToFiltered);
    document.getElementById('reset-extent-btn').addEventListener('click', resetExtent);
    
    // Sidebar close button
    var closeBtn = document.getElementById('utility-bar-close');
    if (closeBtn) {
        closeBtn.addEventListener('click', function() {
            document.getElementById('utility-bar').classList.add('collapsed');
            document.getElementById('sidebar-controls').classList.remove('sidebar-open');
            document.getElementById('feature-counter').classList.remove('sidebar-open');
            var attrBox = document.getElementById('attribution-box');
            if (attrBox) attrBox.classList.remove('sidebar-open');
            var projectPanel = document.getElementById('project-panel');
            if (projectPanel) projectPanel.classList.remove('sidebar-open');
        });
    }
}

function initHasPhotosToggle() {
    var toggle = document.getElementById('filter-has-photos');
    if (!toggle) return;
    
    toggle.addEventListener('change', function() {
        activeFilters.hasPhotos = toggle.checked;
        applyFilters();
    });
}

function initIdSearch() {
    var searchInput = document.getElementById('filter-id-search');
    if (!searchInput) return;
    
    var debounceTimer;
    
    searchInput.addEventListener('input', function(e) {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function() {
            activeFilters.idSearch = e.target.value.trim().toLowerCase();
            applyFilters();
        }, 200);
    });
}

function initLandownerSearch() {
    var searchInput = document.getElementById('filter-search');
    if (!searchInput) return;
    
    var resultsDiv = document.getElementById('landowner-search-results');
    if (!resultsDiv) return;
    
    var debounceTimer;
    
    searchInput.addEventListener('input', function(e) {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function() {
            var searchText = e.target.value.trim();
            if (searchText.length < 2) {
                resultsDiv.classList.remove('visible');
                resultsDiv.innerHTML = '';
                activeFilters.search = '';
                applyFilters();
                return;
            }
            
            var results = searchLandowners(searchText);
            displaySearchResults(results, resultsDiv, searchInput);
        }, 200);
    });
    
    // Hide results when clicking outside
    document.addEventListener('click', function(e) {
        if (!searchInput.parentElement.contains(e.target)) {
            resultsDiv.classList.remove('visible');
        }
    });
    
    // Show results on focus if there's text
    searchInput.addEventListener('focus', function() {
        if (searchInput.value.trim().length >= 2 && resultsDiv.innerHTML) {
            resultsDiv.classList.add('visible');
        }
    });
}

function searchLandowners(searchText) {
    var results = [];
    var lowerSearch = searchText.toLowerCase();
    
    // Search project points
    lyr_project_points.getSource().getFeatures().forEach(function(feature) {
        var landowner = feature.get('Landowner') || '';
        if (landowner.toLowerCase().indexOf(lowerSearch) !== -1) {
            var similarity = calculateSimilarity(lowerSearch, landowner.toLowerCase());
            results.push({
                name: landowner,
                source: 'Project',
                detail: feature.get('Address') || feature.get('Project_Type') || '',
                feature: feature,
                type: 'point',
                similarity: similarity
            });
        }
    });
    
    // Search parcels if available
    if (typeof json_parcels !== 'undefined' && json_parcels.features) {
        var landownerFields = ['OWNER', 'OWNER_NAME', 'OWNERNAME', 'LANDOWNER', 'NAME', 'OWNER1', 'PROP_OWNER'];
        
        json_parcels.features.forEach(function(parcel) {
            var props = parcel.properties || {};
            var ownerValue = null;
            
            // Find the landowner field
            for (var i = 0; i < landownerFields.length; i++) {
                if (props[landownerFields[i]]) {
                    ownerValue = props[landownerFields[i]];
                    break;
                }
            }
            
            // Also try case-insensitive search
            if (!ownerValue) {
                for (var key in props) {
                    if (key.toLowerCase().indexOf('owner') !== -1 || key.toLowerCase().indexOf('name') !== -1) {
                        if (props[key] && typeof props[key] === 'string') {
                            ownerValue = props[key];
                            break;
                        }
                    }
                }
            }
            
            if (ownerValue && ownerValue.toLowerCase().indexOf(lowerSearch) !== -1) {
                var similarity = calculateSimilarity(lowerSearch, ownerValue.toLowerCase());
                results.push({
                    name: ownerValue,
                    source: 'Parcel',
                    detail: props['ADDRESS'] || props['SITE_ADDR'] || props['ADDR'] || '',
                    parcel: parcel,
                    type: 'parcel',
                    similarity: similarity
                });
            }
        });
    }
    
    // Sort by similarity
    results.sort(function(a, b) { return b.similarity - a.similarity; });
    
    // Remove duplicates
    var seen = {};
    var unique = [];
    for (var i = 0; i < results.length; i++) {
        var key = results[i].name.toLowerCase();
        if (!seen[key]) {
            seen[key] = true;
            unique.push(results[i]);
        }
    }
    
    return unique.slice(0, 5);
}

function calculateSimilarity(search, target) {
    if (target.indexOf(search) === 0) return 3;
    if (target.indexOf(' ' + search) !== -1 || target.indexOf(search + ' ') !== -1) return 2;
    if (target.indexOf(search) !== -1) return 1;
    return 0;
}

function displaySearchResults(results, resultsDiv, searchInput) {
    if (results.length === 0) {
        resultsDiv.classList.remove('visible');
        resultsDiv.innerHTML = '';
        return;
    }
    
    var html = '';
    for (var i = 0; i < results.length; i++) {
        var result = results[i];
        html += '<div class="landowner-result-item" data-index="' + i + '">';
        html += '<span class="result-name">' + escapeHtml(result.name) + '</span>';
        html += '<span class="result-source">(' + result.source + ')</span>';
        if (result.detail) {
            html += '<div class="result-detail">' + escapeHtml(result.detail) + '</div>';
        }
        html += '</div>';
    }
    
    resultsDiv.innerHTML = html;
    resultsDiv.classList.add('visible');
    
    // Store results for click handlers
    resultsDiv._results = results;
    
    // Add click handlers
    var items = resultsDiv.querySelectorAll('.landowner-result-item');
    for (var j = 0; j < items.length; j++) {
        items[j].addEventListener('click', function(e) {
            var index = parseInt(this.getAttribute('data-index'));
            var result = resultsDiv._results[index];
            searchInput.value = result.name;
            resultsDiv.classList.remove('visible');
            
            activeFilters.search = result.name.toLowerCase();
            applyFilters();
            
            if (result.type === 'point' && result.feature) {
                var extent = result.feature.getGeometry().getExtent();
                map.getView().fit(extent, { maxZoom: 17, padding: [100, 100, 100, 100] });
                showPopup(result.feature, result.feature.getGeometry().getCoordinates());
                ${parcelHighlightOnClick ? 'highlightParcelAtPoint(result.feature);' : ''}
            } else if (result.type === 'parcel' && result.parcel) {
                highlightParcelFromGeoJSON(result.parcel);
            }
        });
    }
}

function escapeHtml(text) {
    var div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function highlightParcelFromGeoJSON(parcel) {
    ${hasParcels ? `
    clearParcelHighlight();
    
    if (!parcel) return;
    
    var format = new ol.format.GeoJSON();
    var highlightFeature = format.readFeature(parcel, {
        dataProjection: 'EPSG:4326',
        featureProjection: 'EPSG:3857'
    });
    
    parcelHighlightSource.addFeature(highlightFeature);
    
    var extent = highlightFeature.getGeometry().getExtent();
    map.getView().fit(extent, { maxZoom: 17, padding: [100, 100, 100, 100] });
    ` : ''}
}

function initCollapsibleLabels() {
    var labels = document.querySelectorAll('.collapsible-label');
    labels.forEach(function(label) {
        label.addEventListener('click', function() {
            var targetId = label.getAttribute('data-target');
            var target = document.getElementById(targetId);
            var icon = label.querySelector('.collapse-icon');
            
            if (target) {
                target.classList.toggle('collapsed');
            }
            if (icon) {
                icon.classList.toggle('collapsed');
            }
        });
    });
}

function populateCheckboxGroup(groupId, fieldName) {
    var group = document.getElementById(groupId);
    if (!group) return;
    
    var values = new Set();
    lyr_project_points.getSource().getFeatures().forEach(function(feature) {
        var val = feature.get(fieldName);
        if (val && val !== '') {
            values.add(val);
        }
    });
    
    group.innerHTML = '';
    Array.from(values).sort().forEach(function(val) {
        var label = document.createElement('label');
        var checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = val;
        checkbox.addEventListener('change', function() {
            updateFilterFromCheckboxes(groupId, fieldName);
        });
        
        label.appendChild(checkbox);
        label.appendChild(document.createTextNode(' ' + val));
        group.appendChild(label);
    });
}

function updateFilterFromCheckboxes(groupId, fieldName) {
    var group = document.getElementById(groupId);
    var checkboxes = group.querySelectorAll('input[type="checkbox"]:checked');
    var values = Array.from(checkboxes).map(function(cb) { return cb.value; });
    
    if (fieldName === 'Project_Type') {
        activeFilters.projectTypes = values;
    } else if (fieldName === 'Municipality') {
        activeFilters.municipalities = values;
    } else if (fieldName === 'Watershed_Name') {
        activeFilters.watersheds = values;
    } else if (fieldName === 'Priority') {
        activeFilters.priorities = values;
    }
    
    applyFilters();
}

function applyFilters() {
    var features = lyr_project_points.getSource().getFeatures();
    
    features.forEach(function(feature) {
        var visible = true;
        
        // Project type filter (multiple selection)
        if (activeFilters.projectTypes && activeFilters.projectTypes.length > 0) {
            var featureType = feature.get('Project_Type');
            if (activeFilters.projectTypes.indexOf(featureType) === -1) {
                visible = false;
            }
        }
        
        // Municipality filter (multiple selection)
        if (visible && activeFilters.municipalities && activeFilters.municipalities.length > 0) {
            var featureMuni = feature.get('Municipality');
            if (activeFilters.municipalities.indexOf(featureMuni) === -1) {
                visible = false;
            }
        }
        
        // Watershed filter (multiple selection)
        if (visible && activeFilters.watersheds && activeFilters.watersheds.length > 0) {
            var featureWatershed = feature.get('Watershed_Name');
            if (activeFilters.watersheds.indexOf(featureWatershed) === -1) {
                visible = false;
            }
        }
        
        // Priority filter (multiple selection)
        if (visible && activeFilters.priorities && activeFilters.priorities.length > 0) {
            var featurePriority = feature.get('Priority');
            if (activeFilters.priorities.indexOf(featurePriority) === -1) {
                visible = false;
            }
        }
        
        if (visible && activeFilters.search) {
            var searchText = activeFilters.search;
            var landowner = (feature.get('Landowner') || '').toLowerCase();
            var address = (feature.get('Address') || '').toLowerCase();
            var description = (feature.get('Project_Description') || '').toLowerCase();
            var notes = (feature.get('Notes') || '').toLowerCase();
            
            if (!landowner.includes(searchText) && 
                !address.includes(searchText) && 
                !description.includes(searchText) &&
                !notes.includes(searchText)) {
                visible = false;
            }
        }
        
        // ID search filter (exact match)
        if (visible && activeFilters.idSearch) {
            var idValue = String(feature.get('ID') || '').toLowerCase();
            if (idValue !== activeFilters.idSearch) {
                visible = false;
            }
        }
        
        // Has Photos filter
        if (visible && activeFilters.hasPhotos) {
            var photos = feature.get('Photos');
            var hasPhotoContent = false;
            if (photos) {
                if (typeof photos === 'string') {
                    try {
                        var parsed = JSON.parse(photos);
                        hasPhotoContent = Array.isArray(parsed) && parsed.length > 0;
                    } catch (e) {
                        hasPhotoContent = photos.trim().length > 0;
                    }
                } else if (Array.isArray(photos)) {
                    hasPhotoContent = photos.length > 0;
                }
            }
            if (!hasPhotoContent) {
                visible = false;
            }
        }
        
        feature.set('_hidden', !visible);
    });
    
    lyr_project_points.changed();
    updateFeatureCounter();
}

function clearFilters() {
    activeFilters = {
        projectTypes: [],
        municipalities: [],
        watersheds: [],
        priorities: [],
        search: '',
        idSearch: '',
        hasPhotos: false
    };
    
    // Reset all checkboxes
    var checkboxes = document.querySelectorAll('.checkbox-group input[type="checkbox"]');
    checkboxes.forEach(function(cb) { cb.checked = false; });
    
    // Reset the hasPhotos toggle
    var hasPhotosToggle = document.getElementById('filter-has-photos');
    if (hasPhotosToggle) {
        hasPhotosToggle.checked = false;
    }
    
    // Reset ID search input
    var idSearchInput = document.getElementById('filter-id-search');
    if (idSearchInput) {
        idSearchInput.value = '';
    }
    
    // Reset search input and hide results
    document.getElementById('filter-search').value = '';
    var resultsDiv = document.getElementById('landowner-search-results');
    if (resultsDiv) {
        resultsDiv.classList.remove('visible');
        resultsDiv.innerHTML = '';
    }
    
    lyr_project_points.getSource().getFeatures().forEach(function(feature) {
        feature.set('_hidden', false);
    });
    
    lyr_project_points.changed();
    updateFeatureCounter();
}

function zoomToFiltered() {
    var visibleFeatures = lyr_project_points.getSource().getFeatures().filter(function(f) {
        return !f.get('_hidden');
    });
    
    if (visibleFeatures.length === 0) {
        alert('No visible features to zoom to.');
        return;
    }
    
    var extent = ol.extent.createEmpty();
    visibleFeatures.forEach(function(feature) {
        ol.extent.extend(extent, feature.getGeometry().getExtent());
    });
    
    map.getView().fit(extent, {
        padding: [50, 50, 50, 50],
        maxZoom: 16
    });
}

function resetExtent() {
    if (initialExtent) {
        map.getView().fit(initialExtent, {
            padding: [50, 50, 50, 50],
            duration: 500
        });
    }
}

function updateFeatureCounter() {
    var total = lyr_project_points.getSource().getFeatures().length;
    var visible = lyr_project_points.getSource().getFeatures().filter(function(f) {
        return !f.get('_hidden');
    }).length;
    
    var counterEl = document.getElementById('project-counter');
    if (counterEl) {
        counterEl.innerHTML = '<span class="count">' + visible + '</span> of ' + total + ' projects';
    }
    
    // Keep the project panel in step with the filters
    if (typeof refreshProjectPanel === 'function') refreshProjectPanel();
}

function initSidebarToggle() {
    var sidebar = document.getElementById('utility-bar');
    var controls = document.getElementById('sidebar-controls');
    var toggleBtn = document.getElementById('sidebar-toggle-btn');
    var featureCounter = document.getElementById('feature-counter');
    var attributionBox = document.getElementById('attribution-box');
    
    toggleBtn.addEventListener('click', function() {
        sidebar.classList.toggle('collapsed');
        controls.classList.toggle('sidebar-open');
        featureCounter.classList.toggle('sidebar-open');
        if (attributionBox) attributionBox.classList.toggle('sidebar-open');
        // The project panel slides over with the bar so it is never covered
        var projectPanel = document.getElementById('project-panel');
        if (projectPanel) projectPanel.classList.toggle('sidebar-open', !sidebar.classList.contains('collapsed'));
    });
}

function initAttributionToggle() {
    var attributionBox = document.getElementById('attribution-box');
    var toggleBtn = document.getElementById('attribution-toggle');
    
    if (!attributionBox || !toggleBtn) return;
    
    toggleBtn.addEventListener('click', function() {
        attributionBox.classList.toggle('collapsed');
    });
}

function initDownload() {
    var downloadBtn = document.getElementById('download-btn');
    var modal = document.getElementById('download-modal');
    var closeBtn = modal.querySelector('.modal-close');
    var cancelBtn = document.getElementById('download-cancel-btn');
    var confirmBtn = document.getElementById('download-confirm-btn');
    
    downloadBtn.addEventListener('click', function() {
        modal.classList.remove('hidden');
    });
    
    closeBtn.addEventListener('click', function() {
        modal.classList.add('hidden');
    });
    
    cancelBtn.addEventListener('click', function() {
        modal.classList.add('hidden');
    });
    
    confirmBtn.addEventListener('click', function() {
        downloadFilteredData();
        modal.classList.add('hidden');
    });
}

function downloadFilteredData() {
    var filename = document.getElementById('download-filename').value || 'projects';
    var format = document.getElementById('download-format').value || 'xlsx';
    
    var visibleFeatures = lyr_project_points.getSource().getFeatures().filter(function(f) {
        return !f.get('_hidden');
    });
    
    if (visibleFeatures.length === 0) {
        alert('No visible features to download.');
        return;
    }
    
    if (format === 'geojson') {
        downloadAsGeoJSON(visibleFeatures, filename);
    } else if (format === 'csv') {
        downloadAsCSV(visibleFeatures, filename);
    } else if (format === 'xlsx') {
        downloadAsExcel(visibleFeatures, filename);
    }
}

function downloadAsGeoJSON(features, filename) {
    var geoJSONFormat = new ol.format.GeoJSON();
    var featureCollection = {
        type: 'FeatureCollection',
        features: features.map(function(f) {
            var clone = f.clone();
            clone.unset('_hidden');
            var geojson = JSON.parse(geoJSONFormat.writeFeature(clone, {
                dataProjection: 'EPSG:4326',
                featureProjection: 'EPSG:3857'
            }));
            return geojson;
        })
    };
    
    var blob = new Blob([JSON.stringify(featureCollection, null, 2)], { type: 'application/json' });
    downloadBlob(blob, filename + '.geojson');
}

function downloadAsCSV(features, filename) {
    var headers = ['Project_Type', 'Landowner', 'Address', 'Project_Description', 'Notes', 'Municipality', 'Watershed_Name', 'Longitude', 'Latitude'];
    var csv = headers.join(',') + '\\n';
    
    features.forEach(function(f) {
        var props = f.getProperties();
        var geom = f.getGeometry();
        var lon = '', lat = '';
        
        if (geom) {
            var coords = ol.proj.transform(geom.getCoordinates(), 'EPSG:3857', 'EPSG:4326');
            lon = coords[0].toFixed(6);
            lat = coords[1].toFixed(6);
        }
        
        var row = headers.slice(0, 7).map(function(h) {
            var val = props[h] || '';
            if (typeof val === 'string' && (val.indexOf(',') !== -1 || val.indexOf('"') !== -1)) {
                return '"' + val.replace(/"/g, '""') + '"';
            }
            return val;
        });
        row.push(lon, lat);
        csv += row.join(',') + '\\n';
    });
    
    var blob = new Blob([csv], { type: 'text/csv' });
    downloadBlob(blob, filename + '.csv');
}

function downloadAsExcel(features, filename) {
    if (typeof XLSX === 'undefined') {
        alert('Excel export not available. Please use CSV or GeoJSON format.');
        return;
    }
    
    var headers = ['Project_Type', 'Landowner', 'Address', 'Project_Description', 'Notes', 'Municipality', 'Watershed_Name', 'Longitude', 'Latitude'];
    var data = [headers];
    
    features.forEach(function(f) {
        var props = f.getProperties();
        var geom = f.getGeometry();
        var lon = '', lat = '';
        
        if (geom) {
            var coords = ol.proj.transform(geom.getCoordinates(), 'EPSG:3857', 'EPSG:4326');
            lon = coords[0].toFixed(6);
            lat = coords[1].toFixed(6);
        }
        
        var row = headers.slice(0, 7).map(function(h) { return props[h] || ''; });
        row.push(lon, lat);
        data.push(row);
    });
    
    var ws = XLSX.utils.aoa_to_sheet(data);
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Projects');
    XLSX.writeFile(wb, filename + '.xlsx');
}

function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// =========================================
// Legend Functions
// =========================================

var legendVisible = false;

function initLegend() {
    var toggleBtn = document.getElementById('legend-toggle-btn');
    var closeBtn = document.getElementById('map-legend-close');
    var legend = document.getElementById('map-legend');
    
    // Toggle button click
    if (toggleBtn) {
        toggleBtn.addEventListener('click', function() {
            legendVisible = !legendVisible;
            toggleLegend(legendVisible);
            toggleBtn.classList.toggle('active', legendVisible);
        });
    }
    
    // Close button click
    if (closeBtn) {
        closeBtn.addEventListener('click', function() {
            legendVisible = false;
            toggleLegend(false);
            if (toggleBtn) toggleBtn.classList.remove('active');
        });
    }
    
    // Build legend content
    updateLegendContent();
    
    // "Show legend on map" option from the builder (the preview carries over
    // whether the legend was open when it redraws)
    var legendState = window.DASHBOARD_INITIAL_VIEW && window.DASHBOARD_INITIAL_VIEW.legend;
    var showLegend = typeof legendState === 'boolean' ? legendState : ${this.getShowMapLegend() ? 'true' : 'false'};
    if (showLegend) {
        legendVisible = true;
        toggleLegend(true);
        if (toggleBtn) toggleBtn.classList.add('active');
    }
}

function toggleLegend(show) {
    var legend = document.getElementById('map-legend');
    if (legend) {
        if (show) {
            legend.classList.remove('hidden');
        } else {
            legend.classList.add('hidden');
        }
    }
}

function updateLegendContent() {
    var content = document.getElementById('map-legend-content');
    if (!content) return;
    
    // Legend content is pre-generated from the builder symbology settings
    // This is a static, read-only legend
    content.innerHTML = legendHTML;
}

// Pre-generated legend HTML from builder symbology
var legendHTML = '${legendHTMLContent}';

function getStreamsColor() {
    return '${streamsColor}';
}

function getWatershedColor() {
    return '${watershedColor}';
}
${parcelHighlightFunctions}
`;
    },
    
    /**
     * Get functions.js content
     */
    getFunctionsJS: function() {
        return `/* Helper Functions */

var createTextStyle = function(feature, resolution, labelText, labelFont,
                               labelFill, placement, bufferColor,
                               bufferWidth) {
    if (feature.hide || !labelText) {
        return; 
    } 

    if (bufferWidth == 0) {
        var bufferStyle = null;
    } else {
        var bufferStyle = new ol.style.Stroke({
            color: bufferColor,
            width: bufferWidth
        });
    }
    
    var textStyle = new ol.style.Text({
        font: labelFont,
        text: labelText,
        textBaseline: "middle",
        textAlign: "left",
        offsetX: 8,
        offsetY: 3,
        placement: placement,
        maxAngle: 0,
        fill: new ol.style.Fill({
          color: labelFill
        }),
        stroke: bufferStyle
    });

    return textStyle;
};
`;
    },
    
    /**
     * Generate README
     * @param {boolean} hasPhotos - Whether photos are included
     */
    generateReadme: function(hasPhotos = false) {
        const title = BuilderState.dashboardConfig.title || 'Watershed Dashboard';
        const date = new Date().toLocaleDateString();
        
        const photoSection = hasPhotos ? `

PHOTOS
------
Site photos are included in the images/ folder and displayed
in project point popups. Click any photo thumbnail to open
the full-size image in a new tab. If multiple photos are
available for a project, use the carousel arrows to navigate.
` : '';

        return `${title}
${'='.repeat(title.length)}

Generated: ${date}

INSTRUCTIONS
------------
1. Extract all files from this ZIP archive
2. Keep the folder structure intact
3. Open index.html in a web browser

REQUIREMENTS
------------
- Modern web browser (Chrome, Firefox, Edge, Safari)
- Internet connection for the basemap imagery/tiles only.
  Map libraries are included in resources/lib/, so the dashboard
  itself loads without any other downloads.

CONTENTS
--------
- index.html          : Main dashboard page
- css/                : Stylesheet files
- layers/             : GeoJSON layer data
- styles/             : Layer style definitions
- resources/          : JavaScript files (resources/lib/ = map libraries)

FEATURES
--------
- Interactive map with satellite and street map base layers
- Project points with popup information on click
- Stream network layer (from PA DEP IR 2026)
- Watershed boundary layer
- Municipality boundaries (auto-fetched from PennDOT)
- Map legend (toggle from layer switcher panel)
- Filtering sidebar:
  - Filter by Project Type
  - Filter by Municipality
  - Filter by Watershed
  - Text search across all fields
- Feature counter showing visible/total projects
- Download filtered data:
  - Excel (.xlsx) format
  - CSV format
  - GeoJSON format
- Map controls:
  - Clear Filters - reset all filters
  - Zoom to Filtered - zoom to visible features
  - Reset Extent - return to initial map view
- Layer switcher for toggling layers, base maps, and legend

FIELDS
------
Project points include these standardized fields:
- Project_Type
- Landowner
- Address
- Project_Description
- Notes
- Municipality
- Watershed_Name
${photoSection}
DATA DOWNLOAD
-------------
The Download button allows users to export visible project points
in multiple formats. Filtered data includes latitude/longitude
coordinates for each project point.

Created with Watershed Dashboard Builder
`;
    }
};

// Bind modal events on load
document.addEventListener('DOMContentLoaded', function() {
    const closeBtn = document.getElementById('export-modal-close');
    const cancelBtn = document.getElementById('export-cancel-btn');
    
    if (closeBtn) closeBtn.onclick = () => ExportDashboard.hideModal();
    if (cancelBtn) cancelBtn.onclick = () => ExportDashboard.hideModal();
});
