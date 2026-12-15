#!/usr/bin/env python3
"""Prepare an ARCEP QoS CSV as anonymized, aggregated SQL rows for network_grid.

Only operator, technology, coordinates, campaign year and throughput metrics are
read. IMEI, IMSI, phone numbers, terminal identifiers and raw measurements are
never copied to the output.
"""
import argparse
import csv
import hashlib
import math
import statistics
import time
from collections import defaultdict
from pathlib import Path

OPERATORS = {
    "orange": "OF", "orange france": "OF",
    "sfr": "SFR0", "free": "FREE", "free mobile": "FREE",
    "bouygues": "BOUY", "bouygues telecom": "BOUY",
}


def number(value):
    try:
        result = float(str(value).strip().replace(",", "."))
        return result if math.isfinite(result) else None
    except (TypeError, ValueError):
        return None


def sql(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def cell_for(lat, lon, size=500):
    y = lat * 110540
    x = lon * 111320 * math.cos(math.radians(lat))
    gx, gy = math.floor(x / size), math.floor(y / size)
    cx, cy = (gx + 0.5) * size, (gy + 0.5) * size
    return cy / 110540, cx / (111320 * math.cos(math.radians(lat)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("csv_file", type=Path)
    parser.add_argument("--output", type=Path, default=Path("arcep-qos-grid.sql"))
    parser.add_argument("--version", required=True, help="Campaign year, e.g. 2025")
    args = parser.parse_args()
    try:
        campaign_year = int(args.version)
        if campaign_year < 2000 or campaign_year > 2100:
            raise ValueError
    except ValueError:
        raise SystemExit("Année de campagne invalide (2000 à 2100).")
    groups = defaultdict(lambda: {"dl": [], "ul": []})
    with args.csv_file.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle, delimiter=";")
        required = {"operator", "latitude_start", "longitude_start", "techno_start"}
        if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
            raise SystemExit("CSV incompatible : colonnes de localisation/opérateur absentes.")
        for row in reader:
            if str(row.get("descoping", "0")).strip() == "1":
                continue
            territory = str(row.get("territory", "METROPOLE")).strip().upper()
            if territory not in ("METROPOLE", "FRANCE METROPOLITAINE", ""):
                continue
            operator = OPERATORS.get(str(row.get("operator", "")).strip().lower())
            lat, lon = number(row.get("latitude_start")), number(row.get("longitude_start"))
            if not operator or lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
                continue
            tech = str(row.get("techno_start", "")).strip().upper()
            if tech not in ("2G", "3G", "4G", "5G"):
                continue
            protocol = str(row.get("protocole", "")).strip().upper()
            if protocol not in ("DOWNLOAD", "UPLOAD"):
                continue
            situation = str(row.get("situation", "")).strip().upper()
            if situation != "INDOOR":
                continue
            clat, clon = cell_for(lat, lon)
            key = (operator, tech, round(clat, 6), round(clon, 6))
            dl = number(row.get("bitrate_dl")) if protocol == "DOWNLOAD" else None
            ul = number(row.get("bitrate_ul")) if protocol == "UPLOAD" else None
            if dl is not None and dl >= 0:
                groups[key]["dl"].append(dl)
            if ul is not None and ul >= 0:
                groups[key]["ul"].append(ul)
    now = int(time.time())
    statements = [
        "-- Aggregated QoS observations only; no direct identifiers or raw coordinates.",
        "-- Replaces the previous QoS dataset atomically and preserves coverage rows.",
        "BEGIN TRANSACTION;",
        "DELETE FROM network_grid WHERE source_version LIKE 'ARCEP-QoS-%';"
    ]
    emitted = 0
    for (operator, tech, lat, lon), values in sorted(groups.items()):
        count = max(len(values["dl"]), len(values["ul"]))
        if count == 0:
            continue
        digest = hashlib.sha256(f"{args.version}|{operator}|{tech}|{lat}|{lon}".encode()).hexdigest()[:32]
        dl = statistics.median(values["dl"]) if values["dl"] else None
        ul = statistics.median(values["ul"]) if values["ul"] else None
        statements.append(
            "INSERT OR REPLACE INTO network_grid "
            "(id,operator_code,technology,latitude,longitude,coverage_level,qos_observations,"
            "median_download,median_upload,qos_campaign_year,source_version,granularity,method,updated_at,"
            "qos_download_observations,qos_upload_observations) VALUES ("
            + ",".join(map(sql, [digest,operator,tech,lat,lon,None,count,dl,ul,campaign_year,
                f"ARCEP-QoS-{campaign_year}","grid_500m","measured_points_aggregated",now,
                len(values["dl"]),len(values["ul"])])) + ");"
        )
        emitted += 1
    statements.append("COMMIT;")
    args.output.write_text("\n".join(statements) + "\n", encoding="utf-8")
    print(f"{emitted} cellules QoS agrégées préparées dans {args.output}")


if __name__ == "__main__":
    main()
