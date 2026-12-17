/* ===========================================
   Watershed Dashboard - Data Package (.wsdash)
   =========================================== */

/**
 * DashboardPackage
 *
 * A .wsdash file carries one dashboard's data and display settings, and no
 * code. Partners open it in the hosted viewer (viewer/index.html), which
 * builds the dashboard in their browser; the file is never uploaded.
 *
 * Plain file: a ZIP with
 *     manifest.json    { app, type, formatVersion, title, created }
 *     dashboard.json   { dashboardConfig, fieldMappings, symbology, options, layers }
 *     images/...       photos referenced by project points
 *
 * Password-protected file: the same ZIP encrypted with AES-256-GCM, key from
 * PBKDF2-SHA256. Layout (header is authenticated as additional data):
 *     "WSDASHE1" (8 bytes) | iterations (uint32, big-endian) | salt (16) | iv (12) | ciphertext
 *
 * Requires JSZip and WebCrypto (HTTPS, localhost, or a local file).
 */
const DashboardPackage = {
    APP_ID: 'watershed-dashboard-builder',
    TYPE: 'dashboard-data',
    FORMAT_VERSION: 1,
    EXTENSION: '.wsdash',
    MAGIC: 'WSDASHE1',
    ITERATIONS: 600000,

    /**
     * Build the plain package ZIP
     * @param {Object} dashboard - dashboard.json content
     * @param {{path: string, blob: Blob}[]} images - photos, stored at their path
     * @returns {Promise<Uint8Array>}
     */
    build: async function(dashboard, images) {
        const zip = new JSZip();
        zip.file('manifest.json', JSON.stringify({
            app: this.APP_ID,
            type: this.TYPE,
            formatVersion: this.FORMAT_VERSION,
            title: (dashboard.dashboardConfig && dashboard.dashboardConfig.title) || '',
            created: new Date().toISOString()
        }, null, 2));
        zip.file('dashboard.json', JSON.stringify(dashboard));
        (images || []).forEach(img => {
            // Photos are already compressed
            zip.file(img.path, img.blob, { compression: 'STORE' });
        });
        return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    },

    /**
     * Open a plain package
     * @returns {Promise<{manifest: Object, dashboard: Object, zip: JSZip}>}
     */
    read: async function(bytes) {
        let zip;
        try {
            zip = await JSZip.loadAsync(bytes);
        } catch (e) {
            throw new Error('This is not a dashboard file.');
        }
        const manifestFile = zip.file('manifest.json');
        const dashboardFile = zip.file('dashboard.json');
        if (!manifestFile || !dashboardFile) {
            throw new Error('This is not a dashboard file.');
        }
        const manifest = JSON.parse(await manifestFile.async('string'));
        if (manifest.app !== this.APP_ID || manifest.type !== this.TYPE) {
            throw new Error('This is not a dashboard file.');
        }
        if (manifest.formatVersion > this.FORMAT_VERSION) {
            throw new Error('This dashboard file was made by a newer version of the builder. Reload the viewer page and try again.');
        }
        const dashboard = JSON.parse(await dashboardFile.async('string'));
        return { manifest, dashboard, zip };
    },

    isEncrypted: function(bytes) {
        if (!bytes || bytes.length < 8) return false;
        for (let i = 0; i < 8; i++) {
            if (bytes[i] !== this.MAGIC.charCodeAt(i)) return false;
        }
        return true;
    },

    _deriveKey: async function(password, salt, iterations) {
        const material = await crypto.subtle.importKey(
            'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
        return crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' },
            material,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']);
    },

    _requireCrypto: function() {
        if (typeof crypto === 'undefined' || !crypto.subtle) {
            throw new Error('Password protection needs a secure page (https:// or a local file).');
        }
    },

    /**
     * Encrypt package bytes with a password
     * @returns {Promise<Uint8Array>}
     */
    encrypt: async function(bytes, password) {
        this._requireCrypto();
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const header = new Uint8Array(8 + 4 + 16 + 12);
        for (let i = 0; i < 8; i++) header[i] = this.MAGIC.charCodeAt(i);
        new DataView(header.buffer).setUint32(8, this.ITERATIONS, false);
        header.set(salt, 12);
        header.set(iv, 28);

        const key = await this._deriveKey(password, salt, this.ITERATIONS);
        const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv: iv, additionalData: header }, key, bytes));

        const out = new Uint8Array(header.length + ciphertext.length);
        out.set(header, 0);
        out.set(ciphertext, header.length);
        return out;
    },

    /**
     * Decrypt a password-protected package
     * @returns {Promise<Uint8Array>} plain package bytes
     */
    decrypt: async function(bytes, password) {
        this._requireCrypto();
        if (!this.isEncrypted(bytes) || bytes.length < 40 + 16) {
            throw new Error('This file is damaged.');
        }
        const header = bytes.slice(0, 40);
        const iterations = new DataView(header.buffer).getUint32(8, false);
        if (iterations < 1000 || iterations > 10000000) {
            throw new Error('This file is damaged.');
        }
        const salt = header.slice(12, 28);
        const iv = header.slice(28, 40);
        const key = await this._deriveKey(password, salt, iterations);
        try {
            const plain = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: iv, additionalData: header }, key, bytes.subarray(40));
            return new Uint8Array(plain);
        } catch (e) {
            throw new Error('Wrong password, or the file is damaged.');
        }
    }
};

if (typeof window !== 'undefined') {
    window.DashboardPackage = DashboardPackage;
}
