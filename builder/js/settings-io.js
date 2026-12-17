/* ===========================================
   Watershed Dashboard Builder - Settings Save/Load
   =========================================== */

/**
 * SettingsIO Module
 *
 * Saves the builder setup (field mappings, title/description, symbology,
 * parcel service links, legend/attribution options) to a small JSON file,
 * and loads it back so a dashboard can be re-exported without redoing setup.
 *
 * Data files are not included: upload them as usual. Settings can be loaded
 * before or after the data; field mappings and point colors are (re)applied
 * when project points are uploaded.
 */
const SettingsIO = {
    APP_ID: 'watershed-dashboard-builder',
    VERSION: 1,

    // Settings from the last loaded file; re-applied when project points load
    active: null,

    init: function() {
        const saveBtns = document.querySelectorAll('.save-settings-btn');
        saveBtns.forEach(btn => btn.addEventListener('click', () => this.download()));

        const fileInput = document.getElementById('settings-file');
        if (fileInput) {
            fileInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) this.loadFile(file);
                e.target.value = ''; // allow re-loading the same file
            });
        }
    },

    /**
     * Collect the current setup into a plain object
     */
    collect: function() {
        const titleEl = document.getElementById('dashboard-title');
        const descEl = document.getElementById('dashboard-description');
        const checked = id => {
            const el = document.getElementById(id);
            return el ? el.checked : null;
        };
        const parcelLinks = [1, 2, 3]
            .map(i => document.getElementById(`parcel-link-${i}`))
            .map(el => (el ? el.value.trim() : ''));

        return {
            app: this.APP_ID,
            version: this.VERSION,
            savedAt: new Date().toISOString(),
            dashboardConfig: {
                title: titleEl ? titleEl.value : BuilderState.dashboardConfig.title,
                description: descEl ? descEl.value : BuilderState.dashboardConfig.description
            },
            fieldMappings: Object.assign({}, BuilderState.fieldMappings),
            symbology: JSON.parse(JSON.stringify(BuilderState.symbology)),
            parcelLinks: parcelLinks,
            options: {
                showMapLegend: checked('show-map-legend'),
                showAttribution: checked('show-attribution')
            }
        };
    },

    /**
     * Download the current setup as a JSON file
     */
    download: function() {
        const settings = this.collect();
        const title = settings.dashboardConfig.title || 'dashboard';
        const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'dashboard';

        const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${name}_settings.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    },

    /**
     * Read and apply a settings file
     */
    loadFile: async function(file) {
        try {
            const settings = JSON.parse(await file.text());
            if (!settings || settings.app !== this.APP_ID) {
                throw new Error('Not a dashboard builder settings file');
            }
            if (settings.version > this.VERSION) {
                throw new Error('Settings file is from a newer version of the builder');
            }
            this.active = settings;
            this.apply(settings);
        } catch (error) {
            console.error('Settings load error:', error);
            this.setStatus(`Could not load settings: ${error.message}`, 'error');
        }
    },

    /**
     * Apply settings to state and controls
     */
    apply: function(settings) {
        // Title / description
        if (settings.dashboardConfig) {
            const { title = '', description = '' } = settings.dashboardConfig;
            BuilderState.dashboardConfig.title = title || 'Watershed Dashboard';
            BuilderState.dashboardConfig.description = description;
            this.setValue('dashboard-title', title);
            this.setValue('dashboard-description', description);
        }

        // Parcel service links
        if (Array.isArray(settings.parcelLinks)) {
            settings.parcelLinks.forEach((url, i) => this.setValue(`parcel-link-${i + 1}`, url || ''));
            if (settings.parcelLinks.some(Boolean) && typeof setParcelInputMode === 'function') {
                setParcelInputMode('service');
            }
            if (typeof updateParcelFetchButtonState === 'function') updateParcelFetchButtonState();
        }

        // Legend / attribution checkboxes
        if (settings.options) {
            this.setChecked('show-attribution', settings.options.showAttribution);
            this.setChecked('show-map-legend', settings.options.showMapLegend);
        }

        this.applySymbology(settings.symbology);

        let message = 'Settings loaded.';
        if (BuilderState.sourceProjectsData) {
            const missing = this.applyFieldMappings(settings.fieldMappings);
            if (missing.length) {
                message += ` Not found in project points: ${missing.join(', ')}.`;
            }
        } else {
            message += ' Field mappings will be applied when project points are uploaded.';
        }
        this.setStatus(message, 'success');
    },

    /**
     * Called after project points load (they reset mappings and point colors)
     */
    onProjectsLoaded: function() {
        if (!this.active) return;
        this.applySymbology(this.active.symbology);
        const missing = this.applyFieldMappings(this.active.fieldMappings);
        if (missing.length) {
            this.setStatus(`Settings: fields not found in project points: ${missing.join(', ')}`, 'error');
        }
    },

    /**
     * Set mapping dropdowns; returns source fields that don't exist in the data
     */
    applyFieldMappings: function(mappings) {
        const missing = [];
        if (!mappings) return missing;

        const sourceFields = new Set();
        (BuilderState.sourceProjectsData.features || []).forEach(f => {
            Object.keys(f.properties || {}).forEach(k => sourceFields.add(k));
        });

        const selectIds = {
            ID: 'map-id', Project_Type: 'map-project-type', Landowner: 'map-landowner',
            Address: 'map-address', Project_Description: 'map-description', Notes: 'map-notes',
            Municipality: 'map-municipality', Watershed_Name: 'map-watershed-name',
            Photos: 'map-photos', Priority: 'map-priority'
        };

        Object.entries(mappings).forEach(([target, source]) => {
            if (!(target in BuilderState.fieldMappings)) return;
            if (source && !sourceFields.has(source)) {
                missing.push(source);
                return; // keep the auto-matched field
            }
            BuilderState.fieldMappings[target] = source || '';
            this.setValue(selectIds[target], source || '');
        });
        return missing;
    },

    /**
     * Merge saved symbology into state and sync the symbology panel
     */
    applySymbology: function(symbology) {
        if (!symbology) return;
        const sym = BuilderState.symbology;
        Object.keys(sym).forEach(layer => {
            if (symbology[layer]) {
                sym[layer] = Object.assign({}, sym[layer], JSON.parse(JSON.stringify(symbology[layer])));
            }
        });

        // Polygon layers
        ['watershed', 'municipalities', 'parcels'].forEach(layer => {
            const s = sym[layer];
            this.setValue(`${layer}-stroke-color`, s.strokeColor);
            this.setRange(`${layer}-stroke-width`, s.strokeWidth, 'px');
            this.setValue(`${layer}-line-dash`, s.lineDash);
            const fill = this.parseRgba(s.fillColor);
            if (fill) {
                this.setValue(`${layer}-fill-color`, fill.hex);
                this.setRange(`${layer}-fill-opacity`, Math.round(fill.alpha * 100), '%');
            }
        });

        // Streams
        this.setValue('streams-mode', sym.streams.mode);
        this.setValue('streams-stroke-color', sym.streams.strokeColor);
        this.setRange('streams-stroke-width', sym.streams.strokeWidth, 'px');
        this.setValue('streams-line-dash', sym.streams.lineDash);

        // Points
        this.setValue('points-mode', sym.points.mode);
        this.setValue('points-plain-color', sym.points.plainColor);
        this.setValue('points-stroke-color', sym.points.strokeColor);
        this.setRange('points-stroke-width', sym.points.strokeWidth, 'px');
        this.setRange('points-radius', sym.points.radius, 'px');

        // In preview, refresh the panel, legends and map styles right away.
        // Otherwise they are built from state when the preview opens.
        if (document.body.classList.contains('preview-active')) {
            if (typeof updatePointsColorFieldOptions === 'function') updatePointsColorFieldOptions();
            if (typeof updateStreamsColorFieldOptions === 'function') updateStreamsColorFieldOptions();
            if (typeof updateMapLegend === 'function') updateMapLegend();
            if (typeof PreviewMode !== 'undefined' && PreviewMode.updateLayerStyle) {
                ['watershed', 'municipalities', 'parcels', 'streams', 'points']
                    .forEach(layer => PreviewMode.updateLayerStyle(layer));
            }
        }
        if (typeof updateSymbologyPreviews === 'function') updateSymbologyPreviews();
    },

    // --- helpers ---------------------------------------------------------

    setValue: function(id, value) {
        const el = document.getElementById(id);
        if (el && value !== undefined && value !== null) el.value = value;
    },

    setChecked: function(id, value) {
        const el = document.getElementById(id);
        if (el && typeof value === 'boolean' && el.checked !== value) {
            el.checked = value;
            el.dispatchEvent(new Event('change'));
        }
    },

    // Range inputs show their value in the next sibling label (e.g. "3px")
    setRange: function(id, value, unit) {
        const el = document.getElementById(id);
        if (!el || value === undefined || value === null) return;
        el.value = value;
        if (el.nextElementSibling) el.nextElementSibling.textContent = el.value + unit;
    },

    parseRgba: function(color) {
        const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/.exec(color || '');
        if (!m) return null;
        const hex = '#' + [m[1], m[2], m[3]]
            .map(v => Math.min(255, parseInt(v, 10)).toString(16).padStart(2, '0')).join('');
        return { hex: hex, alpha: m[4] !== undefined ? parseFloat(m[4]) : 1 };
    },

    setStatus: function(message, type) {
        const el = document.getElementById('settings-status');
        if (!el) {
            if (type === 'error') alert(message);
            return;
        }
        el.className = `file-status settings-status ${type || ''}`;
        el.textContent = message;
    },

    clear: function() {
        this.active = null;
        this.setStatus('', '');
    }
};

document.addEventListener('DOMContentLoaded', function() {
    SettingsIO.init();
});

if (typeof window !== 'undefined') {
    window.SettingsIO = SettingsIO;
}
