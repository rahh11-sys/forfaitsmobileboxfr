#!/usr/bin/env python3
"""Convert ARCEP theoretical mobile-coverage GeoPackages into a normalized 500m D1 grid.

Install optional GIS dependencies with:
  python -m pip install -r tools/requirements-geo.txt

This tool only creates a local SQL file. It never connects to D1 and never uploads
address or prospect data. Use recent metropolitan 4G/data layers with known levels.
"""
import argparse
import hashlib
import math
import time
from pathlib import Path

OPERATOR_CODES = {
    "OF": "OF", "ORANGE": "OF", "ORANGE FRANCE": "OF", "20801": "OF",
    "SFR": "SFR0", "SFRO": "SFR0", "SFR0": "SFR0", "20810": "SFR0",
    "FREE": "FREE", "FREE MOBILE": "FREE", "20815": "FREE",
    "BOUY": "BOUY", "BOUYGUES": "BOUY", "BOUYGUES TELECOM": "BOUY", "20820": "BOUY",
}
LEVEL_RANK = {"CL": 1, "BC": 2, "TBC": 3}


def sql(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def operator_code(row):
    for field in ("operateur_infra", "operateur", "operateur_commercial"):
        value = row.get(field)
        if value is not None:
            key = str(value).strip().upper()
            if key.endswith(".0") and key[:-2].isdigit():
                key = key[:-2]
            if key in OPERATOR_CODES:
                return OPERATOR_CODES[key]
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gpkg", type=Path)
    parser.add_argument("--output", type=Path, default=Path("arcep-coverage-grid.sql"))
    parser.add_argument("--version", required=True, help="Publication, ex. 2026_T2")
    parser.add_argument("--cell-size", type=int, default=500)
    parser.add_argument("--max-cells", type=int, default=2500000)
    args = parser.parse_args()
    if not args.gpkg.is_file() or args.cell_size < 100 or args.cell_size > 2000:
        raise SystemExit("Fichier absent ou taille de cellule invalide (100 à 2000 m).")
    if not args.version.strip() or len(args.version) > 40:
        raise SystemExit("Version ARCEP absente ou trop longue.")
    try:
        import geopandas as gpd
        from pyproj import Transformer
        from shapely.geometry import Point
        from shapely.prepared import prep
        import fiona
    except ImportError as exc:
        raise SystemExit("Dépendances SIG absentes : installer tools/requirements-geo.txt.") from exc

    try:
        layers = fiona.listlayers(args.gpkg)
    except Exception as exc:
        raise SystemExit(f"GeoPackage illisible : {exc}") from exc
    cells = {}
    for layer in layers:
        frame = gpd.read_file(args.gpkg, layer=layer)
        if frame.empty:
            continue
        if frame.crs is None or not frame.crs.is_projected:
            raise SystemExit(f"La couche {layer} n'a pas de projection métrique ; conversion refusée.")
        axis_units = [axis.unit_name.lower() for axis in frame.crs.axis_info if axis.unit_name]
        if not axis_units or any("metre" not in unit and "meter" not in unit for unit in axis_units):
            raise SystemExit(f"La couche {layer} n'utilise pas des mètres ; conversion refusée.")
        transformer = Transformer.from_crs(frame.crs, "EPSG:4326", always_xy=True)
        required = {"techno", "usage", "niveau"}
        if not required.issubset(set(frame.columns)):
            raise SystemExit(f"Couche {layer}: champs requis absents {sorted(required-set(frame.columns))}.")
        for _, row in frame.iterrows():
            if str(row.get("techno", "")).strip().upper() != "4G":
                continue
            if str(row.get("usage", "")).strip().lower() != "data":
                continue
            level = str(row.get("niveau", "")).strip().upper()
            code = operator_code(row)
            geom = row.geometry
            if not code or level not in LEVEL_RANK or geom is None or geom.is_empty:
                continue
            minx, miny, maxx, maxy = geom.bounds
            size = args.cell_size
            x0 = math.floor(minx / size) * size + size / 2
            y0 = math.floor(miny / size) * size + size / 2
            x1 = math.floor(maxx / size) * size + size / 2
            y1 = math.floor(maxy / size) * size + size / 2
            prepared = prep(geom)
            x = x0
            while x <= x1:
                y = y0
                while y <= y1:
                    point = Point(x, y)
                    if prepared.covers(point):
                        lon, lat = transformer.transform(x, y)
                        key = (code, "4G", round(lat, 5), round(lon, 5))
                        previous = cells.get(key)
                        if previous is None or LEVEL_RANK[level] > LEVEL_RANK[previous]:
                            cells[key] = level
                        if len(cells) > args.max_cells:
                            raise SystemExit("Limite de cellules dépassée ; découpez le fichier par territoire ou trimestre.")
                    y += size
                x += size

    now = int(time.time())
    statements = [
        "-- Couverture théorique 4G/data, agrégée sur une grille indicative.",
        "-- Remplace atomiquement le précédent jeu de couverture ARCEP, sans toucher aux QoS.",
        "-- Ne garantit pas la réception à l'intérieur d'un bâtiment.",
        "BEGIN TRANSACTION;",
        "DELETE FROM network_grid WHERE source_version LIKE 'ARCEP-COVERAGE-%';"
    ]
    for (operator, technology, lat, lon), level in sorted(cells.items()):
        digest = hashlib.sha256(f"{args.version}|{operator}|{technology}|{lat}|{lon}".encode()).hexdigest()[:32]
        values = [digest, operator, technology, lat, lon, level, 0, None, None, None,
                  f"ARCEP-COVERAGE-{args.version}", f"grid_{args.cell_size}m",
                  "theoretical_polygon_centres", now]
        statements.append(
            "INSERT OR REPLACE INTO network_grid "
            "(id,operator_code,technology,latitude,longitude,coverage_level,qos_observations,"
            "median_download,median_upload,qos_campaign_year,source_version,granularity,method,updated_at) VALUES ("
            + ",".join(map(sql, values)) + ");"
        )
    statements.append("COMMIT;")
    args.output.write_text("\n".join(statements) + "\n", encoding="utf-8")
    print(f"{len(cells)} cellules de couverture préparées dans {args.output}")


if __name__ == "__main__":
    main()
