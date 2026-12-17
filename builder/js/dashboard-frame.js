/* ===========================================
   Watershed Dashboard - Dashboard Frame
   =========================================== */

/**
 * Renders the generated dashboard (ExportDashboard.buildDashboardFiles) into
 * an iframe from memory: generated files and photos become blob URLs, and
 * libraries load from the viewer's lib/ folder. Used by the builder preview
 * and the viewer, so both show exactly what the export produces.
 *
 * Reads the global BuilderState and PhotoStore, like the export does.
 *
 * @param {HTMLIFrameElement} iframe
 * @param {string} libBase - absolute URL of the folder that holds lib/ (viewer/)
 */
function DashboardFrame(iframe, libBase) {
    this.iframe = iframe;
    this.libBase = libBase;
    this.renderUrls = [];          // revoked when the next render replaces them
    this.cachedUrls = [];          // layer data and photos, kept across renders
    this.layerBlobs = new WeakMap(); // FeatureCollection -> Blob of its layer JS
    this.blobUrls = new WeakMap();   // Blob -> object URL
}

// Library paths relative to libBase. SheetJS is not listed: it keeps its CDN URL.
DashboardFrame.LIBS = {
    olCss: 'lib/ol.css',
    layerSwitcherCss: 'lib/ol-layerswitcher.css',
    fontAwesomeCss: 'lib/fontawesome/css/all.min.css',
    proj4: 'lib/proj4.js',
    ol: 'lib/ol.js',
    layerSwitcher: 'lib/ol-layerswitcher.js',
    turf: 'lib/turf.min.js'
};

DashboardFrame.prototype._cachedUrl = function(blob) {
    let url = this.blobUrls.get(blob);
    if (!url) {
        url = URL.createObjectURL(blob);
        this.blobUrls.set(blob, url);
        this.cachedUrls.push(url);
    }
    return url;
};

/**
 * Current map view in the frame, to keep it when re-rendering
 * @returns {{center: number[], zoom: number}|null}
 */
DashboardFrame.prototype.getView = function() {
    try {
        const win = this.iframe.contentWindow;
        if (win && win.map && typeof win.map.getView === 'function') {
            const view = win.map.getView();
            return { center: view.getCenter(), zoom: view.getZoom() };
        }
    } catch (e) {
        // Frame not ready
    }
    return null;
};

/**
 * Generate the dashboard from the current BuilderState and show it
 * @param {{renderOptions?: Object, initialView?: Object}} options
 */
DashboardFrame.prototype.render = function(options) {
    options = options || {};
    ExportDashboard.renderOptions = options.renderOptions || null;
    ExportDashboard._bundledLibs = Object.assign({}, DashboardFrame.LIBS);

    // Layer data is large and rarely changes: build each layer file once
    const layerFile = (name, data) => {
        let blob = this.layerBlobs.get(data);
        if (!blob) {
            blob = new Blob([ExportDashboard.generateLayerJS(name, data)], { type: 'text/javascript' });
            this.layerBlobs.set(data, blob);
        }
        return blob;
    };

    const files = new Map();
    ExportDashboard.buildDashboardFiles({ file: (path, content) => files.set(path, content) }, null, { layerFile });

    const previousUrls = this.renderUrls;
    this.renderUrls = [];
    const mimeType = path => path.endsWith('.js') ? 'text/javascript'
        : path.endsWith('.css') ? 'text/css' : 'application/octet-stream';
    const fileUrls = {};
    const imageUrls = {};
    files.forEach((content, path) => {
        if (path === 'index.html' || path === 'README.txt') return;
        let url;
        if (content instanceof Blob) {
            url = this._cachedUrl(content);
        } else {
            url = URL.createObjectURL(new Blob([content], { type: mimeType(path) }));
            this.renderUrls.push(url);
        }
        if (path.startsWith('images/')) {
            imageUrls[path.slice('images/'.length)] = url;
        } else {
            fileUrls[path] = url;
        }
    });

    const doc = new DOMParser().parseFromString(files.get('index.html'), 'text/html');
    doc.querySelectorAll('script[src], link[href]').forEach(el => {
        const attr = el.tagName === 'SCRIPT' ? 'src' : 'href';
        const value = el.getAttribute(attr);
        if (fileUrls[value]) el.setAttribute(attr, fileUrls[value]);
    });

    // Library paths resolve against the viewer folder
    const base = doc.createElement('base');
    base.href = this.libBase;
    // Photo lookup (photoSrc) and starting view for the generated dashboard
    const setup = doc.createElement('script');
    const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
    setup.textContent = 'window.DASHBOARD_IMAGES = ' + json(imageUrls) + ';' +
        'window.DASHBOARD_INITIAL_VIEW = ' + json(options.initialView || null) + ';';
    doc.head.prepend(setup);
    doc.head.prepend(base);

    // Free the previous render's files once the new one has loaded
    this.iframe.addEventListener('load', () => {
        previousUrls.forEach(url => URL.revokeObjectURL(url));
    }, { once: true });
    this.iframe.srcdoc = '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
};

/**
 * Clear the frame and free all blob URLs
 */
DashboardFrame.prototype.destroy = function() {
    this.iframe.removeAttribute('srcdoc');
    this.iframe.src = 'about:blank';
    this.renderUrls.concat(this.cachedUrls).forEach(url => URL.revokeObjectURL(url));
    this.renderUrls = [];
    this.cachedUrls = [];
    this.layerBlobs = new WeakMap();
    this.blobUrls = new WeakMap();
};

if (typeof window !== 'undefined') {
    window.DashboardFrame = DashboardFrame;
}
