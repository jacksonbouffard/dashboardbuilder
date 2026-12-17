/* ===========================================
   Watershed Dashboard Builder - Preview Mode
   =========================================== */

/**
 * Preview Mode
 *
 * Shows the dashboard exactly as it will be exported: the generated
 * dashboard runs in an iframe (DashboardFrame), with the builder's own
 * toolbar and symbology panel on top. Symbology changes redraw the preview
 * after a short pause: the new version loads behind the current one and
 * fades in, keeping the map view, visible layers and legend.
 */
const PreviewMode = {
    frame: null,
    _refreshTimer: null,
    _bound: false,

    /**
     * Show the preview (called when entering preview mode)
     */
    init: function() {
        if (!this.frame) {
            this.frame = new DashboardFrame(
                document.getElementById('preview-frame'),
                new URL('../viewer/', window.location.href).href);
        }

        if (!this._bound) {
            const panel = document.getElementById('symbology-panel');
            // Every symbology control lives in the panel: redraw after edits.
            // Controls update BuilderState in their own handlers first.
            ['input', 'change'].forEach(type => {
                panel.addEventListener(type, (e) => {
                    // The legend checkbox sets the legend; don't carry the old state over it
                    if (e.target && e.target.id === 'show-map-legend') this._legendChanged = true;
                    this.scheduleRefresh();
                });
            });
            if (typeof initSymbologyPanel === 'function') initSymbologyPanel();
            if (typeof makePanelDraggable === 'function') {
                makePanelDraggable(panel, panel.querySelector('.symbology-panel-header'));
            }
            this._bound = true;
        } else if (document.getElementById('symbology-panel').dataset.initialized) {
            // Refresh field lists and legends for the current data and mappings
            updatePointsColorFieldOptions();
            updateStreamsColorFieldOptions();
            updateSymbologyPreviews();
        }

        this.refresh(false);
    },

    /**
     * Redraw the dashboard from the current state
     * @param {boolean} keepView - keep the current map center and zoom
     */
    refresh: function(keepView) {
        clearTimeout(this._refreshTimer);
        if (!this.frame) return;
        const state = keepView ? this.frame.getState() : null;
        if (state && this._legendChanged) delete state.legend;
        this._legendChanged = false;
        this.frame.render({ initialView: state, smooth: keepView });
    },

    scheduleRefresh: function() {
        if (!document.body.classList.contains('preview-active')) return;
        clearTimeout(this._refreshTimer);
        this._refreshTimer = setTimeout(() => this.refresh(true), 350);
    },

    /**
     * Called by symbology handlers and settings loading after a style change
     */
    updateLayerStyle: function() {
        this.scheduleRefresh();
    },

    /**
     * Leave preview mode
     */
    cleanup: function() {
        clearTimeout(this._refreshTimer);
        if (this.frame) {
            this.frame.destroy();
            this.frame = null;
        }
        const panel = document.getElementById('symbology-panel');
        if (panel) panel.classList.add('hidden');
        const btn = document.getElementById('symbology-toggle-btn');
        if (btn) btn.classList.remove('active');
    }
};

// Toolbar export button
document.addEventListener('DOMContentLoaded', function() {
    document.getElementById('export-dashboard-btn').addEventListener('click', function() {
        if (typeof ExportDashboard !== 'undefined') {
            ExportDashboard.showModal();
        }
    });
});
