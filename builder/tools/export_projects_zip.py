# -*- coding: utf-8 -*-
"""
Export the Watershed Dashboard Builder upload ZIP from ArcGIS Pro
=================================================================

Builds a single upload for the dashboard builder's "Project Points" box:
project points (with attachment photos, if any) plus, optionally, the
watershed boundary. Uploading the ZIP fills both the Project Points and the
Watershed Boundary slots.

Output (both written to OUTPUT_FOLDER):
    <OUTPUT_NAME>/                 unzipped copy
        points.geojson
        watershed.geojson          only if WATERSHED_BOUNDARY is set
        images/                    only if the points have photo attachments
            142_1.jpg
            142_2.jpg
            ...
    <OUTPUT_NAME>.zip              same content, ready to upload to the builder

Format the builder expects (see builder/js/builder-core.js handleProjectsZipUpload
and builder/js/photo-store.js):
    * all files sit at the ZIP root
    * GeoJSON is a FeatureCollection in WGS84 lon/lat (EPSG:4326)
    * each point has a "photos" property: a list of paths relative to the
      ZIP root, e.g. ["images/142_1.jpg", "images/142_2.jpg"]
    * photos are named <OBJECTID>_<n>.<ext>
    * only .jpg .jpeg .png .gif .webp are displayed by the builder

Photos
------
Phone photos (usually 4032 x 3024, 3-5 MB) are scaled down so their long
edge is at most MAX_PHOTO_EDGE pixels and saved at high quality
(JPEG quality 95, no chroma subsampling, color profile kept). At dashboard
and lightbox sizes this shows no visible difference while cutting file size
by roughly half or more. Photos already within the limit are copied untouched.
Set MAX_PHOTO_EDGE = None to always keep the originals.
Resized photos are rotated upright and lose their EXIF metadata (including
GPS position); untouched originals keep theirs.

How to run
----------
ArcGIS Pro Python window:
    1. Set the inputs and OUTPUT_FOLDER below. Inputs can be a full path
       (r"C:\\data\\proj.gdb\\Projects") or the name of a layer in the active
       map ("Projects"). A map layer honors its definition query and selection.
    2. Paste the whole script into the Python window and press Enter.

Standalone (Python Command Prompt / propy.bat):
    propy export_projects_zip.py <points> <output_folder> [watershed] [output_name]
    e.g. propy export_projects_zip.py "C:\\data\\p.gdb\\Projects" "C:\\out" "C:\\data\\p.gdb\\Watershed"
"""

import datetime
import io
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
WATERSHED_BOUNDARY = r"C:\path\to\your.gdb\WatershedBoundary"   # "" to skip
OUTPUT_FOLDER = r"C:\path\to\output"
OUTPUT_NAME = "dashboard_upload"   # -> dashboard_upload.zip + dashboard_upload\

# Longest photo edge in pixels; larger photos are scaled down. None = keep originals.
MAX_PHOTO_EDGE = 2560
JPEG_QUALITY = 95

# Replace coded-domain values with their descriptions (e.g. 1 -> "Riparian Buffer")
USE_DOMAIN_DESCRIPTIONS = True

# Decimal places for lon/lat (6 = ~10 cm)
COORD_DECIMALS = 6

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
SKIP_FIELD_NAMES = ("shape_length", "shape_area", "shape.stlength()", "shape.starea()")


def log(msg):
    print(msg)


def warn(msg):
    print("WARNING: " + msg)


# ---------------------------------------------------------------------------
# Input discovery
# ---------------------------------------------------------------------------
def resolve_input(input_features):
    """Return (cursor_source, catalog_path, describe).

    cursor_source keeps a map layer (so selection/definition query apply);
    catalog_path is the underlying feature class.
    """
    cursor_source = input_features
    if not arcpy.Exists(input_features):
        # Try a layer name in the active map (Python window only)
        try:
            m = arcpy.mp.ArcGISProject("CURRENT").activeMap
            lyrs = m.listLayers(input_features) if m else []
            if lyrs:
                cursor_source = lyrs[0]
        except Exception:
            pass
        if cursor_source is input_features:
            raise ValueError("Input not found: {}".format(input_features))

    desc = arcpy.Describe(cursor_source)
    catalog_path = getattr(desc, "catalogPath", None) or input_features
    return cursor_source, catalog_path, desc


def find_attachment_table(catalog_path):
    """Return (attach_table, rel_key_field, origin_key_field) or (None, None, None).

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
        attach_table = os.path.join(workspace, rc.destinationClassNames[0])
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
# Attribute / geometry helpers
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


def round_coords(coords, ndigits):
    if isinstance(coords, (list, tuple)):
        if coords and isinstance(coords[0], (int, float)):
            return [round(c, ndigits) for c in coords[:2]]
        return [round_coords(c, ndigits) for c in coords if c is not None]
    return coords


def geometry_to_geojson(geom):
    if geom is None:
        return None
    if geom.type == "point":
        pt = geom.firstPoint
        return {"type": "Point",
                "coordinates": [round(pt.X, COORD_DECIMALS), round(pt.Y, COORD_DECIMALS)]}
    if getattr(geom, "hasCurves", False):
        # GeoJSON has no true curves; densify arcs (~1 m max deviation)
        try:
            geom = geom.densify("DISTANCE", 1.0, 0.00001)
        except Exception:
            pass
    gi = geom.__geo_interface__
    return {"type": gi["type"], "coordinates": round_coords(gi["coordinates"], COORD_DECIMALS)}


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


def read_features(cursor_source, catalog_path, desc, use_domains, extra_fields=()):
    """Read features as GeoJSON dicts (WGS84). Returns (features, extras).

    extras is a list (parallel to features) of {field: raw value} for extra_fields.
    """
    oid_field = desc.OIDFieldName
    fields = [f for f in arcpy.ListFields(cursor_source)
              if f.type not in SKIP_FIELD_TYPES and f.name.lower() not in SKIP_FIELD_NAMES]
    field_names = [f.name for f in fields]
    domain_lookup = build_domain_lookup(catalog_path, fields) if use_domains else {}

    extra = [f for f in extra_fields if f and f not in field_names and f != oid_field]
    cursor_fields = [oid_field, "SHAPE@"] + field_names + extra

    transform = wgs84_transformation(desc.spatialReference)
    old_transform = arcpy.env.geographicTransformations
    if transform:
        log("  Datum transformation: {}".format(transform))
        arcpy.env.geographicTransformations = transform

    features, extras = [], []
    try:
        with arcpy.da.SearchCursor(cursor_source, cursor_fields,
                                   spatial_reference=arcpy.SpatialReference(4326)) as cur:
            for row in cur:
                oid, geom = row[0], row[1]
                values = dict(zip(cursor_fields[2:], row[2:]))
                values[oid_field] = oid

                props = {}
                for name in field_names:
                    val = values[name]
                    if name in domain_lookup and val in domain_lookup[name]:
                        val = domain_lookup[name][val]
                    props[name] = to_json_value(val)

                features.append({
                    "type": "Feature",
                    "id": oid,
                    "geometry": geometry_to_geojson(geom),
                    "properties": props,
                })
                extras.append({f: values.get(f) for f in extra_fields if f})
    finally:
        arcpy.env.geographicTransformations = old_transform
    return features, extras


def write_geojson(features, path):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh,
                  ensure_ascii=False, separators=(",", ":"))


# ---------------------------------------------------------------------------
# Photos
# ---------------------------------------------------------------------------
def normalize_key(key):
    """GlobalIDs come back as '{ABC-...}' strings; compare case-insensitively."""
    return key.upper() if isinstance(key, str) else key


def photo_extension(att_name, content_type):
    ext = os.path.splitext(att_name or "")[1].lower()
    if ext in IMAGE_EXTS:
        return ".jpg" if ext == ".jpeg" else ext
    return CONTENT_TYPE_EXT.get((content_type or "").lower().strip())


class PhotoWriter(object):
    """Writes photo bytes, scaling down oversized images at high quality."""

    def __init__(self, max_edge, jpeg_quality):
        self.max_edge = max_edge
        self.jpeg_quality = jpeg_quality
        self.resized = 0
        self.bytes_in = 0
        self.bytes_out = 0
        self.Image = self.ImageOps = None
        if max_edge:
            try:
                from PIL import Image, ImageOps
                self.Image, self.ImageOps = Image, ImageOps
            except ImportError:
                warn("Pillow is not available; photos are copied at full size.")

    def write(self, data, path):
        self.bytes_in += len(data)
        out = self._resize(data, os.path.splitext(path)[1].lower()) or data
        with open(path, "wb") as fh:
            fh.write(out)
        self.bytes_out += len(out)

    def _resize(self, data, ext):
        """Return resized bytes, or None to keep the original."""
        if not self.Image or ext == ".gif":   # GIFs may be animated; leave them
            return None
        Image, ImageOps = self.Image, self.ImageOps
        try:
            img = Image.open(io.BytesIO(data))
            if max(img.size) <= self.max_edge:
                return None
            icc = img.info.get("icc_profile")
            img = ImageOps.exif_transpose(img)   # bake in phone rotation
            img.thumbnail((self.max_edge, self.max_edge),
                          getattr(Image, "Resampling", Image).LANCZOS)
            buf = io.BytesIO()
            if ext == ".jpg":
                if img.mode not in ("RGB", "L", "CMYK"):
                    img = img.convert("RGB")
                img.save(buf, "JPEG", quality=self.jpeg_quality, subsampling=0,
                         optimize=True, icc_profile=icc)
            elif ext == ".png":
                img.save(buf, "PNG", optimize=True, icc_profile=icc)
            elif ext == ".webp":
                img.save(buf, "WEBP", quality=self.jpeg_quality, icc_profile=icc)
            else:
                return None
            out = buf.getvalue()
            if len(out) >= len(data):
                return None
            self.resized += 1
            return out
        except Exception as e:
            warn("Could not resize {} ({}); keeping original.".format(ext, e))
            return None


def export_photos(attach_table, rel_key_field, key_to_oid, img_dir, writer):
    """Write photos for the given features. Returns {normalized key: [paths]}.

    Reads attachment metadata first, then streams the image data one row at a
    time so large photo sets never sit in memory together.
    """
    fields = {f.name.upper(): f.name for f in arcpy.ListFields(attach_table)}
    att_id = fields.get("ATTACHMENTID") or arcpy.Describe(attach_table).OIDFieldName
    att_name = fields.get("ATT_NAME", "ATT_NAME")
    ctype_f = fields.get("CONTENT_TYPE", "CONTENT_TYPE")
    data_f = fields.get("DATA", "DATA")

    # Pass 1: metadata -> file name per ATTACHMENTID
    meta = []
    skipped = 0
    with arcpy.da.SearchCursor(attach_table, [rel_key_field, att_id, att_name, ctype_f]) as cur:
        for key, aid, name, ctype in cur:
            key = normalize_key(key)
            if key not in key_to_oid:
                continue   # feature not exported (selection / definition query)
            ext = photo_extension(name, ctype)
            if not ext:
                skipped += 1
                warn("OID {}: skipped non-image attachment '{}' ({})".format(
                    key_to_oid[key], name, ctype))
                continue
            meta.append((key, aid, ext))
    meta.sort(key=lambda m: (str(m[0]), m[1]))

    planned = {}       # aid -> filename
    photos = {}        # key -> ["images/..."]
    for key, aid, ext in meta:
        n = len(photos.setdefault(key, [])) + 1
        filename = "{}_{}{}".format(key_to_oid[key], n, ext)
        planned[aid] = filename
        photos[key].append("images/" + filename)

    # Pass 2: stream data and write
    if planned:
        os.makedirs(img_dir)
        with arcpy.da.SearchCursor(attach_table, [att_id, data_f]) as cur:
            for aid, data in cur:
                filename = planned.get(aid)
                if filename and data is not None:
                    writer.write(bytes(data), os.path.join(img_dir, filename))
    return photos, skipped


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
def write_zip(out_dir, zip_path):
    """Zip the folder so every file sits at the ZIP root."""
    if os.path.exists(zip_path):
        os.remove(zip_path)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in ("points.geojson", "watershed.geojson"):
            path = os.path.join(out_dir, name)
            if os.path.exists(path):
                zf.write(path, name)
        img_dir = os.path.join(out_dir, "images")
        if os.path.isdir(img_dir):
            for name in sorted(os.listdir(img_dir)):
                # Photos are already compressed; store them as-is
                zf.write(os.path.join(img_dir, name), "images/" + name,
                         compress_type=zipfile.ZIP_STORED)


def export(input_features, output_folder, output_name="dashboard_upload",
           watershed_boundary=None, use_domain_descriptions=True, overwrite=True,
           max_photo_edge=MAX_PHOTO_EDGE, jpeg_quality=JPEG_QUALITY):
    out_dir = os.path.join(output_folder, output_name)
    zip_path = out_dir + ".zip"
    if os.path.exists(out_dir) or os.path.exists(zip_path):
        if not overwrite:
            raise IOError("Output exists: {} (set OVERWRITE = True)".format(out_dir))
        shutil.rmtree(out_dir, ignore_errors=True)
    os.makedirs(out_dir)

    # --- Project points -----------------------------------------------------
    cursor_source, catalog_path, desc = resolve_input(input_features)
    log("Project points: {}".format(catalog_path))
    if getattr(desc, "shapeType", None) not in ("Point", "Multipoint"):
        warn("Project points geometry is '{}', not Point.".format(
            getattr(desc, "shapeType", "?")))

    attach_table, rel_key_field, origin_key_field = find_attachment_table(catalog_path)
    key_field = origin_key_field or desc.OIDFieldName
    features, extras = read_features(cursor_source, catalog_path, desc,
                                     use_domain_descriptions, extra_fields=[key_field])
    if not features:
        raise ValueError("No project points exported (empty layer or selection?)")

    photos, skipped = {}, 0
    writer = PhotoWriter(max_photo_edge, jpeg_quality)
    if attach_table:
        log("  Attachments: {} (joined on {} -> {})".format(
            attach_table, origin_key_field, rel_key_field))
        key_to_oid = {normalize_key(e[key_field]): f["id"] for f, e in zip(features, extras)}
        photos, skipped = export_photos(attach_table, rel_key_field, key_to_oid,
                                        os.path.join(out_dir, "images"), writer)
    else:
        log("  No attachment table; exporting points without photos.")

    n_photos = 0
    for feat, extra in zip(features, extras):
        paths = photos.get(normalize_key(extra[key_field]), [])
        feat["properties"]["photos"] = paths
        n_photos += len(paths)
    write_geojson(features, os.path.join(out_dir, "points.geojson"))

    log("  {} points, {} photos{}".format(
        len(features), n_photos,
        " ({} non-image attachments skipped)".format(skipped) if skipped else ""))
    if writer.resized:
        log("  Resized {} photos to <= {} px: {:.1f} MB -> {:.1f} MB".format(
            writer.resized, max_photo_edge,
            writer.bytes_in / 1048576.0, writer.bytes_out / 1048576.0))

    # --- Watershed boundary ---------------------------------------------------
    if watershed_boundary:
        ws_source, ws_path, ws_desc = resolve_input(watershed_boundary)
        log("Watershed boundary: {}".format(ws_path))
        if getattr(ws_desc, "shapeType", None) != "Polygon":
            warn("Watershed geometry is '{}', not Polygon.".format(
                getattr(ws_desc, "shapeType", "?")))
        ws_features, _ = read_features(ws_source, ws_path, ws_desc, use_domain_descriptions)
        if not ws_features:
            raise ValueError("No watershed features exported (empty layer or selection?)")
        write_geojson(ws_features, os.path.join(out_dir, "watershed.geojson"))
        log("  {} polygon(s)".format(len(ws_features)))

    write_zip(out_dir, zip_path)
    log("Folder: {}".format(out_dir))
    log("ZIP:    {}".format(zip_path))
    return zip_path


if __name__ == "__main__":
    # Command line: script.py <points> <output_folder> [watershed] [output_name]
    if len(sys.argv) >= 3 and sys.argv[0].lower().endswith(".py"):
        INPUT_FEATURES = sys.argv[1]
        OUTPUT_FOLDER = sys.argv[2]
        WATERSHED_BOUNDARY = sys.argv[3] if len(sys.argv) >= 4 else ""
        if len(sys.argv) >= 5:
            OUTPUT_NAME = sys.argv[4]
    export(INPUT_FEATURES, OUTPUT_FOLDER, OUTPUT_NAME,
           watershed_boundary=WATERSHED_BOUNDARY or None,
           use_domain_descriptions=USE_DOMAIN_DESCRIPTIONS,
           overwrite=OVERWRITE)
