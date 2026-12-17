/* ===========================================
   Watershed Dashboard Viewer
   =========================================== */

/**
 * Opens a .wsdash data file in the browser and shows its dashboard.
 *
 * The file holds only data and settings. The dashboard itself is generated
 * here with the builder's own generator (builder/js/export-dashboard.js), so
 * it matches the standalone export and picks up fixes to the generator.
 * DashboardFrame (builder/js/dashboard-frame.js) serves the generated files to
 * an iframe as in-memory blob URLs; nothing is uploaded or stored.
 */

// Read by the shared dashboard generator (same shape as the builder's state)
let BuilderState = null;

const Viewer = {
    pendingBytes: null,   // encrypted file waiting for its password
    frame: null,          // DashboardFrame

    init: function() {
        this.el = {
            landing: document.getElementById('landing'),
            viewer: document.getElementById('viewer'),
            frame: document.getElementById('dashboard-frame'),
            dropZone: document.getElementById('drop-zone'),
            fileInput: document.getElementById('file-input'),
            passwordForm: document.getElementById('password-form'),
            passwordInput: document.getElementById('password-input'),
            status: document.getElementById('status'),
            closeBtn: document.getElementById('close-btn'),
            closeDialog: document.getElementById('close-dialog')
        };

        this.el.fileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) this.openFile(file);
        });

        // Drag and drop anywhere on the landing page
        ['dragenter', 'dragover'].forEach(type => {
            this.el.landing.addEventListener(type, (e) => {
                e.preventDefault();
                this.el.dropZone.classList.add('dragging');
            });
        });
        ['dragleave', 'drop'].forEach(type => {
            this.el.landing.addEventListener(type, (e) => {
                e.preventDefault();
                if (type === 'drop' || e.target === this.el.landing) {
                    this.el.dropZone.classList.remove('dragging');
                }
            });
        });
        this.el.landing.addEventListener('drop', (e) => {
            const file = e.dataTransfer && e.dataTransfer.files[0];
            if (file) this.openFile(file);
        });

        this.el.passwordForm.addEventListener('submit', (e) => {
            e.preventDefault();
            this.submitPassword();
        });

        // Ask before closing
        this.el.closeBtn.addEventListener('click', () => {
            if (typeof this.el.closeDialog.showModal === 'function') {
                this.el.closeDialog.returnValue = '';
                this.el.closeDialog.showModal();
            } else if (window.confirm('Close this dashboard?')) {
                this.close();
            }
        });
        this.el.closeDialog.addEventListener('close', () => {
            if (this.el.closeDialog.returnValue === 'close') this.close();
        });
    },

    setStatus: function(message, type) {
        this.el.status.textContent = message || '';
        this.el.status.className = 'status' + (type ? ' ' + type : '');
    },

    openFile: async function(file) {
        this.el.passwordForm.hidden = true;
        this.pendingBytes = null;
        this.setStatus('Opening ' + file.name + '...', 'loading');
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (DashboardPackage.isEncrypted(bytes)) {
                this.pendingBytes = bytes;
                this.setStatus('');
                this.el.passwordForm.hidden = false;
                this.el.passwordInput.value = '';
                this.el.passwordInput.focus();
                return;
            }
            await this.openBytes(bytes);
        } catch (error) {
            console.error(error);
            this.setStatus(error.message, 'error');
        } finally {
            this.el.fileInput.value = '';
        }
    },

    submitPassword: async function() {
        if (!this.pendingBytes) return;
        this.setStatus('Unlocking...', 'loading');
        try {
            const plain = await DashboardPackage.decrypt(this.pendingBytes, this.el.passwordInput.value);
            this.pendingBytes = null;
            this.el.passwordForm.hidden = true;
            this.el.passwordInput.value = '';
            await this.openBytes(plain);
        } catch (error) {
            this.setStatus(error.message, 'error');
            this.el.passwordInput.select();
        }
    },

    openBytes: async function(bytes) {
        this.setStatus('Building the map...', 'loading');
        const pkg = await DashboardPackage.read(bytes);
        await this.render(pkg);
        this.setStatus('');
    },

    /**
     * Generate the dashboard from package data and show it in the iframe
     */
    render: async function(pkg) {
        const data = pkg.dashboard || {};
        const layers = data.layers || {};
        const isCollection = fc => fc && fc.type === 'FeatureCollection' && Array.isArray(fc.features);
        if (!isCollection(layers.projects) || !isCollection(layers.watershed)) {
            throw new Error('This dashboard file is missing its project points or watershed boundary.');
        }

        BuilderState = {
            dashboardConfig: data.dashboardConfig || { title: 'Watershed Dashboard', description: '' },
            fieldMappings: data.fieldMappings || {},
            symbology: data.symbology,
            projectsData: layers.projects,
            streamsData: isCollection(layers.streams) ? layers.streams : { type: 'FeatureCollection', features: [] },
            watershedData: layers.watershed,
            municipalityData: isCollection(layers.municipalities) ? layers.municipalities : null,
            parcelData: isCollection(layers.parcels) ? layers.parcels : null
        };

        await PhotoStore.load(pkg.zip);

        const options = data.options || {};
        if (this.frame) this.frame.destroy();
        this.frame = new DashboardFrame(this.el.frame, new URL('./', window.location.href).href);
        this.frame.render({
            renderOptions: {
                showAttribution: options.showAttribution !== false,
                showMapLegend: options.showMapLegend === true
            }
        });

        const title = BuilderState.dashboardConfig.title || 'Watershed Dashboard';
        document.title = title + ' - Dashboard Viewer';
        this.el.landing.hidden = true;
        this.el.viewer.hidden = false;
    },

    close: function() {
        if (this.frame) {
            this.frame.destroy();
            this.frame = null;
        }
        PhotoStore.clear();
        BuilderState = null;
        this.el.viewer.hidden = true;
        this.el.landing.hidden = false;
        this.setStatus('');
        document.title = 'Watershed Dashboard Viewer';
    }
};

document.addEventListener('DOMContentLoaded', () => Viewer.init());
