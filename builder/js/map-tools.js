/* ===========================================
   Watershed Dashboard - Shared Map Tools
   =========================================== */

/*
 * Used by the builder preview directly, and copied into exported dashboards
 * (and the viewer) by export-dashboard.js via Function.prototype.toString().
 * Keep each function self-contained: no references to outside variables
 * other than the OpenLayers global `ol` and the DOM.
 */

/**
 * Add a measure control (distance / area) to an OpenLayers map.
 * While measuring, map.get('measuring') is true so popups can stay closed.
 * @param {ol.Map} map
 * @param {{top?: string}} options - CSS top of the control (default 160px)
 */
function installMeasureTool(map, options) {
    options = options || {};

    if (!document.getElementById('measure-tool-styles')) {
        var style = document.createElement('style');
        style.id = 'measure-tool-styles';
        style.textContent = [
            '.measure-control { position: absolute; right: 10px; z-index: 2; background: none; padding: 0; }',
            '.measure-control .measure-toggle { box-sizing: border-box; width: 48px; height: 48px; display: flex; align-items: center; justify-content: center;',
            '  background: #f8f8f8; color: #444; border: 2px solid #0056b3; border-radius: 4px; font-size: 18px; cursor: pointer;',
            '  box-shadow: 0 1px 4px rgba(0,0,0,0.2); margin: 0; padding: 0; }',
            '.measure-control .measure-toggle:hover, .measure-control.open .measure-toggle { background: #e8f1fa; color: #0056b3; }',
            '.measure-menu { position: absolute; top: 0; right: 56px; width: 190px; background: #fff; border: 2px solid #0056b3;',
            '  border-radius: 6px; box-shadow: 0 4px 14px rgba(0,0,0,0.2); padding: 8px; font: 13px/1.4 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }',
            '.measure-menu[hidden] { display: none; }',
            '.measure-menu button { display: flex; align-items: center; gap: 8px; width: 100%; margin: 0 0 4px; padding: 7px 10px;',
            '  background: #f8f9fa; color: #333; border: 1px solid #dee2e6; border-radius: 4px; font-size: 13px; cursor: pointer; text-align: left; }',
            '.measure-menu button:hover { background: #e8f1fa; }',
            '.measure-menu button.active { background: #0056b3; border-color: #0056b3; color: #fff; }',
            '.measure-menu button i { width: 16px; text-align: center; }',
            '.measure-hint { margin: 6px 2px 0; color: #666; font-size: 12px; }',
            '.measure-tooltip { position: relative; padding: 3px 8px; background: rgba(0,0,0,0.75); color: #fff; border-radius: 4px;',
            '  font: 600 12px -apple-system, "Segoe UI", Roboto, Arial, sans-serif; white-space: nowrap; pointer-events: none; }',
            '.measure-tooltip.done { background: #0056b3; }'
        ].join('\n');
        document.head.appendChild(style);
    }

    var source = new ol.source.Vector();
    var lineColor = '#ffcc33';
    var layer = new ol.layer.Vector({
        source: source,
        zIndex: 10000,
        style: [
            new ol.style.Style({ stroke: new ol.style.Stroke({ color: 'rgba(0,0,0,0.6)', width: 5 }) }),
            new ol.style.Style({
                fill: new ol.style.Fill({ color: 'rgba(255, 204, 51, 0.2)' }),
                stroke: new ol.style.Stroke({ color: lineColor, width: 3 }),
                image: new ol.style.Circle({ radius: 5, fill: new ol.style.Fill({ color: lineColor }) })
            })
        ]
    });
    map.addLayer(layer);

    var element = document.createElement('div');
    element.className = 'measure-control ol-unselectable ol-control';
    element.style.top = options.top || '160px';
    element.innerHTML =
        '<button type="button" class="measure-toggle" title="Measure distance or area" aria-expanded="false">' +
            '<i class="fas fa-ruler-combined"></i></button>' +
        '<div class="measure-menu" hidden>' +
            '<button type="button" data-mode="LineString"><i class="fas fa-ruler"></i> Measure distance</button>' +
            '<button type="button" data-mode="Polygon"><i class="fas fa-vector-square"></i> Measure area</button>' +
            '<button type="button" data-mode="clear"><i class="fas fa-eraser"></i> Clear measurements</button>' +
            '<p class="measure-hint">Click to add points, double-click to finish. Esc cancels.</p>' +
        '</div>';
    map.addControl(new ol.control.Control({ element: element }));

    var toggle = element.querySelector('.measure-toggle');
    var menu = element.querySelector('.measure-menu');
    var draw = null;
    var activeTooltip = null;
    var tooltips = [];
    var geometryListener = null;

    function formatLength(geometry) {
        var meters = ol.sphere.getLength(geometry);
        var feet = meters * 3.28084;
        if (feet < 5280) return Math.round(feet).toLocaleString() + ' ft';
        return (meters / 1609.344).toFixed(2) + ' mi';
    }

    function formatArea(geometry) {
        var squareMeters = ol.sphere.getArea(geometry);
        var acres = squareMeters / 4046.8564224;
        var text = (acres < 10 ? acres.toFixed(2) : Math.round(acres).toLocaleString()) + ' acres';
        if (acres >= 640) text += ' (' + (acres / 640).toFixed(2) + ' sq mi)';
        return text;
    }

    function createTooltip() {
        var el = document.createElement('div');
        el.className = 'measure-tooltip';
        var overlay = new ol.Overlay({ element: el, offset: [0, -14], positioning: 'bottom-center', stopEvent: false });
        map.addOverlay(overlay);
        tooltips.push(overlay);
        return overlay;
    }

    function setActiveButton(mode) {
        menu.querySelectorAll('button[data-mode]').forEach(function(btn) {
            btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
        });
    }

    function stopDrawing() {
        if (draw) {
            map.removeInteraction(draw);
            draw = null;
        }
        if (activeTooltip) {
            map.removeOverlay(activeTooltip);
            tooltips.splice(tooltips.indexOf(activeTooltip), 1);
            activeTooltip = null;
        }
        if (geometryListener) {
            ol.Observable.unByKey(geometryListener);
            geometryListener = null;
        }
        setActiveButton(null);
        map.set('measuring', false);
        map.getTargetElement().style.cursor = '';
    }

    function startDrawing(type) {
        stopDrawing();
        draw = new ol.interaction.Draw({ source: source, type: type, style: layer.getStyle() });
        map.addInteraction(draw);
        map.set('measuring', true);
        setActiveButton(type);

        draw.on('drawstart', function(evt) {
            activeTooltip = createTooltip();
            geometryListener = evt.feature.getGeometry().on('change', function(e) {
                var geom = e.target;
                var isArea = geom.getType() === 'Polygon';
                activeTooltip.getElement().textContent = isArea ? formatArea(geom) : formatLength(geom);
                activeTooltip.setPosition(isArea ? geom.getInteriorPoint().getCoordinates() : geom.getLastCoordinate());
            });
        });

        draw.on('drawend', function() {
            if (activeTooltip) {
                activeTooltip.getElement().classList.add('done');
                activeTooltip.setOffset([0, -8]);
                activeTooltip = null;   // keep it on the map
            }
            ol.Observable.unByKey(geometryListener);
            geometryListener = null;
        });
    }

    function clearAll() {
        stopDrawing();
        source.clear();
        tooltips.slice().forEach(function(overlay) { map.removeOverlay(overlay); });
        tooltips = [];
    }

    function setMenuOpen(open) {
        menu.hidden = !open;
        element.classList.toggle('open', open);
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (!open) stopDrawing();
    }

    toggle.addEventListener('click', function() {
        setMenuOpen(menu.hidden);
    });

    menu.addEventListener('click', function(e) {
        var btn = e.target.closest('button[data-mode]');
        if (!btn) return;
        var mode = btn.getAttribute('data-mode');
        if (mode === 'clear') {
            clearAll();
        } else if (btn.classList.contains('active')) {
            stopDrawing();
        } else {
            startDrawing(mode);
        }
    });

    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && draw) {
            if (draw.getOverlay().getSource().getFeatures().length > 0) {
                draw.abortDrawing();
                if (activeTooltip) {
                    map.removeOverlay(activeTooltip);
                    tooltips.splice(tooltips.indexOf(activeTooltip), 1);
                    activeTooltip = null;
                }
            } else {
                stopDrawing();
            }
        }
    });

    return { clear: clearAll, stop: stopDrawing };
}

/**
 * Let a fixed/absolute panel be dragged by its header. Clicks on buttons and
 * inputs in the header still work. The panel stays inside the window.
 * @param {HTMLElement} panel
 * @param {HTMLElement} handle
 */
function makePanelDraggable(panel, handle) {
    if (!panel || !handle || handle.getAttribute('data-draggable')) return;
    handle.setAttribute('data-draggable', 'true');
    handle.style.cursor = 'move';
    handle.style.touchAction = 'none';
    handle.title = handle.title || 'Drag to move';

    var startX, startY, startLeft, startTop, dragging = false;

    handle.addEventListener('pointerdown', function(e) {
        if (e.button !== 0 || e.target.closest('button, input, select, textarea, a')) return;
        var rect = panel.getBoundingClientRect();
        var parentRect = panel.offsetParent ? panel.offsetParent.getBoundingClientRect() : { left: 0, top: 0 };
        startX = e.clientX;
        startY = e.clientY;
        startLeft = rect.left - parentRect.left;
        startTop = rect.top - parentRect.top;
        // Switch from right/bottom anchoring to left/top
        panel.style.left = startLeft + 'px';
        panel.style.top = startTop + 'px';
        panel.style.right = 'auto';
        panel.style.bottom = 'auto';
        dragging = true;
        handle.setPointerCapture(e.pointerId);
        e.preventDefault();
    });

    handle.addEventListener('pointermove', function(e) {
        if (!dragging) return;
        var maxLeft = window.innerWidth - panel.offsetWidth;
        var maxTop = window.innerHeight - 40;
        var left = Math.min(Math.max(0, startLeft + e.clientX - startX), Math.max(0, maxLeft));
        var top = Math.min(Math.max(0, startTop + e.clientY - startY), Math.max(0, maxTop));
        panel.style.left = left + 'px';
        panel.style.top = top + 'px';
    });

    function endDrag(e) {
        if (!dragging) return;
        dragging = false;
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
    }
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
}
