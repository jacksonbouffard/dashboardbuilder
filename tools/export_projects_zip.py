# -*- coding: utf-8 -*-
"""
Export Project Points (+ attachment photos) for the Watershed Dashboard Builder
==============================================================================

Builds the "Project Points" upload for the dashboard builder from a point
feature class / feature layer that has attachments enabled.

Output (both written to OUTPUT_FOLDER):
    <OUTPUT_NAME>/                 unzipped copy
        points.geojson
        images/
            142_1.jpg
            142_2.jpg
            ...
    <OUTPUT_NAME>.zip              same content, ready to upload to the builder

Format the builder expects (see js/builder-core.js handleProjectsZipUpload
and js/photo-store.js):
    * points.geojson and images/ sit at the ZIP root
    * GeoJSON is a FeatureCollection in WGS84 lon/lat (EPSG:4326)
    * each feature has a "photos" property: a list of paths relative to the
      ZIP root, e.g. ["images/142_1.jpg", "images/142_2.jpg"]
    * photos are named <OBJECTID>_<n>.<ext>
    * only .jpg .jpeg .png .gif .webp are displayed by the builder

How to run
----------
ArcGIS Pro Python window:
    1. Set INPUT_FEATURES and OUTPUT_FOLDER below.
       INPUT_FEATURES can be a full path (r"C:\\data\\proj.gdb\\Projects")
       or the name of a layer in the active map ("Projects"). A map layer
       honors its definition query and selection.
    2. Paste the whole script into the Python window and press Enter.

Standalone (Python Command Prompt / propy.bat):
    propy export_projects_zip.py "C:\\data\\proj.gdb\\Projects" "C:\\out"
    (optional 3rd arg = output name, default "project_points")
"""

import datetime
import json
import os
import shutil
import sys
import zipfile

import arcpy

# ---------------------------------------------------------------------------
# SETTINGS - edit these when running from the ArcGIS Pro Python window
# ---------------------------------------------------------------------------
INPUT_FEATURES = r"C:\path\to\your.gdb\ProjectPoints"
OUTPUT_FOLDER = r"C:\path\to\output"
OUTPUT_NAME = "project_points"   # -> project_points.zip + project_points\

# Replace coded-domain values with their descriptions (e.g. 1 -> "Riparian Buffer")
USE_DOMAIN_DESCRIPTIONS = True

# Overwrite an existing output folder / zip with the same name
OVERWRITE = True
# ---------------------------------------------------------------------------

IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".gif", ".webp")
CONTENT_TYPE_EXT = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/pjpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
}
SKIP_FIELD_TYPES = ("Geometry", "Blob", "Raster")


def log(msg):
    print(msg)


def warn(msg):
    print("WARNING: " + msg)


# ---------------------------------------------------------------------------
# Input / attachment discovery
# ---------------------------------------------------------------------------
def resolve_input(input_features):
    """Return (cursor_source, catalog_path).

    cursor_source keeps a map layer (so selection/definition query apply);
    catalog_path is the underlying feature class used to find attachments.
    """
    cursor_source = input_features
    if not arcpy.Exists(input_features):
        # Try a layer name in the active map (Python window only)
        try:
            aprx = arcpy.mp.ArcGISProject("CURRENT")
            m = aprx.activeMap
            lyrs = m.listLayers(input_features) if m else []
            if lyrs:
                cursor_source = lyrs[0]
        except Exception:
            pass
        if cursor_source is input_features:
            raise ValueError("Input not found: {}".format(input_features))

    desc = arcpy.Describe(cursor_source)
    catalog_path = getattr(desc, "catalogPath", None) or input_features
    if getattr(desc, "shapeType", None) not in ("Point", "Multipoint"):
        warn("Input geometry is '{}', not Point. The builder expects points."
             .format(getattr(desc, "shapeType", "?")))
    return cursor_source, catalog_path, desc


def find_attachment_table(catalog_path):
    """Return (attach_table_path, rel_key_field, origin_key_field) or (None, None, None).

    Attachments can be keyed on OBJECTID (REL_OBJECTID) or GlobalID (REL_GLOBALID).
    """
    workspace = os.path.dirname(catalog_path)
    fc_desc = arcpy.Describe(catalog_path)

    # Prefer the attachment relationship class (gives exact key fields)
    for rc_name in getattr(fc_desc, "relationshipClassNames", []) or []:
        rc_path = os.path.join(workspace, rc_name)
        try:
            rc = arcpy.Describe(rc_path)
        except Exception:
            continue
        if not getattr(rc, "isAttachmentRelationship", False):
            continue
        dest = rc.destinationClassNames[0]
        attach_table = os.path.join(workspace, dest)
        origin_pk = origin_fk = None
        for key_name, key_role, _ in rc.originClassKeys:
            if key_role == "OriginPrimary":
                origin_pk = key_name
            elif key_role == "OriginForeign":
                origin_fk = key_name
        if origin_pk and origin_fk and arcpy.Exists(attach_table):
            return attach_table, origin_fk, origin_pk

    # Fallback: <fc>__ATTACH naming convention
    attach_table = catalog_path + "__ATTACH"
    if arcpy.Exists(attach_table):
        names = [f.name.upper() for f in arcpy.ListFields(attach_table)]
        if "REL_GLOBALID" in names:
            return attach_table, "REL_GLOBALID", fc_desc.globalIDFieldName
        if "REL_OBJECTID" in names:
            return attach_table, "REL_OBJECTID", fc_desc.OIDFieldName

    return None, None, None


# ---------------------------------------------------------------------------
# Attribute helpers
# ---------------------------------------------------------------------------
def build_domain_lookup(catalog_path, fields):
    """{field_name: {code: description}} for fields with coded-value domains."""
    lookup = {}
    try:
        workspace = os.path.dirname(catalog_path)
        if arcpy.Describe(workspace).dataType == "FeatureDataset":
            workspace = os.path.dirname(workspace)
        domains = {d.name: d for d in arcpy.da.ListDomains(workspace)}
    except Exception as e:
        warn("Could not read domains ({}). Raw codes will be exported.".format(e))
        return lookup

    for f in fields:
        dom = domains.get(f.domain) if f.domain else None
        if dom is not None and dom.domainType == "CodedValue":
            lookup[f.name] = dom.codedValues
    return lookup


def to_json_value(value):
    if value is None:
        return None
    if isinstance(value, (datetime.datetime, datetime.date, datetime.time)):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return None
    if isinstance(value, float) and value != value:  # NaN
        return None
    return value


def geometry_to_geojson(geom):
    if geom is None:
        return None
    if geom.type == "point":
        pt = geom.firstPoint
        return {"type": "Point", "coordinates": [pt.X, pt.Y]}
    gi = geom.__geo_interface__
    return json.loads(json.dumps(gi))  # tuples -> lists


def wgs84_transformation(source_sr):
    """Pick a datum transformation to WGS84 if one is needed."""
    wgs84 = arcpy.SpatialReference(4326)
    if source_sr is None or source_sr.GCS is None:
        return None
    if source_sr.GCS.datumName == wgs84.datumName:
        return None
    try:
        transforms = arcpy.ListTransformations(source_sr, wgs84)
        return transforms[0] if transforms else None
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Photo helpers
# ---------------------------------------------------------------------------
def photo_extension(att_name, content_type):
    ext = os.path.splitext(att_name or "")[1].lower()
    if ext in IMAGE_EXTS:
        return ".jpg" if ext == ".jpeg" else ext
    return CONTENT_TYPE_EXT.get((content_type or "").lower().strip())


def read_attachments(attach_table, rel_key_field):
    """{rel_key: [(att_name, content_type, bytes), ...]} sorted by ATTACHMENTID."""
    fields = {f.name.upper(): f.name for f in arcpy.ListFields(attach_table)}
    att_id = fields.get("ATTACHMENTID") or arcpy.Describe(attach_table).OIDFieldName
    cols = [rel_key_field, att_id, fields.get("ATT_NAME", "ATT_NAME"),
            fields.get("CONTENT_TYPE", "CONTENT_TYPE"), fields.get("DATA", "DATA")]

    rows = []
    with arcpy.da.SearchCursor(attach_table, cols) as cur:
        for key, aid, name, ctype, data in cur:
            if key is None or data is None:
                continue
            rows.append((normalize_key(key), aid, name, ctype, data.tobytes()))
    rows.sort(key=lambda r: (str(r[0]), r[1]))

    out = {}
    for key, _aid, name, ctype, data in rows:
        out.setdefault(key, []).append((name, ctype, data))
    return out


def normalize_key(key):
    """GlobalIDs come back as '{ABC-...}' strings; compare case-insensitively."""
    return key.upper() if isinstance(key, str) else key


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
def write_zip(out_dir, zip_path):
    """Zip the folder so points.geojson and images/ are at the ZIP root."""
    if os.path.exists(zip_path):
        os.remove(zip_path)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(os.path.join(out_dir, "points.geojson"), "points.geojson")
        img_dir = os.path.join(out_dir, "images")
        if os.path.isdir(img_dir):
            for name in sorted(os.listdir(img_dir)):
                # Photos are already compressed; store them as-is
                zf.write(os.path.join(img_dir, name), "images/" + name,
                         compress_type=zipfile.ZIP_STORED)


def export(input_features, output_folder, output_name="project_points",
           use_domain_descriptions=True, overwrite=True):
    cursor_source, catalog_path, desc = resolve_input(input_features)
    log("Input: {}".format(catalog_path))

    out_dir = os.path.join(output_folder, output_name)
    zip_path = out_dir + ".zip"
    if os.path.exists(out_dir) or os.path.exists(zip_path):
        if not overwrite:
            raise IOError("Output exists: {} (set OVERWRITE = True)".format(out_dir))
        shutil.rmtree(out_dir, ignore_errors=True)
    img_dir = os.path.join(out_dir, "images")
    os.makedirs(img_dir)

    # Attachments
    attach_table, rel_key_field, origin_key_field = find_attachment_table(catalog_path)
    attachments = {}
    if attach_table:
        log("Attachments: {} (joined on {} -> {})".format(
            attach_table, origin_key_field, rel_key_field))
        attachments = read_attachments(attach_table, rel_key_field)
    else:
        warn("No attachment table found. Exporting points without photos.")

    # Fields
    oid_field = desc.OIDFieldName
    fields = [f for f in arcpy.ListFields(cursor_source)
              if f.type not in SKIP_FIELD_TYPES]
    # Shape_Length/Area etc. are not useful in the dashboard
    fields = [f for f in fields
              if f.name.lower() not in ("shape_length", "shape_area")]
    field_names = [f.name for f in fields]
    domain_lookup = build_domain_lookup(catalog_path, fields) if use_domain_descriptions else {}

    # Key used to match attachments (OID or GlobalID)
    key_field = origin_key_field or oid_field
    extra = [] if key_field in field_names else [key_field]
    cursor_fields = [oid_field, "SHAPE@"] + field_names + extra

    # Project to WGS84
    wgs84 = arcpy.SpatialReference(4326)
    transform = wgs84_transformation(desc.spatialReference)
    old_transform = arcpy.env.geographicTransformations
    if transform:
        log("Datum transformation: {}".format(transform))
        arcpy.env.geographicTransformations = transform

    features = []
    n_photos = 0
    n_skipped = 0
    try:
        with arcpy.da.SearchCursor(cursor_source, cursor_fields,
                                   spatial_reference=wgs84) as cur:
            for row in cur:
                oid, geom = row[0], row[1]
                values = dict(zip(cursor_fields[2:], row[2:]))

                props = {}
                for name in field_names:
                    val = values[name]
                    if name in domain_lookup and val in domain_lookup[name]:
                        val = domain_lookup[name][val]
                    props[name] = to_json_value(val)

                photos = []
                n = 0
                for att_name, ctype, data in attachments.get(normalize_key(values[key_field]), []):
                    ext = photo_extension(att_name, ctype)
                    if not ext:
                        n_skipped += 1
                        warn("OID {}: skipped non-image attachment '{}' ({})".format(
                            oid, att_name, ctype))
                        continue
                    n += 1
                    filename = "{}_{}{}".format(oid, n, ext)
                    with open(os.path.join(img_dir, filename), "wb") as fh:
                        fh.write(data)
                    photos.append("images/" + filename)
                props["photos"] = photos
                n_photos += len(photos)

                features.append({
                    "type": "Feature",
                    "id": oid,
                    "geometry": geometry_to_geojson(geom),
                    "properties": props,
                })
    finally:
        arcpy.env.geographicTransformations = old_transform

    if not features:
        raise ValueError("No features exported (empty layer or selection?)")

    geojson = {"type": "FeatureCollection", "features": features}
    with open(os.path.join(out_dir, "points.geojson"), "w", encoding="utf-8") as fh:
        json.dump(geojson, fh, ensure_ascii=False)

    write_zip(out_dir, zip_path)

    log("Exported {} features, {} photos{}".format(
        len(features), n_photos,
        " ({} non-image attachments skipped)".format(n_skipped) if n_skipped else ""))
    log("Folder: {}".format(out_dir))
    log("ZIP:    {}".format(zip_path))
    return zip_path


if __name__ == "__main__":
    # Command line: script.py <input> <output_folder> [output_name]
    if len(sys.argv) >= 3 and sys.argv[0].lower().endswith(".py"):
        INPUT_FEATURES = sys.argv[1]
        OUTPUT_FOLDER = sys.argv[2]
        if len(sys.argv) >= 4:
            OUTPUT_NAME = sys.argv[3]
    export(INPUT_FEATURES, OUTPUT_FOLDER, OUTPUT_NAME,
           USE_DOMAIN_DESCRIPTIONS, OVERWRITE)
