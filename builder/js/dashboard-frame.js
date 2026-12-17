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
    this.iframe = iframe;          // the visible frame
    this.pending = null;           // { frame, urls } loading behind it (smooth renders)
    this.libBase = libBase;
    this.renderUrls = [];          // files of the visible render; revoked when replaced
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
 * State of the visible dashboard to carry into the next render: map view,
 * which layers are on (base map, overlays, data layers) and the legend
 * @returns {{center: number[], zoom: number, layers: Object, legend: boolean}|null}
 */
DashboardFrame.prototype.getState = function() {
    try {
        const win = this.iframe.contentWindow;
        if (win && win.map && typeof win.map.getView === 'function') {
            const view = win.map.getView();
            const layers = {};
            win.map.getLayers().forEach(function walk(layer) {
                const title = layer.get('title');
                if (title) layers[title] = layer.getVisible();
                if (layer.getLayers) layer.getLayers().forEach(walk);
            });
            return {
                center: view.getCenter(),
                zoom: view.getZoom(),
                layers: layers,
                legend: typeof win.legendVisible === 'boolean' ? win.legendVisible : undefined
            };
        }
    } catch (e) {
        // Frame not ready
    }
    return null;
};

// Backwards-compatible name
DashboardFrame.prototype.getView = DashboardFrame.prototype.getState;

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

    const urls = [];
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
            urls.push(url);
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

    const html = '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
    const smooth = options.smooth && this.iframe.hasAttribute('srcdoc');
    if (!smooth) {
        this._cancelPending();
        const previousUrls = this.renderUrls;
        this.renderUrls = urls;
        this.iframe.addEventListener('load', () => {
            previousUrls.forEach(url => URL.revokeObjectURL(url));
        }, { once: true });
        this.iframe.srcdoc = html;
        return;
    }

    // Smooth: load the new dashboard in a hidden frame on top, then fade it
    // in once its map has drawn, so the preview never goes blank
    this._cancelPending();
    const next = this.iframe.cloneNode(false);
    next.removeAttribute('srcdoc');
    next.removeAttribute('id');
    next.style.opacity = '0';
    next.style.pointerEvents = 'none';
    next.style.transition = 'opacity 0.18s ease';
    this.iframe.parentNode.insertBefore(next, this.iframe.nextSibling);
    const pending = { frame: next, urls: urls };
    this.pending = pending;

    const reveal = () => {
        if (this.pending !== pending) return;  // superseded by a newer render
        this.pending = null;
        const old = this.iframe;
        const oldUrls = this.renderUrls;
        next.id = old.id;
        old.removeAttribute('id');
        next.style.opacity = '1';
        next.style.pointerEvents = '';
        this.iframe = next;
        this.renderUrls = urls;
        setTimeout(() => {
            old.remove();
            oldUrls.forEach(url => URL.revokeObjectURL(url));
            next.style.transition = '';
        }, 220);
    };
    next.addEventListener('load', () => {
        let win = null;
        try { win = next.contentWindow; } catch (e) { win = null; }
        if (!win || !win.map || typeof win.map.once !== 'function') {
            reveal();
            return;
        }
        const fallback = setTimeout(reveal, 1500);  // tiles slow or offline
        win.map.once('rendercomplete', () => {
            clearTimeout(fallback);
            reveal();
        });
        win.map.render();
    }, { once: true });
    next.srcdoc = html;
};

DashboardFrame.prototype._cancelPending = function() {
    if (!this.pending) return;
    this.pending.frame.remove();
    this.pending.urls.forEach(url => URL.revokeObjectURL(url));
    this.pending = null;
};

/**
 * Clear the frame and free all blob URLs
 */
DashboardFrame.prototype.destroy = function() {
    this._cancelPending();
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
